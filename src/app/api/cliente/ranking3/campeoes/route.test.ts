import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const m = vi.hoisted(() => ({ sessao: vi.fn(), conta: vi.fn(), historico: vi.fn() }));
vi.mock("@/lib/clienteAuth", () => ({ lerSessaoCliente: m.sessao }));
vi.mock("@/lib/clientes", () => ({ buscarClientePorId: m.conta }));
vi.mock("@/lib/ranking3/campeoes.server", () => ({ lerHistoricoCampeoes: m.historico }));
import { GET } from "./route";

beforeEach(() => { vi.resetAllMocks(); });
describe("GET histórico de campeões", () => {
  const url = "https://example.test/api/cliente/ranking3/campeoes";
  it("não lê conta nem histórico sem sessão, inclusive quando query inventa um cliente", async () => {
    m.sessao.mockResolvedValue(null);
    const r = await GET(new NextRequest(url + "?clienteId=outro"));
    expect(r.status).toBe(401);
    expect(m.conta).not.toHaveBeenCalled();
    expect(m.historico).not.toHaveBeenCalled();
    expect(r.headers.get("cache-control")).toBe("private, no-store");
  });
  it("nega sessão de conta que não existe", async () => {
    m.sessao.mockResolvedValue({ clienteId: "conta-verificada" });
    m.conta.mockResolvedValue(null);
    expect((await GET(new NextRequest(url))).status).toBe(401);
    expect(m.historico).not.toHaveBeenCalled();
  });
  it("envia o pedido inteiro ao autenticador oficial, preserva Bearer e não cacheia a resposta", async () => {
    m.sessao.mockResolvedValue({ clienteId: "conta-verificada" });
    m.conta.mockResolvedValue({ nome: "nunca-serializar" });
    m.historico.mockResolvedValue([{ temporada: 3, fim: "2026-12-01T06:00:00Z", pontos: 32 }]);
    const req = new NextRequest(url, { headers: { Authorization: "Bearer token-sintetico" } });
    const r = await GET(req);
    expect(m.sessao).toHaveBeenCalledWith(req);
    expect(m.conta).toHaveBeenCalledWith("conta-verificada");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    expect(await r.json()).toEqual({ campeoes: [{ temporada: 3, fim: "2026-12-01T06:00:00Z", pontos: 32 }] });
  });
  it("distingue erro de autenticação/armazenamento de resultado vazio", async () => {
    m.sessao.mockRejectedValue(new Error("erro-real-privado"));
    const r = await GET(new NextRequest(url));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "Histórico indisponível" });
  });
});
