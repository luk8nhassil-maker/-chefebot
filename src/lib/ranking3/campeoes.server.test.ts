import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { janelaTemporada } from "./domain";
const m = vi.hoisted(() => ({ mget: vi.fn(), ativo: true }));
vi.mock("../redis", () => ({ redis: { mget: m.mget } }));
vi.mock("./server", () => ({ ranking3Ativo: () => m.ativo, ranking3: () => ({ tenant: "default", chave: (s: string) => `rank:${s}` }) }));
import { lerHistoricoCampeoes } from "./campeoes.server";

const ancora = "2025-01-01";
const agora = Date.parse("2026-12-13T15:00:00Z");
function fixture(indice: number, referencia: string) {
  const resultado = {
    janela: janelaTemporada(ancora, indice), normal: [{ clienteId: "nao-publicar", score: indice + 1 }],
    campeoes: [{ liga: 1, clienteId: "nao-publicar" }],
  };
  return { ...resultado, auditoria: { versao: 3, fonteVersao: "1", referencia, sha256: createHash("sha256").update(JSON.stringify(resultado)).digest("hex") } };
}

describe("histórico finalizado usa lotes e cache só de projeção pública", () => {
  it("usa dois lotes na primeira leitura, um no cache e invalida ao mover checkpoint", async () => {
    let checkpoint = 12;
    const config = { versao: 3, ancora, auditoriaHistoricaRef: "r1" };
    m.mget.mockImplementation(async (...chaves: string[]) => chaves[0] === "rank:config"
      ? [config, checkpoint] : chaves.map(chave => fixture(Number(chave.split(":").at(-1)), config.auditoriaHistoricaRef)));
    const primeira = await lerHistoricoCampeoes(agora);
    expect(primeira).toHaveLength(12);
    expect(primeira[0]).toEqual({ temporada: 13, pontos: 13, fim: janelaTemporada(ancora, 12).fim });
    expect(m.mget).toHaveBeenCalledTimes(2);
    expect(m.mget.mock.calls[1]).toHaveLength(12);
    expect(await lerHistoricoCampeoes(agora + 1)).toEqual(primeira);
    expect(m.mget).toHaveBeenCalledTimes(3);
    checkpoint++;
    const atualizada = await lerHistoricoCampeoes(agora + 2);
    expect(atualizada[0].temporada).toBe(14);
    expect(m.mget).toHaveBeenCalledTimes(5);
    config.auditoriaHistoricaRef = "r2";
    await lerHistoricoCampeoes(agora + 3);
    expect(m.mget).toHaveBeenCalledTimes(7);
    await lerHistoricoCampeoes(agora + 31_000);
    expect(m.mget).toHaveBeenCalledTimes(9);
  });
  it("não cacheia a ausência de snapshots de réplica nem dados desativados", async () => {
    m.mget.mockReset().mockResolvedValueOnce([{ versao: 3, ancora, auditoriaHistoricaRef: "r3" }, 0]).mockResolvedValueOnce([null]);
    await expect(lerHistoricoCampeoes(agora)).rejects.toThrow("historico_campeoes_incompleto");
    m.mget.mockResolvedValueOnce([{ versao: 3, ancora, auditoriaHistoricaRef: "r3" }, 0]).mockResolvedValueOnce([fixture(0, "r3")]);
    await expect(lerHistoricoCampeoes(agora)).resolves.toHaveLength(1);
    m.ativo = false;
    await expect(lerHistoricoCampeoes(agora)).resolves.toEqual([]);
    expect(m.mget).toHaveBeenCalledTimes(4);
    m.ativo = true;
  });
});
