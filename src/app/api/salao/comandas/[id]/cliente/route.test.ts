import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean; ex?: number }) => {
      if (opts?.nx && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    }),
    del: vi.fn(async (key: string) => { store.delete(key); return 1; }),
    incr: vi.fn(async () => 1),
    expire: vi.fn(async () => 1),
    eval: vi.fn(async (_script: string, [key, target]: string[], [token, payload]: string[]) => {
      if (store.get(key) !== token) return 0;
      if (target === "salao:comandas") store.set(target, JSON.parse(payload));
      else store.delete(key);
      return 1;
    }),
  };
  return { store, redisMock };
});

vi.mock("@/lib/redis", () => ({ redis: redisMock }));

import { PATCH } from "./route";
import { SALAO_COOKIE, criarTokenSalao } from "@/lib/salaoAuth";

function req(body: unknown, token?: string) {
  return {
    json: async () => body,
    cookies: { get: (n: string) => (token && n === SALAO_COOKIE ? { value: token } : undefined) },
  } as never;
}
function paramsFor(id: string) { return { params: Promise.resolve({ id }) }; }

beforeEach(() => { store.clear(); vi.clearAllMocks(); });

describe("PATCH /api/salao/comandas/[id]/cliente", () => {
  it("bloqueia sem sessão do Salão", async () => {
    const res = await PATCH(req({ cliente: "Ana" }), paramsFor("c1"));
    expect(res.status).toBe(401);
  });

  it("grava só o nome e preserva itens, rodadas, mesa e status", async () => {
    const token = await criarTokenSalao();
    const original = {
      id: "c1", numero: 1, mesa: "5", complemento: "Varanda",
      itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }],
      status: "aberta", abertaEm: "2026-08-21T10:00:00.000Z",
      rodadas: [{ id: "r1", numero: 1, status: "rascunho", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }], subtotal: 12, criadaEm: "2026-08-21T10:00:00.000Z", atualizadaEm: "2026-08-21T10:00:00.000Z" }],
    };
    store.set("salao:comandas", [original]);

    const res = await PATCH(req({ cliente: "  Ana  " }, token), paramsFor("c1"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.comanda.cliente).toBe("Ana");
    expect(data.comanda.itens).toEqual(original.itens);
    expect(data.comanda.rodadas).toEqual(original.rodadas);
    expect(data.comanda.mesa).toBe("5");
    expect(data.comanda.status).toBe("aberta");
  });

  it("o prazo vencido não sobrescreve os dados nem libera o lock do sucessor", async () => {
    const token = await criarTokenSalao();
    const original = [{ id: "c1", numero: 1, cliente: "Ana", mesa: "5", itens: [], status: "aberta" }];
    store.set("salao:comandas", original);
    const executar = redisMock.eval.getMockImplementation()!;
    redisMock.eval.mockImplementationOnce((script, keys, args) => {
      store.set("salao:comandas:mutex", "sucessor");
      return executar(script, keys, args);
    });
    const res = await PATCH(req({ cliente: "Outro" }, token), paramsFor("c1"));
    expect(res.status).toBe(503);
    expect(store.get("salao:comandas")).toEqual(original);
    expect(store.get("salao:comandas:mutex")).toBe("sucessor");
  });

  it("recusa nome vazio", async () => {
    const token = await criarTokenSalao();
    const res = await PATCH(req({ cliente: "   " }, token), paramsFor("c1"));
    expect(res.status).toBe(400);
  });

  it("recusa alterar comanda fechada", async () => {
    const token = await criarTokenSalao();
    store.set("salao:comandas", [{ id: "c1", numero: 1, itens: [], status: "fechada", abertaEm: "2026-08-21T10:00:00.000Z" }]);
    const res = await PATCH(req({ cliente: "Ana" }, token), paramsFor("c1"));
    expect(res.status).toBe(409);
  });
  it("não duplica a mesa ocupada e mantém os itens para continuar sem mesa", async () => {
    const token = await criarTokenSalao();
    const dados = [{ id: "c1", numero: 1, mesa: "05", itens: [], status: "aberta" }, { id: "c2", numero: 2, itens: [{ name: "Pizza", qty: 1 }], status: "aberta" }];
    store.set("salao:comandas", dados);
    const conflito = await PATCH(req({ cliente: "Ana", mesa: "5" }, token), paramsFor("c2"));
    expect(conflito.status).toBe(409);
    expect(await conflito.json()).toMatchObject({ code: "mesa_ocupada" });
    expect(dados[1]).not.toHaveProperty("cliente");
    const semMesa = await PATCH(req({ cliente: "Ana", mesa: "", observacao: "Servir junto" }, token), paramsFor("c2"));
    expect(semMesa.status).toBe(200);
    const { comanda } = await semMesa.json();
    expect(comanda).toMatchObject({ cliente: "Ana", observacao: "Servir junto", itens: dados[1].itens });
    expect(comanda).not.toHaveProperty("mesa");
  });

  it("não muda a mesa de um pedido que já seguiu para a cozinha", async () => {
    const token = await criarTokenSalao();
    store.set("salao:comandas", [{ id: "c1", numero: 1, cliente: "Ana", mesa: "5", itens: [], status: "enviada" }]);
    const res = await PATCH(req({ cliente: "Ana", mesa: "7" }, token), paramsFor("c1"));
    expect(res.status).toBe(409);
  });

});
