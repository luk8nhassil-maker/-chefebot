import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ role: null as string | null, listar: vi.fn() }));
vi.mock("@/lib/redis", () => ({ redis: {} }));
vi.mock("@/lib/auth", () => ({ verifyToken: vi.fn(async () => m.role ? { username: "u", name: "u", role: m.role } : null) }));
vi.mock("@/lib/ranking3/participantes.server", () => ({ lerParticipantesPorTemporada: m.listar }));
import { GET } from "./route";

const pedir = () => GET(new NextRequest("http://localhost/api/admin/fidelidade/ranking3-participantes", { headers: { cookie: "auth-token=t" } }));
beforeEach(() => { m.role = "admin"; m.listar.mockReset().mockResolvedValue([]); });

describe("GET /api/admin/fidelidade/ranking3-participantes", () => {
  it.each([[null, 401], ["atendente", 403], ["entregador", 403], ["admin", 200], ["dev", 200]])("papel %s recebe %i", async (role, status) => {
    m.role = role;
    expect((await pedir()).status).toBe(status);
    expect(m.listar).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });
  it("falha vira 503 sem detalhe interno e sem cache", async () => {
    m.listar.mockRejectedValue(new Error("segredo-interno"));
    const r = await pedir();
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain("segredo-interno");
    expect(r.headers.get("cache-control")).toContain("no-store");
  });
});
