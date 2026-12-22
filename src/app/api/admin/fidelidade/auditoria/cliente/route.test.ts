import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ role: null as string | null, ler: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/redis", () => ({ redis: {} }));
vi.mock("@/lib/auth", () => ({ verifyToken: vi.fn(async () => m.role ? { username: "u", name: "u", role: m.role } : null) }));
vi.mock("@/lib/ranking3/auditoriaCliente.server", async (original) => ({ ...await original<object>(), lerAuditoriaPorTelefone: m.ler }));
import { POST } from "./route";

const pedir = (corpo: unknown, headers: Record<string, string> = {}) => POST(new NextRequest("http://localhost/api/admin/fidelidade/auditoria/cliente", {
  method: "POST", body: JSON.stringify(corpo), headers: { "content-type": "application/json", cookie: "auth-token=t", ...headers },
}));

beforeEach(() => { m.role = "admin"; m.ler.mockReset().mockResolvedValue([]); });

describe("POST /api/admin/fidelidade/auditoria/cliente", () => {
  it.each([[null, 401], ["atendente", 403], ["entregador", 403], ["admin", 200], ["dev", 200]])("papel %s recebe %i", async (role, status) => {
    m.role = role;
    expect((await pedir({ telefone: "99970000001" })).status).toBe(status);
    expect(m.ler).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });
  it("recusa telefone inválido e chamada de outro site, sem ler o banco", async () => {
    for (const corpo of [null, {}, { telefone: 1 }, { telefone: "123" }]) expect((await pedir(corpo)).status).toBe(400);
    expect((await pedir({ telefone: "99970000001" }, { "sec-fetch-site": "cross-site" })).status).toBe(400);
    expect(m.ler).not.toHaveBeenCalled();
  });
  it("falha de leitura vira 503 sem detalhe interno; resposta nunca é cacheada", async () => {
    m.ler.mockRejectedValue(new Error("segredo-interno"));
    const r = await pedir({ telefone: "99970000001" });
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain("segredo-interno");
    expect(r.headers.get("cache-control")).toContain("no-store");
  });
});
