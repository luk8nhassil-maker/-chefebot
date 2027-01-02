import { describe, expect, it, vi } from "vitest";
import { contarDecisao, lerDecisoes, limparMotivo } from "./decisoesRobo";

const AGORA = new Date("2027-01-02T02:30:00Z"); // 23h30 de 01/01 na loja

describe("contagem do que o robô decidiu", () => {
  it("conta no dia da loja e marca a validade só na primeira vez", async () => {
    const hincrby = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    const expire = vi.fn().mockResolvedValue(1);
    await contarDecisao({ hincrby, expire }, "endereco-horario", AGORA);
    await contarDecisao({ hincrby, expire }, "endereco-horario", AGORA);
    expect(hincrby).toHaveBeenCalledWith("robo:decisoes:2027-01-01", "endereco-horario", 1);
    expect(expire).toHaveBeenCalledExactlyOnceWith("robo:decisoes:2027-01-01", 400 * 24 * 60 * 60);
  });
  it("falha ao contar não sai daqui", async () => {
    await expect(contarDecisao({ hincrby: vi.fn().mockRejectedValue(new Error("fora")), expire: vi.fn() }, "erro")).resolves.toBeUndefined();
  });
  it("nunca grava telefone nem texto do cliente", () => {
    expect(limparMotivo("audio-transcrito:mapa-responder")).toBe("audio-transcrito:mapa-responder");
    for (const m of ["86999998888", "motivo-86999998888", "quero uma pizza", "", "olá"]) expect(limparMotivo(m)).toBe("outro");
  });
  it("lê os dias em ordem e repassa a falha de leitura", async () => {
    const hgetall = vi.fn(async (k: string) => (k.endsWith("2027-01-01") ? { emprego: "2", x: 0 } : null));
    const dias = await lerDecisoes({ hgetall }, 7, AGORA);
    expect(dias).toHaveLength(7);
    expect(dias[0].dia).toBe("2026-12-26");
    expect(dias[6]).toEqual({ dia: "2027-01-01", motivos: { emprego: 2 } });
    await expect(lerDecisoes({ hgetall: async () => { throw new Error("fora"); } })).rejects.toThrow("fora");
  });
});
