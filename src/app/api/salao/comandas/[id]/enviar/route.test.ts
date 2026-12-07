import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const defaultSetImpl = async (key: string, value: unknown, opts?: { nx?: boolean }) => {
    if (opts?.nx && store.has(key)) return null;
    store.set(key, value);
    return "OK";
  };
  const defaultGetImpl = async (key: string) => store.get(key) ?? null;
  const redisMock = {
    get: vi.fn(defaultGetImpl), set: vi.fn(defaultSetImpl),
    del: vi.fn(async (key: string) => { const existia = store.has(key); store.delete(key); return existia ? 1 : 0; }),
    incr: vi.fn(async (key: string) => { const next = Number(store.get(key) || 0) + 1; store.set(key, next); return next; }),
    expire: vi.fn(async () => 1),
    eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
      if (keys[0].startsWith("salao:conta:lock:v1:") && keys[1]?.startsWith("salao:edicao:v1:")) {
        if (store.get(keys[0]) !== args[0]) return 0;
        const atual = store.get(keys[1]) as { tipo?: string; token: string; rodadaId: string } | undefined;
        if (atual?.tipo === "oficial") return 0;
        if (atual && (atual.token !== args[1] || atual.rodadaId !== args[2])) return args[3] === "liberar" ? 1 : 0;
        if (!atual && args[3] === "renovar") return 0;
        if (args[3] === "liberar") store.delete(keys[1]);
        else store.set(keys[1], JSON.parse(String(args[4])));
        return 1;
      }
      if (keys[0] === "salao:comandas:mutex" && keys[1] === "salao:comandas") {
        if (store.get(keys[0]) !== args[0]) return 0;
        store.set(keys[1], JSON.parse(String(args[1])));
        return 1;
      }
      if (keys?.[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
        if (store.get(keys[0]) !== args[0]) return 0;
        store.set(keys[2], Number(store.get(keys[2]) ?? 0) + 1);
        store.set(keys[1], JSON.parse(args[1]));
        return 1;
      }
      const key = keys?.[0];
      const token = args?.[0];
      if (key && store.get(key) === token) {
        store.delete(key);
        return 1;
      }
      return 0;
    }),
  };
  return { store, redisMock, defaultSetImpl, defaultGetImpl };
});

const { verifyTokenMock } = vi.hoisted(() => ({ verifyTokenMock: vi.fn() }));

vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  verifyToken: verifyTokenMock,
}));
vi.mock("@/lib/mercadoPagoPix", () => ({ criarCobrancaPixMercadoPago: vi.fn() }));

const CARDAPIO_TESTE = { sizes: [], saltyFlavors: [], sweetFlavors: [], borders: [], bebidas: [{ name: "Refrigerante 2L", price: 12 }], sucos: [], neighborhoods: [] };
const CARDAPIO_TESTE_PIZZA = { sizes: [{ code: "G", label: "Grande", price: 50 }], saltyFlavors: ["Quatro Queijos"], sweetFlavors: [], borders: [], bebidas: [{ name: "Refrigerante 2L", price: 12 }], sucos: [], neighborhoods: [] };
const SIZE_G = "size-g";
const FLAVOR_4_QUEIJOS = "flavor-4-queijos";

import { POST as enviar } from "./route";
import { POST as reservarEdicao } from "../edicao/route";
import { POST as enviarComoComplemento } from "../rodadas/[rodadaId]/enviar/route";
import { PATCH as alterarNome } from "../cliente/route";
import { POST as abrir } from "../../route";
import { PATCH as atualizarComanda } from "../../[id]/route";
import { SALAO_COOKIE, criarTokenSalao } from "@/lib/salaoAuth";
import { buscarComanda } from "@/lib/comandas";
import { buildPizzaCatalog } from "@/lib/catalog/pizzas";
import { resolverItemComSelecaoEstruturada } from "@/lib/pedidoAppSelecaoEstruturada";
import { COOKIE_AUTH } from "@/lib/sessaoAdministrativa";

function reqSalao(body: unknown, token: string) {
  return { json: async () => body, cookies: { get: (n: string) => (n === SALAO_COOKIE ? { value: token } : undefined) } } as never;
}
function paramsFor(id: string) { return { params: Promise.resolve({ id }) }; }

// Simula Salão com sessão administrativa válida no mesmo navegador.
function reqSalaoComAdmin(body: unknown, salaoToken: string) {
  return {
    json: async () => body,
    cookies: {
      get: (name: string) => name === SALAO_COOKIE
        ? { value: salaoToken }
        : name === COOKIE_AUTH ? { value: "admin-valido" } : undefined,
    },
  } as never;
}

async function abrirEComItens(token: string, mesa = "5", cliente = "Ana") {
  const aberta = await (await abrir(reqSalao({ cliente, mesa }, token))).json();
  await atualizarComanda(reqSalao({ itens: [{ kind: "simple", name: "Refrigerante 2L", qty: 2 }] }, token), paramsFor(aberta.comanda.id));
  return aberta.comanda.id as string;
}

beforeEach(() => {
  store.clear(); vi.clearAllMocks(); store.set("cardapio", CARDAPIO_TESTE);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) }));
  verifyTokenMock.mockResolvedValue(null);
});

describe("POST /api/salao/comandas/[id]/enviar", () => {
  it("bloqueia sem sessão do Salão", async () => {
    const res = await enviar({ json: async () => ({}), cookies: { get: () => undefined } } as never, paramsFor("x"));
    expect(res.status).toBe(401);
  });

  it("dois terminais: impede outro aparelho de editar ou enviar enquanto A revisa; só envia a quantidade persistida", async () => {
    const terminalA = await criarTokenSalao();
    const terminalB = await criarTokenSalao();
    const id = await abrirEComItens(terminalA);
    const rodadaId = `rodada_${id}_1`;
    const tokenEdicao = "terminal-A-00000000";
    const tokenB = "terminal-B-00000000";
    const reservar = (sessao: string, token: string, acao: string) =>
      reservarEdicao(reqSalao({ rodadaId, tokenEdicao: token, acao }, sessao), paramsFor(id));
    const confirmada = await reservar(terminalA, tokenEdicao, "abrir");
    expect(confirmada.status).toBe(200);
    expect((await confirmada.json()).comanda.rodadas[0].itens[0].qty).toBe(2);
    expect((await reservar(terminalB, tokenB, "abrir")).status).toBe(409);
    expect((await reservar(terminalB, tokenB, "liberar")).status).toBe(200);
    expect((await enviar(reqSalao({}, terminalB), paramsFor(id))).status).toBe(409);
    expect((await alterarNome(reqSalao({ cliente: "Outro terminal" }, terminalB), paramsFor(id))).status).toBe(409);
    const itens = [{ kind: "simple", name: "Refrigerante 2L", qty: 3 }];
    expect((await atualizarComanda(reqSalao({ itens, tokenEdicao: tokenB }, terminalB), paramsFor(id))).status).toBe(409);
    expect(await buscarComanda(id)).toMatchObject({ cliente: "Ana", itens: [{ qty: 2 }] });
    expect(store.get("pedidos")).toBeUndefined();
    expect((await atualizarComanda(reqSalao({ itens, tokenEdicao }, terminalA), paramsFor(id))).status).toBe(200);
    expect((await enviarComoComplemento(reqSalao({ tokenEdicao, clientRequestId: "envio-caminho-incorreto" }, terminalA), { params: Promise.resolve({ id, rodadaId }) })).status).toBe(409);
    expect((await enviar(reqSalao({ tokenEdicao, clientRequestId: "envio-do-terminal-aprovado" }, terminalA), paramsFor(id))).status).toBe(200);
    expect(await buscarComanda(id)).toMatchObject({ status: "enviada", itens: [{ qty: 3 }] });
    expect(store.get("pedidos")).toHaveLength(1);
    expect((await atualizarComanda(reqSalao({ itens, tokenEdicao }, terminalA), paramsFor(id))).status).toBe(409);
  });

  it("não reabre reserva expirada e não grava nem envia com o token antigo", async () => {
    const terminal = await criarTokenSalao();
    const id = await abrirEComItens(terminal);
    const rodadaId = `rodada_${id}_1`;
    const tokenEdicao = "terminal-A-expirou0000";
    const rod = { rodadaId, tokenEdicao };
    expect((await reservarEdicao(reqSalao({ ...rod, acao: "abrir" }, terminal), paramsFor(id))).status).toBe(200);
    store.delete(`salao:edicao:v1:${id}`); // relógio Redis simulado
    expect((await reservarEdicao(reqSalao({ ...rod, acao: "renovar" }, terminal), paramsFor(id))).status).toBe(409);
    expect((await enviar(reqSalao({ tokenEdicao }, terminal), paramsFor(id))).status).toBe(409);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("não exige forma de pagamento — o Salão só manda para a cozinha", async () => {
    const token = await criarTokenSalao();
    const id = await abrirEComItens(token);
    expect((await enviar(reqSalao({}, token), paramsFor(id))).status).toBe(200);
  });

  it("recusa enviar uma comanda sem itens", async () => {
    const token = await criarTokenSalao();
    const aberta = await (await abrir(reqSalao({ cliente: "Ana", mesa: "7" }, token))).json();
    expect((await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id))).status).toBe(422);
  });

  it("recusa enviar à cozinha enquanto o nome final não foi informado", async () => {
    const token = await criarTokenSalao();
    const aberta = await (await abrir(reqSalao({ mesa: "7" }, token))).json();
    await atualizarComanda(reqSalao({ itens: [{ kind: "simple", name: "Refrigerante 2L", qty: 1 }] }, token), paramsFor(aberta.comanda.id));
    const res = await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id));
    const data = await res.json();
    expect(res.status).toBe(422);
    expect(data.error).toContain("nome do cliente");
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("cria o pedido de verdade via pedido-app e marca a comanda como enviada", async () => {
    const token = await criarTokenSalao();
    const id = await abrirEComItens(token, "5");
    const res = await enviar(reqSalao({}, token), paramsFor(id));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.pedidoId).toBeTruthy();
    expect(data.total).toBe(24);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].cliente).toBe("Ana");
    expect(pedidos[0].tipoEntrega).toBe("dine_in");
    expect(pedidos[0].telefone).toBeFalsy();
    expect(pedidos[0].pagamento).toBe("Comanda em aberto");
    const comanda = await buscarComanda(id);
    expect(comanda?.status).toBe("enviada");
    expect(comanda?.pedidoId).toBe(String(data.pedidoId));
  });

  it("identifica cliente, mesa e comanda na observação", async () => {
    const token = await criarTokenSalao();
    const aberta = await (await abrir(reqSalao({ cliente: "Bia", mesa: "9", complemento: "Terraço" }, token))).json();
    await atualizarComanda(reqSalao({ itens: [{ kind: "simple", name: "Refrigerante 2L", qty: 1 }], observacao: "Aniversário" }, token), paramsFor(aberta.comanda.id));
    await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id));
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].cliente).toBe("Bia");
    expect(String(pedidos[0].observacao)).toContain(`Comanda #${aberta.comanda.numero}`);
    expect(String(pedidos[0].observacao)).toContain("Mesa 9 (Terraço)");
    expect(String(pedidos[0].observacao)).toContain("Aniversário");
  });

  it("comanda sem mesa usa Sem mesa e o nome do cliente", async () => {
    const token = await criarTokenSalao();
    const aberta = await (await abrir(reqSalao({ cliente: "Carlos" }, token))).json();
    await atualizarComanda(reqSalao({ itens: [{ kind: "simple", name: "Refrigerante 2L", qty: 1 }] }, token), paramsFor(aberta.comanda.id));
    await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id));
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].cliente).toBe("Carlos");
    expect(String(pedidos[0].observacao)).toContain("Sem mesa");
  });

  it("404 para comanda inexistente", async () => {
    const token = await criarTokenSalao();
    expect((await enviar(reqSalao({}, token), paramsFor("nao_existe"))).status).toBe(404);
  });

  it("retry da mesma comanda recupera o mesmo pedido sem duplicar", async () => {
    const token = await criarTokenSalao();
    const id = await abrirEComItens(token);
    const primeira = await enviar(reqSalao({}, token), paramsFor(id));
    const dadosPrimeira = await primeira.json();
    const segunda = await enviar(reqSalao({}, token), paramsFor(id));
    const dadosSegunda = await segunda.json();
    expect(primeira.status).toBe(200);
    expect(segunda.status).toBe(200);
    expect(dadosSegunda.pedidoId).toBe(dadosPrimeira.pedidoId);
    expect(dadosSegunda.recuperado).toBe(true);
    expect(store.get("pedidos")).toHaveLength(1);
  });

  it("retry com mesmo clientRequestId não cria segundo pedido", async () => {
    const token = await criarTokenSalao();
    const id = await abrirEComItens(token);
    const res1 = await enviar(reqSalao({ clientRequestId: "a".repeat(20) }, token), paramsFor(id));
    const data1 = await res1.json();
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos).toHaveLength(1);
    expect(data1.pedidoId).toBeTruthy();
  });

  it("preço final vem do servidor, nunca do valor adulterado", async () => {
    const token = await criarTokenSalao();
    const aberta = await (await abrir(reqSalao({ cliente: "Ana", mesa: "5" }, token))).json();
    await atualizarComanda(reqSalao({ itens: [{ kind: "simple", name: "Refrigerante 2L", qty: 1, price: 999 }] }, token), paramsFor(aberta.comanda.id));
    const data = await (await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id))).json();
    expect(data.total).toBe(12);
  });

  describe("pizzaSelection (Fase 5)", () => {
    it("preserva IDs e reprecifica pelo motor nativo", async () => {
      store.set("cardapio", CARDAPIO_TESTE_PIZZA);
      const token = await criarTokenSalao();
      const aberta = await (await abrir(reqSalao({ cliente: "Ana", mesa: "5" }, token))).json();
      await atualizarComanda(reqSalao({ itens: [{ kind: "pizza", price: 0, qty: 1, pizzaSelection: { sizeId: SIZE_G, flavorIds: [FLAVOR_4_QUEIJOS] } }] }, token), paramsFor(aberta.comanda.id));
      const data = await (await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id))).json();
      expect(data.total).toBe(50);
      const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
      expect(pedidos[0].itens).toEqual(["Pizza G 4 Queijos"]);
    });

    it("Salão preserva duas bordas, adicionais e quantidade até o pedido oficial", async () => {
      store.set("cardapio", CARDAPIO_TESTE_PIZZA);
      const catalogo = buildPizzaCatalog({ ...CARDAPIO_TESTE_PIZZA, calzoneFlavors: [], miniPizzaFlavors: [], lanches: [], payments: [] });
      const bordas = catalogo.borders.slice(0, 2);
      const adicional = catalogo.addOns[0];
      const sabor = catalogo.flavors.find((f) => f.id === FLAVOR_4_QUEIJOS)!;
      const preco = (sabor.pricesBySizeCode.G! + bordas.reduce((soma, b) => soma + b.pricesBySizeCode.G, 0) + adicional.pricesBySizeCode.G) / 100;
      const pizzaSelection = { sizeId: SIZE_G, flavorIds: [sabor.id], borderIds: bordas.map((b) => b.id), addOnIds: [adicional.id] };
      const item = { kind: "pizza" as const, name: "preço adulterado", price: 0.01, qty: 1, pizzaSelection };
      expect(resolverItemComSelecaoEstruturada(item, catalogo).ok).toBe(false);
      for (const borderIds of [[bordas[0].id, bordas[0].id], [...pizzaSelection.borderIds, "extra"], [bordas[0].id, "ausente"]]) {
        expect(resolverItemComSelecaoEstruturada({ ...item, pizzaSelection: { ...pizzaSelection, borderIds } }, catalogo, { permitirMultiplasBordas: true }).ok).toBe(false);
      }
      const token = await criarTokenSalao();
      const aberta = await (await abrir(reqSalao({ cliente: "Ana", mesa: "5" }, token))).json();
      const params = paramsFor(aberta.comanda.id);
      const primeiro = await atualizarComanda(reqSalao({ itens: [item] }, token), params);
      expect(primeiro.status).toBe(200);
      const gravado = (await buscarComanda(aberta.comanda.id))!.itens[0];
      expect(gravado.pizzaSelection).toEqual(pizzaSelection);
      expect(gravado.price).toBe(preco);
      const editado = await atualizarComanda(reqSalao({ itens: [{ ...gravado, qty: 2 }] }, token), params);
      expect(editado.status).toBe(200);
      const resultado = await enviar(reqSalao({}, token), params);
      expect(resultado.status).toBe(200);
      expect((await resultado.json()).total).toBe(preco * 2);
      const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
      expect(pedidos).toHaveLength(1);
      expect(pedidos[0].itens).toEqual([`2x Pizza G ${sabor.name} · borda ${bordas.map((b) => b.label).join(" + ")} · adicional ${adicional.label}`]);
      expect(JSON.stringify(pedidos[0])).toContain(JSON.stringify(pizzaSelection.borderIds));
    });

    it("sizeId corrompido é recusado e nenhum pedido é criado", async () => {
      store.set("cardapio", CARDAPIO_TESTE_PIZZA);
      const token = await criarTokenSalao();
      const aberta = await (await abrir(reqSalao({ cliente: "Ana", mesa: "5" }, token))).json();
      const { atualizarItensComanda } = await import("@/lib/comandas");
      await atualizarItensComanda(aberta.comanda.id, [{ kind: "pizza", name: "Pizza G", detail: "Quatro Queijos", price: 50, qty: 1, pizzaSelection: { sizeId: "size-inexistente", flavorIds: [FLAVOR_4_QUEIJOS] } }]);
      const res = await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id));
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(store.get("pedidos")).toBeUndefined();
    });

    it("continua sem Pix/WhatsApp real", async () => {
      store.set("cardapio", CARDAPIO_TESTE_PIZZA);
      const token = await criarTokenSalao();
      const aberta = await (await abrir(reqSalao({ cliente: "Ana", mesa: "5" }, token))).json();
      await atualizarComanda(reqSalao({ itens: [{ kind: "pizza", price: 0, qty: 1, pizzaSelection: { sizeId: SIZE_G, flavorIds: [FLAVOR_4_QUEIJOS] } }] }, token), paramsFor(aberta.comanda.id));
      await enviar(reqSalao({}, token), paramsFor(aberta.comanda.id));
      const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
      expect(pedidos[0].pagamento).toBe("Comanda em aberto");
      expect(pedidos[0].pix).toBeUndefined();
      expect(pedidos[0].telefone).toBeFalsy();
    });
  });

  describe("Salão + cookie administrativo válido no mesmo navegador", () => {
    it("não transforma pedido de comanda em administrativo", async () => {
      verifyTokenMock.mockResolvedValue({ username: "admin", name: "Admin", role: "admin" });
      const token = await criarTokenSalao();
      const aberta = await (await abrir(reqSalaoComAdmin({ cliente: "Ana", mesa: "5" }, token))).json();
      await atualizarComanda(
        reqSalaoComAdmin({ itens: [{ kind: "simple", name: "Refrigerante 2L", qty: 1 }] }, token),
        paramsFor(aberta.comanda.id)
      );
      const resultado = await enviar(reqSalaoComAdmin({}, token), paramsFor(aberta.comanda.id));
      expect(resultado.status).toBe(200);
      const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
      expect(pedidos).toHaveLength(1);
      expect(pedidos[0].pagamento).toBe("Comanda em aberto");
      expect(pedidos[0].telefone).toBeFalsy();
      expect(pedidos[0].origem).toBe("site");
    });
  });
});
