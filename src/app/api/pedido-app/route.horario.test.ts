import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  return {
    store,
    redisMock: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (opts?.nx && store.has(key)) return null;
        store.set(key, value);
        return "OK";
      }),
      del: vi.fn(async (key: string) => Number(store.delete(key))),
      incr: vi.fn(async (key: string) => { const n = Number(store.get(key) || 0) + 1; store.set(key, n); return n; }),
      expire: vi.fn(async () => 1),
      // Só os scripts usados aqui: gravação da lista de pedidos, resultado e trava.
      eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
        if (keys[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
          if (store.get(keys[0]) !== args[0]) return 0;
          store.set("pedidos", JSON.parse(args[1]));
          return 1;
        }
        if (keys.length === 2 && args.length === 3) {
          store.set(keys[0], JSON.parse(args[0]));
          store.set(keys[1], args[1]);
          return 1;
        }
        if (store.get(keys[0]) !== args[0]) return 0;
        store.delete(keys[0]);
        return 1;
      }),
    },
  };
});
vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/mercadoPagoPix", () => ({ criarCobrancaPixMercadoPago: vi.fn() }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  verifyToken: vi.fn(async () => ({ username: "qa", name: "QA", role: "atendente" })),
}));

import { POST } from "./route";
import { POST as POST_ADMIN } from "../admin/pedido-app/route";

const corpo = {
  cliente: "Cliente QA", telefone: "99999990000",
  itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 1, qty: 1 }],
  tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
};
const req = (extra = {}, admin = false) => ({
  json: async () => ({ ...corpo, ...extra }),
  cookies: { get: (nome: string) => admin && nome === "auth-token" ? { value: "tok" } : undefined },
}) as never;
const relogio = (hora: string) => vi.setSystemTime(new Date(`2026-12-24T${hora}-03:00`));

beforeEach(() => {
  store.clear();
  store.set("config:pizzaria", { horaAbertura: 17, minutoAbertura: 31, horaFechamento: 21, minutoFechamento: 7 });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("POST /api/pedido-app — loja fechada não recebe pedido novo", () => {
  it.each(["17:30:59", "21:07:00", "23:30:00"])("recusa às %s sem gravar nem cobrar", async (hora) => {
    relogio(hora);
    const res = await POST(req());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: "loja_fechada", error: expect.stringContaining("Abrimos") });
    expect(store.has("pedidos")).toBe(false);
  });
  it.each(["17:31:00", "21:06:59"])("aceita às %s", async (hora) => {
    relogio(hora);
    expect(await (await POST(req())).json()).toMatchObject({ ok: true });
  });
  it("reenvio de pedido já aceito antes de fechar devolve o mesmo pedido", async () => {
    const clientRequestId = "web-checkout-" + "a".repeat(32);
    relogio("21:06:59");
    const primeiro = await (await POST(req({ clientRequestId }))).json();
    expect(primeiro.ok).toBe(true);
    relogio("21:07:30");
    expect(await (await POST(req({ clientRequestId }))).json()).toMatchObject({ ok: true, pedidoId: primeiro.pedidoId });
  });
  it("o painel continua podendo lançar pedido com a loja fechada", async () => {
    relogio("22:00:00");
    const res = await POST_ADMIN(req({ clientRequestId: "req-painel-horario-0001" }, true));
    expect(await res.json()).toMatchObject({ ok: true });
  });
  it("dia fechado na semana recusa pedido novo", async () => {
    const dia = { horaAbertura: 17, minutoAbertura: 31, horaFechamento: 21, minutoFechamento: 7 };
    store.set("config:pizzaria", { ...dia, horariosSemana: [dia, dia, dia, dia, null, dia, dia] });
    relogio("19:00:00");
    const res = await POST(req());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "loja_fechada", error: expect.stringContaining("amanhã às 17h31") });
  });
  it("sem horário válido salvo, não bloqueia a venda", async () => {
    store.delete("config:pizzaria");
    relogio("03:00:00");
    expect(await (await POST(req())).json()).toMatchObject({ ok: true });
  });
});
