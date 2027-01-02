import { vi, describe, test, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const redisStore = new Map<string, unknown>();

vi.mock("@/lib/redis", () => ({
  redis: {
    eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
      if (keys?.[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
        if (redisStore.get(keys[0]) !== args[0]) return 0;
        redisStore.set(keys[2], Number(redisStore.get(keys[2]) ?? 0) + 1);
        redisStore.set(keys[1], JSON.parse(String(args[1])));
        return 1;
      }
      if (redisStore.get(keys?.[0]) === args?.[0]) return redisStore.delete(keys[0]) ? 1 : 0;
      return 0;
    }),
    get: vi.fn(async (key: string) => (redisStore.has(key) ? redisStore.get(key) : null)),
    set: vi.fn(async (key: string, value: unknown) => {
      redisStore.set(key, value);
      return "OK";
    }),
  },
}));

vi.mock("@/lib/numeracao", () => ({
  proximoNumeroPedido: vi.fn(async () => 42),
  gerarIdPedidoUnico: vi.fn(async () => Date.now().toString()),
}));

vi.mock("@/lib/clienteAuth", () => ({
  CLIENTE_COOKIE: "cliente-token",
  verificarTokenCliente: vi.fn(async (token: string) => {
    if (token === "token-cliente-logado") return { clienteId: "cli_logado", telefone: "11900000001" };
    return null;
  }),
}));

vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));

import { POST } from "./route";

beforeEach(() => {
  redisStore.clear();
  vi.mocked(fetch).mockClear();
});

const itemPizza = { kind: "pizza" as const, name: "Pizza G", detail: "Calabresa", price: 50, qty: 2 };

function pedidoRequest(opts: { clienteToken?: string; itens?: unknown[]; telefone?: string } = {}) {
  const body = {
    cliente: "Fulano de Tal",
    telefone: opts.telefone ?? "86999998888",
    itens: opts.itens ?? [itemPizza],
    tipoEntrega: "retirada",
    pagamento: "Dinheiro",
    troco: "Sem troco",
  };
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.clienteToken) headers.cookie = `cliente-token=${opts.clienteToken}`;
  return new NextRequest("http://localhost/api/pedido-app", { method: "POST", headers, body: JSON.stringify(body) });
}

describe("POST /api/pedido-app — vinculo opcional com area do cliente", () => {
  test("cliente NAO logado consegue criar pedido normalmente (sem cliente-token) — pedido publico continua funcionando", async () => {
    const res = await POST(pedidoRequest());
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);

    const pedidosSalvos = redisStore.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidosSalvos).toHaveLength(1);
    expect(pedidosSalvos[0].clienteId).toBeUndefined();
  });

  test("cliente logado com o mesmo WhatsApp tem o pedido vinculado ao clienteId e a contagem de pizzas", async () => {
    const res = await POST(pedidoRequest({ clienteToken: "token-cliente-logado", telefone: "11900000001" }));
    expect(res.status).toBe(200);

    const pedidosSalvos = redisStore.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidosSalvos[0].clienteId).toBe("cli_logado");
    expect(pedidosSalvos[0].telefone).toBe("11900000001");
    expect(pedidosSalvos[0].pizzasCount).toBe(2);
  });

  test("logado pedindo para outro WhatsApp: bilhete fica pelo numero do pedido, sem clienteId da conta errada", async () => {
    const res = await POST(pedidoRequest({ clienteToken: "token-cliente-logado", telefone: "86999998888" }));
    expect(res.status).toBe(200);

    const pedidosSalvos = redisStore.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidosSalvos[0].clienteId).toBeUndefined();
    expect(pedidosSalvos[0].telefone).toBe("86999998888");
  });

  test("cookie de cliente invalido/expirado nao impede o pedido de ser salvo (fallback anonimo)", async () => {
    const res = await POST(pedidoRequest({ clienteToken: "token-adulterado-ou-expirado" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);

    const pedidosSalvos = redisStore.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidosSalvos[0].clienteId).toBeUndefined();
  });

  test("bebida nao entra na contagem de pizzas para fidelidade", async () => {
    const res = await POST(pedidoRequest({
      clienteToken: "token-cliente-logado",
      itens: [itemPizza, { kind: "simple", name: "Refrigerante 2L", price: 15, qty: 1 }],
    }));
    expect(res.status).toBe(200);
    const pedidosSalvos = redisStore.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidosSalvos[0].pizzasCount).toBe(2);
  });
});
