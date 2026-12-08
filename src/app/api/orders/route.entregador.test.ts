import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  store,
  redisMock,
  enviarMock,
  criarTicketMock,
  invalidarTicketMock,
} = vi.hoisted(() => {
  type ResultadoEnvio =
    | { ok: true }
    | { ok: false; motivo: string };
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
      del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
      eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
        // Compare-and-delete atômico do lock GLOBAL de "pedidos" (ver
        // src/lib/pedidosConcorrencia.ts) — 1 chave + 1 arg (o token). Shape
        // distinto de SALVAR_ATRIBUICAO_LUA (5 chaves), então despacha por
        // formato em vez de assumir sempre o script do entregador.
        if (keys.length === 1 && args.length === 1) {
          const [chave] = keys;
          const [tokenEsperado] = args;
          if (store.get(chave) === tokenEsperado) {
            store.delete(chave);
            return 1;
          }
          return 0;
        }
        if (keys[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
          if (store.get(keys[0]) !== args[0]) return 0;
          store.set(keys[2], Number(store.get(keys[2]) ?? 0) + 1);
          store.set(keys[1], JSON.parse(args[1]));
          return 1;
        }
        if (store.get(keys[4]) !== args[5]) return 0;
        store.set(keys[3], Number(store.get(keys[3]) ?? 0) + 1);
        store.set(keys[0], JSON.parse(args[0]));
        const pedidoId = args[1];
        const pedidoEntregador = JSON.parse(args[2]);
        const filaAtual = ((store.get(keys[1]) as Array<{ pedidoId: string }> | undefined) ?? [])
          .filter((pedido) => pedido.pedidoId !== pedidoId);
        store.set(keys[1], [...filaAtual, pedidoEntregador]);
        if (args[3] === "1") {
          const filaAnterior = ((store.get(keys[2]) as Array<{ pedidoId: string }> | undefined) ?? [])
            .filter((pedido) => pedido.pedidoId !== pedidoId);
          store.set(keys[2], filaAnterior);
        }
        return 1;
      }),
    },
    enviarMock: vi.fn<(telefone: string, mensagem: string) => Promise<ResultadoEnvio>>(
      async () => ({ ok: true }),
    ),
    criarTicketMock: vi.fn(async () => ({ ticket: "ticket-opaco-teste", expiraEm: "2099-01-01T00:00:00.000Z" })),
    invalidarTicketMock: vi.fn(async () => undefined),
  };
});

vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/auth", () => ({
  verifyToken: vi.fn(async () => ({ username: "admin", name: "Admin", role: "admin" })),
}));
vi.mock("@/lib/pedidoEdicao", () => ({
  adquirirMutexEdicao: vi.fn(async () => "mutex"),
  liberarMutexEdicao: vi.fn(async () => undefined),
  lockEdicaoAtivo: vi.fn(() => false),
  limparEdicaoExpiradaSeNecessario: vi.fn((pedido: unknown) => ({ pedido, mudou: false })),
  sanitizarPedidoParaPainel: vi.fn((pedido: unknown) => pedido),
}));
vi.mock("@/lib/fidelidade", () => ({
  creditarFidelidadePedido: vi.fn(async () => undefined),
  creditarPontosPedidoEntregue: vi.fn(async () => undefined),
  calcularPontosElegiveisPedido: vi.fn(() => 0),
  registrarMovimentoPontosIdempotente: vi.fn(async () => undefined),
  construirEventoIdPontos: vi.fn(() => "evento"),
  obterExtratoPontos: vi.fn(async () => []),
  derivarClienteIdPorTelefone: vi.fn(() => null),
  reverterResgateConfirmado: vi.fn(async () => undefined),
}));
vi.mock("@/lib/evolutionApi", () => ({
  obterConfigEvolution: vi.fn(() => ({
    baseUrl: "https://evolution.test",
    apiKey: "key",
    instanceName: "chefebot",
    webhookUrl: "https://x.test/api/whatsapp",
  })),
}));
vi.mock("@/lib/whatsappMensagem", () => ({ enviarTextoWhatsApp: enviarMock }));
vi.mock("@/lib/entregadorAuth", () => ({
  criarTicketAcessoEntregador: criarTicketMock,
  invalidarTicketAcesso: invalidarTicketMock,
  montarLinkAcessoEntregador: (ticket: string) => `https://chefebot-pjif.vercel.app/entregador#acesso=${ticket}`,
  normalizarTelefoneEntregador: (telefone: string) => `55${telefone.replace(/\D/g, "")}`,
}));

vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));

import { PATCH } from "./route";
import { gravarDestinoConfirmado } from "@/lib/destinoEntrega.server";

const entregadorCadastrado = {
  id: "ent-1",
  nome: "Rafael",
  telefone: "86999990000",
  ativo: true,
};

async function seed() {
  store.set("entregadores", [entregadorCadastrado]);
  const pedido = {
    id: "ped-1",
    cliente: "Cliente",
    telefone: "86988880000",
    itens: ["Pizza"],
    total: 50,
    status: "em_preparo",
    tipoEntrega: "delivery",
    horario: "12:00",
    endereco: "Rua 1",
  };
  store.set("pedidos", [pedido]);
  await gravarDestinoConfirmado(pedido, { lat: -4.211, lng: -44.45 });
}

function request(entregador = { id: "ent-1", nome: "Falso", telefone: "11999999999", ativo: true }, extras: Record<string, unknown> = {}) {
  return new NextRequest("https://x.test/api/orders", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", cookie: "auth-token=admin" },
    body: JSON.stringify({ id: "ped-1", status: "saiu_entrega", entregador, ...extras }),
  });
}

beforeEach(async () => {
  store.clear();
  vi.clearAllMocks();
  enviarMock.mockResolvedValue({ ok: true });
  await seed();
});

describe("PATCH /api/orders — acesso seguro do entregador", () => {
  it("usa cadastro canônico, envia ticket opaco e nunca devolve o ticket", async () => {
    const res = await PATCH(request());
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
    expect(enviarMock.mock.calls[0][0]).toBe("5586999990000");
    expect(enviarMock.mock.calls[0][0]).not.toContain("11999999999");
    expect(enviarMock.mock.calls[0][1]).toContain("/entregador#acesso=ticket-opaco-teste");
    expect(enviarMock.mock.calls[0][1]).not.toContain("?acesso=");
    expect(enviarMock.mock.calls[0][1]).not.toContain("/entregador?id=");
    expect(JSON.stringify(data)).not.toContain("ticket-opaco-teste");

    const pedidos = store.get("pedidos") as Array<{ entregador: typeof entregadorCadastrado }>;
    expect(pedidos[0].entregador).toEqual(entregadorCadastrado);
    const fila = store.get("entregador:pedidos:ent-1") as Array<{ entregadorTelefone: string }>;
    expect(fila[0].entregadorTelefone).toBe(entregadorCadastrado.telefone);
  });

  it("não sobrescreve pedidos, fila ou revisão se o mutex mudou antes da atribuição", async () => {
    const maisRecente = [{ id: "mais-recente", status: "novo" }];
    const executar = redisMock.eval.getMockImplementation()!;
    redisMock.eval.mockImplementationOnce((script, keys, args) => {
      store.set("pedidos:mutex:global", "sucessor");
      store.set("pedidos", maisRecente);
      store.set("pedidos:revision", 17);
      return executar(script, keys, args);
    });
    const resp = await PATCH(request());
    expect(resp.status).toBe(409);
    expect(store.get("pedidos")).toBe(maisRecente);
    expect(store.get("pedidos:revision")).toBe(17);
    expect(store.get("pedidos:mutex:global")).toBe("sucessor");
    expect(store.has("entregador:pedidos:ent-1")).toBe(false);
    expect(enviarMock).not.toHaveBeenCalled();
    expect(criarTicketMock).not.toHaveBeenCalled();
  });

  it("protege despacho concorrente usando o estado que o atendente viu", async () => {
    const comando = { modo: "avancar", estadoVisto: { status: "em_preparo", atualizadoEm: null } };
    expect((await PATCH(request(undefined, comando))).status).toBe(200);
    const revisaoSalva = store.get("pedidos");
    const retry = await PATCH(request(undefined, comando));
    expect(retry.status).toBe(409);
    expect(store.get("pedidos")).toEqual(revisaoSalva);
    expect(criarTicketMock).toHaveBeenCalledTimes(1);
    expect(enviarMock).toHaveBeenCalledTimes(1);
  });

  it("retirada não atribui entregador no avanço normal", async () => {
    const [pedido] = store.get("pedidos") as Array<Record<string, unknown>>;
    store.set("pedidos", [{ ...pedido, tipoEntrega: "retirada" }]);
    const comando = { modo: "avancar", estadoVisto: { status: "em_preparo", atualizadoEm: null } };
    expect((await PATCH(request(undefined, comando))).status).toBe(409);
    expect(criarTicketMock).not.toHaveBeenCalled();
    expect((await PATCH(request(undefined, { ...comando, entregador: undefined }))).status).toBe(200);
    expect(criarTicketMock).not.toHaveBeenCalled();
  });

  it("retentativa legada da mesma atribuição não reenvia mensagens nem altera relógio", async () => {
    expect((await PATCH(request())).status).toBe(200);
    const [{ statusAtualizadoEm }] = store.get("pedidos") as Array<{ statusAtualizadoEm: string }>;
    expect(statusAtualizadoEm).toBeTruthy();
    expect((await PATCH(request())).status).toBe(200);
    expect((store.get("pedidos") as Array<{statusAtualizadoEm:string}>)[0].statusAtualizadoEm).toBe(statusAtualizadoEm);
    expect(criarTicketMock).toHaveBeenCalledTimes(1);
    expect(enviarMock).toHaveBeenCalledTimes(1);
  });

  it("preserva pagamento pendente do pedido novo, inclusive misto; não aciona dependências", async () => {
    for (const pagamento of ["Pix", "Pix + Dinheiro"]) {
      let [pedido] = store.get("pedidos") as Array<Record<string, unknown>>;
      pedido = { ...pedido, status: "novo", pagamento, pixConfirmado: false };
      store.set("pedidos", [pedido]);
      const retorno = await PATCH(request(undefined, {
        entregador: undefined, status: "em_preparo", modo: "avancar",
        estadoVisto: { status: "novo", atualizadoEm: null },
      }));
      expect(retorno.status).toBe(409);
      expect(store.get("pedidos")).toEqual([pedido]);
    }
    expect(criarTicketMock).not.toHaveBeenCalled();
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("mantém o avanço do prêmio sem cobrança separado de Pix", async () => {
    const [novo] = store.get("pedidos") as Array<Record<string, unknown>>;
    store.set("pedidos", [{ ...novo, status: "novo", pagamento: "Prêmio sem cobrança", total: 0 }]);
    const retorno = await PATCH(request(undefined, {
      entregador: undefined, status: "em_preparo",
      estadoVisto: { status: "novo", atualizadoEm: null }, modo: "avancar", silent: true,
    }));
    expect(retorno.status).toBe(200);
    expect((await retorno.json()).status).toBe("em_preparo");
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("rejeita atualização inválida antes de qualquer mudança de estado", async () => {
    const original = store.get("pedidos");
    const result = await PATCH(request(undefined, { estadoVisto: { status: "em_preparo" }, modo: "avancar" }));
    expect(result.status).toBe(400);
    expect(store.get("pedidos")).toEqual(original);
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("falha do WhatsApp preserva atribuição e retorna aviso operacional claro", async () => {
    enviarMock.mockResolvedValueOnce({ ok: false, motivo: "http_500" });
    const res = await PATCH(request());
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.status).toBe("saiu_entrega");
    expect(data.avisoOperacional).toContain("acesso seguro");
    expect(invalidarTicketMock).toHaveBeenCalledWith("ticket-opaco-teste");
    expect((store.get("pedidos") as Array<{ status: string }>)[0].status).toBe("saiu_entrega");
  });

  it("atribui à fila sem avisar o cliente e reserva o aviso para o início", async () => {
    const res = await PATCH(request());
    expect(res.status).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
    expect(enviarMock.mock.calls[0][0]).not.toBe("5586988880000");
    expect(enviarMock.mock.calls[0][1]).not.toContain("/rastrear/");
    expect(store.get("entregador:pedidos:ent-1")).toEqual([
      expect.objectContaining({ pedidoId: "ped-1", status: "pendente", avisarAoIniciarRota: true }),
    ]);
  });

  it("reatribui de A para B atomicamente, remove A e não duplica B", async () => {
    const entregadorB = {
      id: "ent-2",
      nome: "Bruna",
      telefone: "86999990001",
      ativo: true,
    };
    store.set("entregadores", [entregadorCadastrado, entregadorB]);
    const saida = {
      id: "ped-1",
      cliente: "Cliente",
      telefone: "86988880000",
      itens: ["Pizza"],
      total: 50,
      status: "saiu_entrega",
      tipoEntrega: "delivery",
      horario: "12:00",
      endereco: "Rua 1",
      entregador: entregadorCadastrado,
    };
    store.set("pedidos", [saida]);
    await gravarDestinoConfirmado(saida, { lat: -4.211, lng: -44.45 });
    store.set("entregador:pedidos:ent-1", [{
      pedidoId: "ped-1",
      entregadorId: "ent-1",
      clienteNome: "Cliente",
      clienteTelefone: "86988880000",
      endereco: "Rua 1",
      itens: ["Pizza"],
    }, {
      pedidoId: "ped-outro",
      entregadorId: "ent-1",
      clienteNome: "Outro cliente",
      clienteTelefone: "86977770000",
      endereco: "Rua 2",
      itens: ["Calzone"],
    }]);

    expect((await PATCH(request(entregadorB))).status).toBe(200);
    expect(store.get("entregador:pedidos:ent-1")).toEqual([
      expect.objectContaining({ pedidoId: "ped-outro" }),
    ]);
    expect((store.get("entregador:pedidos:ent-2") as Array<{ pedidoId: string }>))
      .toHaveLength(1);
    expect((store.get("pedidos") as Array<{ entregador: { id: string } }>)[0].entregador.id)
      .toBe("ent-2");

    expect((await PATCH(request(entregadorB))).status).toBe(200);
    expect((store.get("entregador:pedidos:ent-2") as Array<{ pedidoId: string }>))
      .toHaveLength(1);
  });

  it("bloqueia atribuir por id sem pino e não envia nada", async () => {
    store.delete("destino-gps:pedido:ped-1");
    const r = await PATCH(request());
    expect(r.status).toBe(409);
    expect((await r.json()).error).toContain("pino");
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("entregador inativo é rejeitado antes de salvar a atribuição", async () => {
    store.set("entregadores", [{ ...entregadorCadastrado, ativo: false }]);
    const res = await PATCH(request());
    expect(res.status).toBe(409);
    const pedido = (store.get("pedidos") as Array<{ status: string; entregador?: unknown }>)[0];
    expect(pedido.status).toBe("em_preparo");
    expect(pedido.entregador).toBeUndefined();
    expect(enviarMock).not.toHaveBeenCalled();
  });
});
