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
    sadd: vi.fn(async (key: string, id: string) => {
      const membros = new Set((store.get(key) as string[] | undefined) ?? []);
      membros.add(id);
      store.set(key, [...membros]);
      return 1;
    }),
    srem: vi.fn(async (key: string, ...ids: string[]) => {
      store.set(key, ((store.get(key) as string[] | undefined) ?? []).filter((value) => !ids.includes(value)));
      return 1;
    }),
    smembers: vi.fn(async (key: string) => (store.get(key) as string[] | undefined) ?? []),
    eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
      const [key] = keys;
      const [token] = args;
      if (store.get(key) === token) {
        store.delete(key);
        return 1;
      }
      return 0;
    }),
  };
  return { store, redisMock };
});

vi.mock("./redis", () => ({ redis: redisMock }));
vi.mock("./comandas", () => ({
  buscarComanda: vi.fn(async () => null),
  comRodadasNormalizadas: vi.fn((value: unknown) => value),
  fecharComanda: vi.fn(async () => "nao_encontrada"),
  listarComandas: vi.fn(async () => []),
}));
vi.mock("./menu.server", () => ({ getMENUDinamico: vi.fn(async () => ({ payments: [] })) }));
vi.mock("./pedidosConcorrencia", () => ({ mutarPedidos: vi.fn() }));

import { executarMutacaoComContaAbertaSalao, fecharContaSalao, listarResumosOperacionais, marcarEnvioServidoSalao, solicitarContaSalao } from "./salaoConta.server";
import { buscarComanda, fecharComanda, listarComandas, type Comanda } from "./comandas";
import { getMENUDinamico } from "./menu.server";
import { mutarPedidos } from "./pedidosConcorrencia";

const ESTADO_KEY = "salao:conta:v1:comanda-1";
const LOCK_KEY = "salao:conta:lock:v1:comanda-1";

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  delete process.env.VERCEL_ENV;
});

describe("Salão — serialização da conta", () => {
  it("executa a mutação quando a conta segue aberta e libera somente o próprio lock", async () => {
    store.set(ESTADO_KEY, {
      comandaId: "comanda-1",
      status: "aberta",
      atualizadoEm: "2026-08-19T20:00:00.000Z",
    });
    const fn = vi.fn(async () => "gravado");

    const resultado = await executarMutacaoComContaAbertaSalao("comanda-1", fn);

    expect(resultado).toEqual({ ok: true, valor: "gravado" });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(redisMock.set).toHaveBeenCalledWith(LOCK_KEY, expect.any(String), { nx: true, ex: 20 });
    expect(redisMock.eval).toHaveBeenCalledTimes(1);
    expect(store.has(LOCK_KEY)).toBe(false);
  });

  it("deixa a comanda nova sem estado salvo iniciar em aberto", async () => {
    const fn = vi.fn(async () => "gravado");
    await expect(executarMutacaoComContaAbertaSalao("comanda-1", fn)).resolves.toEqual({ ok: true, valor: "gravado" });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("responde 503 e não grava quando ler o estado falha", async () => {
    redisMock.get.mockRejectedValueOnce(new Error("falha temporária"));
    const fn = vi.fn(async () => "não deve gravar");
    await expect(executarMutacaoComContaAbertaSalao("comanda-1", fn)).resolves.toMatchObject({ ok: false, status: 503 });
    expect(fn).not.toHaveBeenCalled();
    expect(store.has(LOCK_KEY)).toBe(false);
  });

  it("não trata estado inconsistente como conta ausente", async () => {
    store.set(ESTADO_KEY, { comandaId: "outra", status: "aberta" });
    const fn = vi.fn(async () => "não deve gravar");
    await expect(executarMutacaoComContaAbertaSalao("comanda-1", fn)).resolves.toMatchObject({ ok: false, status: 503 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("não executa a mutação se a conta já foi solicitada", async () => {
    store.set(ESTADO_KEY, {
      comandaId: "comanda-1",
      status: "conta_solicitada",
      atualizadoEm: "2026-08-19T20:00:00.000Z",
    });
    const fn = vi.fn(async () => "não deve gravar");

    const resultado = await executarMutacaoComContaAbertaSalao("comanda-1", fn);

    expect(resultado).toMatchObject({ ok: false, status: 409 });
    expect(fn).not.toHaveBeenCalled();
    expect(store.has(LOCK_KEY)).toBe(false);
  });

  it("recusa segunda mutação concorrente enquanto a primeira possui o lock", async () => {
    store.set(ESTADO_KEY, {
      comandaId: "comanda-1",
      status: "aberta",
      atualizadoEm: "2026-08-19T20:00:00.000Z",
    });

    let liberar!: () => void;
    const espera = new Promise<void>((resolve) => { liberar = resolve; });
    const primeira = executarMutacaoComContaAbertaSalao("comanda-1", async () => {
      await espera;
      return "primeira";
    });

    await vi.waitFor(() => expect(store.has(LOCK_KEY)).toBe(true));
    const segunda = await executarMutacaoComContaAbertaSalao("comanda-1", async () => "segunda");
    expect(segunda).toMatchObject({ ok: false, status: 409 });

    liberar();
    await expect(primeira).resolves.toEqual({ ok: true, valor: "primeira" });
    expect(store.has(LOCK_KEY)).toBe(false);
  });

  it("compare-and-delete não remove lock que já pertence a outro token", async () => {
    store.set(ESTADO_KEY, {
      comandaId: "comanda-1",
      status: "aberta",
      atualizadoEm: "2026-08-19T20:00:00.000Z",
    });

    const resultado = await executarMutacaoComContaAbertaSalao("comanda-1", async () => {
      store.set(LOCK_KEY, "novo-dono");
      return "ok";
    });

    expect(resultado).toEqual({ ok: true, valor: "ok" });
    expect(store.get(LOCK_KEY)).toBe("novo-dono");
  });
});

const INDICE = "salao:conta:fechamentos-pendentes:v1";
const COMANDA_ID = "comanda-1";
const REQUEST_ID = "checkout_teste_original_1234";

function comandaServida() {
  let comanda = {
    id: COMANDA_ID, numero: 1, status: "enviada", abertaEm: "2026-12-07T09:00:00Z",
    cliente: "Teste", itens: [],
    rodadas: [
      { id: "rodada-1", numero: 1, pedidoId: "pedido-1", status: "enviada", subtotal: 66 },
      { id: "rodada-2", numero: 2, pedidoId: "pedido-2", status: "enviada", subtotal: 20 },
    ],
  } as unknown as Comanda;
  vi.mocked(buscarComanda).mockImplementation(async (id) => id === COMANDA_ID ? comanda : null);
  vi.mocked(listarComandas).mockImplementation(async () => [comanda]);
  vi.mocked(fecharComanda).mockImplementation(async () => {
    if (comanda.status === "fechada") return "ja_fechada";
    comanda = { ...comanda, status: "fechada" };
    return comanda;
  });
  vi.mocked(getMENUDinamico).mockResolvedValue({ payments: ["Cartão", "Dinheiro"] } as never);
  vi.mocked(mutarPedidos).mockImplementation(async (fn) => {
    const saida = await fn(store.get("pedidos") as never);
    if (saida.persistir) store.set("pedidos", saida.pedidos);
    return saida.resultado;
  });
  store.set("pedidos", [
    { id: "pedido-1", total: 66, status: "entregue", troco: "troco anterior" },
    { id: "pedido-2", total: 20, status: "cancelado" },
  ]);
  store.set(ESTADO_KEY, {
    comandaId: COMANDA_ID, status: "conta_solicitada", atualizadoEm: "2026-12-07T09:00:00Z",
  });
}

const pagamentoInicial = {
  comandaId: COMANDA_ID, responsavel: "Operador original", requestId: REQUEST_ID,
  pagamento: "Cartão", totalEsperadoCentavos: 6600,
};

describe("Salão — recuperação de pagamento registrado", () => {
  beforeEach(() => comandaServida());

  it("retoma após persistir a mesa fechada, sem mudar método, total, operador ou pedidos cancelados", async () => {
    const setReal = redisMock.set.getMockImplementation()!;
    let falha = true;
    redisMock.set.mockImplementation(async (key, value, opts) => {
      if (key === ESTADO_KEY && (value as { status?: string }).status === "fechada" && falha) {
        falha = false;
        throw new Error("simulação: queda antes do estado final");
      }
      return setReal(key, value, opts);
    });
    try {
      await expect(fecharContaSalao(pagamentoInicial)).rejects.toThrow("queda");
      const parcial = store.get(ESTADO_KEY) as { fechamentoIniciadoEm: string };
      expect(await listarResumosOperacionais()).toMatchObject([{ comanda: { status: "fechada" }, conta: { status: "fechando" } }]);
      expect(store.get(INDICE)).toEqual([COMANDA_ID]);
      const final = await fecharContaSalao({
        comandaId: COMANDA_ID, responsavel: "Outro operador", retomar: true,
        requestId: "outra_tentativa_inofensiva", pagamento: "Dinheiro", totalEsperadoCentavos: 9999,
      });
      expect(final).toMatchObject({ ok: true, estado: { status: "fechada", fechamentoRequestId: REQUEST_ID, pagamento: "Cartão", totalFinalCentavos: 6600 } });
      expect(store.get("pedidos")).toEqual([
        { id: "pedido-1", total: 66, status: "entregue", pagamento: "Cartão", troco: undefined, salaoPagamentoConfirmadoPor: "Operador original", salaoPagamentoConfirmadoEm: parcial.fechamentoIniciadoEm },
        { id: "pedido-2", total: 20, status: "cancelado" },
      ]);
      expect(await listarResumosOperacionais()).toEqual([]);
      expect(store.get(INDICE)).toEqual([]);
      expect(await fecharContaSalao({ comandaId: COMANDA_ID, responsavel: "Outro operador", retomar: true })).toMatchObject({ ok: true, deduplicado: true });
      expect(mutarPedidos).toHaveBeenCalledTimes(2);
    } finally {
      redisMock.set.mockImplementation(setReal);
    }
  });

  it("não registra pagamento novo ao pedir retomada sem tentativa anterior", async () => {
    const res = await fecharContaSalao({ ...pagamentoInicial, retomar: true });
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect(mutarPedidos).not.toHaveBeenCalled();
    expect(redisMock.sadd).not.toHaveBeenCalled();
  });

  it("não grava em Preview, também ao retomar", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    try {
      expect(await fecharContaSalao({ ...pagamentoInicial, retomar: true })).toMatchObject({ ok: false, status: 403 });
      expect(mutarPedidos).not.toHaveBeenCalled();
      expect(redisMock.set).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("Salão — recebe enquanto a cozinha prepara sem sumir com o pedido", () => {
  beforeEach(() => comandaServida());
  const indiceServico = "salao:conta:pagas-pendentes-servico:v1";

  it("confirma pagamento uma vez e mantém a rodada até ser servida", async () => {
    store.set(ESTADO_KEY, { comandaId: COMANDA_ID, status: "aberta" });
    store.set("pedidos", [
      { id: "pedido-1", total: 66, status: "em_preparo" },
      { id: "pedido-2", total: 20, status: "cancelado" },
    ]);
    await expect(solicitarContaSalao(COMANDA_ID, "Salão")).resolves.toMatchObject({ ok: true });
    await expect(fecharContaSalao(pagamentoInicial)).resolves.toMatchObject({ ok: true, estado: { status: "fechada", pagamento: "Cartão", totalFinalCentavos: 6600 } });
    expect(store.get("pedidos")).toMatchObject([{ id: "pedido-1", status: "em_preparo", pagamento: "Cartão" }, { id: "pedido-2", status: "cancelado" }]);
    expect(store.get(indiceServico)).toEqual([COMANDA_ID]);
    expect(await listarResumosOperacionais()).toMatchObject([{ comanda: { status: "fechada" }, conta: { status: "fechada" }, todosServidos: false }]);
    await expect(fecharContaSalao(pagamentoInicial)).resolves.toMatchObject({ ok: true, deduplicado: true });
    await expect(fecharContaSalao({ ...pagamentoInicial, requestId: "segunda_tentativa" })).resolves.toMatchObject({ ok: false, status: 409 });
    expect(mutarPedidos).toHaveBeenCalledTimes(1);
    await expect(marcarEnvioServidoSalao(COMANDA_ID, "pedido-1", "Garçom")).resolves.toMatchObject({ ok: false, status: 409 });
    const pedidos = store.get("pedidos") as Array<{ id: string; status: string }>;
    pedidos[0].status = "saiu_entrega";
    await expect(marcarEnvioServidoSalao(COMANDA_ID, "pedido-1", "Garçom")).resolves.toMatchObject({ ok: true, deduplicado: false });
    expect(store.get("pedidos")).toMatchObject([{ id: "pedido-1", status: "entregue", pagamento: "Cartão" }, { id: "pedido-2", status: "cancelado" }]);
    await expect(listarResumosOperacionais()).resolves.toEqual([]);
    expect(store.get(indiceServico)).toEqual([]);
  });

  it("retira só do índice de cozinha quando o Atendimento registra o serviço", async () => {
    const pedidos = store.get("pedidos") as Array<{ id: string; status: string }>;
    pedidos[0].status = "em_preparo";
    await expect(fecharContaSalao(pagamentoInicial)).resolves.toMatchObject({ ok: true });
    (store.get("pedidos") as Array<{ id: string; status: string }>)[0].status = "entregue";
    await expect(listarResumosOperacionais()).resolves.toEqual([]);
    expect(store.get(indiceServico)).toEqual([]);
    expect(store.get(ESTADO_KEY)).toMatchObject({ status: "fechada", pagamento: "Cartão" });
  });

  it("bloqueia fechamento quando acha status novo, mesmo com conta já solicitada", async () => {
    store.set("pedidos", [{ id: "pedido-1", total: 66, status: "novo" }, { id: "pedido-2", total: 20, status: "cancelado" }]);
    await expect(fecharContaSalao(pagamentoInicial)).resolves.toMatchObject({ ok: false, code: "envio_pendente" });
    expect(mutarPedidos).not.toHaveBeenCalled();
    expect(fecharComanda).not.toHaveBeenCalled();
  });

  it("não prende uma tentativa nova se a comanda mudar antes da revalidação no lock", async () => {
    vi.mocked(mutarPedidos).mockImplementationOnce(async (fn) => {
      const saida = await fn([{ id: "pedido-1", total: 69, status: "entregue" }] as never);
      expect(saida.persistir).toBe(false);
      return saida.resultado;
    });
    await expect(fecharContaSalao(pagamentoInicial)).resolves.toMatchObject({ ok: false, status: 409 });
    expect(store.get(ESTADO_KEY)).toMatchObject({ status: "conta_solicitada" });
    expect(redisMock.sadd).not.toHaveBeenCalled();
    expect(fecharComanda).not.toHaveBeenCalled();
  });

});
