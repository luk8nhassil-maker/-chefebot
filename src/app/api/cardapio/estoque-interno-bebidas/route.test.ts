import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const bd = vi.hoisted(() => ({ hgetall: vi.fn(), hset: vi.fn() }));
vi.mock("@/lib/redis", () => ({ redis: bd }));
vi.mock("@/lib/auth", () => ({
  verifyToken: vi.fn(async (token: string) => token === "staff" ? { role: "atendente" } : token === "courier" ? { role: "entregador" } : null),
}));
vi.mock("@/lib/menu.server", () => ({ getMENUDinamico: vi.fn(async () => ({})) }));
vi.mock("@/lib/catalog/simpleProducts", () => ({
  buildSimpleCatalog: vi.fn(() => ({ bebidas: [{ name: "Guaraná 1L" }, { name: "Guaraná Zero 1L" }] })),
}));
import { GET, PATCH } from "./route";

const base = "https://loja.exemplo";
const endpoint = base + "/api/cardapio/estoque-interno-bebidas";
const original = "guarana-antarctica-original-600-ml", zero = "guarana-antarctica-zero-600-ml";
function req(token?: string, body?: unknown, origin = base) {
  const headers: Record<string, string> = token ? { cookie: "auth-token=" + token } : {};
  if (body) { headers.origin = origin; headers["content-type"] = "application/json"; }
  return new NextRequest(endpoint, { headers, ...(body ? { method: "PATCH", body: JSON.stringify(body) } : {}) });
}

beforeEach(() => { bd.hgetall.mockReset(); bd.hset.mockReset().mockResolvedValue(1); });

it("exige pessoa do atendimento e não divulga ou grava contagens para terceiros", async () => {
  expect((await GET(req())).status).toBe(401);
  expect((await PATCH(req("courier", { id: zero, quantidade: 1 }))).status).toBe(401);
  expect((await PATCH(req("staff", { id: zero, quantidade: 1 }, "https://outro.exemplo"))).status).toBe(403);
  expect(bd.hgetall).not.toHaveBeenCalled();
  expect(bd.hset).not.toHaveBeenCalled();
});

it("permite contar variações separadamente sem mexer nas chaves de venda", async () => {
  expect((await PATCH(req("staff", { id: zero, quantidade: 7 }))).status).toBe(200);
  expect((await PATCH(req("staff", { id: original, quantidade: 0 }))).status).toBe(200);
  expect(bd.hset.mock.calls).toEqual([
    ["cardapio:bebidas:contagem-interna:v1", { [zero]: 7 }],
    ["cardapio:bebidas:contagem-interna:v1", { [original]: 0 }],
  ]);
  bd.hgetall.mockResolvedValue({ [zero]: 7, [original]: 0, "registro-antigo": 999 });
  const r = await GET(req("staff"));
  expect(r.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await r.json()).toEqual({ ok: true, quantidades: { [original]: 0, [zero]: 7 } });
});

it("não registra SKU de venda nem inventa quantidade para itens novos", async () => {
  bd.hgetall.mockResolvedValue(null);
  expect(await (await GET(req("staff"))).json()).toEqual({ ok: true, quantidades: {} });
  expect((await PATCH(req("staff", { id: "guarana-antarctica-original-1-l", quantidade: 1 }))).status).toBe(404);
  expect((await PATCH(req("staff", { id: zero, quantidade: -1 }))).status).toBe(400);
  expect((await PATCH(req("staff", { id: zero, quantidade: "0" }))).status).toBe(400);
  expect(bd.hset).not.toHaveBeenCalled();
});
