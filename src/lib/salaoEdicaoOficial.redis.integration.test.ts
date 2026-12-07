import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("./menu.server", () => ({
  getMENUDinamico: async () => ({ bebidas: [{ name: "Coca-Cola", price: 22 }, { name: "Guaraná", price: 12 }],
    sucos: [], lanches: [], sizes: [], saltyFlavors: [], sweetFlavors: [], borders: [] }),
}));

const url = process.env.KV_REST_API_URL ?? "";
const enabled = process.env.CHEFEBOT_TEST_FENCING_REDIS === "1";
const coca = { kind: "simple" as const, name: "Coca-Cola", price: 7, qty: 1 };
const guarana = { kind: "simple" as const, name: "Guaraná", price: 0.01, qty: 1 };
const base = { id: "salao-edit-qa", rodadaId: "rodada-1", token: "token-opaque-browser-a", sessaoTerminal: "cookie-a" };

describe.runIf(enabled)("Edição oficial do Salão com Redis real descartável", () => {
  beforeEach(async () => {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url) || process.env.KV_REST_API_TOKEN !== "local-fencing-pedidos-test") {
      throw new Error("Use somente o Redis descartável local");
    }
    vi.stubEnv("CHEFEBOT_SALAO_EDICAO_OFICIAL", "1");
    const { redis } = await import("./redis");
    await redis.del("pedidos", "pedidos:revision", "salao:comandas", "salao:edicao:v1:salao-edit-qa",
      "pedido:edit:mutex:p1", "pedido:auto-print-claim:p1", ...(await redis.keys("salao:edicao:confirmada:v1:*")));
    await redis.set("pedidos", [{ id: "p1", status: "novo", revision: 1, tipoEntrega: "dine_in", pagamento: "Comanda em aberto",
      cliente: "Pessoa Teste", total: 7, itens: ["Coca-Cola"], itensDetalhados: [coca],
      snapshotOficial: { criadoEm: "2026-12-07T10:00:00Z", descontoFidelidadeCents: 0, taxaEntregaCents: 0,
        itens: [{ kind: "simple", nome: "Coca-Cola", quantidade: 1, precoUnitarioCents: 700, totalCents: 700 }],
        totalCents: 700 } }]);
    await redis.set("salao:comandas", [{ id: base.id, cliente: "Pessoa Teste", mesa: "7", status: "enviada", itens: [coca],
      rodadas: [{ id: base.rodadaId, numero: 1, status: "enviada", pedidoId: "p1", subtotal: 7, itens: [coca] }] }]);
  });

  async function cozinha() {
    const { adquirirMutexPedidos, liberarMutexPedidos } = await import("./pedidosConcorrencia");
    const { adquirirMutexEdicao, liberarMutexEdicao } = await import("./pedidoEdicao");
    const { persistirStatusCozinhaSalao } = await import("./salaoCozinhaFence.server");
    const { redis } = await import("./redis");
    const tokenEdicao = (await adquirirMutexEdicao("p1"))!;
    expect(tokenEdicao).toBeTruthy();
    const tokenGlobal = await adquirirMutexPedidos();
    try {
      const pedidos = (await redis.get<{ id: string; status: string; revision: number }[]>("pedidos"))!;
      return await persistirStatusCozinhaSalao({ pedidos: pedidos.map((p) => ({
        ...p, status: "em_preparo", preparoIniciadoEm: "2026-12-07T11:00:00Z",
      })), pedidoId: "p1", statusAnterior: "novo", revisaoAnterior: pedidos[0].revision, tokenEdicao, tokenGlobal, solicitarImpressao: true });
    } finally {
      await liberarMutexPedidos(tokenGlobal);
      await liberarMutexEdicao("p1", tokenEdicao);
    }
  }

  test("editar primeiro: outro terminal e cozinha bloqueados; preço preservado e retry não regrava", async () => {
    const { redis } = await import("./redis");
    const { editarPedidoOficialSalao: editar } = await import("./salaoEdicaoOficial.server");
    expect(await editar({ ...base, acao: "abrir" })).toMatchObject({ ok: true });
    expect(await editar({ ...base, sessaoTerminal: "cookie-b", acao: "abrir" })).toMatchObject({ ok: false, status: 409 });
    expect(await cozinha()).toEqual({ ok: false });
    const confirmar = { ...base, acao: "confirmar" as const, itens: [{ ...coca, price: 0.01 }, guarana] };
    expect(await editar(confirmar)).toMatchObject({ ok: true });
    const revisao = await redis.get("pedidos:revision");
    expect(await editar(confirmar)).toEqual({ ok: true });
    expect(await editar({ ...confirmar, itens: [guarana] })).toMatchObject({ ok: false, status: 409 });
    expect(await redis.get("pedidos:revision")).toBe(revisao);
    expect(await redis.get("pedidos")).toMatchObject([{ id: "p1", cliente: "Pessoa Teste", revision: 2, total: 19,
      itensDetalhados: [{ price: 7 }, { price: 12 }], snapshotOficial: { totalCents: 1900 } }]);
    expect(await redis.get("salao:comandas")).toMatchObject([{ id: base.id, mesa: "7", rodadas: [{ subtotal: 19 }] }]);
    expect(await cozinha()).toEqual({ ok: true, podeImprimir: true });
    expect(await editar(confirmar)).toEqual({ ok: true });
  });

  test("comanda anterior sem rodadas: vínculo deriva da primeira rodada e vira canônico ao confirmar", async () => {
    const { redis } = await import("./redis");
    const { editarPedidoOficialSalao: editar } = await import("./salaoEdicaoOficial.server");
    const rodadaId = `rodada_${base.id}_1`;
    await redis.set("salao:comandas", [{ id: base.id, cliente: "Pessoa Teste", mesa: "7",
      abertaEm: "2026-12-07T10:00:00Z", status: "enviada", itens: [coca], pedidoId: "p1" }]);
    expect(await editar({ ...base, rodadaId: "rodada-errada", acao: "abrir" })).toMatchObject({ ok: false, status: 409 });
    expect(await editar({ ...base, rodadaId, acao: "abrir" })).toMatchObject({ ok: true });
    expect(await editar({ ...base, rodadaId, acao: "confirmar", itens: [coca, guarana] })).toMatchObject({ ok: true });
    expect(await redis.get("salao:comandas")).toMatchObject([{ rodadas: [{ id: rodadaId, pedidoId: "p1", subtotal: 19 }] }]);
  });

  test("pedido oficial com IDs só no snapshot preserva o preço ao receber seleção resumida", async () => {
    const { redis } = await import("./redis");
    const { editarPedidoOficialSalao: editar } = await import("./salaoEdicaoOficial.server");
    const [pedido] = (await redis.get<Array<{ snapshotOficial: { itens: Array<{ selecao?: unknown }> } }>>("pedidos"))!;
    pedido.snapshotOficial.itens[0].selecao = { productId: "bebida-registrada" };
    await redis.set("pedidos", [pedido]);
    expect(await editar({ ...base, acao: "abrir" })).toMatchObject({ ok: true });
    const resumido = { kind: "simple", qty: 1, simpleSelection: { productId: "bebida-registrada" }, price: 0.01 };
    expect(await editar({ ...base, acao: "confirmar", itens: [resumido, guarana] })).toMatchObject({ ok: true });
    expect(await redis.get("pedidos")).toMatchObject([{ total: 19, itensDetalhados: [
      { price: 7, simpleSelection: { productId: "bebida-registrada" } }, { price: 12 },
    ] }]);
  });

  test("cozinha primeiro: o editor recusa e não altera preço ou itens", async () => {
    const { redis } = await import("./redis");
    const { editarPedidoOficialSalao: editar } = await import("./salaoEdicaoOficial.server");
    expect(await cozinha()).toMatchObject({ ok: true, podeImprimir: true });
    expect(await editar({ ...base, acao: "abrir" })).toMatchObject({ ok: false, status: 409 });
    expect(await redis.get("pedidos")).toMatchObject([{ status: "em_preparo", revision: 1, total: 7 }]);
  });

  test("rota antiga de rascunho não apaga a reserva oficial nem reescreve outro terminal", async () => {
    const { redis } = await import("./redis");
    const { editarPedidoOficialSalao: editar } = await import("./salaoEdicaoOficial.server");
    const { reservarEdicaoSalao: reservarRascunho } = await import("./salaoEdicao.server");
    const chave = "salao:edicao:v1:salao-edit-qa";
    const rodadaId = "rascunho-2";
    const comanda = { id: base.id, cliente: "Pessoa Teste", status: "enviada", itens: [coca],
      rodadas: [{ id: base.rodadaId, numero: 1, status: "enviada", pedidoId: "p1", subtotal: 7, itens: [coca] },
        { id: rodadaId, numero: 2, status: "rascunho", subtotal: 0, itens: [] }] };
    await redis.set("salao:comandas", [comanda]);
    expect(await reservarRascunho(base.id, rodadaId, base.token, "abrir")).toMatchObject({ ok: true });
    expect(await reservarRascunho(base.id, rodadaId, "outro-terminal-antigo", "liberar")).toMatchObject({ ok: true });
    expect(await redis.get(chave)).toMatchObject({ token: base.token, rodadaId });
    expect(await reservarRascunho(base.id, rodadaId, base.token, "liberar")).toMatchObject({ ok: true });
    expect(await editar({ ...base, acao: "abrir" })).toMatchObject({ ok: true });
    expect(await reservarRascunho(base.id, base.rodadaId, base.token, "liberar")).toMatchObject({ ok: false, status: 409 });
    expect(await redis.get(chave)).toMatchObject({ tipo: "oficial", rodadaId: base.rodadaId });
    expect(await cozinha()).toEqual({ ok: false });
  });

  test("reserva vencida não salva; sem flag não abre editor", async () => {
    const { redis } = await import("./redis");
    const { editarPedidoOficialSalao: editar } = await import("./salaoEdicaoOficial.server");
    expect(await editar({ ...base, acao: "abrir" })).toMatchObject({ ok: true });
    await redis.del("salao:edicao:v1:salao-edit-qa");
    expect(await editar({ ...base, acao: "confirmar", itens: [guarana] })).toMatchObject({ ok: false, status: 409 });
    vi.stubEnv("CHEFEBOT_SALAO_EDICAO_OFICIAL", "0");
    expect(await editar({ ...base, acao: "abrir" })).toMatchObject({ ok: false, status: 404 });
  });
});
