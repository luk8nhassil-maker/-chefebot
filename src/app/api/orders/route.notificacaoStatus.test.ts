import { vi, describe, test, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Regressão: a notificação de "saiu_entrega" mandava sempre "seu pedido
// saiu pra entrega! 🛵" pro cliente, mesmo quando o tipo de recebimento era
// retirada no balcão ou consumo no local — onde "saiu pra entrega" não faz
// sentido nenhum (ninguém está levando nada pra lugar nenhum).

const redisStore = new Map<string, unknown>();

vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(async (key: string) => (redisStore.has(key) ? JSON.parse(JSON.stringify(redisStore.get(key))) : null)),
    set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
      if (opts?.nx && redisStore.has(key)) return null;
      redisStore.set(key, value);
      return "OK";
    }),
    del: vi.fn(async (key: string) => (redisStore.delete(key) ? 1 : 0)),
    // Compare-and-delete atômico do lock GLOBAL de "pedidos" (ver
    // src/lib/pedidosConcorrencia.ts) — 1 chave + 1 arg (o token).
    eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
      if (keys[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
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
    verifyToken: vi.fn(async (token: string) => (token === "token-admin" ? { username: "kellyne", name: "Kellyne", role: "admin" } : null)),
  };
});

const { registrarContatoPesquisaConfirmadoMock } = vi.hoisted(() => ({
  registrarContatoPesquisaConfirmadoMock: vi.fn(async () => true),
}));

vi.mock("@/lib/pesquisaPreferenciaContatosRedis", () => ({
  registrarContatoPesquisaConfirmado: registrarContatoPesquisaConfirmadoMock,
}));

const { prepararConviteRankingMock, confirmarConviteRankingMock } = vi.hoisted(() => ({
  prepararConviteRankingMock: vi.fn(),
  confirmarConviteRankingMock: vi.fn(async () => true),
}));

vi.mock("@/lib/rankingConviteWhatsapp", () => ({
  prepararConviteRankingWhatsapp: prepararConviteRankingMock,
  confirmarConviteRankingWhatsapp: confirmarConviteRankingMock,
}));

vi.mock("@/lib/evolutionApi", () => ({
  obterConfigEvolution: vi.fn(() => ({
    baseUrl: "https://evolution.test",
    apiKey: "key",
    instanceName: "chefebot",
    webhookUrl: "https://x.test/api/whatsapp",
  })),
}));

type FetchResult = {
  ok: boolean;
  status?: number;
  json: () => Promise<Record<string, never>>;
};

const fetchMock = vi.fn<
  (_url: string, _opts?: RequestInit) => Promise<FetchResult>
>(async () => ({ ok: true, json: async () => ({}) }));
vi.stubGlobal("fetch", fetchMock);

import { PATCH } from "./route";
import { GET as GET_STATUS_CLIENTE } from "../pedido-app/status/route";
import { iniciarAcompanhamentoCheckout } from "@/lib/acompanhamentoCheckout";

function seedPedido(overrides: Record<string, unknown> = {}) {
  const pedido = {
    id: "ped_notif_1",
    numero: 10,
    cliente: "Wesley Dutra",
    telefone: "86999998888",
    itens: ["1x Pizza G Calabresa"],
    total: 50,
    status: "em_preparo",
    horario: "20:00",
    endereco: "Rua 1",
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

function textoEnviado(): string | undefined {
  const chamada = fetchMock.mock.calls.find(([url]) => String(url).includes("/message/sendText/"));
  if (!chamada) return undefined;
  const opts = chamada[1] as RequestInit;
  return JSON.parse(String(opts.body)).text;
}

beforeEach(() => {
  redisStore.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) });
  registrarContatoPesquisaConfirmadoMock.mockClear();
  prepararConviteRankingMock.mockReset();
  prepararConviteRankingMock.mockResolvedValue({ status: "suprimido", motivo: "cooldown_14_dias" });
  confirmarConviteRankingMock.mockClear();
  confirmarConviteRankingMock.mockResolvedValue(true);
});

function nenhumaMensagemEnviada(): boolean {
  return fetchMock.mock.calls.find(([url]) => String(url).includes("/message/sendText/")) === undefined;
}

// Todos os textos de WhatsApp enviados nesta chamada (pode ter mais de um —
// ex.: "entregue" também dispara a pesquisa de avaliação, um fluxo separado
// e fora de escopo desta tarefa, que continua funcionando igual). Usado
// quando o teste precisa provar que NENHUM dos textos enviados é a
// mensagem de status (não que nada foi enviado).
function textosEnviados(): string[] {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes("/message/sendText/"))
    .map(([, opts]) => JSON.parse(String((opts as RequestInit).body)).text as string);
}

describe("PATCH /api/orders — cliente recebe a sequência completa de status", () => {
  test("em_preparo avisa que o pedido foi enviado para a cozinha", async () => {
    seedPedido({ tipoEntrega: "retirada", endereco: "Retirada na loja", status: "novo" });
    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "em_preparo" }));
    expect(res.status).toBe(200);
    expect(textoEnviado()).toBe("*Wesley*, seu pedido foi enviado para a cozinha! 👨‍🍳🍕\n\nJá começamos o preparo e avisaremos você a cada etapa.");
  });

  test("ao entrar na cozinha envia primeiro o status e depois o convite curto do motor", async () => {
    prepararConviteRankingMock.mockResolvedValue({
      status: "pronto",
      exposureId: "exp-cozinha-1",
      situacao: "progresso_estrelas",
      mensagem: "🎁 Quer ganhar presentes da pizzaria?\nÉ só clicar: https://chefedapizza.com.br/cliente",
    });
    seedPedido({ origem: "site", whatsappVinculado: true, status: "novo" });

    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "em_preparo" }));

    expect(res.status).toBe(200);
    expect(prepararConviteRankingMock).toHaveBeenCalledWith({
      telefone: "5586999998888",
      triggerEventId: "cozinha:ped_notif_1",
    });
    const textos = textosEnviados();
    expect(textos).toHaveLength(2);
    expect(textos[0]).toBe("*Wesley*, seu pedido foi enviado para a cozinha! 👨‍🍳🍕\n\nJá começamos o preparo e avisaremos você a cada etapa.");
    expect(textos[1]).toBe("🎁 Quer ganhar presentes da pizzaria?\nÉ só clicar: https://chefedapizza.com.br/cliente");
    expect(confirmarConviteRankingMock).toHaveBeenCalledWith({ exposureId: "exp-cozinha-1" });
  });

  test("bot pausado preserva aviso de cozinha e suprime apenas convite do Ranking", async () => {
    redisStore.set("bot_ativo", false);
    seedPedido({ status: "novo" });

    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "em_preparo" }));

    expect(res.status).toBe(200);
    expect(textosEnviados()).toHaveLength(1);
    expect(textosEnviados()[0]).toContain("pedido foi enviado para a cozinha");
    expect(prepararConviteRankingMock).not.toHaveBeenCalled();
    expect(redisStore.get("pedidos")).toEqual(expect.arrayContaining([expect.objectContaining({ status: "em_preparo" })]));
  });

  test("motor suprimido mantém somente a mensagem normal da cozinha", async () => {
    seedPedido({ status: "novo" });

    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "em_preparo" }));

    expect(res.status).toBe(200);
    expect(textosEnviados()).toEqual([
      "*Wesley*, seu pedido foi enviado para a cozinha! 👨‍🍳🍕\n\nJá começamos o preparo e avisaremos você a cada etapa.",
    ]);
    expect(confirmarConviteRankingMock).not.toHaveBeenCalled();
  });

  // Delivery envia somente no saiu_entrega — 1. copy exata.
  test("delivery: envia a copy exata de 'saiu para entrega' em saiu_entrega", async () => {
    seedPedido({ cliente: "Wesley Dutra", tipoEntrega: "delivery", endereco: "Rua das Flores, 123" });
    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "saiu_entrega" }));
    expect(res.status).toBe(200);
    expect(textoEnviado()).toBe("*Wesley*, seu pedido saiu para entrega! 🛵\n\nJá está a caminho.");
  });

  // Retirada envia somente no saiu_entrega — 2. copy exata.
  test("retirada: envia a copy exata de 'pedido pronto' em saiu_entrega (nunca 'saiu para entrega')", async () => {
    seedPedido({ cliente: "Wesley Dutra", tipoEntrega: "retirada", endereco: "Retirada na loja" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "saiu_entrega" }));
    expect(textoEnviado()).toBe("*Wesley*, seu pedido está pronto! 🍕\n\nPode vir buscar.");
    expect(textoEnviado()).not.toContain("saiu para entrega");
  });

  // Consumo local envia "pronto" no fluxo real em_preparo -> entregue — 3. copy exata.
  test("consumo no local: fluxo real em_preparo -> entregue recebe a copy exata de 'pedido pronto'", async () => {
    seedPedido({ cliente: "Wesley Dutra", tipoEntrega: "dine_in", endereco: "Consumo no local", status: "em_preparo" });
    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));
    expect(res.status).toBe(200);
    expect(textoEnviado()).toBe("*Wesley*, seu pedido está pronto! 🍽️\n\nBom apetite!");
    expect(textoEnviado()).not.toContain("saiu para entrega");
  });

  test("avaliação pós-entrega confirmada entra no orçamento de pesquisa sem mudar a copy", async () => {
    seedPedido({ tipoEntrega: "delivery", endereco: "Rua das Flores, 123", status: "saiu_entrega" });
    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));

    expect(res.status).toBe(200);
    const pesquisa = textosEnviados().find((texto) => texto.includes("Avalia nossa pizza de 1 a 5"));
    expect(pesquisa).toContain("*Wesley*, como foi sua experiência hoje?");
    expect(registrarContatoPesquisaConfirmadoMock).toHaveBeenCalledTimes(1);
    expect(registrarContatoPesquisaConfirmadoMock).toHaveBeenCalledWith({
      telefone: "86999998888",
      origem: "avaliacao_pos_entrega",
      eventId: "ped_notif_1",
    });
  });

  test("bot pausado preserva confirmação de entrega sem pesquisa nem reserva consumida", async () => {
    redisStore.set("bot_ativo", false);
    seedPedido({ status: "saiu_entrega", tipoEntrega: "delivery" });

    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));

    expect(res.status).toBe(200);
    expect(textosEnviados().some((texto) => texto.includes("pedido foi finalizado"))).toBe(true);
    expect(textosEnviados().some((texto) => texto.includes("Avalia nossa pizza"))).toBe(false);
    expect(redisStore.has("avaliacao_enviada:ped_notif_1")).toBe(false);
    expect(registrarContatoPesquisaConfirmadoMock).not.toHaveBeenCalled();
    expect(redisStore.get("pedidos")).toEqual(expect.arrayContaining([expect.objectContaining({ status: "entregue" })]));
  });

  test("falha no envio da avaliação não cria exposição falsa no orçamento", async () => {
    fetchMock.mockImplementation(async (_url, opts) => {
      const texto = JSON.parse(String(opts?.body ?? "{}")).text ?? "";
      if (String(texto).includes("Avalia nossa pizza de 1 a 5")) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    });

    seedPedido({ tipoEntrega: "delivery", endereco: "Rua das Flores, 123", status: "saiu_entrega" });
    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));

    expect(res.status).toBe(200);
    expect(registrarContatoPesquisaConfirmadoMock).not.toHaveBeenCalled();
  });

  test("delivery e retirada em 'entregue' avisam que o pedido foi finalizado", async () => {
    seedPedido({ tipoEntrega: "delivery", endereco: "Rua das Flores, 123", status: "saiu_entrega" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));
    expect(textosEnviados()).toContain("*Wesley*, seu pedido foi finalizado! ✅🍕\n\nObrigado pela preferência. Bom apetite!");

    fetchMock.mockClear();
    seedPedido({ tipoEntrega: "retirada", endereco: "Retirada na loja", status: "saiu_entrega" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));
    expect(textosEnviados()).toContain("*Wesley*, seu pedido foi finalizado! ✅🍕\n\nObrigado pela preferência. Bom apetite!");
  });

  test("consumo no local vindo de saiu_entrega finaliza sem repetir a mensagem de pronto", async () => {
    seedPedido({ tipoEntrega: "dine_in", endereco: "Consumo no local", status: "saiu_entrega" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));
    expect(textosEnviados()).toContain("*Wesley*, seu pedido foi finalizado! ✅🍕\n\nObrigado pela preferência. Bom apetite!");
    expect(textosEnviados().filter(texto => texto.includes("está pronto"))).toHaveLength(0);
  });

  // cancelado continua notificando — mensagem preservada.
  test("cancelado: continua enviando a mensagem de cancelamento de sempre", async () => {
    seedPedido({ tipoEntrega: "delivery", endereco: "Rua das Flores, 123" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "cancelado" }));
    expect(textoEnviado()).toContain("cancelado");
  });

  // Compatibilidade pickup legado continua funcionando.
  test("retirada também funciona com tipoEntrega legado 'pickup'", async () => {
    seedPedido({ cliente: "Wesley Dutra", tipoEntrega: "pickup", endereco: "Retirada na loja" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "saiu_entrega" }));
    expect(textoEnviado()).toBe("*Wesley*, seu pedido está pronto! 🍕\n\nPode vir buscar.");
  });

  // Compatibilidade por endereco legado "Retirada na loja" continua funcionando.
  test("retirada é reconhecida pelo endereco mesmo sem tipoEntrega (pedidos antigos)", async () => {
    seedPedido({ cliente: "Wesley Dutra", endereco: "Retirada na loja" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "saiu_entrega" }));
    expect(textoEnviado()).toBe("*Wesley*, seu pedido está pronto! 🍕\n\nPode vir buscar.");
  });

  // Compatibilidade por endereco legado "Consumo no local" continua funcionando.
  test("consumo no local é reconhecido pelo endereco mesmo sem tipoEntrega, no fluxo real em_preparo -> entregue", async () => {
    seedPedido({ cliente: "Wesley Dutra", endereco: "Consumo no local", status: "em_preparo" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue" }));
    expect(textoEnviado()).toBe("*Wesley*, seu pedido está pronto! 🍽️\n\nBom apetite!");
  });

  // silent:true continua sem notificar, independente do tipo ou status.
  test("silent:true não notifica ninguém, independente do tipo ou status", async () => {
    seedPedido({ tipoEntrega: "retirada", endereco: "Retirada na loja" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "saiu_entrega", silent: true }));
    expect(nenhumaMensagemEnviada()).toBe(true);

    fetchMock.mockClear();
    seedPedido({ tipoEntrega: "dine_in", endereco: "Consumo no local", status: "em_preparo" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "entregue", silent: true }));
    expect(nenhumaMensagemEnviada()).toBe(true);
  });

  test("repetir o mesmo status não duplica a mensagem", async () => {
    seedPedido({ tipoEntrega: "delivery", status: "em_preparo" });
    await PATCH(patchRequest({ id: "ped_notif_1", status: "em_preparo" }));
    expect(nenhumaMensagemEnviada()).toBe(true);
  });

  test("falha da mensagem da cozinha preserva status e nunca envia convite isolado", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({}) });
    prepararConviteRankingMock.mockResolvedValue({
      status: "pronto",
      exposureId: "exp-nao-pode-sair",
      situacao: "progresso_estrelas",
      mensagem: "CONVITE NÃO PODE SAIR",
    });
    seedPedido({ tipoEntrega: "delivery", status: "novo" });

    const res = await PATCH(patchRequest({ id: "ped_notif_1", status: "em_preparo" }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.status).toBe("em_preparo");
    expect(data.avisoOperacional).toMatch(/mensagem ao cliente não foi enviada/i);
    expect(prepararConviteRankingMock).not.toHaveBeenCalled();
    expect(textosEnviados()).not.toContain("CONVITE NÃO PODE SAIR");
  });
});


test("Pix pago continua observando o mesmo pedido da tela do atendente até a entrega", async () => {
  vi.useFakeTimers();
  const pedido = seedPedido({
    origem: "site", tipoEntrega: "retirada", endereco: "Retirada na loja",
    status: "novo", statusToken: "token-ficticio", pagamento: "Pix",
    pixConfirmado: false, pix: { status: "pendente" },
  });
  const atualizar = vi.fn();
  const parar = iniciarAcompanhamentoCheckout({
    consultar: async () => {
      const response = await GET_STATUS_CLIENTE(new NextRequest(
        "https://teste.invalid/api/pedido-app/status?id=ped_notif_1&token=token-ficticio",
      ));
      expect(response.status).toBe(200);
      return response.json();
    },
    atualizar,
  });
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(atualizar).toHaveBeenLastCalledWith({ status: "novo", pagamentoStatus: "aguardando_pix" });
    // Mesmo registro confirmado pelo Pix, sem transação ou provedor real.
    redisStore.set("pedidos", [{ ...pedido, pixConfirmado: true, pix: { status: "confirmado" } }]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(atualizar).toHaveBeenLastCalledWith({ status: "novo", pagamentoStatus: "pago" });

    const aceite = await PATCH(patchRequest({ id: pedido.id, status: "em_preparo", silent: true }));
    expect(aceite.status).toBe(200);
    await vi.advanceTimersByTimeAsync(5000);
    expect(atualizar).toHaveBeenLastCalledWith({ status: "em_preparo", pagamentoStatus: "pago" });
    expect((redisStore.get("pedidos") as unknown[])).toHaveLength(1);

    const entrega = await PATCH(patchRequest({ id: pedido.id, status: "entregue", silent: true }));
    expect(entrega.status).toBe(200);
    await vi.advanceTimersByTimeAsync(5000);
    expect(atualizar).toHaveBeenLastCalledWith({ status: "entregue", pagamentoStatus: "pago" });
    await vi.advanceTimersByTimeAsync(15000);
    expect(atualizar).toHaveBeenCalledTimes(4);
  } finally {
    parar();
    vi.useRealTimers();
  }
});
