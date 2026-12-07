import { vi, describe, test, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const redisStore = new Map<string, unknown>();

function defaultGetImpl(key: string) {
  if (!redisStore.has(key)) return Promise.resolve(null);
  return Promise.resolve(JSON.parse(JSON.stringify(redisStore.get(key))));
}
function defaultSetImpl(key: string, value: unknown, opts?: { nx?: boolean }) {
  if (opts?.nx && redisStore.has(key)) return Promise.resolve(null);
  redisStore.set(key, value);
  return Promise.resolve("OK");
}
function defaultDelImpl(key: string) {
  const existed = redisStore.has(key);
  redisStore.delete(key);
  return Promise.resolve(existed ? 1 : 0);
}
// Compare-and-delete atômico do lock GLOBAL de "pedidos" (ver
// src/lib/pedidosConcorrencia.ts) — 1 chave + 1 arg (o token).
function defaultEvalImpl(_script: string, keys: string[], args: unknown[]) {
  if (keys.length === 5 && keys[2] === "pedidos" && keys[4].startsWith("pedido:auto-print-claim:")) {
    const [tokenGlobal, tokenEdicao, pedidoId, status, revisao, valorClaim, jsonPedidos] = args;
    if (redisStore.get(keys[0]) !== tokenGlobal || redisStore.get(keys[1]) !== tokenEdicao) return Promise.resolve(0);
    const pedidos = redisStore.get(keys[2]) as Array<{ id: string; status: string; revision: number }>;
    const atual = pedidos.find(p => p.id === pedidoId);
    if (!atual || atual.status !== status || String(atual.revision ?? 1) !== revisao) return Promise.resolve(0);
    const concede = valorClaim !== "" && !redisStore.has(keys[4]);
    redisStore.set(keys[2], JSON.parse(String(jsonPedidos)));
    redisStore.set(keys[3], Number(redisStore.get(keys[3]) ?? 0) + 1);
    if (concede) redisStore.set(keys[4], valorClaim);
    return Promise.resolve(concede ? 2 : 1);
  }
  const [chave] = keys;
  const [tokenEsperado] = args;
  if (redisStore.get(chave) === tokenEsperado) {
    redisStore.delete(chave);
    return Promise.resolve(1);
  }
  return Promise.resolve(0);
}

vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(defaultGetImpl),
    set: vi.fn(defaultSetImpl),
    del: vi.fn(defaultDelImpl),
    eval: vi.fn(defaultEvalImpl),
  },
}));

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    verifyToken: vi.fn(async (token: string) => (token === "token-admin" ? { username: "kellyne", name: "Kellyne", role: "admin" } : null)),
  };
});

vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));

import { PATCH } from "./route";
import { redis } from "@/lib/redis";

function seedPedido(overrides: Record<string, unknown> = {}) {
  const pedido = {
    id: "ped_print_1",
    numero: 5,
    cliente: "Cliente Teste",
    telefone: "86999998888",
    itens: ["1x Pizza G Calabresa"],
    total: 50,
    status: "novo",
    horario: "12:00",
    endereco: "Retirada na loja",
    revision: 1,
    ...overrides,
  };
  redisStore.set("pedidos", [pedido]);
  return pedido;
}

function patchRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/orders", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", cookie: "auth-token=token-admin" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  redisStore.clear();
  vi.clearAllMocks();
});

afterEach(() => vi.unstubAllEnvs());

describe("PATCH /api/orders — proteção contra impressão automática duplicada", () => {
  test("o aceite (novo -> em_preparo) concede podeImprimirAutomaticamente: true", async () => {
    seedPedido();
    const res = await PATCH(patchRequest({ id: "ped_print_1", status: "em_preparo", silent: true }));
    const data = await res.json();
    expect(data.podeImprimirAutomaticamente).toBe(true);
  });

  test("uma segunda tentativa de aceitar o MESMO pedido nunca recebe a permissão de novo", async () => {
    seedPedido();
    await PATCH(patchRequest({ id: "ped_print_1", status: "em_preparo", silent: true }));

    // Simula uma segunda aba/dispositivo: o pedido já está em_preparo, mas
    // mesmo que alguém force outro PATCH novo->em_preparo (ex.: um retry que
    // desfez e refez o status), o claim já foi consumido — nunca imprime de
    // novo pelo mesmo evento.
    redisStore.set("pedidos", [{ ...seedPedido(), status: "novo" }]);
    const res2 = await PATCH(patchRequest({ id: "ped_print_1", status: "em_preparo", silent: true }));
    const data2 = await res2.json();
    expect(data2.podeImprimirAutomaticamente).toBeUndefined();
  });

  test("duas requisições concorrentes de aceite do mesmo pedido: só uma recebe a permissão", async () => {
    seedPedido();
    const [r1, r2] = await Promise.all([
      PATCH(patchRequest({ id: "ped_print_1", status: "em_preparo", silent: true })),
      PATCH(patchRequest({ id: "ped_print_1", status: "em_preparo", silent: true })),
    ]);
    const [d1, d2] = await Promise.all([r1.json(), r2.json()]);
    const concedidos = [d1.podeImprimirAutomaticamente, d2.podeImprimirAutomaticamente].filter(Boolean);
    expect(concedidos).toHaveLength(1);
  });

  test("transições que não são novo -> em_preparo nunca concedem a permissão", async () => {
    seedPedido({ status: "em_preparo" });
    const res = await PATCH(patchRequest({ id: "ped_print_1", status: "saiu_entrega", silent: true }));
    const data = await res.json();
    expect(data.podeImprimirAutomaticamente).toBeUndefined();
  });

  test("cancelar um pedido novo nunca concede a permissão de imprimir", async () => {
    seedPedido();
    const res = await PATCH(patchRequest({ id: "ped_print_1", status: "cancelado", silent: true }));
    const data = await res.json();
    expect(data.podeImprimirAutomaticamente).toBeUndefined();
  });

  test("a permissão fica registrada persistentemente (chave dedicada no Redis, não em memória)", async () => {
    seedPedido();
    await PATCH(patchRequest({ id: "ped_print_1", status: "em_preparo", silent: true }));
    expect(redisStore.has("pedido:auto-print-claim:ped_print_1")).toBe(true);
  });

  test("não altera pedido, preço nem pagamento — só concede/nega a permissão de imprimir", async () => {
    seedPedido({ pagamento: "Pix", total: 50 });
    await PATCH(patchRequest({ id: "ped_print_1", status: "em_preparo", silent: true }));
    const pedidos = redisStore.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].pagamento).toBe("Pix");
    expect(pedidos[0].total).toBe(50);
  });
});


describe("PATCH /api/orders — gravação cercada da cozinha do Salão", () => {
  const seedSalao = () => seedPedido({ telefone: "", tipoEntrega: "dine_in", endereco: "Consumo no local", pagamento: "Comanda em aberto" });
  const printKey = "pedido:auto-print-claim:ped_print_1";
  const revisar = (id = "ped_print_1") => patchRequest({ id, status: "em_preparo", silent: true });
  const persistidos = () => redisStore.get("pedidos") as Array<{ status: string; revision: number; itens: string[] }>;

  test("edição oficial ligada bloqueia polling antigo, mas conserva aceite manual e impressão", async () => {
    vi.stubEnv("CHEFEBOT_SALAO_EDICAO_OFICIAL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    seedSalao();

    const auto = await PATCH(revisar());
    expect(auto.status).toBe(409);
    expect(await auto.json()).toMatchObject({ code: "salao_aguarda_aceite" });
    expect(persistidos()[0].status).toBe("novo");
    expect(redisStore.has("pedidos:revision")).toBe(false);
    expect(redisStore.has(printKey)).toBe(false);

    const manual = patchRequest({ id: "ped_print_1", status: "em_preparo", modo: "avancar",
      estadoVisto: { status: "novo", atualizadoEm: null }, silent: true });
    const aceite = await PATCH(manual);
    expect(aceite.status).toBe(200);
    expect(await aceite.json()).toMatchObject({ podeImprimirAutomaticamente: true });
    expect(persistidos()[0].status).toBe("em_preparo");
    expect(redisStore.has(printKey)).toBe(true);
  });

  test("flag desligada conserva o início automático já existente", async () => {
    vi.stubEnv("CHEFEBOT_SALAO_EDICAO_OFICIAL", "0");
    vi.stubEnv("VERCEL_ENV", "production");
    seedSalao();
    const auto = await PATCH(revisar());
    expect(auto.status).toBe(200);
    expect(await auto.json()).toMatchObject({ podeImprimirAutomaticamente: true });
    expect(persistidos()[0].status).toBe("em_preparo");
  });

  test("dois terminais aceitando: um status confirmado e um único direito de imprimir", async () => {
    seedSalao();
    const respostas = await Promise.all([PATCH(revisar()), PATCH(revisar())]);
    expect(respostas.every(resp => resp.status === 200)).toBe(true);
    const dados = await Promise.all(respostas.map(resp => resp.json()));
    expect(dados.filter(d => d.podeImprimirAutomaticamente === true)).toHaveLength(1);
    expect(persistidos()[0].status).toBe("em_preparo");
    expect(redisStore.get("pedidos:revision")).toBe(1);
    expect(redisStore.has(printKey)).toBe(true);
  });

  test.each(["pedidos:mutex:global", "pedido:edit:mutex:ped_print_1"])(
    "recusa quando o lock %s venceu antes do commit", async chave => {
      seedSalao();
      vi.mocked(redis.eval).mockImplementationOnce((script: string, keys: string[], args: unknown[]) => {
        redisStore.set(chave, "novo-dono");
        return defaultEvalImpl(script, keys, args);
      });
      const resp = await PATCH(revisar());
      expect(resp.status).toBe(409);
      expect(persistidos()[0].status).toBe("novo");
      expect(redisStore.has("pedidos:revision")).toBe(false);
      expect(redisStore.has(printKey)).toBe(false);
      expect(redisStore.get(chave)).toBe("novo-dono");
    },
  );

  test("lease do editor ainda ativo bloqueia a cozinha sem reivindicar impressão", async () => {
    seedSalao();
    redisStore.set("pedidos", [{ ...persistidos()[0], editStatus: "editing", editExpiresAt: new Date(Date.now() + 20000).toISOString() }]);
    const resp = await PATCH(revisar());
    expect(resp.status).toBe(409);
    expect(redisStore.has(printKey)).toBe(false);
    expect(persistidos()[0].status).toBe("novo");
  });

  test("resposta do Redis perdida não repete impressão nem status ao tentar de novo", async () => {
    seedSalao();
    vi.mocked(redis.eval).mockImplementationOnce(async (script: string, keys: string[], args: unknown[]) => {
      await defaultEvalImpl(script, keys, args);
      throw new Error("resposta do Redis perdida");
    });
    const incerta = await PATCH(revisar());
    expect(incerta.status).toBe(503);
    expect(redisStore.has(printKey)).toBe(true);
    expect(persistidos()[0].status).toBe("em_preparo");
    const segunda = await PATCH(revisar());
    expect(segunda.status).toBe(200);
    expect(await segunda.json()).not.toHaveProperty("podeImprimirAutomaticamente");
    expect(redisStore.get("pedidos:revision")).toBe(1);
  });
});
