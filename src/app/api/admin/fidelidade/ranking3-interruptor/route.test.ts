import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ role: null as string | null, ler: vi.fn(), mudar: vi.fn() }));
vi.mock("@/lib/redis", () => ({ redis: {} }));
vi.mock("@/lib/auth", () => ({ verifyToken: vi.fn(async () => m.role ? { username: "u", name: "u", role: m.role } : null) }));
vi.mock("@/lib/ranking3/interruptor.server", () => ({ estadoDoRanking: m.ler, mudarRanking: m.mudar }));
import { GET, POST } from "./route";

const url = "http://localhost/api/admin/fidelidade/ranking3-interruptor";
const headers = { cookie: "auth-token=t" };
const mudar = (corpo: string) => POST(new NextRequest(url, { method: "POST", headers, body: corpo }));
beforeEach(() => {
  m.role = "admin";
  m.ler.mockReset().mockResolvedValue({ ligado: true, desde: null });
  m.mudar.mockReset().mockResolvedValue({ ligado: false, desde: "2026-12-22T10:00:00.000Z" });
});

describe("/api/admin/fidelidade/ranking3-interruptor", () => {
  it.each([[null, 401], ["atendente", 403], ["entregador", 403], ["admin", 200], ["dev", 200]])("papel %s recebe %i para ver e para mudar", async (role, status) => {
    m.role = role;
    expect((await GET(new NextRequest(url, { headers }))).status).toBe(status);
    expect((await mudar('{"ligado":false}')).status).toBe(status);
    expect(m.mudar).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });
  it.each(["", "[]", "{}", '{"ligado":"false"}', '{"ligado":0}'])("não muda nada com pedido inválido: %s", async (corpo) => {
    expect((await mudar(corpo)).status).toBe(400);
    expect(m.mudar).not.toHaveBeenCalled();
  });
  it("falha vira 503, sem detalhe interno", async () => {
    m.mudar.mockRejectedValue(new Error("segredo-interno"));
    const r = await mudar('{"ligado":true}');
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain("segredo-interno");
  });
});
