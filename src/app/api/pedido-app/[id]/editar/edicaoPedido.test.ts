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
    del: vi.fn(async (key: string) => {
      const existed = store.has(key);
      store.delete(key);
      return existed ? 1 : 0;
    }),
    // Compare-and-delete atômico do lock GLOBAL de "pedidos" (ver
    // src/lib/pedidosConcorrencia.ts) — 1 chave + 1 arg (o token).
    eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
      if (keys?.[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
        if (store.get(keys[0]) !== args[0]) return 0;
        store.set(keys[2], Number(store.get(keys[2]) ?? 0) + 1);
        store.set(keys[1], JSON.parse(String(args[1])));
        return 1;
      }
      const [chave] = keys;
      const [tokenEsperado] = args;
      if (store.get(chave) === tokenEsperado) {
        store.delete(chave);
        return 1;
      }
      return 0;
    }),
  };
  return { store, redisMock };
});

vi.mock("@/lib/redis", () => ({ redis: redisMock }));

import { POST as iniciar } from "./iniciar/route";
import { GET as status } from "./status/route";
import { POST as salvar } from "./salvar/route";
import { POST as descartar } from "./descartar/route";
import { buildPizzaCatalog } from "@/lib/catalog/pizzas";
import { buildSimpleCatalog } from "@/lib/catalog/simpleProducts";
import { MENU } from "@/lib/menu";

function req(body: unknown) {
  return { json: async () => body } as never;
}
function getReq(query: string) {
  return { nextUrl: new URL(`https://chefebot.test/api/pedido-app/x/editar/status${query}`) } as never;
}
function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

const PEDIDO_ID = "ped_1";
const TOKEN = "token-publico-abc";

function seedPedido(overrides: Record<string, unknown> = {}) {
  const pedido = {
    id: PEDIDO_ID,
    numero: 10,
    cliente: "Fulano de Tal",
    telefone: "86999998888",
    itens: ["1x Refrigerante 2L"],
    itensDetalhados: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 }],
    total: 15,
    status: "novo",
    horario: "12:00",
    endereco: "Retirada na loja",
    tipoEntrega: "retirada",
    pagamento: "Dinheiro",
    troco: "Sem troco",
    statusToken: TOKEN,
    revision: 1,
    ...overrides,
  };
  store.set("pedidos", [pedido]);
  return pedido;
}

async function json(res: Response) {
  return res.json() as Promise<Record<string, unknown>>;
}

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
});

describe("POST iniciar", () => {
  it("inicia a edicao normalmente e cria um lock com editSessionId", async () => {
    seedPedido();
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const data = await json(res);
    expect(data.ok).toBe(true);
    expect(typeof data.editSessionId).toBe("string");
    expect(data.revision).toBe(1);

    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].editStatus).toBe("editing");
    expect(pedidos[0].editSessionId).toBe(data.editSessionId);
  });

  it("rejeita token publico invalido (nunca autentica so pelo id)", async () => {
    seedPedido();
    const res = await iniciar(req({ statusToken: "token-errado" }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(404);
  });

  it("rejeita pedido de outro cliente (token nao bate)", async () => {
    seedPedido({ id: "ped_outro", statusToken: "outro-token" });
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor("ped_outro"));
    expect(res.status).toBe(404);
  });

  it("bloqueia quando o pedido ja foi aceito", async () => {
    seedPedido({ status: "em_preparo" });
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
    const data = await json(res);
    expect(String(data.error)).toMatch(/aceito/i);
  });

  it("bloqueia quando o Pix ja foi confirmado", async () => {
    seedPedido({ pagamento: "Pix", pix: { status: "confirmado" } });
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
    const data = await json(res);
    expect(String(data.error)).toMatch(/pagamento/i);
  });

  it("duas tentativas de edicao simultaneas: a segunda e rejeitada enquanto a primeira estiver ativa", async () => {
    seedPedido();
    const res1 = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    expect(res1.status).toBe(200);

    const res2 = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    expect(res2.status).toBe(409);
  });

  it("aceite concluido antes do inicio da edicao bloqueia a edicao (concorrencia)", async () => {
    const pedido = seedPedido();
    // Simula a Kellyne aceitando entre a leitura do cliente e a tentativa de iniciar.
    store.set("pedidos", [{ ...pedido, status: "em_preparo" }]);
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
  });
});

describe("GET status", () => {
  it("retorna o estado atual, incluindo editStatus e revision", async () => {
    seedPedido();
    const res = await status(getReq(`?id=${PEDIDO_ID}&token=${TOKEN}`), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const data = await json(res);
    expect(data.editStatus).toBe("none");
    expect(data.revision).toBe(1);
  });

  it("token invalido nao encontra o pedido", async () => {
    seedPedido();
    const res = await status(getReq(`?id=${PEDIDO_ID}&token=errado`), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(404);
  });

  it("limpa preguicosamente um lock expirado e libera o aceite", async () => {
    seedPedido({
      editStatus: "editing",
      editSessionId: "sessao-velha",
      editExpiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const res = await status(getReq(`?id=${PEDIDO_ID}&token=${TOKEN}`), paramsFor(PEDIDO_ID));
    const data = await json(res);
    expect(data.editStatus).toBe("none");
    expect(data.lockAtivo).toBe(false);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].editStatus).toBe("none");
  });
});

describe("POST descartar", () => {
  it("descarta a edicao ativa e preserva o pedido original", async () => {
    seedPedido();
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const { editSessionId } = await json(iniciarRes);

    const res = await descartar(req({ statusToken: TOKEN, editSessionId }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);

    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].editStatus).toBe("none");
    expect(pedidos[0].total).toBe(15); // original preservado
    expect(pedidos[0].id).toBe(PEDIDO_ID);
  });

  it("descarte duplicado (clique duplo) e idempotente", async () => {
    seedPedido();
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const { editSessionId } = await json(iniciarRes);

    const res1 = await descartar(req({ statusToken: TOKEN, editSessionId }), paramsFor(PEDIDO_ID));
    const res2 = await descartar(req({ statusToken: TOKEN, editSessionId }), paramsFor(PEDIDO_ID));
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
  });

  it("libera o aceite apos o descarte (nao ha mais lock ativo)", async () => {
    seedPedido();
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const { editSessionId } = await json(iniciarRes);
    await descartar(req({ statusToken: TOKEN, editSessionId }), paramsFor(PEDIDO_ID));

    // Uma nova edicao pode comecar normalmente — prova de que o lock foi liberado.
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
  });
});

describe("POST salvar", () => {
  const payloadBase = {
    itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 2 }],
    tipoEntrega: "retirada",
    pagamento: "Dinheiro",
    troco: "Sem troco",
  };

  async function iniciarEdicao() {
    seedPedido();
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    return data.editSessionId as string;
  }

  it("salva as alteracoes, recalcula o total no servidor e incrementa a revisao", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({ statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const data = await json(res);
    expect(data.total).toBe(30); // 2x R$15 recalculado no servidor
    expect(data.revision).toBe(2);

    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].id).toBe(PEDIDO_ID); // mesmo pedido, nao duplicado
    expect(pedidos.length).toBe(1);
    expect(pedidos[0].revision).toBe(2);
    expect(pedidos[0].editStatus).toBe("edited");
    expect(pedidos[0].editSessionId).toBeUndefined();
  });

  it("preserva o ID e o numero sequencial do pedido", async () => {
    const editSessionId = await iniciarEdicao();
    await salvar(req({ statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase }), paramsFor(PEDIDO_ID));
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].id).toBe(PEDIDO_ID);
    expect(pedidos[0].numero).toBe(10);
  });

  it("rejeita payload com item invalido (nao existe no cardapio) sem alterar o pedido", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Produto Inexistente XPTO", detail: "", price: 999, qty: 1 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15);
  });

  it("ignora preco adulterado enviado pelo cliente — recalcula sempre no servidor", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 0.01, qty: 1 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    expect(data.total).toBe(15); // preco oficial do cardapio, nao o 0.01 enviado
  });

  it("rejeita revisao desatualizada (conflito de concorrencia)", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({ statusToken: TOKEN, editSessionId, revision: 99, ...payloadBase }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
  });

  it("rejeita sessao de edicao invalida", async () => {
    seedPedido();
    const res = await salvar(req({ statusToken: TOKEN, editSessionId: "sessao-forjada", revision: 1, ...payloadBase }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
  });

  it("rejeita salvar quando a sessao expirou (410)", async () => {
    seedPedido({
      editStatus: "editing",
      editSessionId: "sessao-expirada",
      editExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    const res = await salvar(req({ statusToken: TOKEN, editSessionId: "sessao-expirada", revision: 1, ...payloadBase }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(410);
  });

  it("rejeita salvar apos o pedido ter sido aceito", async () => {
    const editSessionId = await iniciarEdicao();
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    store.set("pedidos", [{ ...pedidos[0], status: "em_preparo" }]);
    const res = await salvar(req({ statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
  });

  it("nao permite alterar campos protegidos (id, numero, status) via payload", async () => {
    const editSessionId = await iniciarEdicao();
    await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase,
      id: "outro-id-forjado", numero: 999, status: "entregue",
    } as never), paramsFor(PEDIDO_ID));
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].id).toBe(PEDIDO_ID);
    expect(pedidos[0].numero).toBe(10);
    expect(pedidos[0].status).toBe("novo");
  });

  it("clique duplo no salvar (mesma sessao) e idempotente e nao duplica o pedido", async () => {
    const editSessionId = await iniciarEdicao();
    const body = { statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase };
    const res1 = await salvar(req(body), paramsFor(PEDIDO_ID));
    const data1 = await json(res1);
    const res2 = await salvar(req(body), paramsFor(PEDIDO_ID));
    const data2 = await json(res2);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(data2.idempotent).toBe(true);
    expect(data1.total).toBe(data2.total);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos.length).toBe(1);
  });

  it("libera o aceite apos salvar (lock removido, editStatus = edited)", async () => {
    const editSessionId = await iniciarEdicao();
    await salvar(req({ statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase }), paramsFor(PEDIDO_ID));
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].editStatus).toBe("edited");
    expect(pedidos[0].editExpiresAt).toBeUndefined();
  });

  it("registra o resumo das alteracoes (changesSummary)", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({ statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase, pagamento: "Pix" }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    expect(Array.isArray(data.changesSummary)).toBe(true);
    expect((data.changesSummary as string[]).some((l) => l.includes("Pagamento"))).toBe(true);
  });

  it("bloqueia salvar quando o Pix ja foi confirmado", async () => {
    seedPedido({ pagamento: "Pix", pix: { status: "pendente" } });
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const { editSessionId } = await json(iniciarRes);
    // Confirma o Pix depois de iniciar a edicao (ex: webhook chegou nesse meio-tempo).
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    store.set("pedidos", [{ ...pedidos[0], pix: { status: "confirmado" } }]);

    const res = await salvar(req({ statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
  });

  it("Pix nao pago substituido: nova cobranca some com txid igual mas providerPaymentId marcado como substituido", async () => {
    seedPedido({
      pagamento: "Pix",
      pix: { status: "pendente", txid: "chefebot_ped_1", valorEsperado: 15, providerPaymentId: "mp-antigo" },
    });
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const { editSessionId } = await json(iniciarRes);

    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 3 }],
      tipoEntrega: "retirada", pagamento: "Pix",
    }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const data = await json(res);
    expect(data.pixSubstituido).toBe(true);

    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    const pixSubstituido = pedidos[0].pixSubstituido as Array<Record<string, unknown>>;
    expect(pixSubstituido[0].providerPaymentId).toBe("mp-antigo");
    // Sem integracao Mercado Pago ativa no teste, o novo pix fica pendente/manual —
    // o importante e que o valorEsperado bate com o NOVO total, nunca o antigo.
    const novoPix = pedidos[0].pix as Record<string, unknown>;
    expect(novoPix.valorEsperado).toBe(45);
  });

  it("Pix para dinheiro: remove o pix da resposta ao cliente e registra a substituicao", async () => {
    seedPedido({
      pagamento: "Pix",
      pix: { status: "pendente", txid: "chefebot_ped_1", valorEsperado: 15, providerPaymentId: "mp-antigo" },
    });
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const { editSessionId } = await json(iniciarRes);

    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase, pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    expect(data.pix).toBeUndefined();
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].pix).toBeUndefined();
    expect((pedidos[0].pixSubstituido as unknown[]).length).toBe(1);
  });

  it("Dinheiro para Pix: gera cobranca nova somente apos salvar", async () => {
    const editSessionId = await iniciarEdicao(); // pedido base e Dinheiro
    const res = await salvar(req({ statusToken: TOKEN, editSessionId, revision: 1, ...payloadBase, pagamento: "Pix", troco: undefined }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].pix).toBeTruthy();
  });
});

describe("POST salvar — seleção estruturada de pizza por ID (Fase 2)", () => {
  const catalog = buildPizzaCatalog(MENU);
  const sizeIdG = catalog.sizes.find((s) => s.code === "G")!.id;
  const flavorCalabresa = catalog.flavors.find((f) => f.name === "Calabresa")!.id;

  async function iniciarEdicao() {
    seedPedido();
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    return data.editSessionId as string;
  }

  it("recalcula nativamente e grava name/detail canônicos em itensDetalhados, ignorando o que o cliente mandou", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "pizza", name: "Pizza F", detail: "sabor inventado", price: 0.01, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const data = await json(res);
    const precoCalabresaG = 45; // cardápio oficial 2026 — Calabresa (tradicional), tamanho G
    expect(data.total).toBe(precoCalabresaG);

    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].itens).toEqual(["Pizza G Calabresa"]);
    const itensDetalhados = pedidos[0].itensDetalhados as Array<Record<string, unknown>>;
    expect(itensDetalhados[0]).toMatchObject({ name: "Pizza G", detail: "Calabresa", price: precoCalabresaG });
  });

  it("rejeita seleção com tamanho inexistente e nunca cai para o caminho legado, mesmo com name/detail válidos", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 50, qty: 1, pizzaSelection: { sizeId: "size-inexistente", flavorIds: [flavorCalabresa] } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15); // pedido original intacto
    expect(pedidos[0].revision).toBe(1);
  });

  it("pizzaSelection: null com name/detail legado válido é tratado como formato estruturado inválido — 400, nunca cai no legado", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 50, qty: 1, pizzaSelection: null }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15); // pedido original intacto
    expect(pedidos[0].revision).toBe(1);
  });

  it.each([false, 0, "", "texto", 42, [], {}])(
    "pizzaSelection malformado (%p) com name/detail legado válido é tratado como formato estruturado inválido — 400",
    async (valor) => {
      const editSessionId = await iniciarEdicao();
      const res = await salvar(req({
        statusToken: TOKEN, editSessionId, revision: 1,
        itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 50, qty: 1, pizzaSelection: valor }],
        tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      }), paramsFor(PEDIDO_ID));

      expect(res.status).toBe(400);
      const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
      expect(pedidos[0].total).toBe(15); // pedido original intacto
      expect(pedidos[0].revision).toBe(1);
    }
  );

  it("ausência total de pizzaSelection continua 100% legado (name/detail funcionam normalmente)", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 999, qty: 1 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const data = await json(res);
    const sizeG = MENU.sizes.find((s) => s.code === "G")!;
    expect(data.total).toBe(sizeG.price); // preço do servidor, nunca o 999 enviado pelo cliente
  });
});

describe("POST salvar — seleção estruturada de produto simples por ID (Fase 6)", () => {
  const simpleCatalog = buildSimpleCatalog(MENU);
  const productIdCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.id;
  const productIdMacarronada = simpleCatalog.macarronadas.find((l) => l.name === "Macarronada de Carne")!.id;
  const sizeGMacarronada = simpleCatalog.macarronadas.find((l) => l.name === "Macarronada de Carne")!.sizes!.find((s) => s.code === "G")!.id;
  const flavorCalabresaCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.flavors!.find((f) => f.name === "Calabresa")!.id;

  async function iniciarEdicao() {
    seedPedido();
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    return data.editSessionId as string;
  }

  it("Calzone: recalcula nativamente e grava name/detail canônicos, ignorando o que o cliente mandou", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Produto Inventado", detail: "sabor inventado", price: 0.01, qty: 1, simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const data = await json(res);
    const precoCalzoneCalabresa = 30; // cardápio oficial 2026 — Calzone Calabresa = R$30 (preço vem do sabor)
    expect(data.total).toBe(precoCalzoneCalabresa);

    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].itens).toEqual(["Calzone Sabor: Calabresa"]);
    const itensDetalhados = pedidos[0].itensDetalhados as Array<Record<string, unknown>>;
    expect(itensDetalhados[0]).toMatchObject({ name: "Calzone", detail: "Sabor: Calabresa", price: precoCalzoneCalabresa });
  });

  it("Macarronada: exige tamanho e recalcula pelo tamanho escolhido", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdMacarronada, sizeId: sizeGMacarronada } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const data = await json(res);
    const precoMacarronadaCarneG = 50; // cardápio oficial 2026 — Macarronada de Carne, tamanho G = R$50
    expect(data.total).toBe(precoMacarronadaCarneG);
  });

  it("rejeita seleção com productId inexistente e nunca cai para o caminho legado, mesmo com name/detail válidos", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1, simpleSelection: { productId: "product-inexistente" } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15); // pedido original intacto
    expect(pedidos[0].revision).toBe(1);
  });

  it("simpleSelection: null com name/detail legado válido é tratado como formato estruturado inválido — 400, nunca cai no legado", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1, simpleSelection: null }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15); // pedido original intacto
    expect(pedidos[0].revision).toBe(1);
  });

  it.each([false, 0, "", "texto", 42, [], {}])(
    "simpleSelection malformado (%p) com name/detail legado válido é tratado como formato estruturado inválido — 400",
    async (valor) => {
      const editSessionId = await iniciarEdicao();
      const res = await salvar(req({
        statusToken: TOKEN, editSessionId, revision: 1,
        itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1, simpleSelection: valor }],
        tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      }), paramsFor(PEDIDO_ID));

      expect(res.status).toBe(400);
      const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
      expect(pedidos[0].total).toBe(15); // pedido original intacto
      expect(pedidos[0].revision).toBe(1);
    }
  );

  it("ausência total de simpleSelection continua 100% legado (name/detail funcionam normalmente)", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 999, qty: 1 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const data = await json(res);
    const calzone = MENU.lanches.find((l) => l.name === "Calzone")!;
    expect(data.total).toBe(calzone.price); // preço do servidor, nunca o 999 enviado pelo cliente
  });

  it("REGRESSÃO — sabor esgota ENTRE a montagem e o salvamento da edição: recusado, pedido original permanece intacto", async () => {
    store.set("esgotados", ["Calabresa"]);
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1, simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15); // pedido original intacto
    expect(pedidos[0].revision).toBe(1);
  });

  it("REGRESSÃO (hardening pós-auditoria, 5ª rodada) — item com pizzaSelection E simpleSelection ao mesmo tempo é rejeitado com 400, pedido original permanece intacto", async () => {
    const pizzaCatalog = buildPizzaCatalog(MENU);
    const sizeIdG = pizzaCatalog.sizes.find((s) => s.code === "G")!.id;
    const flavorCalabresaPizza = pizzaCatalog.flavors.find((f) => f.name === "Calabresa")!.id;

    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{
        kind: "pizza",
        name: "",
        price: 0,
        qty: 1,
        pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresaPizza] },
        simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone },
      }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15); // pedido original intacto
    expect(pedidos[0].revision).toBe(1);
  });
});

describe("POST salvar — invariante do pagamento composto", () => {
  const itensDobrados = [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 2 }];

  async function iniciarEdicao() {
    seedPedido({ pagamento: "Pix (R$ 10,00) + Dinheiro (R$ 5,00)", troco: "Sem troco" });
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    return data.editSessionId as string;
  }

  it("recusa (400) um pagamento misto que deixou de fechar com o total recalculado", async () => {
    // Pedido de R$ 15 dividido 10 + 5. O cliente dobra a quantidade: o total
    // passa a R$ 30 e a divisao antiga nao fecha mais.
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: itensDobrados, tipoEntrega: "retirada",
      pagamento: "Pix (R$ 10,00) + Dinheiro (R$ 5,00)", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(15); // pedido intacto
    expect(pedidos[0].revision).toBe(1);
  });

  it("aceita o pagamento misto quando a divisao acompanha o novo total", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: itensDobrados, tipoEntrega: "retirada",
      pagamento: "Pix (R$ 20,00) + Dinheiro (R$ 10,00)", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].total).toBe(30);
    expect(pedidos[0].pagamento).toBe("Pix (R$ 20,00) + Dinheiro (R$ 10,00)");
  });

  it("normaliza a grafia legada com ponto decimal antes de gravar", async () => {
    // A tela de edicao antiga gravava "R$ 20.00"; os helpers de src/lib/bot.ts
    // leem o ponto como separador de milhar (R$ 2.000 na cobranca Pix).
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: itensDobrados, tipoEntrega: "retirada",
      pagamento: "Pix (R$ 20.00) + Dinheiro (R$ 10.00)", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].pagamento).toBe("Pix (R$ 20,00) + Dinheiro (R$ 10,00)");
    expect((pedidos[0].pix as { valorEsperado: number }).valorEsperado).toBe(20);
  });

  it("pagamento simples continua passando sem invariante de soma", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: itensDobrados, tipoEntrega: "retirada", pagamento: "Pix",
    }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
  });
});

describe("POST salvar — snapshotOficial (Fase 3)", () => {
  const catalog = buildPizzaCatalog(MENU);
  const sizeIdG = catalog.sizes.find((s) => s.code === "G")!.id;
  const flavorCalabresa = catalog.flavors.find((f) => f.name === "Calabresa")!.id;
  const refri = MENU.bebidas.find((b) => b.name === "Refrigerante 2L")!;
  const precoCalabresaG = 45; // cardápio oficial 2026 — Calabresa (tradicional), tamanho G

  type PedidoComSnapshot = {
    total: number;
    descontoFidelidade?: number;
    snapshotOficial?: {
      itens: { kind: string; nome: string; quantidade: number; precoUnitarioCents: number; totalCents: number; selecao?: { sizeId: string; flavorIds: string[]; borderId?: string } }[];
      subtotalCents: number;
      descontoFidelidadeCents: number;
      taxaEntregaCents: number;
      totalCents: number;
      entrega: { tipo: string; bairro?: string };
    };
  };

  async function iniciarEdicao() {
    seedPedido();
    const res = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    return data.editSessionId as string;
  }

  it("edição recalcula o snapshot do zero (nunca reaproveita o snapshot anterior, que ficaria desatualizado)", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<PedidoComSnapshot>;
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot.itens).toEqual([{
      kind: "pizza", nome: "Pizza G", detalhe: "Calabresa", quantidade: 1,
      precoUnitarioCents: Math.round(precoCalabresaG * 100),
      totalCents: Math.round(precoCalabresaG * 100),
      selecao: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] },
    }]);
    expect(snapshot.totalCents).toBe(Math.round(pedidos[0].total * 100));
  });

  it("preço adulterado no payload de edição não afeta o snapshot recalculado", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 999999, qty: 1 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<PedidoComSnapshot>;
    const item = pedidos[0].snapshotOficial!.itens[0];
    expect(item.precoUnitarioCents).toBe(Math.round(refri.price * 100));
  });

  it("seleção estruturada inválida na edição: 400 e o snapshot do pedido original permanece intocado", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 50, qty: 1, pizzaSelection: { sizeId: "size-inexistente", flavorIds: [flavorCalabresa] } }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(400);
    const pedidos = store.get("pedidos") as Array<PedidoComSnapshot>;
    expect(pedidos[0].snapshotOficial).toBeUndefined(); // pedido original (seedPedido) nunca teve snapshot
    expect(pedidos[0].total).toBe(15);
  });

  it("carrinho misto na edição (item novo por ID + item legado): snapshot traz os dois", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [
        { kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } },
        { kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 },
      ],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<PedidoComSnapshot>;
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot.itens).toHaveLength(2);
    expect(snapshot.itens[0].selecao).toBeDefined();
    expect(snapshot.itens[1]).not.toHaveProperty("selecao");
    expect(snapshot.subtotalCents).toBe(Math.round((precoCalabresaG + refri.price) * 100));
  });

  // Fase 3 (hardening): a edição preserva o desconto de fidelidade concedido
  // na criação (nunca revalida a reserva) — o snapshot precisa refletir
  // exatamente essa mesma derivação, a que hoje produz `subtotalComDesconto`.
  it("edição com desconto de fidelidade: descontoFidelidadeCents reflete o desconto preservado e a invariante vale", async () => {
    seedPedido({ descontoFidelidade: 10 });
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const editSessionId = (await json(iniciarRes)).editSessionId as string;

    // subtotal 3x Refrigerante 2L = R$45; desconto R$10 não é capado (45 > 10).
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 3 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<PedidoComSnapshot>;
    const pedido = pedidos[0];
    const snapshot = pedido.snapshotOficial!;
    expect(snapshot.subtotalCents).toBe(Math.round(refri.price * 3 * 100));
    expect(snapshot.descontoFidelidadeCents).toBe(1000);
    expect(snapshot.subtotalCents - snapshot.descontoFidelidadeCents + snapshot.taxaEntregaCents).toBe(snapshot.totalCents);
    expect(snapshot.totalCents).toBe(Math.round(pedido.total * 100));
  });

  it("edição com desconto MAIOR que o novo subtotal: descontoFidelidadeCents usa o valor efetivo (capado), igual a subtotalComDesconto — nunca o desconto bruto", async () => {
    seedPedido({ descontoFidelidade: 20 });
    const iniciarRes = await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID));
    const editSessionId = (await json(iniciarRes)).editSessionId as string;

    // subtotal 1x Refrigerante 2L = R$15; desconto bruto é R$20 (> subtotal),
    // então o efetivo é capado em R$15 (subtotalComDesconto = 0).
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<PedidoComSnapshot>;
    const pedido = pedidos[0];
    const snapshot = pedido.snapshotOficial!;
    expect(pedido.total).toBe(0);
    expect(snapshot.subtotalCents).toBe(Math.round(refri.price * 100));
    expect(snapshot.descontoFidelidadeCents).toBe(Math.round(refri.price * 100)); // capado no subtotal, não 2000
    expect(snapshot.totalCents).toBe(0);
    expect(snapshot.subtotalCents - snapshot.descontoFidelidadeCents + snapshot.taxaEntregaCents).toBe(snapshot.totalCents);
  });

  it("edição sem desconto: descontoFidelidadeCents é 0", async () => {
    const editSessionId = await iniciarEdicao();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 }],
      tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<PedidoComSnapshot>;
    expect(pedidos[0].snapshotOficial!.descontoFidelidadeCents).toBe(0);
  });
});

describe("Editar só pagamento no Preparando (Lucas, 2027-01-01)", () => {
  async function iniciarPagamento(overrides: Record<string, unknown> = {}) {
    seedPedido({ status: "em_preparo", total: 15, pagamento: "Dinheiro", troco: "Sem troco", ...overrides });
    const res = await iniciar(req({ statusToken: TOKEN, somentePagamento: true }), paramsFor(PEDIDO_ID));
    const data = await json(res);
    return { res, data, editSessionId: data.editSessionId as string };
  }

  it("inicia em em_preparo com modo pagamento gravado no servidor", async () => {
    const { res, data } = await iniciarPagamento();
    expect(res.status).toBe(200);
    expect(data.editMode).toBe("pagamento");
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].editMode).toBe("pagamento");
    expect(pedidos[0].status).toBe("em_preparo");
  });

  it("recusa somentePagamento fora do Preparando e edição completa no Preparando", async () => {
    seedPedido({ status: "novo" });
    expect((await iniciar(req({ statusToken: TOKEN, somentePagamento: true }), paramsFor(PEDIDO_ID))).status).toBe(409);
    seedPedido({ status: "saiu_entrega" });
    expect((await iniciar(req({ statusToken: TOKEN, somentePagamento: true }), paramsFor(PEDIDO_ID))).status).toBe(409);
    seedPedido({ status: "em_preparo" });
    expect((await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID))).status).toBe(409);
  });

  it("recusa token de outro dono e Pix já confirmado", async () => {
    seedPedido({ status: "em_preparo" });
    expect((await iniciar(req({ statusToken: "errado", somentePagamento: true }), paramsFor(PEDIDO_ID))).status).toBe(404);
    seedPedido({ status: "em_preparo", pagamento: "Pix", pixConfirmado: true });
    expect((await iniciar(req({ statusToken: TOKEN, somentePagamento: true }), paramsFor(PEDIDO_ID))).status).toBe(409);
  });

  it("Dinheiro -> Pix: Pix nasce pendente, sem confirmar, itens/total/status intactos", async () => {
    const { editSessionId } = await iniciarPagamento();
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, somentePagamento: true,
      pagamento: "Pix",
      // adulteração ignorada: só pagamento muda
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 1, qty: 99 }],
      tipoEntrega: "delivery", bairro: "X", rua: "Y", numero: "1", observacao: "mudou",
    }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const data = await json(res);
    expect(data.pixPendente).toBe(true);
    expect(data.total).toBe(15);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].status).toBe("em_preparo");
    expect(pedidos[0].total).toBe(15);
    expect(pedidos[0].itens).toEqual(["1x Refrigerante 2L"]);
    expect(pedidos[0].pagamento).toBe("Pix");
    expect(pedidos[0].pix).toBeTruthy();
    expect(pedidos[0].pixConfirmado).toBe(false);
    expect(pedidos[0].editMode).toBeUndefined();
  });

  it("Pix pendente -> Dinheiro remove a cobrança e registra a substituição", async () => {
    const { editSessionId } = await iniciarPagamento({
      pagamento: "Pix",
      pix: { providerPaymentId: "mp_1", txid: "tx1", valorEsperado: 15, status: "pendente" },
    });
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, somentePagamento: true,
      pagamento: "Dinheiro", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    expect(pedidos[0].pagamento).toBe("Dinheiro");
    expect(pedidos[0].pix).toBeUndefined();
    expect((pedidos[0].pixSubstituido as unknown[] | undefined)?.length).toBe(1);
  });

  it("Misto só salva se fechar com o total do servidor; troco insuficiente recusa", async () => {
    const { editSessionId } = await iniciarPagamento();
    const naoFecha = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, somentePagamento: true,
      pagamento: "Pix (R$ 5,00) + Dinheiro (R$ 5,00)", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));
    expect(naoFecha.status).toBe(400);
    const trocoRuim = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, somentePagamento: true,
      pagamento: "Dinheiro", troco: "10,00",
    }), paramsFor(PEDIDO_ID));
    expect(trocoRuim.status).toBe(400);
    const fecha = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, somentePagamento: true,
      pagamento: "Pix (R$ 10,00) + Dinheiro (R$ 5,00)", troco: "Sem troco",
    }), paramsFor(PEDIDO_ID));
    expect(fecha.status).toBe(200);
    expect((await json(fecha)).pixPendente).toBe(true);
  });

  it("salvar recusa se o pedido saiu do Preparando durante a edição", async () => {
    const { editSessionId } = await iniciarPagamento();
    const pedidos = store.get("pedidos") as Array<Record<string, unknown>>;
    store.set("pedidos", [{ ...pedidos[0], status: "saiu_entrega" }]);
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId, revision: 1, somentePagamento: true, pagamento: "Cartao",
    }), paramsFor(PEDIDO_ID));
    expect(res.status).toBe(409);
  });

  it("trava: segunda edição simultânea é recusada enquanto a primeira está ativa", async () => {
    await iniciarPagamento();
    const res2 = await iniciar(req({ statusToken: TOKEN, somentePagamento: true }), paramsFor(PEDIDO_ID));
    expect(res2.status).toBe(409);
  });
});

describe("edição nunca passa por cima de dinheiro que já entrou", () => {
  it("Preparando com dinheiro já recebido, ou conta do Salão, não abre troca de pagamento", async () => {
    for (const extra of [{ dinheiroRecebidoEm: "2027-01-02T12:00:00Z" }, { pagamento: "Comanda em aberto" }]) {
      seedPedido({ status: "em_preparo", ...extra });
      const res = await iniciar(req({ statusToken: TOKEN, somentePagamento: true }), paramsFor(PEDIDO_ID));
      expect(res.status).toBe(409);
    }
  });

  it("Pix confirmado no meio do salvar é preservado", async () => {
    seedPedido({ status: "em_preparo", pagamento: "Pix", pix: { status: "pendente", valorEsperado: 15 } });
    const inicio = await json(await iniciar(req({ statusToken: TOKEN, somentePagamento: true }), paramsFor(PEDIDO_ID)));
    // O aviso do banco chega depois da primeira leitura e antes da gravação.
    redisMock.get.mockImplementation(async (key: string) => {
      if (key === "config:pizzaria") {
        const [p] = store.get("pedidos") as Record<string, unknown>[];
        store.set("pedidos", [{ ...p, pixConfirmado: true }]);
      }
      return store.get(key) ?? null;
    });
    const res = await salvar(req({ statusToken: TOKEN, editSessionId: inicio.editSessionId, somentePagamento: true, pagamento: "Dinheiro", troco: "Sem troco" }), paramsFor(PEDIDO_ID));
    redisMock.get.mockImplementation(async (key: string) => store.get(key) ?? null);
    expect(res.status).toBe(409);
    expect((store.get("pedidos") as Record<string, unknown>[])[0]).toMatchObject({ pagamento: "Pix", pixConfirmado: true });
  });
});

describe("POST salvar — item comprado pelo cardápio oficial volta da tela só com nome/detalhe", () => {
  // Reproduz a recusa vista na loja em 01/01/2027 (21h13): a tela de edição
  // devolve os itens do pedido sem IDs e o cardápio antigo não conhece o sabor.
  type Linha = { kind: string; name: string; detail?: string; price: number; qty: number; [k: string]: unknown };
  const gravar = (linhas: (Linha & { selecao?: unknown })[], extra: Record<string, unknown> = {}) => {
    const total = linhas.reduce((s, l) => s + l.price * l.qty, 0);
    return seedPedido({
      itens: linhas.map((l) => `${l.name} ${l.detail ?? ""}`.trim()),
      itensDetalhados: linhas.map((l) => { const item = { ...l }; delete item.selecao; return item; }),
      total,
      snapshotOficial: {
        itens: linhas.map((l) => ({
          kind: l.kind, nome: l.name, ...(l.detail ? { detalhe: l.detail } : {}), quantidade: l.qty,
          precoUnitarioCents: Math.round(l.price * 100), totalCents: Math.round(l.price * 100) * l.qty,
          ...(l.selecao ? { selecao: l.selecao } : {}),
        })),
        subtotalCents: total * 100, descontoFidelidadeCents: 0, taxaEntregaCents: 0, totalCents: total * 100,
        entrega: { tipo: "retirada" }, pagamento: "Dinheiro", criadoEm: "2027-01-02T00:00:00.000Z",
      },
      ...extra,
    });
  };
  const SEIS_QUEIJOS = { kind: "pizza", name: "Pizza G", detail: "6 Queijos", price: 55, qty: 1, selecao: { sizeId: "size-g", flavorIds: ["flavor-6-queijos"] } };

  // `mudar` recebe exatamente o que a tela recebe do iniciar.
  async function editar(mudar: (itens: Linha[]) => Linha[] = (i) => i) {
    const inicio = await json(await iniciar(req({ statusToken: TOKEN }), paramsFor(PEDIDO_ID)));
    const itens = (inicio.pedido as { itensDetalhados: Linha[] }).itensDetalhados;
    const res = await salvar(req({
      statusToken: TOKEN, editSessionId: inicio.editSessionId, revision: inicio.revision,
      itens: mudar(structuredClone(itens)), tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco", observacao: "sem cebola",
    }), paramsFor(PEDIDO_ID));
    return { status: res.status, data: await json(res), pedido: (store.get("pedidos") as Array<Record<string, never>>)[0] as Record<string, unknown> };
  }

  it("sabor que só existe no cardápio oficial: salva sem recusar e mantém os IDs para a próxima edição", async () => {
    gravar([SEIS_QUEIJOS]);
    for (let vez = 0; vez < 2; vez++) {
      const { status, data, pedido } = await editar();
      expect(status).toBe(200);
      expect(data.total).toBe(55);
      expect((pedido.snapshotOficial as { itens: { selecao?: unknown }[] }).itens[0].selecao).toEqual(SEIS_QUEIJOS.selecao);
    }
  });

  it("calzone, pastel, macarronada com adicional, suco, bebida e Mini: nenhum é recusado nem muda de preço", async () => {
    gravar([
      { kind: "simple", name: "Calzone", detail: "Sabor: Mazine", price: 35, qty: 1, selecao: { productId: "product-calzone", flavorId: "flavor-mazini" } },
      { kind: "simple", name: "Pastel de Forno", detail: "Sabor: Frango", price: 25, qty: 1, selecao: { productId: "product-pastel-de-forno", flavorId: "flavor-frango" } },
      { kind: "simple", name: "Macarronada de Carne", detail: "Tamanho P + Bacon", price: 38, qty: 1, selecao: { productId: "macarronada-de-carne", sizeId: "macarronada-de-carne-size-p", addOnId: "macarronada-adicional-bacon" } },
      { kind: "simple", name: "Cajá", detail: "com leite", price: 9, qty: 1, selecao: { productId: "suco-caja", milk: "com" } },
      { kind: "simple", name: "Coca-Cola 2L", price: 15, qty: 1, selecao: { productId: "bebida-coca-cola-2l" } },
      { kind: "pizza", name: "Pizza MINI", detail: "Calabresa", price: 15, qty: 1, selecao: { sizeId: "size-mini", flavorIds: ["flavor-calabresa"] } },
    ]);
    const { status, data } = await editar();
    expect(status).toBe(200);
    expect(data.total).toBe(137);
  });

  it("sabor que existe nos dois cardápios não muda de preço, e o adicional continua cobrado", async () => {
    gravar([{ kind: "pizza", name: "Pizza G", detail: "Calabresa · adicional Bacon", price: 55, qty: 1, selecao: { sizeId: "size-g", flavorIds: ["flavor-calabresa"], addOnIds: ["addon-bacon"] } }]);
    expect((await editar()).data.total).toBe(55); // antes: R$ 50 do cardápio antigo, sem o adicional
  });

  it("preço adulterado na linha já gravada é ignorado", async () => {
    gravar([SEIS_QUEIJOS]);
    expect((await editar((i) => [{ ...i[0], price: 0.01 }])).data.total).toBe(55);
  });

  it("preço gravado pelo navegador em item legado não é usado: vale o do snapshot", async () => {
    const pedido = gravar([{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 }]) as Record<string, unknown>;
    store.set("pedidos", [{ ...pedido, itensDetalhados: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 0.01, qty: 1 }] }]);
    const { data, pedido: salvo } = await editar();
    expect(data.total).toBe(15);
    expect((salvo.itensDetalhados as Linha[])[0].price).toBe(15);
  });

  it("aumentar a quantidade recalcula pelo cardápio oficial; diminuir mantém o preço combinado", async () => {
    gravar([{ ...SEIS_QUEIJOS, qty: 2 }]);
    expect((await editar((i) => [{ ...i[0], qty: 3 }])).data.total).toBe(165);
    expect((await editar((i) => [{ ...i[0], qty: 1 }])).data.total).toBe(55);
  });

  it("sabor que esgotou: manter o item é aceito, aumentar é recusado com o nome do item", async () => {
    gravar([SEIS_QUEIJOS]);
    store.set("esgotados", ["6 Queijos"]);
    const aumentou = await editar((i) => [{ ...i[0], qty: 2 }]);
    expect(aumentou.status).toBe(400);
    expect(String(aumentou.data.error)).toContain("Pizza G 6 Queijos");
    expect(aumentou.pedido.total).toBe(55);
    store.set("pedidos", []);
    gravar([SEIS_QUEIJOS]);
    expect((await editar()).status).toBe(200);
  });

  it("repetir a linha no envio não repete o preço gravado: cada linha vale uma vez", async () => {
    gravar([SEIS_QUEIJOS]);
    const { status, pedido } = await editar((i) => [i[0], i[0]]);
    expect(status).toBe(400);
    expect(pedido.total).toBe(55);
  });

  it("presente da Jornada continua grátis, mas não pode ser multiplicado nem duplicado", async () => {
    const presente = { kind: "pizza", name: "Pizza P", detail: "Calabresa", price: 0, qty: 1, recompensaJornadaId: "rec_1" };
    const comPresente = () => gravar([SEIS_QUEIJOS, presente]);
    comPresente();
    const ok = await editar();
    expect(ok.data.total).toBe(55);
    expect((ok.pedido.itensDetalhados as Linha[])[1].recompensaJornadaId).toBe("rec_1");
    comPresente();
    expect((await editar((i) => [i[0], { ...i[1], qty: 2 }])).status).toBe(400);
    comPresente();
    const duplicado = await editar((i) => [i[0], i[1], i[1]]);
    expect(duplicado.data.total ?? 999).toBeGreaterThan(55);
  });

  it("item novo por ID junto com item já pedido: soma os dois", async () => {
    gravar([SEIS_QUEIJOS]);
    const { data } = await editar((i) => [...i, { kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: "bebida-coca-cola-2l" } }]);
    expect(data.total).toBe(70);
  });
});
