import { vi, describe, test, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const redisStore = new Map<string, unknown>();

vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(async (key: string) => (redisStore.has(key) ? redisStore.get(key) : null)),
    set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
      if (opts?.nx && redisStore.has(key)) return null;
      redisStore.set(key, value);
      return "OK";
    }),
    eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
      if (keys?.[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
        if (redisStore.get(keys[0]) !== args[0]) return 0;
        redisStore.set(keys[2], Number(redisStore.get(keys[2]) ?? 0) + 1);
        redisStore.set(keys[1], JSON.parse(String(args[1])));
        return 1;
      }
      const [chave] = keys;
      const [tokenEsperado] = args;
      if (redisStore.get(chave) === tokenEsperado) {
        redisStore.delete(chave);
        return 1;
      }
      return 0;
    }),
  },
}));

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    verifyToken: vi.fn(async (token: string) => {
      if (token === "token-atendente") return { username: "atendente", name: "Atendente", role: "atendente" };
      if (token === "token-entregador") return { username: "moto", name: "Motoboy", role: "entregador" };
      return null;
    }),
  };
});

import { POST } from "./route";

function seed(pedido: Record<string, unknown>) {
  redisStore.set("pedidos", [{ id: "ped_1", status: "saiu_entrega", total: 50, ...pedido }]);
}
function req(body: Record<string, unknown>, cookie = "auth-token=token-atendente") {
  return new NextRequest("http://localhost/api/orders/receber-pagamento", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}
function pedidoGravado() {
  return (redisStore.get("pedidos") as Array<Record<string, unknown>>)[0];
}

beforeEach(() => redisStore.clear());

describe("marcar dinheiro/cartão como recebido", () => {
  test("sem sessão de atendente não marca nada", async () => {
    seed({ pagamento: "Dinheiro" });
    expect((await POST(req({ id: "ped_1", metodo: "dinheiro" }, ""))).status).toBe(401);
    expect((await POST(req({ id: "ped_1", metodo: "dinheiro" }, "auth-token=token-entregador"))).status).toBe(401);
    expect(pedidoGravado()).not.toHaveProperty("dinheiroRecebidoEm");
  });

  test("dinheiro: marca, devolve pago_total/ver_pedido e é idempotente", async () => {
    seed({ pagamento: "Dinheiro" });
    const r = await POST(req({ id: "ped_1", metodo: "dinheiro" }));
    expect(r.status).toBe(200);
    const data = await r.json();
    expect(data).toMatchObject({ ok: true, metodo: "dinheiro" });
    expect(data.pagamento).toMatchObject({ dinheiro_recebido: true, pago_total: true, ver_pedido: true });
    const carimbo = pedidoGravado().dinheiroRecebidoEm;
    expect(typeof carimbo).toBe("string");
    const deNovo = await (await POST(req({ id: "ped_1", metodo: "dinheiro" }))).json();
    expect(deNovo.jaRecebido).toBe(true);
    expect(pedidoGravado().dinheiroRecebidoEm).toBe(carimbo);
  });

  test("cartão: marca só o cartão", async () => {
    seed({ pagamento: "Cartão de crédito" });
    const data = await (await POST(req({ id: "ped_1", metodo: "cartao" }))).json();
    expect(data.pagamento).toMatchObject({ cartao_recebido: true, pago_total: true, ver_pedido: true });
    expect(pedidoGravado()).not.toHaveProperty("dinheiroRecebidoEm");
  });

  test("método fora do pagamento, Pix e cancelado são recusados sem gravar", async () => {
    seed({ pagamento: "Pix", pix: { status: "pendente" } });
    expect((await POST(req({ id: "ped_1", metodo: "dinheiro" }))).status).toBe(409);
    expect((await POST(req({ id: "ped_1", metodo: "pix" }))).status).toBe(400);
    seed({ pagamento: "Dinheiro", status: "cancelado" });
    expect((await POST(req({ id: "ped_1", metodo: "dinheiro" }))).status).toBe(409);
    expect(pedidoGravado()).not.toHaveProperty("dinheiroRecebidoEm");
  });

  test("misto: dinheiro recebido sem Pix pago ainda não é pago_total", async () => {
    seed({ pagamento: "Pix (R$ 30,00) + Dinheiro (R$ 20,00)", pix: { status: "pendente" } });
    const data = await (await POST(req({ id: "ped_1", metodo: "dinheiro" }))).json();
    expect(data.pagamento).toMatchObject({ misto: true, dinheiro_recebido: true, pix_pago: false, pago_total: false });
  });
});
