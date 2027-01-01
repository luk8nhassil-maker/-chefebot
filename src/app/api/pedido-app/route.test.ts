import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const efeitosPosResposta=vi.hoisted(()=>[] as Array<()=>Promise<void>>);
vi.mock("next/server",async importOriginal=>{
 const original=await importOriginal<typeof import("next/server")>();
 return {...original,after:(f:()=>Promise<void>)=>{efeitosPosResposta.push(f)}};
});

const { store, redisMock, defaultSetImpl, defaultGetImpl } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  // Respeita semântica NX real (SET NX falha se a chave já existe) — sem
  // isso, um teste de corrida com o mock passaria mesmo com um bug real de
  // "check-then-set" na rota. Extraído como função nomeada (não só inline no
  // vi.fn) para que testes que substituem temporariamente a implementação
  // (ex.: simular falha do Redis num ponto específico) consigam restaurar
  // o comportamento padrão depois, sem vazar estado para outros testes.
  const defaultSetImpl = async (key: string, value: unknown, opts?: { nx?: boolean }) => {
    if (opts?.nx && store.has(key)) return null;
    store.set(key, value);
    return "OK";
  };
  const defaultGetImpl = async (key: string) => store.get(key) ?? null;
  const redisMock = {
    get: vi.fn(defaultGetImpl),
    set: vi.fn(defaultSetImpl),
    del: vi.fn(async (key: string) => {
      const existia = store.has(key);
      store.delete(key);
      return existia ? 1 : 0;
    }),
    incr: vi.fn(async (key: string) => {
      const next = Number(store.get(key) || 0) + 1;
      store.set(key, next);
      return next;
    }),
    expire: vi.fn(async () => 1),
    sadd: vi.fn(async () => 1),
    smembers: vi.fn(async (): Promise<string[]> => []),
    // Simula os TRÊS scripts Lua reais usados pela rota, dispatch por
    // keys.length + args.length (as duas chaves de result/invalidação têm o
    // mesmo número de KEYS, mas número de ARGV diferente):
    // - 1 chave: LIBERAR_CLAIM_SE_DONO_SCRIPT — só apaga KEYS[0] se o valor
    //   atual for exatamente ARGV[0] (compare-and-delete simples).
    // - 2 chaves + 3 args: GRAVAR_RESULTADO_E_TOKEN_SCRIPT — grava
    //   KEYS[0]=registro (JSON, ARGV[0]) e KEYS[1]=token (ARGV[1]) juntos.
    // - 2 chaves + 1 arg: INVALIDAR_RESULTADO_SE_TOKEN_SCRIPT —
    //   compare-and-delete atômico da chave-token (KEYS[0]) + registro
    //   principal (KEYS[1]), devolvendo
    //   "removido"/"ja_ausente"/"incerto"/"substituido_por_outro".
    eval: vi.fn(async (_script: string, keys: string[], args: string[]): Promise<unknown> => {
      if(keys[0]?.startsWith("cliente:ultimo-endereco-entrega:v1:")){
        const atual=store.get(keys[0]) as {ordem?:number}|undefined;
        if((atual?.ordem??0)>=Number(args[0]))return 0;
        store.set(keys[0],JSON.parse(args[1]));return 1;
      }
      if (keys?.[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
        if (store.get(keys[0]) !== args[0]) return 0;
        await redisMock.set(keys[1], JSON.parse(args[1]));
        store.set(keys[2], Number(store.get(keys[2]) ?? 0) + 1);
        return 1;
      }
      if (keys.length === 2 && args.length === 3) {
        const [chaveResultado, chaveToken] = keys;
        const [registroJson, token] = args;
        store.set(chaveResultado, JSON.parse(registroJson));
        store.set(chaveToken, token);
        return 1;
      }
      if (keys.length === 2) {
        const [chaveToken, chaveResultado] = keys;
        const [tokenEsperado] = args;
        const tokenAtual = store.has(chaveToken) ? store.get(chaveToken) : undefined;
        const resultadoAtual = store.has(chaveResultado) ? store.get(chaveResultado) : undefined;
        if (tokenAtual === undefined && resultadoAtual === undefined) return "ja_ausente";
        if (resultadoAtual === undefined) {
          store.delete(chaveToken);
          return "ja_ausente";
        }
        if (tokenAtual === undefined) return "incerto";
        if (tokenAtual === tokenEsperado) {
          store.delete(chaveToken);
          store.delete(chaveResultado);
          return "removido";
        }
        return "substituido_por_outro";
      }
      const [chave] = keys;
      const [valorEsperado] = args;
      if (store.get(chave) === valorEsperado) {
        store.delete(chave);
        return 1;
      }
      return 0;
    }),
  };
  return { store, redisMock, defaultSetImpl, defaultGetImpl };
});

const { criarCobrancaPixMercadoPagoMock } = vi.hoisted(() => ({
  criarCobrancaPixMercadoPagoMock: vi.fn(),
}));

vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/mercadoPagoPix", () => ({
  criarCobrancaPixMercadoPago: criarCobrancaPixMercadoPagoMock,
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/auth")>(),
  verifyToken: async (token: string) => token === "atendente-sintetico"
    ? { username: "teste", role: "atendente" }
    : token === "admin-pix-sintetico" ? { username: "operador-pix", role: "admin" }
    : token === "dev-pix-sintetico" ? { username: "outro-operador", role: "dev" }
    : null,
}));

import { confirmarCodigo, prepararCodigo } from "@/lib/identificacaoPremio.server";
import { POST } from "./route";
import { POST as PIX_TESTE } from "../admin/pix-teste/route";
import { NOME_PIX_TESTE, ORIGEM_PIX_TESTE } from "@/lib/pixTestePrivado";
import { VERCEL_PROJECT_CHEFEBOT_OFICIAL } from "@/lib/vercelProjeto";
import { PATCH as OPERAR_PEDIDO } from "../orders/route";
import { encryptMercadoPagoToken } from "@/lib/mercadoPagoIntegracao";
import { buildPizzaCatalog } from "@/lib/catalog/pizzas";
import { buildSimpleCatalog } from "@/lib/catalog/simpleProducts";
import { MENU } from "@/lib/menu";
import { criarTokenCliente } from "@/lib/clienteAuth";
import { Ranking3Store } from "@/lib/ranking3/store";
import { transicionarPremio, type Premio } from "@/lib/ranking3/domain";
import { NextRequest } from "next/server";

function postReq(body: unknown) {
  return {
    json: async () => body,
  } as never;
}

const basePayload = {
  cliente: "Lucas Brito",
  telefone: "(99) 99999-9999",
  itens: [
    {
      kind: "simple",
      name: "Refrigerante 2L",
      detail: "",
      price: 1,
      qty: 2,
    },
  ],
  tipoEntrega: "delivery",
  bairro: "Centro",
  rua: "Rua das Flores",
  numero: "123",
  pagamento: "Pix",
};

type PedidoSalvo = {
  endereco: string;
  itens: string[];
  itensDetalhados?: unknown[];
  pix?: {
    valorEsperado?: number;
    [campo: string]: unknown;
  };
  pixConfirmado?: boolean;
  snapshotOficial?: Record<string, unknown>;
  status: string;
  statusToken: string;
  taxaEntrega?: number;
  total: number;
  troco?: string;
};

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  redisMock.set.mockImplementation(defaultSetImpl);
  redisMock.get.mockImplementation(defaultGetImpl);
  vi.unstubAllEnvs();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) }));
  criarCobrancaPixMercadoPagoMock.mockResolvedValue({
    provider: "mercadopago",
    providerPaymentId: "mp-123",
    qrCode: "pix-copia-e-cola",
    qrCodeBase64: "base64-pix",
    ticketUrl: "https://mp.test/ticket",
    idempotencyKey: "chefebot_pix_chefebot_123",
    statusOriginal: "pending",
  });
});

describe("Ranking 3 — checkout real da rota, integrações simuladas", () => {
  afterEach(() => vi.restoreAllMocks());
  const telefone = "11900000000";
  const titular = `cli_${telefone}`;
  const premioInicial: Premio = { id: "r3-2026-10-20-0-liga-1", temporadaId: "r3-2026-10-20-0", clienteId: titular, liga: 1, tetoCents: 4700, concedidoEm: "2026-11-19T06:00:00.000Z", estado: "disponivel", proximoAvisoEm: 0, revisao: 0 };
  let premio: Premio;
  const identificar = async () => {
    const c = await prepararCodigo(telefone, { nome: "Cliente Sintético", cpf: "52998224725", nascimento: "01/02/1990" });
    if (!c.ok) throw new Error(c.motivo);
    expect(await confirmarCodigo(telefone, c.ticket, c.codigo)).toEqual({ ok: true });
  };
  beforeEach(async () => {
    premio = { ...premioInicial };
    await identificar();
    vi.clearAllMocks();
    vi.stubEnv("RANKING3_ENABLED", "true");
    store.set(`perfil-cliente:${telefone}`, { telefone, clienteId: titular, nome: "Sintético" });
    vi.spyOn(Ranking3Store.prototype, "premio").mockImplementation(async () => premio);
    vi.spyOn(Ranking3Store.prototype, "transicionar").mockImplementation(async (_id, clienteId, pedidoId, evento, agora = Date.now(), tentativa) => {
      if (clienteId !== titular) throw new Error("titular incorreto");
      premio = transicionarPremio(premio, pedidoId, evento, agora, tentativa); return premio;
    });
  });
  const payload = () => ({ cliente: "Sintético", telefone, itens: [], tipoEntrega: "retirada", pagamento: "Cartao", clientRequestId: "ranking3-tentativa-sintetica-0001", premioRanking: { id: premioInicial.id, selecao: { sizeId: "size-f", flavorIds: ["flavor-presunto"] } } });
  async function req(body: unknown, autenticado = true) {
    const r = new NextRequest("http://localhost/api/pedido-app", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    if (autenticado) r.cookies.set("cliente-token", await criarTokenCliente({ clienteId: titular, telefone }));
    return r;
  }
  it("sem identificação não cria pedido nem prende o prêmio; depois de confirmar, a mesma tentativa passa", async () => {
    store.clear();
    store.set(`perfil-cliente:${telefone}`, { telefone, clienteId: titular, nome: "Sintético" });
    const r = await POST(await req(payload()));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ ok: false, code: "identificacao_premio_necessaria", motivo: "usar_premio" });
    expect(store.get("pedidos")).toBeUndefined(); expect(premio.estado).toBe("disponivel");
    await identificar();
    expect((await POST(await req(payload()))).status).toBe(200);
    expect(premio.estado).toBe("associado");
    expect(JSON.stringify(store.get("pedidos"))).not.toMatch(/52998224725|1990/);
  });
  it("quem já recebeu prêmio só faz pedido pago no site depois de preencher, uma vez", async () => {
    const pago = { cliente: "Sintético", telefone, itens: [{ kind: "pizza", name: "Pizza", price: 1, qty: 1, pizzaSelection: { sizeId: "size-f", flavorIds: ["flavor-presunto"] } }], tipoEntrega: "retirada", pagamento: "Cartao" };
    const enviar = async () => POST(await req(pago, false));
    const chaveRegistro = [...store.keys()].find((k) => /^premio:identificacao:[a-f0-9]{32}$/.test(k))!;
    const registro = store.get(chaveRegistro); store.delete(chaveRegistro);
    vi.spyOn(Ranking3Store.prototype, "carteira").mockImplementation(async (c) => (c === titular ? [{ ...premioInicial, estado: "entregue" }] : []));
    const barrado = await enviar();
    expect(barrado.status).toBe(409); expect(await barrado.json()).toMatchObject({ code: "identificacao_premio_necessaria", motivo: "ja_recebeu" });
    expect(store.get("pedidos")).toBeUndefined();
    store.set(chaveRegistro, registro);
    expect((await enviar()).status).toBe(200);
    // Quem foi punido perde os prêmios, não o direito de comprar.
    store.set(`premio:bloqueio:${telefone}`, {});
    expect((await enviar()).status).toBe(200);
  });
  it("se a consulta de identificação falhar, a compra paga segue", async () => {
    vi.spyOn(Ranking3Store.prototype, "carteira").mockRejectedValue(new Error("falha sintética"));
    store.delete([...store.keys()].find((k) => /^premio:identificacao:[a-f0-9]{32}$/.test(k))!);
    const r = await POST(await req({ cliente: "Sintético", telefone, itens: [{ kind: "pizza", name: "Pizza", price: 1, qty: 1, pizzaSelection: { sizeId: "size-f", flavorIds: ["flavor-presunto"] } }], tipoEntrega: "retirada", pagamento: "Cartao" }, false));
    expect(r.status).toBe(200);
  });
  it("cliente punido não usa prêmio, mas o pedido já criado continua recuperável", async () => {
    const body = payload();
    const a = await (await POST(await req(body))).json();
    store.set(`premio:bloqueio:${telefone}`, { situacao: "dados_errados" });
    expect((await (await POST(await req(body))).json()).pedidoId).toBe(a.pedidoId);
    premio = { ...premioInicial };
    const novo = await POST(await req({ ...body, clientRequestId: "ranking3-tentativa-sintetica-0002" }));
    expect(novo.status).toBe(403); expect(premio.estado).toBe("disponivel");
  });
  it("pizza grátis sozinha é válida; nenhum Pix real nem pontos extras", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
    const r = await POST(await req({ ...payload(), pagamento: "Pix" }));
    expect(r.status).toBe(200);
    const data = await r.json();
    expect(data.total).toBe(0); expect(data.pix).toBeUndefined();
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    expect((store.get("pedidos") as { premioRankingId: string; itensDetalhados: { price: number; qty: number }[] }[])[0]).toMatchObject({ premioRankingId: premio.id, itensDetalhados: [{ price: 0, qty: 1 }] });
    expect(premio.estado).toBe("associado");
  });
  it("mesmo número escrito com o 55 vale, fica na conta dona do prêmio e não promete pontos", async () => {
    const body = { ...payload(), telefone: `55${telefone}`, tipoEntrega: "delivery", bairro: "Centro", rua: "Rua Sintética", numero: "1", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 0, qty: 1 }] };
    const r = await POST(await req(body));
    expect(r.status).toBe(200);
    expect((store.get("pedidos") as { telefone: string }[])[0].telefone).toBe(telefone);
    expect([...store.keys()].filter((k) => k.startsWith("fidelidade:pontos:estado:"))).toEqual([]);
  });
  it("se a numeração falhar antes de criar o pedido, o prêmio não fica preso", async () => {
    redisMock.incr.mockRejectedValueOnce(new Error("Falha sintética antes da cobrança"));
    const falha = await POST(await req(payload()));
    expect(falha.status).toBe(500);
    expect(premio.estado).toBe("disponivel");
    expect(store.get("pedidos")).toBeUndefined();
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();

    expect((await POST(await req(payload()))).status).toBe(200);
    expect(premio.estado).toBe("associado");
    expect(store.get("pedidos")).toHaveLength(1);
  });

  it("retry da MESMA tentativa devolve o mesmo pedido sem duplicar", async () => {
    const body = payload();
    const a = await (await POST(await req(body))).json();
    const b = await (await POST(await req(body))).json();
    expect(a.ok).toBe(true); expect(b.pedidoId).toBe(a.pedidoId);
    expect(store.get("pedidos")).toHaveLength(1);
  });
  it("segunda tentativa não pode consumir direito já associado", async () => {
    expect((await POST(await req(payload()))).status).toBe(200);
    expect((await POST(await req({ ...payload(), clientRequestId: "ranking3-outra-tentativa-0002" }))).status).toBe(409);
    expect(store.get("pedidos")).toHaveLength(1);
  });
  const cancelarNoPainel = (id: string, atendente = true) => {
    const r = new NextRequest("http://localhost/api/orders", {
      method: "PATCH", body: JSON.stringify({ id, status: "cancelado" }),
      headers: { "Content-Type": "application/json" },
    });
    if (atendente) r.cookies.set("auth-token", "atendente-sintetico");
    return OPERAR_PEDIDO(r);
  };

  it("somente o cancelamento efetivo devolve o mesmo prêmio uma vez e permite novo pedido grátis", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
    const original = { ...payload(), pagamento: "Pix" };
    const primeiro = await (await POST(await req(original))).json();
    expect(primeiro).toMatchObject({ ok: true, total: 0 });

    // O painel só recebe a solicitação do cliente. O direito permanece vinculado.
    await redisMock.set("pedidos", (store.get("pedidos") as PedidoSalvo[]).map((p) => ({ ...p, cancelamentoSolicitado: true })));
    expect((await cancelarNoPainel(primeiro.pedidoId, false)).status).toBe(401);
    expect(premio.estado).toBe("associado");
    expect((await POST(await req({ ...original, clientRequestId: "ranking3-nova-tentativa-sintetica-0002" }))).status).toBe(409);

    const cancelado = await cancelarNoPainel(primeiro.pedidoId);
    expect(cancelado.status).toBe(200);
    const canceladoBody = await cancelado.json();
    expect(canceladoBody).toMatchObject({ status: "cancelado", cancelamentoSolicitado: false });
    expect(canceladoBody.avisoOperacional ?? "").not.toContain("status do presente ainda");

    expect(premio).toMatchObject({ id: premioInicial.id, clienteId: titular, estado: "disponivel", ultimoCancelamentoPedidoId: primeiro.pedidoId });
    expect(premio.pedidoId).toBeUndefined();
    const restaurado = { ...premio };
    expect((await cancelarNoPainel(primeiro.pedidoId)).status).toBe(200);
    expect(premio).toEqual(restaurado);
    const novo = await (await POST(await req({ ...original, clientRequestId: "ranking3-nova-tentativa-sintetica-0002" }))).json();
    expect(novo).toMatchObject({ ok: true, total: 0 });
    expect(novo.pedidoId).not.toBe(primeiro.pedidoId);
    expect(premio).toMatchObject({ id: premioInicial.id, estado: "associado", pedidoId: novo.pedidoId });
    expect(store.get("pedidos")).toHaveLength(2);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
  });

  const enderecoPremio = () => ({ ...payload(), tipoEntrega: "delivery", bairro: "Centro", rua: "Rua Sintética", numero: "1" });
  it("prêmio entregue com taxa zero não gera Pix nem exige outro pagamento", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
    store.set("cardapio", { neighborhoods: [{ name: "Centro", fee: 0 }] });
    const r = await POST(await req({ ...enderecoPremio(), taxaEntregaVista: 0, pagamento: "Prêmio (sem cobrança)" }));
    expect(r.status).toBe(200);
    const data = await r.json();
    expect(data).toMatchObject({ ok: true, total: 0 });
    expect(data.pix).toBeUndefined();
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    const salvo = (store.get("pedidos") as PedidoSalvo[])[0];
    expect(salvo).toMatchObject({ pagamento: "Prêmio (sem cobrança)" });
    expect(salvo.taxaEntrega ?? 0).toBe(0);
  });
  it("entrega do prêmio cobra só a taxa oficial, sem cobrar a pizza", async () => {
    const taxa = MENU.neighborhoods.find((n) => n.name === "Centro")!.fee;
    const r = await POST(await req({ ...enderecoPremio(), taxaEntregaVista: taxa, pagamento: "Cartao" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, total: taxa });
    expect((store.get("pedidos") as PedidoSalvo[])[0]).toMatchObject({ taxaEntrega: taxa, total: taxa, itensDetalhados: [{ price: 0, qty: 1 }] });
  });
  it("Pix de entrega do prêmio usa somente o valor da taxa e não duplica", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
    const taxa = MENU.neighborhoods.find((n) => n.name === "Centro")!.fee;
    const body = { ...enderecoPremio(), taxaEntregaVista: taxa, pagamento: "Pix", email: "teste@example.com" };
    const primeira = await POST(await req(body));
    expect(primeira.status).toBe(200);
    const resposta = await primeira.json();
    expect(resposta).toMatchObject({ total: taxa, pix: { provider: "mercadopago" } });
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledWith(expect.objectContaining({ valorEsperado: taxa }));
    const repeticao = await (await POST(await req(body))).json();
    expect(repeticao.pedidoId).toBe(resposta.pedidoId);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
  });
  it("endereço incompleto ou valor exibido antigo não consomem o presente", async () => {
    const semRua = await POST(await req({ ...enderecoPremio(), rua: "" }));
    expect(semRua.status).toBe(400); expect(premio.estado).toBe("disponivel");
    const taxaAntiga = await POST(await req({ ...enderecoPremio(), taxaEntregaVista: 999 }));
    expect(taxaAntiga.status).toBe(409); expect(premio.estado).toBe("disponivel");
    expect(store.get("pedidos")).toBeUndefined(); expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
  });
  it("delivery cobra só a taxa normal mais extras opcionais a preço oficial", async () => {
    const body = { ...payload(), tipoEntrega: "delivery", bairro: "Centro", rua: "Rua Sintética", numero: "1", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 0, qty: 1 }] };
    const r = await POST(await req(body));
    expect(r.status).toBe(200);
    const pedido = (store.get("pedidos") as PedidoSalvo[])[0];
    expect(pedido.taxaEntrega).toBe(MENU.neighborhoods.find((n) => n.name === "Centro")!.fee);
    expect(pedido.total).toBe(15 + pedido.taxaEntrega!);
  });
  it.each([
    ["sem sessão", {}, false, 401],
    ["telefone alheio", { telefone: "11900000001" }, true, 403],
    ["sem idempotência", { clientRequestId: undefined }, true, 400],
    ["tamanho adulterado", { premioRanking: { id: premioInicial.id, selecao: { sizeId: "size-g", flavorIds: ["flavor-presunto"] } } }, true, 400],
    ["sabor acima do teto", { premioRanking: { id: premioInicial.id, selecao: { sizeId: "size-f", flavorIds: ["flavor-calabresa"] } } }, true, 400],
    ["preço gratuito injetado", { itens: [{ kind: "pizza", price: 0, qty: 1, premioRankingId: premioInicial.id }] }, true, 400],
  ])("bloqueia %s no servidor", async (_caso, extra, autenticado, status) => {
    const resposta = await POST(await req({ ...payload(), ...(extra as object) }, autenticado as boolean));
    expect(resposta.status).toBe(status); expect(store.get("pedidos")).toBeUndefined();
  });
  it("sabor esgotado mantém o prêmio disponível", async () => {
    store.set("esgotados", ["Presunto"]);
    expect((await POST(await req(payload()))).status).toBe(400);
    expect(premio.estado).toBe("disponivel");
  });
  it("não aceita 'sem cobrança' para taxa ou extras pagos", async () => {
    const r = await POST(await req({ ...payload(), tipoEntrega: "delivery", bairro: "Centro", rua: "Rua Sintética", numero: "1", pagamento: "Prêmio (sem cobrança)" }));
    expect(r.status).toBe(400); expect(store.get("pedidos")).toBeUndefined(); expect(premio.estado).toBe("disponivel");
  });
  it("falha depois do vínculo preserva identidade e recupera sem outro pedido", async () => {
    const body = payload();
    let falhou = false;
    redisMock.set.mockImplementation(async (key, value, opts) => {
      if (key === "pedidos" && !falhou) { falhou = true; throw new Error("Redis indisponível na persistência"); }
      return defaultSetImpl(key, value, opts);
    });
    const primeira = await POST(await req(body));
    expect(primeira.status).toBe(500); expect(premio.estado).toBe("associado");
    redisMock.set.mockImplementation(defaultSetImpl);
    expect((await POST(await req(body))).status).toBe(200);
    expect(store.get("pedidos")).toHaveLength(1);
  });
});

describe("POST /api/pedido-app", () => {
  it.runIf(process.env.CHEFEBOT_CAPACITY_BENCH === "1")("mede criação isolada de 50, 100 e 200 pedidos concorrentes", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
    for (const total of [50, 100, 200]) {
      store.clear();
      const inicio = performance.now();
      const resultados = await Promise.all(Array.from({ length: total }, async (_, indice) => {
        const comeco = performance.now();
        const resposta = await POST(postReq({
          ...basePayload,
          pagamento: "Dinheiro",
          troco: "Sem troco",
          telefone: `119${String(indice).padStart(8, "0")}`,
          clientRequestId: `capacity-benchmark-${total}-${indice}`,
        }));
        const body = await resposta.json();
        return { status: resposta.status, pedidoId: body.pedidoId as string | undefined, latenciaMs: performance.now() - comeco };
      }));
      const latencias = resultados.map((r) => r.latenciaMs).sort((a, b) => a - b);
      const pedidos = (store.get("pedidos") as Array<{ id: string }> | undefined) ?? [];
      const ids = resultados.map((r) => r.pedidoId).filter(Boolean);
      console.log(JSON.stringify({
        benchmark: "pedido-app-isolado",
        total,
        persistidos: pedidos.length,
        sucessos: resultados.filter((r) => r.status === 200).length,
        duplicados: ids.length - new Set(ids).size,
        mediaMs: Math.round(latencias.reduce((a, b) => a + b, 0) / total),
        p95Ms: Math.round(latencias[Math.ceil(total * 0.95) - 1]),
        duracaoMs: Math.round(performance.now() - inicio),
      }));
      expect(resultados.every((r) => r.status === 200)).toBe(true);
      expect(pedidos).toHaveLength(total);
      expect(new Set(ids).size).toBe(total);
    }
  }, 30_000);
  it("rejeita delivery sem bairro", async () => {
    const res = await POST(postReq({
      ...basePayload,
      bairro: "",
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita delivery sem rua", async () => {
    const res = await POST(postReq({
      ...basePayload,
      rua: "",
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita delivery sem numero", async () => {
    const res = await POST(postReq({
      ...basePayload,
      numero: "",
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita dinheiro sem escolher troco", async () => {
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Dinheiro",
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("aceita dinheiro com Sem troco", async () => {
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Dinheiro",
      troco: "Sem troco",
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].troco).toBe("Sem troco");
  });

  it("aceita dinheiro com valor de troco", async () => {
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Dinheiro",
      troco: "50",
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].troco).toBe("50");
  });

  it("aceita Pix sem troco", async () => {
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Pix",
      troco: undefined,
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].troco).toBeUndefined();
  });

  it("PIX_PROVIDER ausente nao chama Mercado Pago", async () => {
    const res = await POST(postReq(basePayload));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    expect(data.pix).toBeUndefined();
  });

  it("Pix manual retorna chave, beneficiario, WhatsApp e token publico de status", async () => {
    store.set("config:pizzaria", {
      nomePizzaria: "Chefe da Pizza",
      chavePix: "99974000691",
      nomeTitularPix: "Kellyne Pizzaria",
      whatsappPizzaria: "(99) 97400-0691",
    });

    const res = await POST(postReq(basePayload));
    const data = await res.json();
    const pedidos = store.get("pedidos") as PedidoSalvo[];

    expect(res.status).toBe(200);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    expect(typeof data.statusToken).toBe("string");
    expect(pedidos[0].statusToken).toBe(data.statusToken);
    expect(data.pix).toMatchObject({
      provider: "manual",
      chavePix: "99974000691",
      beneficiario: "Kellyne Pizzaria",
      whatsappPizzaria: "5599974000691",
      valorEsperado: 33,
    });
    expect(data.pix.copiaECola).toContain("99974000691");
    expect(data.pix.copiaECola).toMatch(/6304[0-9A-F]{4}$/);
  });

  it("PIX_PROVIDER diferente de mercadopago nao chama Mercado Pago", async () => {
    vi.stubEnv("PIX_PROVIDER", "manual");

    const res = await POST(postReq(basePayload));

    expect(res.status).toBe(200);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
  });

  it("PIX_PROVIDER mercadopago com Pix puro chama adaptador e salva dados do provider", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");

    const res = await POST(postReq({ ...basePayload, email: "cliente@example.com" }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledWith(expect.objectContaining({
      pedidoId: expect.any(String),
      txid: expect.stringMatching(/^chefebot_/),
      valorEsperado: 33,
      clienteNome: "Lucas Brito",
      payerEmail: "cliente@example.com",
    }));
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].pix).toMatchObject({
      provider: "mercadopago",
      providerPaymentId: "mp-123",
      qrCode: "pix-copia-e-cola",
      qrCodeBase64: "base64-pix",
      ticketUrl: "https://mp.test/ticket",
      idempotencyKey: "chefebot_pix_chefebot_123",
      status: "pendente",
      valorEsperado: 33,
    });
    expect(pedidos[0].pixConfirmado).toBeUndefined();
    expect(pedidos[0].status).toBe("novo");
    expect(data.pix).toEqual({
      provider: "mercadopago",
      qrCode: "pix-copia-e-cola",
      ticketUrl: "https://mp.test/ticket",
      valorEsperado: 33,
    });
    expect(data.pix).not.toHaveProperty("qrCodeBase64");
  });

  it("integracao Mercado Pago ativa no painel admin chama adaptador sem depender de PIX_PROVIDER", async () => {
    store.set("integracao:mercadopago", {
      provider: "mercadopago",
      enabled: true,
      accessTokenEncrypted: encryptMercadoPagoToken("token-painel-admin"),
      accessTokenLast4: "dmin",
      payerEmailFallback: "loja@example.com",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const res = await POST(postReq(basePayload));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledWith(expect.objectContaining({
      accessTokenOverride: "token-painel-admin",
      payerEmailFallbackOverride: "loja@example.com",
    }));
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].pix).toMatchObject({ provider: "mercadopago", qrCode: "pix-copia-e-cola" });
    expect(data.pix).toMatchObject({ provider: "mercadopago", qrCode: "pix-copia-e-cola" });
  });

  it("PIX_PROVIDER mercadopago com Pix hibrido usa somente pix.valorEsperado", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");

    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Pix (R$ 20,00) + Dinheiro (R$ 13,00)",
      troco: "20",
    }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledWith(expect.objectContaining({
      valorEsperado: 20,
    }));
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].total).toBe(33);
    expect(pedidos[0].pix?.valorEsperado).toBe(20);
    expect(data.pix.valorEsperado).toBe(20);
  });

  it("rejeita hibrido Pix + Dinheiro sem informar troco", async () => {
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Pix (R$ 20,00) + Dinheiro (R$ 13,00)",
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("aceita hibrido Pix + Dinheiro com troco valido sobre a parte em dinheiro", async () => {
    // total 33 (2x Refrigerante 2L + taxa Centro), parte em dinheiro = 13
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Pix (R$ 20,00) + Dinheiro (R$ 13,00)",
      troco: "20",
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].troco).toBe("20");
  });

  it("rejeita hibrido Pix + Dinheiro com troco menor que a parte em dinheiro", async () => {
    // parte em dinheiro = 13, troco para 10 é insuficiente
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Pix (R$ 20,00) + Dinheiro (R$ 13,00)",
      troco: "10",
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("aceita hibrido Pix + Dinheiro com Sem troco", async () => {
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Pix (R$ 20,00) + Dinheiro (R$ 13,00)",
      troco: "Sem troco",
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].troco).toBe("Sem troco");
  });

  it("erro do Mercado Pago salva pedido com fallback Pix atual", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
    criarCobrancaPixMercadoPagoMock.mockRejectedValue(new Error("mp fora"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const res = await POST(postReq(basePayload));
    const data = await res.json();

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].pix).toMatchObject({
      txid: expect.stringMatching(/^chefebot_/),
      valorEsperado: 33,
      status: "pendente",
    });
    expect(pedidos[0].pix?.provider).toBeUndefined();
    expect(pedidos[0].pixConfirmado).toBeUndefined();
    expect(pedidos[0].status).toBe("novo");
    expect(data.pix).toBeUndefined();
    warnSpy.mockRestore();
  });

  it("pedido sem Pix nao chama Mercado Pago", async () => {
    vi.stubEnv("PIX_PROVIDER", "mercadopago");

    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Cartao",
    }));

    expect(res.status).toBe(200);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].pix).toBeUndefined();
    expect(pedidos[0].status).toBe("novo");
  });

  it("aceita cartao sem troco", async () => {
    const res = await POST(postReq({
      ...basePayload,
      pagamento: "Cartao",
      troco: undefined,
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].troco).toBeUndefined();
  });

  it("recalcula item simples com preco oficial do servidor quando o browser manda preco manipulado", async () => {
    const res = await POST(postReq(basePayload));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].itens).toEqual(["2x Refrigerante 2L"]);
    expect(pedidos[0].taxaEntrega).toBe(3);
    expect(pedidos[0].total).toBe(33);
  });

  it("recalcula pizza com tamanho e borda oficiais mais taxa de entrega", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [
        {
          kind: "pizza",
          name: "Pizza G",
          detail: "Calabresa · borda Catupiry",
          price: 1,
          qty: 1,
        },
      ],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].itens).toEqual(["Pizza G Calabresa · borda Catupiry"]);
    expect(pedidos[0].taxaEntrega).toBe(3);
    expect(pedidos[0].total).toBe(63);
  });

  it("retirada nao cobra taxa e ainda ignora preco manipulado", async () => {
    const res = await POST(postReq({
      ...basePayload,
      tipoEntrega: "retirada",
      bairro: undefined,
      rua: undefined,
      numero: undefined,
      pagamento: "Dinheiro",
      troco: "50",
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].endereco).toBe("Retirada na loja");
    expect(pedidos[0].taxaEntrega).toBeUndefined();
    expect(pedidos[0].total).toBe(30);
    expect(pedidos[0].troco).toBe("50");
  });

  it("consumo no local nao cobra taxa e ainda ignora preco manipulado", async () => {
    const res = await POST(postReq({
      ...basePayload,
      tipoEntrega: "dine_in",
      bairro: undefined,
      rua: undefined,
      numero: undefined,
      pagamento: "Cartao",
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].endereco).toBe("Consumo no local");
    expect(pedidos[0].taxaEntrega).toBeUndefined();
    expect(pedidos[0].total).toBe(30);
  });


  it("aceita lanche simples com preco oficial mesmo se o browser manda preco manipulado", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "X-Burguer", detail: "", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].itens).toEqual(["X-Burguer"]);
    expect(pedidos[0].total).toBe(18);
  });

  it("aceita suco com leite usando preco oficial mais adicional mesmo se o browser manda preco manipulado", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Caja", detail: "Com leite", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].itens).toEqual(["Caja Com leite"]);
    expect(pedidos[0].taxaEntrega).toBe(3);
    expect(pedidos[0].total).toBe(11);
  });

  it("aceita suco sem leite usando preco base oficial", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Caja", detail: "Sem leite", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].itens).toEqual(["Caja Sem leite"]);
    expect(pedidos[0].total).toBe(10);
  });

  it("rejeita suco com detail invalido", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Caja", detail: "Pouco leite", price: 8, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });
  it("aceita macarronada P com preco oficial mesmo se o browser manda preco manipulado", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Macarronada de Carne", detail: "Tamanho P", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].itens).toEqual(["Macarronada de Carne Tamanho P"]);
    expect(pedidos[0].taxaEntrega).toBe(3);
    expect(pedidos[0].total).toBe(31);
  });

  it("aceita macarronada M e G com precos oficiais", async () => {
    const resM = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Macarronada de Frango", detail: "Tamanho M", price: 1, qty: 1 }],
    }));
    expect(resM.status).toBe(200);
    expect((store.get("pedidos") as PedidoSalvo[])[0].total).toBe(43);

    store.clear();
    const resG = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Macarronada de Frango", detail: "Tamanho G", price: 1, qty: 1 }],
    }));
    expect(resG.status).toBe(200);
    expect((store.get("pedidos") as PedidoSalvo[])[0].total).toBe(53);
  });

  it("rejeita macarronada sem tamanho", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Macarronada de Carne", detail: "", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita macarronada com tamanho invalido", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Macarronada de Carne", detail: "Tamanho X", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });
  it("aceita calzone com 1 sabor salgado usando preco oficial do cardapio", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].itens).toEqual(["Calzone Sabor: Calabresa"]);
    expect(pedidos[0].total).toBe(38);
  });

  it("aceita calzone com sabor doce — mesma lista de sabores da pizza, nao um subconjunto proprio", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Chocolate", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoSalvo[];
    expect(pedidos[0].total).toBe(38);
  });

  it("rejeita calzone adulterado com 2 sabores (meio a meio nao existe para calzone)", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa / Portuguesa", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita calzone sem sabor", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita calzone com sabor inventado (fora da lista oficial de sabores)", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Sabor Que Nao Existe", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita item que nao existe no cardapio oficial", async () => {
    const res = await POST(postReq({
      ...basePayload,
      itens: [{ kind: "simple", name: "Produto Fake", detail: "", price: 1, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });
});

describe("POST /api/pedido-app — idempotência (Modo Sobrevivência)", () => {
  // Todo clientRequestId de teste tem >=16 caracteres — o mínimo exigido por
  // sanitizeClientRequestId (proteção contra força bruta/baixa entropia).

  function chaveClaim(id: string) {
    return `survival:idempotencia:pedido:${id}:claim`;
  }
  function chaveResultado(id: string) {
    return `survival:idempotencia:pedido:${id}:result`;
  }

  it("[cenário 1] primeiro pedido é criado normalmente, com a flag ligada e clientRequestId válido", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
    const clientRequestId = "primeiro-pedido-normal-001";
    const res = await POST(postReq({ ...basePayload, clientRequestId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.pedidoId).toBeTruthy();
    expect((store.get("pedidos") as unknown[]).length).toBe(1);
    // O claim é liberado ao final (best-effort) — o registro durável de
    // resultado é a única fonte que sobra, nunca o claim.
    expect(store.has(chaveClaim(clientRequestId))).toBe(false);
    expect(store.has(chaveResultado(clientRequestId))).toBe(true);
  });

  it("com a flag desligada (padrão), clientRequestId é ignorado e dois envios criam dois pedidos", async () => {
    const payload = { ...basePayload, clientRequestId: "retry-abc123456789012" };
    const r1 = await POST(postReq(payload));
    const r2 = await POST(postReq(payload));
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const body1 = await r1.json();
    const body2 = await r2.json();
    expect(body1.pedidoId).not.toBe(body2.pedidoId);
    expect((store.get("pedidos") as unknown[]).length).toBe(2);
  });

  it("checkout web protege o reenvio de Pix mesmo com o modo global desligado", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "false");
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
    const payload = { ...basePayload, pagamento: "Pix", email: "cliente@example.com", clientRequestId: "web-checkout-".concat("1ab5".repeat(8)) };
    const primeira = await POST(postReq(payload));
    expect(primeira.status).toBe(200);
    const segunda = await POST(postReq(payload));
    expect(segunda.status).toBe(200);
    const a = await primeira.json();
    const b = await segunda.json();
    expect(b.pedidoId).toBe(a.pedidoId);
    expect(b.pix).toEqual(a.pix);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
    expect((store.get("pedidos") as unknown[])).toHaveLength(1);
  });

  it("[cenário 2/3] reenviar o mesmo clientRequestId + mesmo payload (retry após timeout de rede) devolve o pedido já criado, reconstruído a partir do dado FRESCO, sem duplicar", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
    const payload = { ...basePayload, clientRequestId: "retry-abc123456789012" };

    const r1 = await POST(postReq(payload));
    expect(r1.status).toBe(200);
    const body1 = await r1.json();
    expect((store.get("pedidos") as unknown[]).length).toBe(1);

    // Muda a config da pizzaria ENTRE a criação original e o retry — prova
    // que a resposta do retry é reconstruída na hora (nunca um Pix/valor
    // cacheado às cegas, ver ponto 6 da revisão): o novo whatsappPizzaria
    // deve aparecer no Pix reconstruído.
    store.set("config:pizzaria", { chavePix: "nova-chave-pix", nomeTitularPix: "Novo Titular", whatsappPizzaria: "5599888887777" });

    // Simula o cliente reenviando porque não recebeu a resposta original
    // (timeout do fetch) — mesmo clientRequestId, mesmo payload.
    const r2 = await POST(postReq(payload));
    expect(r2.status).toBe(200);
    const body2 = await r2.json();

    expect(body2.pedidoId).toBe(body1.pedidoId);
    expect(body2.numero).toBe(body1.numero);
    expect(body2.statusToken).toBe(body1.statusToken);
    expect(body2.total).toBe(body1.total);
    expect((store.get("pedidos") as unknown[]).length).toBe(1);
  });

  it("[cenário 6] duas requisições com o MESMO clientRequestId chegando simultaneamente nunca criam dois pedidos (claim atômico SET NX)", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
    const payload = { ...basePayload, clientRequestId: "concorrencia-simultanea-x1" };

    const [r1, r2] = await Promise.all([POST(postReq(payload)), POST(postReq(payload))]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const body1 = await r1.json();
    const body2 = await r2.json();
    // A requisição que perdeu a corrida pelo claim nunca cria um pedido —
    // ou recebe o mesmo resultado (via polling) ou um 409 pedindo para
    // aguardar; neste teste a criação é rápida o bastante (só mocks, sem
    // timers reais no caminho feliz) para o polling encontrar o resultado.
    expect(body1.pedidoId).toBe(body2.pedidoId);
    expect((store.get("pedidos") as unknown[]).length).toBe(1);
  }, 10_000);

  describe("[ponto 1] claim com resultado incerto — nunca prossegue sem proteção", () => {
    it("SET NX do claim lança exceção (pode ou não ter aplicado no servidor): NÃO cria pedido, devolve resposta recuperável 503", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "claim-timeout-no-set-nx-1";
      redisMock.set.mockImplementationOnce(async () => {
        throw new Error("Timeout de rede (simulado) — resultado do SET NX desconhecido");
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));

      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.unresolved).toBe(true);
      expect(store.get("pedidos")).toBeUndefined();
      expect(store.has(chaveResultado(clientRequestId))).toBe(false);
    });

    it("SET NX retorna null (chave já existe) e o GET seguinte falha: NÃO cria pedido, devolve resposta recuperável 503", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "claim-existe-get-falha-1";
      // Simula que já existe uma reivindicação (SET NX vai falhar
      // naturalmente), e o GET de inspeção subsequente lança.
      store.set(chaveClaim(clientRequestId), "algum-dono::" + "a".repeat(64));
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === chaveClaim(clientRequestId)) throw new Error("Redis indisponível (simulado) — leitura do claim");
        return defaultGetImpl(key);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));

      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.unresolved).toBe(true);
      expect(store.get("pedidos")).toBeUndefined();
    });

    it("leitura do resultado durável (fast path) falha: NÃO cria pedido, devolve resposta recuperável 503", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "leitura-resultado-falha-1";
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === chaveResultado(clientRequestId)) throw new Error("Redis indisponível (simulado) — leitura do resultado");
        return defaultGetImpl(key);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));

      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.unresolved).toBe(true);
      expect(store.get("pedidos")).toBeUndefined();
    });

    it("distingue claramente 'claim de outra execução' (409, mesmo fingerprint, ainda processando) de 'resultado incerto' (503)", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "distincao-incerto-vs-processando-1";
      const fingerprintPlaceholder = "0".repeat(64); // valor arbitrário só para o formato

      // "outra execução possui o claim" — formato válido, sem erro de leitura.
      store.set(chaveClaim(clientRequestId), `outro-dono::${fingerprintPlaceholder}`);
      // Fingerprint real desta tentativa não bate com o placeholder acima —
      // portanto é tratado como CONFLITO (409 genérico), não "processando".
      const resConflito = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(resConflito.status).toBe(409);
      const bodyConflito = await resConflito.json();
      expect(bodyConflito.unresolved).toBeUndefined();
    });
  });

  describe("[ponto 2] fingerprint vincula a idempotência ao conteúdo real da tentativa", () => {
    const clientRequestId = "mesmo-id-payloads-diferentes-1";

    it("mesmo ID + mesmo payload: tratado como retry legítimo", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("mesmo ID + cliente diferente: 409 genérico, sem duplicar, sem vazar dado do pedido anterior", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      await POST(postReq({ ...basePayload, clientRequestId }));
      const res = await POST(postReq({ ...basePayload, clientRequestId, cliente: "Outra Pessoa" }));
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(Object.keys(body).sort()).toEqual(["error", "ok"]);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("mesmo ID + itens diferentes: 409 genérico, sem duplicar", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      await POST(postReq({ ...basePayload, clientRequestId }));
      const res = await POST(postReq({
        ...basePayload,
        clientRequestId,
        itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 1, qty: 5 }],
      }));
      expect(res.status).toBe(409);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("mesmo ID + endereço diferente: 409 genérico, sem duplicar", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      await POST(postReq({ ...basePayload, clientRequestId }));
      const res = await POST(postReq({ ...basePayload, clientRequestId, numero: "999" }));
      expect(res.status).toBe(409);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("mesmo ID + forma de pagamento diferente: 409 genérico, sem duplicar", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      await POST(postReq({ ...basePayload, clientRequestId }));
      const res = await POST(postReq({ ...basePayload, clientRequestId, pagamento: "Dinheiro", troco: "Sem troco" }));
      expect(res.status).toBe(409);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });
  });

  describe("[ponto 3] TTL separado do claim e do resultado + ownerToken", () => {
    it("execução antiga nunca apaga uma reivindicação nova (compare-and-delete por ownerToken)", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "execucao-antiga-nao-apaga-1";

      // Força a persistência do pedido a falhar DEPOIS do claim adquirido,
      // para a rota tentar liberar (apagar) o claim no caminho de erro.
      redisMock.set.mockImplementation(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (key === "pedidos") throw new Error("Redis indisponível (simulado) — persistência");
        return defaultSetImpl(key, value, opts);
      });

      // No exato momento em que a rota chamaria o EVAL para liberar o claim,
      // simula que OUTRA execução (TTL já expirado) reivindicou a mesma
      // chave com um ownerToken diferente — o compare-and-delete real,
      // rodando contra o Redis de verdade, veria exatamente essa foto.
      //
      // Intercepta especificamente o EVAL de liberação do CLAIM (1 chave =
      // chaveClaim) — nunca "o próximo EVAL qualquer": a persistência agora
      // passa pelo lock GLOBAL de "pedidos" (mutarPedidos), cuja própria
      // liberação atômica (outro EVAL de 1 chave) acontece ANTES deste, no
      // `finally` do helper — interceptar cegamente o primeiro EVAL pegaria
      // o lock global, não o claim.
      const valorNovoDono = "novo-dono-token::" + "f".repeat(64);
      const chaveClaimId = chaveClaim(clientRequestId);
      const evalOriginal = redisMock.eval.getMockImplementation()!;
      redisMock.eval.mockImplementation(async (_script: string, keys: string[], args: string[]) => {
        if (keys.length === 1 && keys[0] === chaveClaimId) {
          store.set(keys[0], valorNovoDono);
          if (store.get(keys[0]) === args[0]) {
            store.delete(keys[0]);
            return 1;
          }
          return 0;
        }
        return evalOriginal(_script, keys, args);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(res.status).toBe(500);
      // A chave do "novo dono" continua intacta — a execução antiga NÃO
      // conseguiu apagá-la nem sobrescrevê-la.
      expect(store.get(chaveClaim(clientRequestId))).toBe(valorNovoDono);
    });

    it("claim ausente (TTL já expirado / execução anterior nunca reivindicou) permite que uma tentativa nova reivindique e crie o pedido normalmente", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "claim-expirado-retry-legitimo-1";
      // Nenhum claim nem resultado pré-existentes — equivalente ao estado
      // depois de um TTL expirado sem que nada tenha sido finalizado.
      const res = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("nenhuma duplicidade e nenhum bloqueio de 24h: depois de concluído, o claim é liberado (não fica até o TTL do resultado)", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "sem-bloqueio-24h-1";
      await POST(postReq({ ...basePayload, clientRequestId }));
      expect(store.has(chaveClaim(clientRequestId))).toBe(false);
      expect(store.has(chaveResultado(clientRequestId))).toBe(true);
    });
  });

  describe("[ponto 4] rollback do resgate libera a idempotência corretamente", () => {
    // O teste completo (reserva válida + confirmarResgatePontos falhando
    // DEPOIS da persistência + retry legítimo criando um pedido novo) exige
    // a infraestrutura de fidelidade por pontos já montada em
    // route.resgate.test.ts (reserva real, config real) — ver o teste
    // "[Modo Sobrevivência] falha ao confirmar resgate libera claim e
    // resultado de idempotência — retry legítimo cria um pedido novo" nesse
    // arquivo. Aqui, cobrimos o caso mais simples (resgateId inválido, sem
    // reserva) que já comprova, por si só, que nenhuma chave de idempotência
    // é tocada quando a validação rejeita ANTES do claim (reforça o ponto 7).
    it("resgateId sem reserva válida é rejeitado antes do claim: nenhuma chave de idempotência é criada", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "rollback-resgate-sem-reserva-1";
      const payload = { ...basePayload, clientRequestId, resgateId: "resgate-inexistente-simulado" };
      const res = await POST(postReq(payload));
      expect(res.status).toBe(400);
      expect(store.has(chaveClaim(clientRequestId))).toBe(false);
      expect(store.has(chaveResultado(clientRequestId))).toBe(false);
    });
  });

  describe("[ponto 5] recuperação após persistência — nunca um 500 cru quando o pedido já existe", () => {
    it("pedido persistido + getConfigPix falha depois: resposta ainda é ok:true, sinalizada como degradada, sem duplicar", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "config-pix-falha-depois-1";
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === "config:pizzaria") throw new Error("Redis indisponível (simulado) — config pix");
        return defaultGetImpl(key);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.degradado).toBe(true);
      expect(body.pedidoId).toBeTruthy();
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("falha secundária totalmente inesperada depois de persistir (exceção não tratada): catch externo devolve confirmação recuperável, nunca 500 cru", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "falha-inesperada-pos-persistir-1";
      // Simula uma falha inesperada em qualquer passo posterior à
      // persistência (ex.: notificação push) que escape de seu próprio
      // try/catch — aqui, forçando o fetch (usado só depois de persistir)
      // a lançar de um jeito que escaparia de um catch mal colocado não
      // existe hoje; em vez disso, simula-se diretamente via getConfigPix
      // lançando algo que não é um Error comum (edge case de log sanitizado).
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === "config:pizzaria") throw "falha nao padrao (nao é instancia de Error)";
        return defaultGetImpl(key);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.degradado).toBe(true);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("retry recupera o mesmo pedido (pedidoId/numero/statusToken) mesmo depois de uma resposta degradada", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "retry-recupera-apos-degradado-1";
      redisMock.get.mockImplementationOnce(async (key: string) => {
        if (key === "config:pizzaria") throw new Error("Redis indisponível (simulado)");
        return defaultGetImpl(key);
      });
      // A implementação acima só falha na 1ª chamada a redis.get — mas
      // config:pizzaria pode não ser a 1ª chamada; para garantir a falha
      // apenas na config, usamos mockImplementation completo:
      redisMock.get.mockImplementation(async (key: string) => {
        // A config é lida mais de uma vez por pedido (horário e Pix).
        if (key === "config:pizzaria" && !store.get("__config_voltou__")) {
          throw new Error("Redis indisponível (simulado) — durante toda a 1ª tentativa");
        }
        return defaultGetImpl(key);
      });

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body1 = await r1.json();
      expect(body1.degradado).toBe(true);

      store.set("__config_voltou__", true);
      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body2 = await r2.json();
      expect(body2.pedidoId).toBe(body1.pedidoId);
      expect(body2.numero).toBe(body1.numero);
      expect(body2.statusToken).toBe(body1.statusToken);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });
  });

  describe("[ponto 6] nunca cacheia Pix cegamente por 24h", () => {
    it("o registro durável de idempotência nunca contém total nem pix — só pedidoId/numero/statusToken", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "resultado-sem-pix-cacheado-1";
      await POST(postReq({ ...basePayload, clientRequestId }));
      const registro = store.get(chaveResultado(clientRequestId)) as Record<string, unknown>;
      expect(registro).not.toHaveProperty("total");
      expect(registro).not.toHaveProperty("pix");
      expect(registro).toHaveProperty("pedidoId");
      expect(registro).toHaveProperty("numero");
      expect(registro).toHaveProperty("statusToken");
    });

    it("Pix indisponível na reconstrução (retry): nunca gera uma segunda cobrança, resposta vem sem pix (degradada) em vez de inventar dado", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "pix-indisponivel-no-retry-1";
      await POST(postReq({ ...basePayload, clientRequestId }));

      // No retry, getConfigPix (usado na reconstrução) falha.
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === "config:pizzaria") throw new Error("Redis indisponível (simulado) — reconstrução");
        return defaultGetImpl(key);
      });
      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r2.status).toBe(200);
      const body2 = await r2.json();
      expect(body2.ok).toBe(true);
      expect(body2.pix).toBeUndefined();
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });
  });

  describe("[3ª revisão — ponto 1] recuperação quando :claim e :result já expiraram/nunca foram gravados", () => {
    it("gravação de :result falha (pedido já persistido); claim expira depois (simulado); retry recupera o MESMO pedido via hash gravado nele — pedidos.length permanece 1, nenhuma segunda cobrança Pix", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "gap-apos-expiracao-claim-001";
      const chaveResultadoKey = chaveResultado(clientRequestId);
      const chaveClaimKey = chaveClaim(clientRequestId);

      // Falha SÓ a gravação do :result (agora um EVAL atômico, não um SET) —
      // simula exatamente o cenário do relatório: pedido persistido, :result
      // nunca chega a existir.
      const chamadaOriginalEval = redisMock.eval.getMockImplementation()!;
      redisMock.eval.mockImplementation(async (script: string, keys: string[], args: string[]) => {
        if (keys.length === 2 && args.length === 3 && keys[0] === chaveResultadoKey) {
          throw new Error("Redis indisponível (simulado) — :result nunca gravado");
        }
        return chamadaOriginalEval(script, keys, args);
      });

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r1.status).toBe(200);
      const body1 = await r1.json();
      // A resposta original é considerada PERDIDA a partir daqui (timeout) —
      // o teste não a usa mais, só confirma que o pedido existe de verdade.
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
      expect(store.has(chaveResultadoKey)).toBe(false);

      // Restaura o comportamento normal do eval para o retry.
      redisMock.eval.mockImplementation(chamadaOriginalEval);
      // Simula o claim expirando (TTL de 30s decorrido, retry "mais de 30s depois").
      store.delete(chaveClaimKey);

      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r2.status).toBe(200);
      const body2 = await r2.json();
      expect(body2.pedidoId).toBe(body1.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
      expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled(); // Pix manual por padrão neste teste — nenhuma cobrança criada em nenhuma das duas chamadas
    }, 10_000);

    it("[encerramento simulado] pedido persistido, mas nem :claim nem :result sobrevivem (processo encerrado/TTL) — retry recupera via hash no pedido real, sem duplicar", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "encerramento-simulado-001";

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r1.status).toBe(200);
      const body1 = await r1.json();
      expect((store.get("pedidos") as unknown[]).length).toBe(1);

      // Simula: resposta perdida, :result nunca sobreviveu (gravado e já
      // expirado independentemente, ou nunca gravado), :claim já expirou —
      // nada resta em Redis exceto o pedido real já persistido.
      store.delete(chaveResultado(clientRequestId));
      store.delete(chaveClaim(clientRequestId));

      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r2.status).toBe(200);
      const body2 = await r2.json();
      expect(body2.pedidoId).toBe(body1.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("clientRequestId com fingerprint diferente do pedido real já persistido: 409 genérico, nunca duplica, nunca vaza dado do pedido anterior", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "conflito-apos-expiracao-001";

      await POST(postReq({ ...basePayload, clientRequestId }));
      store.delete(chaveResultado(clientRequestId));
      store.delete(chaveClaim(clientRequestId));

      const r2 = await POST(postReq({ ...basePayload, clientRequestId, cliente: "Outra Pessoa" }));
      expect(r2.status).toBe(409);
      const body2 = await r2.json();
      expect(Object.keys(body2).sort()).toEqual(["error", "ok"]);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("pedido real não encontrado por hash (nunca existiu): segue para reivindicar o claim e cria normalmente", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const res = await POST(postReq({ ...basePayload, clientRequestId: "nunca-existiu-antes-001" }));
      expect(res.status).toBe(200);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("falha ao ler 'pedidos' durante a busca por hash é tratada como incerta — nunca cria pedido", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "busca-por-hash-falha-leitura-001";
      // Revisão de segurança, 6ª rodada, ponto 1: a busca por hash agora
      // roda na FASE 2 (recuperação antecipada de idempotência), antes de
      // qualquer leitura de "pedidos" na FASE 3 — é a PRIMEIRA (e, neste
      // teste, única) leitura de "pedidos" da requisição.
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === "pedidos") throw new Error("Redis indisponível (simulado) — busca por hash");
        return defaultGetImpl(key);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.unresolved).toBe(true);
      expect(store.get("pedidos")).toBeUndefined();
    });
  });

  describe("[3ª revisão — ponto 2] fingerprint completo (observação, e-mail, sabor da recompensa)", () => {
    const clientRequestId = "fingerprint-completo-001";

    it("observação diferente: 409 genérico, sem duplicar", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      await POST(postReq({ ...basePayload, clientRequestId, observacao: "Sem cebola" }));
      const res = await POST(postReq({ ...basePayload, clientRequestId, observacao: "Capricha no queijo" }));
      expect(res.status).toBe(409);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("e-mail diferente: 409 genérico, sem duplicar", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      await POST(postReq({ ...basePayload, clientRequestId, email: "a@teste.com" }));
      const res = await POST(postReq({ ...basePayload, clientRequestId, email: "b@teste.com" }));
      expect(res.status).toBe(409);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("mesmos dados normalizados (observação/e-mail com espaços/caixa diferentes) continuam sendo retry legítimo", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const r1 = await POST(postReq({ ...basePayload, clientRequestId, observacao: "Capricha!  ", email: "Fulano@Teste.com" }));
      const r2 = await POST(postReq({ ...basePayload, clientRequestId, observacao: "Capricha!", email: "fulano@teste.com" }));
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const body1 = await r1.json();
      const body2 = await r2.json();
      expect(body2.pedidoId).toBe(body1.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("conflito nunca devolve pedidoId, statusToken, total ou pix do pedido anterior", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      await POST(postReq({ ...basePayload, clientRequestId, observacao: "original" }));
      const res = await POST(postReq({ ...basePayload, clientRequestId, observacao: "diferente" }));
      const body = await res.json();
      expect(body).not.toHaveProperty("pedidoId");
      expect(body).not.toHaveProperty("statusToken");
      expect(body).not.toHaveProperty("total");
      expect(body).not.toHaveProperty("pix");
    });
  });

  describe("[3ª revisão — ponto 3] reconstrução do Pix no retry: válido, confirmado, sem QR, indisponível", () => {
    function configurarIntegracaoMercadoPagoAtiva() {
      store.set("integracao:mercadopago", {
        provider: "mercadopago",
        enabled: true,
        accessTokenEncrypted: encryptMercadoPagoToken("token-teste-idempotencia"),
        accessTokenLast4: "test",
        payerEmailFallback: "loja@example.com",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
    }

    it("Pix válido/pendente: retry reconstrói com o qrCode atual do pedido real, sem gerar segunda cobrança", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      configurarIntegracaoMercadoPagoAtiva();
      const clientRequestId = "pix-valido-retry-001";

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body1 = await r1.json();
      expect(body1.pix).toMatchObject({ provider: "mercadopago", qrCode: "pix-copia-e-cola" });

      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body2 = await r2.json();
      expect(body2.pix).toMatchObject({ provider: "mercadopago", qrCode: "pix-copia-e-cola" });
      expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
    });

    it("Pix confirmado por caminho independente (webhook/Sentinela) entre a criação e o retry: reconstrução reflete o dado ATUAL, nunca uma cópia antiga, sem segunda cobrança", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      configurarIntegracaoMercadoPagoAtiva();
      const clientRequestId = "pix-confirmado-retry-001";

      await POST(postReq({ ...basePayload, clientRequestId }));
      const pedidosAntes = store.get("pedidos") as Array<Record<string, unknown>>;
      pedidosAntes[0].pix = { ...(pedidosAntes[0].pix as object), status: "confirmado" };
      pedidosAntes[0].pixConfirmado = true;
      store.set("pedidos", pedidosAntes);

      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body2 = await r2.json();
      expect(body2.pix).toMatchObject({ provider: "mercadopago", qrCode: "pix-copia-e-cola" });
      expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
    });

    it("Pix sem QR (mercadopago com qrCode vazio): retry cai para Pix manual (comportamento existente de serializarPixCliente), nunca gera segunda cobrança", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      configurarIntegracaoMercadoPagoAtiva();
      const clientRequestId = "pix-sem-qr-retry-001";

      await POST(postReq({ ...basePayload, clientRequestId }));
      store.set("config:pizzaria", { chavePix: "chave-manual-teste", nomeTitularPix: "Titular Teste" });
      const pedidosAntes = store.get("pedidos") as Array<Record<string, unknown>>;
      pedidosAntes[0].pix = { ...(pedidosAntes[0].pix as object), qrCode: "" };
      store.set("pedidos", pedidosAntes);

      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body2 = await r2.json();
      expect(body2.pix?.provider).toBe("manual");
      expect(body2.pix?.qrCode).toBeUndefined();
      expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
    });

    it("Pix indisponível (forma de pagamento não-Pix): retry nunca inclui o campo pix", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "pix-indisponivel-retry-001";
      const payload = { ...basePayload, clientRequestId, pagamento: "Dinheiro", troco: "Sem troco" };

      await POST(postReq(payload));
      const r2 = await POST(postReq(payload));
      const body2 = await r2.json();
      expect(body2.pix).toBeUndefined();
      expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    });
  });

  describe("[ponto 7] claim só depois das validações puras", () => {
    it("payload inválido nunca cria chave survival:idempotencia, nunca chama DEL, nunca cria pedido", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "payload-invalido-sem-claim-1";
      const res = await POST(postReq({ ...basePayload, clientRequestId, bairro: "" }));
      expect(res.status).toBe(400);
      expect(store.has(chaveClaim(clientRequestId))).toBe(false);
      expect(store.has(chaveResultado(clientRequestId))).toBe(false);
      expect(redisMock.del).not.toHaveBeenCalled();
      expect(store.get("pedidos")).toBeUndefined();
    });
  });

  describe("[6ª revisão — ponto 3] reconciliação de persistência ambígua (redis.set('pedidos') lança não comprova ausência)", () => {
    it("redis.set('pedidos') aplica a escrita mas LANÇA (timeout na resposta): reconciliação encontra o pedido, responde sucesso, nunca duplica em retry", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "reconciliacao-set-aplicou-mas-lancou-001";

      let jaFalhouPedidos = false;
      redisMock.set.mockImplementation(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (key === "pedidos" && !jaFalhouPedidos && Array.isArray(value)) {
          jaFalhouPedidos = true;
          await defaultSetImpl(key, value, opts); // a escrita É aplicada de verdade...
          throw new Error("timeout simulado — Redis aplicou, mas a resposta HTTP falhou"); // ...mas o cliente Redis lança
        }
        return defaultSetImpl(key, value, opts);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect((store.get("pedidos") as unknown[]).length).toBe(1);

      redisMock.set.mockImplementation(defaultSetImpl);
      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(200);
      const retryBody = await retry.json();
      expect(retryBody.pedidoId).toBe(body.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(1); // nunca duplica
    });

    it("leitura de reconciliação (após redis.set('pedidos') lançar) TAMBÉM falha: nunca compensa às cegas, devolve 503 unresolved, claim mantido", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "reconciliacao-leitura-incerta-001";

      let jaFalhouSet = false;
      redisMock.set.mockImplementation(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (key === "pedidos" && Array.isArray(value)) {
          jaFalhouSet = true;
          throw new Error("falha simulada ao persistir pedido");
        }
        return defaultSetImpl(key, value, opts);
      });
      // Só falha a leitura de "pedidos" DEPOIS que o SET de persistência já
      // lançou — a busca por hash (FASE 2, antes da persistência) precisa
      // continuar funcionando normalmente para o teste isolar exatamente a
      // reconciliação pós-falha de SET.
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === "pedidos" && jaFalhouSet) throw new Error("falha simulada na leitura de reconciliação");
        return defaultGetImpl(key);
      });

      const res = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.unresolved).toBe(true);

      // O claim NUNCA é liberado quando a reconciliação está incerta — só
      // restauramos os mocks para inspecionar o estado, sem simular um
      // retry (que exigiria uma leitura de "pedidos" funcional).
      redisMock.get.mockImplementation(defaultGetImpl);
      expect(store.has(chaveClaim(clientRequestId))).toBe(true);
    });

    // [7ª revisão de segurança, ponto 3 — ATUALIZADO pela correção do
    // incidente de mistura de clientes] `pedido.id === pedidoId` sozinho não
    // bastava para reconciliar: um pedido de OUTRA tentativa (hash/fingerprint
    // diferentes) podia, por colisão de pedidoId (antes derivado só de
    // Date.now(), sem reivindicação atômica), acabar com o mesmo id. Desde
    // `gerarIdPedidoUnico` (src/lib/numeracao.ts), o id é reivindicado
    // atomicamente (SET NX) no momento da criação — duas tentativas com
    // Date.now() travado no MESMO valor não colidem mais. Este teste agora
    // prova a garantia central do patch: mesmo sob timestamp idêntico, dois
    // clientRequestIds diferentes NUNCA recebem o mesmo pedidoId, e cada um
    // continua endereçável e recuperável (retry) pelo seu próprio id — nunca
    // pelo do outro.
    it("dois clientes em requisições simultâneas conservam ambos os pedidos sem sobrescrita", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clock = vi.spyOn(Date, "now").mockReturnValue(1732000000456);
      try {
        const payloadA = {
          ...basePayload,
          cliente: "Cliente A (concorrência)",
          telefone: "(99) 99999-1111",
          clientRequestId: "concorrencia-cliente-diferente-A",
        };
        const payloadB = {
          ...basePayload,
          cliente: "Cliente B (concorrência)",
          telefone: "(99) 99999-2222",
          clientRequestId: "concorrencia-cliente-diferente-B",
        };
        const [resA, resB] = await Promise.all([
          POST(postReq(payloadA)),
          POST(postReq(payloadB)),
        ]);
        expect(resA.status).toBe(200);
        expect(resB.status).toBe(200);
        const a = await resA.json();
        const b = await resB.json();
        expect(a.pedidoId).toBeTruthy();
        expect(b.pedidoId).toBeTruthy();
        expect(a.pedidoId).not.toBe(b.pedidoId);
        const pedidos = store.get("pedidos") as Array<{ id: string; cliente: string }>;
        expect(pedidos).toHaveLength(2);
        expect(new Set(pedidos.map(p => p.id)).size).toBe(2);
        expect(new Set(pedidos.map(p => p.cliente))).toEqual(
          new Set(["Cliente A (concorrência)", "Cliente B (concorrência)"]),
        );
      } finally {
        clock.mockRestore();
      }
    });

    it("dois pedidos criados no MESMO milissegundo (clientRequestIds diferentes) recebem ids DIFERENTES; cada um permanece endereçável só pelo próprio id", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");

      const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(1732000000123);
      try {
        // Pedido A: criado normalmente com clientRequestId A.
        const clientRequestIdA = "colisao-pedidoid-identidade-A";
        const resA = await POST(postReq({ ...basePayload, clientRequestId: clientRequestIdA }));
        expect(resA.status).toBe(200);
        const bodyA = await resA.json();
        expect(bodyA.pedidoId).toBe("1732000000123");
        expect(bodyA.numero).toBeDefined();

        // Pedido B: MESMO Date.now() travado (mesmo candidato inicial),
        // clientRequestId DIFERENTE — a reivindicação atômica do id detecta
        // que "1732000000123" já foi reivindicado por A e desempata para um
        // id diferente, ANTES de qualquer efeito (Jornada, Pix, persistência).
        const clientRequestIdB = "colisao-pedidoid-identidade-B";
        const resB = await POST(postReq({ ...basePayload, clientRequestId: clientRequestIdB }));
        expect(resB.status).toBe(200);
        const bodyB = await resB.json();

        // Garantia principal do patch: nunca mais o mesmo pedidoId, mesmo com
        // timestamp idêntico.
        expect(bodyB.pedidoId).toBeDefined();
        expect(bodyB.pedidoId).not.toBe(bodyA.pedidoId);
        expect(bodyB.numero).toBeDefined();
        expect(bodyB.numero).not.toBe(bodyA.numero);

        const pedidos = store.get("pedidos") as Array<{ id: string }>;
        expect(pedidos).toHaveLength(2);
        expect(new Set(pedidos.map((p) => p.id)).size).toBe(2);

        // Retry de B (mesmo clientRequestId) continua devolvendo o MESMO
        // pedido de B — nunca o de A, mesmo tendo nascido no mesmo milissegundo.
        const retryB = await POST(postReq({ ...basePayload, clientRequestId: clientRequestIdB }));
        expect(retryB.status).toBe(200);
        const retryBody = await retryB.json();
        expect(retryBody.pedidoId).toBe(bodyB.pedidoId);
        expect(retryBody.pedidoId).not.toBe(bodyA.pedidoId);
      } finally {
        dateNowSpy.mockRestore();
      }
    });
  });

  describe("[7ª revisão de segurança, ponto 2] token do WhatsApp não pode bloquear a recuperação de idempotência", () => {
    const WHATSAPP_TOKEN = "a".repeat(32);
    const chaveToken = `cardapio:token:${WHATSAPP_TOKEN}`;

    function payloadSemTelefone(clientRequestId: string) {
      return { ...basePayload, telefone: "", whatsappToken: WHATSAPP_TOKEN, clientRequestId };
    }

    it("pedido criado com whatsappToken (sem telefone manual); token expira antes do retry: retry com o MESMO clientRequestId devolve o MESMO pedido, nunca 400/500", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "whatsapp-token-expira-antes-do-retry-001";
      store.set(chaveToken, { phone: "11988887777", createdAt: Date.now() });

      const res = await POST(postReq(payloadSemTelefone(clientRequestId)));
      expect(res.status).toBe(200);
      const body = await res.json();

      // Token "expira" (removido do Redis) ANTES do retry — simula TTL
      // vencido entre a criação e a nova tentativa.
      store.delete(chaveToken);

      const retry = await POST(postReq(payloadSemTelefone(clientRequestId)));
      expect(retry.status).toBe(200);
      const retryBody = await retry.json();
      expect(retryBody.pedidoId).toBe(body.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(1); // nunca duplica
    });

    it("Redis falha ao validar o token do WhatsApp, mas um :result válido já existe: recupera o pedido SEM consultar o token de novo", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "whatsapp-token-redis-falha-result-existe-001";
      store.set(chaveToken, { phone: "11988887777", createdAt: Date.now() });

      const res = await POST(postReq(payloadSemTelefone(clientRequestId)));
      expect(res.status).toBe(200);
      const body = await res.json();

      // O :result durável continua existindo (não removido) — só o Redis
      // falha especificamente ao ler a chave do TOKEN, nunca ao ler :result.
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === chaveToken) throw new Error("falha simulada ao validar token do WhatsApp");
        return defaultGetImpl(key);
      });

      const retry = await POST(postReq(payloadSemTelefone(clientRequestId)));
      redisMock.get.mockImplementation(defaultGetImpl);

      expect(retry.status).toBe(200);
      const retryBody = await retry.json();
      expect(retryBody.pedidoId).toBe(body.pedidoId);
    });

    it("criação genuinamente NOVA (sem :result/hash/attempt prévios) com token inválido e sem telefone digitado continua bloqueada (400)", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "whatsapp-token-invalido-criacao-nova-001";
      // Nunca configurado no store — token inválido/inexistente.
      const res = await POST(postReq(payloadSemTelefone(clientRequestId)));
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toMatch(/telefone/i);
      expect((store.get("pedidos") as unknown[] | undefined) ?? []).toHaveLength(0);
    });

    it("Redis falha ao validar o token para uma criação genuinamente NOVA: erro recuperável (503), nunca 400/500", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "whatsapp-token-redis-falha-criacao-nova-001";
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === chaveToken) throw new Error("falha simulada ao validar token do WhatsApp");
        return defaultGetImpl(key);
      });

      const res = await POST(postReq(payloadSemTelefone(clientRequestId)));
      redisMock.get.mockImplementation(defaultGetImpl);

      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.unresolved).toBe(true);
    });
  });

  describe("[4ª revisão — ponto 3] identidade estável (attempt) ANTES da cobrança Pix — nunca uma segunda cobrança real", () => {
    it("cobrança Pix criada + persistência de 'pedidos' falha: retry com o MESMO clientRequestId reutiliza o MESMO pedidoId/txid/idempotencyKey — nunca uma segunda cobrança", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      vi.stubEnv("PIX_PROVIDER", "mercadopago");
      const clientRequestId = "attempt-pix-persistencia-falha-001";

      // A cobrança Pix é criada normalmente, mas a persistência de "pedidos"
      // falha logo em seguida (resposta perdida do ponto de vista do
      // cliente) — simula exatamente a janela em que, sem identidade
      // estável, um retry geraria um pedidoId/txid novos e arriscaria uma
      // segunda cobrança real no Mercado Pago.
      redisMock.set.mockImplementationOnce(defaultSetImpl); // attempt (SET NX) — sucesso normal
      let falhouPersistencia = false;
      redisMock.set.mockImplementation(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (key === "pedidos" && !falhouPersistencia) {
          falhouPersistencia = true;
          throw new Error("Redis indisponível (simulado) — persistência perdida após criar a cobrança Pix");
        }
        return defaultSetImpl(key, value, opts);
      });

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r1.status).toBe(500);
      expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
      const primeiroTxid = (criarCobrancaPixMercadoPagoMock.mock.calls[0][0] as { txid: string }).txid;
      expect(store.get("pedidos")).toBeUndefined();

      redisMock.set.mockImplementation(defaultSetImpl); // restaura para o retry

      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(200);
      expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(2);
      const segundoTxid = (criarCobrancaPixMercadoPagoMock.mock.calls[1][0] as { txid: string }).txid;

      // Mesma identidade estável (attempt) reaproveitada — mesmo txid, logo
      // mesma X-Idempotency-Key do Mercado Pago (derivada do txid), então o
      // provider trata como a MESMA tentativa, nunca uma segunda cobrança.
      expect(segundoTxid).toBe(primeiroTxid);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
      const pedidoFinal = (store.get("pedidos") as Array<Record<string, unknown>>)[0];
      expect(pedidoFinal.id).toBe(segundoTxid.replace(/^chefebot_/, ""));
    });
  });

  describe("[7ª revisão de segurança, ponto 1] consulta antecipada (somente leitura) do :attempt na FASE 2", () => {
    it("attempt corrompido (formato inválido) é consultado na FASE 2 e retorna 503 unresolved, nunca cria um pedido", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "attempt-corrompido-fase2-001";

      let falhouPersistencia = false;
      redisMock.set.mockImplementation(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (key === "pedidos" && !falhouPersistencia && Array.isArray(value)) {
          falhouPersistencia = true;
          throw new Error("Redis indisponível (simulado) — persistência perdida após criar o attempt");
        }
        return defaultSetImpl(key, value, opts);
      });

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r1.status).toBe(500);
      expect(store.get("pedidos")).toBeUndefined();
      redisMock.set.mockImplementation(defaultSetImpl);

      // Corrompe o attempt gravado pela tentativa 1 — formato inválido
      // (faltam campos obrigatórios do snapshot financeiro).
      const chaveAttempt = `survival:idempotencia:pedido:${clientRequestId}:attempt`;
      store.set(chaveAttempt, { state: "in_progress", pedidoId: "123" });

      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(503);
      const body = await retry.json();
      expect(body.ok).toBe(false);
      expect(body.unresolved).toBe(true);
      expect((store.get("pedidos") as unknown[] | undefined) ?? []).toHaveLength(0);
    });
  });

  describe("[6ª revisão — ponto 4] snapshot financeiro estável no attempt — preço nunca muda silenciosamente entre tentativas", () => {
    it("taxa de entrega do bairro muda entre a criação e o retry: retry reutiliza o TOTAL original do attempt, nunca recalcula com a taxa nova", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "attempt-pricing-taxa-muda-001";

      let falhouPersistencia = false;
      redisMock.set.mockImplementation(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (key === "pedidos" && !falhouPersistencia && Array.isArray(value)) {
          falhouPersistencia = true;
          throw new Error("Redis indisponível (simulado) — persistência perdida");
        }
        return defaultSetImpl(key, value, opts);
      });

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r1.status).toBe(500);
      expect(store.get("pedidos")).toBeUndefined();

      redisMock.set.mockImplementation(defaultSetImpl);
      // A taxa do bairro "Centro" muda de 3 para 999 ANTES do retry —
      // simula uma atualização de cardápio/taxa entre tentativas.
      store.set("cardapio", { neighborhoods: [{ name: "Centro", fee: 999 }] });

      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(200);
      const body = await retry.json();
      // 33 = total original (2x Refrigerante 2L a R$15 + taxa R$3) — NUNCA
      // 2x15+999, mesmo com a taxa tendo mudado de verdade no "cardápio".
      expect(body.total).toBe(33);
      const pedidoFinal = (store.get("pedidos") as Array<Record<string, unknown>>)[0];
      expect(pedidoFinal.total).toBe(33);
      expect(pedidoFinal.taxaEntrega).toBe(3);
    });
  });

  describe("[4ª revisão — ponto 4] :result stale vs. leitura incerta", () => {
    it(":result existe, mas o pedido correspondente comprovadamente NÃO existe (stale): invalida o :result com segurança e permite um retry legítimo", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "result-stale-pedido-ausente-001";

      await POST(postReq({ ...basePayload, clientRequestId }));
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
      expect(store.has(chaveResultado(clientRequestId))).toBe(true);

      // Simula o pedido tendo sido removido por qualquer via (nunca deveria
      // acontecer fora de um rollback, mas o :result não pode confiar
      // cegamente que o pedido referenciado ainda existe) — leitura de
      // "pedidos" continua funcionando normalmente, só que vazia.
      store.set("pedidos", []);

      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(200);
      const body = await retry.json();
      expect(body.ok).toBe(true);
      // O :result stale foi invalidado e um pedido NOVO e legítimo foi criado
      // (nunca ficou preso a um resultado apontando para o vazio).
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("falha ao LER 'pedidos' ao reconstruir a partir de :result continua sendo 503 — nunca interpretada como pedido ausente (nunca invalida o :result às cegas)", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "leitura-incerta-nao-e-ausencia-001";

      await POST(postReq({ ...basePayload, clientRequestId }));
      const resultadoOriginal = store.get(chaveResultado(clientRequestId));

      // Revisão de segurança, 6ª rodada, ponto 1: a reconstrução a partir de
      // :result (buscarPedidoPersistidoPorId) roda na FASE 2, ANTES de
      // qualquer leitura de "pedidos" da FASE 3 — é a PRIMEIRA leitura de
      // "pedidos" do retry (a requisição acerta o fast path e nunca chega à
      // FASE 3).
      redisMock.get.mockImplementation(async (key: string) => {
        if (key === "pedidos") throw new Error("Redis indisponível (simulado) — leitura incerta, não ausência");
        return defaultGetImpl(key);
      });

      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(503);
      const body = await retry.json();
      expect(body.unresolved).toBe(true);
      // Leitura incerta NUNCA invalida o :result (diferente do caso "stale"
      // comprovado) — continua exatamente como estava.
      expect(store.get(chaveResultado(clientRequestId))).toEqual(resultadoOriginal);
    });

    // [4ª revisão — ponto 3] Com o "attempt" de identidade estável, o MESMO
    // clientRequestId + MESMO fingerprint SEMPRE reutiliza o MESMO pedidoId
    // (e portanto o mesmo txid/X-Idempotency-Key do Mercado Pago) — inclusive
    // depois de um :result stale ser invalidado. Isto é intencional e
    // desejado: é exatamente o que impede uma SEGUNDA cobrança Pix real numa
    // tentativa anterior que já tinha gerado a cobrança mas nunca persistiu.
    // statusToken (não derivado de pedidoId, só usado para o link público de
    // acompanhamento) É reemitido — o pedido em si é uma entrada nova na
    // lista "pedidos" (apagada no teste para simular ausência comprovada).
    it("depois de invalidar um :result stale, o retry com o MESMO clientRequestId reutiliza o MESMO pedidoId/txid (nunca gera uma segunda cobrança Pix)", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      vi.stubEnv("PIX_PROVIDER", "mercadopago");
      const clientRequestId = "result-stale-reutiliza-identidade-001";

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body1 = await r1.json();
      expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
      const primeiroTxid = (criarCobrancaPixMercadoPagoMock.mock.calls[0][0] as { txid: string }).txid;

      // Simula o pedido comprovadamente ausente (rollback/perda) — :result
      // fica stale.
      store.set("pedidos", []);

      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body2 = await r2.json();

      expect(body2.pedidoId).toBe(body1.pedidoId);
      expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(2);
      const segundoTxid = (criarCobrancaPixMercadoPagoMock.mock.calls[1][0] as { txid: string }).txid;
      expect(segundoTxid).toBe(primeiroTxid);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("clientRequestIds DIFERENTES (tentativas distintas de propósito) sempre geram pedidoId/txid distintos — o compartilhamento de identidade é só intra-tentativa", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const r1 = await POST(postReq({ ...basePayload, clientRequestId: "tentativa-distinta-a-0000001" }));
      const r2 = await POST(postReq({ ...basePayload, clientRequestId: "tentativa-distinta-b-0000002" }));
      const body1 = await r1.json();
      const body2 = await r2.json();
      expect(body2.pedidoId).not.toBe(body1.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(2);
    });

    it("erro no script de invalidação atômica (EVAL falha): nunca prossegue às cegas, devolve 503, nunca cria pedido", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "invalidacao-eval-falha-001";

      await POST(postReq({ ...basePayload, clientRequestId }));
      store.set("pedidos", []); // torna o :result stale

      redisMock.eval.mockImplementationOnce(async () => {
        throw new Error("Redis indisponível (simulado) — EVAL de invalidação");
      });

      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(503);
      const body = await retry.json();
      expect(body.unresolved).toBe(true);
      expect((store.get("pedidos") as unknown[]).length).toBe(0);
    });

    it("'substituido_por_outro' (execução concorrente já gravou um :result novo bem no meio da invalidação): reinicia a consulta e reconstrói o resultado NOVO, nunca apaga nem ignora", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      const clientRequestId = "invalidacao-substituido-por-outro-001";

      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      const body1 = await r1.json();

      const chaveResultado = `survival:idempotencia:pedido:${clientRequestId}:result`;
      const chaveToken = `survival:idempotencia:pedido:${clientRequestId}:result:token`;
      const registroOriginal = store.get(chaveResultado) as { requestFingerprint: string };

      store.set("pedidos", []); // pedido da 1ª tentativa removido — :result atual fica stale

      const chamadaOriginalEval = redisMock.eval.getMockImplementation()!;
      redisMock.eval.mockImplementationOnce(async (script: string, keys: string[], args: string[]) => {
        // Simula uma execução CONCORRENTE gravando um :result NOVO (para um
        // pedido2 já existente) bem no meio da nossa tentativa de invalidar
        // o antigo — troca o registro principal E a chave-token ANTES do
        // compare-and-delete atômico rodar (com o token ANTIGO ainda em
        // ARGV). Real Redis garantiria essa mesma janela de corrida.
        store.set("pedidos", [{ id: "pedido-concorrente-2", numero: 999, statusToken: "tok-concorrente", total: 10, itens: [] }]);
        store.set(chaveResultado, {
          state: "completed",
          requestFingerprint: registroOriginal.requestFingerprint,
          pedidoId: "pedido-concorrente-2",
          numero: 999,
          statusToken: "tok-concorrente",
          createdAt: Date.now(),
          resultToken: "token-de-outra-execucao-concorrente",
        });
        store.set(chaveToken, "token-de-outra-execucao-concorrente");
        return chamadaOriginalEval(script, keys, args);
      });

      const retry = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(retry.status).toBe(200);
      const body2 = await retry.json();
      // Reconstrói a partir do resultado NOVO (da execução concorrente
      // simulada) — nunca apaga esse resultado nem cria um terceiro pedido.
      expect(body2.pedidoId).toBe("pedido-concorrente-2");
      expect(body2.pedidoId).not.toBe(body1.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });
  });

  it("com a flag ligada, clientRequestId ausente segue criando pedido normalmente (sem cache)", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
    const r1 = await POST(postReq(basePayload));
    const r2 = await POST(postReq(basePayload));
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect((store.get("pedidos") as unknown[]).length).toBe(2);
  });

  it("clientRequestId em formato inválido (< 16 chars ou com PII/símbolos) é ignorado, nunca quebra o pedido", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
    const res = await POST(postReq({ ...basePayload, clientRequestId: "id com espaço e PII (99) 99999-9999" }));
    expect(res.status).toBe(200);
    expect((store.get("pedidos") as unknown[]).length).toBe(1);
  });

  describe("[4ª revisão — ponto 5] ativação segura do enforcement de clientRequestId", () => {
    it("enforcement DESLIGADO (padrão): clientRequestId presente porém inválido continua apenas ignorado (200), mesmo com o núcleo ligado", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      // SURVIVAL_CLIENT_REQUEST_ID_ENFORCEMENT_ENABLED deliberadamente
      // ausente — deve se comportar como o teste acima.
      const res = await POST(postReq({ ...basePayload, clientRequestId: "curto" }));
      expect(res.status).toBe(200);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("enforcement LIGADO: clientRequestId presente porém inválido é rejeitado com 400, nunca cria o pedido", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      vi.stubEnv("SURVIVAL_CLIENT_REQUEST_ID_ENFORCEMENT_ENABLED", "true");
      const res = await POST(postReq({ ...basePayload, clientRequestId: "curto" }));
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(store.get("pedidos")).toBeUndefined();
    });

    it("enforcement LIGADO: clientRequestId AUSENTE nunca é rejeitado (compatibilidade com clientes antigos) — pedido criado normalmente sem idempotência", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      vi.stubEnv("SURVIVAL_CLIENT_REQUEST_ID_ENFORCEMENT_ENABLED", "true");
      const res = await POST(postReq(basePayload));
      expect(res.status).toBe(200);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });

    it("enforcement LIGADO: clientRequestId válido continua funcionando normalmente (idempotência intacta)", async () => {
      vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
      vi.stubEnv("SURVIVAL_CLIENT_REQUEST_ID_ENFORCEMENT_ENABLED", "true");
      const clientRequestId = "enforcement-ligado-id-valido-001";
      const r1 = await POST(postReq({ ...basePayload, clientRequestId }));
      const r2 = await POST(postReq({ ...basePayload, clientRequestId }));
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const body1 = await r1.json();
      const body2 = await r2.json();
      expect(body2.pedidoId).toBe(body1.pedidoId);
      expect((store.get("pedidos") as unknown[]).length).toBe(1);
    });
  });

  it("clientRequestIds diferentes nunca colidem entre si (namespace isolado por chave)", async () => {
    vi.stubEnv("SURVIVAL_MODE_ENABLED", "true");
    const r1 = await POST(postReq({ ...basePayload, clientRequestId: "tentativa-um-123456789" }));
    const r2 = await POST(postReq({ ...basePayload, clientRequestId: "tentativa-dois-4567890" }));
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const body1 = await r1.json();
    const body2 = await r2.json();
    expect(body1.pedidoId).not.toBe(body2.pedidoId);
    expect((store.get("pedidos") as unknown[]).length).toBe(2);
  });
});

describe("POST /api/pedido-app — seleção estruturada de pizza por ID (Fase 2)", () => {
  const catalog = buildPizzaCatalog(MENU);
  const sizeIdG = catalog.sizes.find((s) => s.code === "G")!.id;
  const sizeIdF = catalog.sizes.find((s) => s.code === "F")!.id;
  const flavorCalabresa = catalog.flavors.find((f) => f.name === "Calabresa")!.id;
  const flavorBaiana = catalog.flavors.find((f) => f.name === "Baiana")!.id;
  const borderCatupiry = catalog.borders.find((b) => b.label === "Catupiry Original")!.id;

  const pizzaBasePayload = {
    cliente: "Lucas Brito",
    telefone: "(99) 99999-9999",
    tipoEntrega: "retirada" as const,
    pagamento: "Dinheiro",
    troco: "Sem troco",
  };

  it("calcula o preço nativamente e ignora name/detail/price adulterados pelo cliente", async () => {
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{
        kind: "pizza",
        name: "Pizza F", // adulterado: tamanho errado
        detail: "sabor inventado · borda inventada",
        price: 0.01, // adulterado: preço quase zero
        qty: 1,
        pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] },
      }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; itensDetalhados: { name: string; detail?: string; price: number }[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Pizza G Calabresa"]);
    expect(pedidos[0].itensDetalhados[0]).toMatchObject({ name: "Pizza G", detail: "Calabresa", price: 45 });
    expect(pedidos[0].total).toBe(45); // cardápio oficial 2026 — Calabresa, tamanho G (retirada, sem taxa)
  });

  it("meio a meio por ID: ordem dos sabores não altera o preço nem o texto salvo", async () => {
    const resA = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa, flavorBaiana] } }],
    }));
    const resB = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorBaiana, flavorCalabresa] } }],
    }));

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Pizza G (meio a meio) Calabresa / Baiana"]);
    expect(pedidos[1].itens).toEqual(["Pizza G (meio a meio) Baiana / Calabresa"]);
    expect(pedidos[0].total).toBe(pedidos[1].total);
  });

  it("soma a borda depois do preço-base do sabor no tamanho escolhido", async () => {
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{
        kind: "pizza", name: "", price: 0, qty: 1,
        pizzaSelection: { sizeId: sizeIdF, flavorIds: [flavorCalabresa], borderId: borderCatupiry },
      }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { total: number }[];
    // cardápio oficial 2026 — Calabresa (F) = R$50 + borda Catupiry Original (F) = R$15
    expect(pedidos[0].total).toBe(65);
  });

  it("rejeita tamanho inexistente com 400, e NUNCA cria o pedido mesmo com name/detail legados válidos no mesmo item", async () => {
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{
        kind: "pizza",
        name: "Pizza G", // válido no formato legado
        detail: "Calabresa", // válido no formato legado
        price: 50,
        qty: 1,
        pizzaSelection: { sizeId: "size-inexistente", flavorIds: [flavorCalabresa] },
      }],
    }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Item inválido");
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("pizzaSelection: null com name/detail legado válido é tratado como formato estruturado inválido — 400, nunca cria pelo caminho legado", async () => {
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{
        kind: "pizza",
        name: "Pizza G", // válido no formato legado
        detail: "Calabresa", // válido no formato legado
        price: 50,
        qty: 1,
        pizzaSelection: null,
      }],
    }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Item inválido");
    expect(store.get("pedidos")).toBeUndefined();
  });

  it.each([false, 0, "", "texto", 42, [], {}])(
    "pizzaSelection malformado (%p) com name/detail legado válido é tratado como formato estruturado inválido — 400, nunca cai no legado",
    async (valor) => {
      const res = await POST(postReq({
        ...pizzaBasePayload,
        itens: [{
          kind: "pizza",
          name: "Pizza G",
          detail: "Calabresa",
          price: 50,
          qty: 1,
          pizzaSelection: valor,
        }],
      }));

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("Item inválido");
      expect(store.get("pedidos")).toBeUndefined();
    }
  );

  it("ausência total de pizzaSelection continua 100% legado (name/detail funcionam normalmente)", async () => {
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 999, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Pizza G Calabresa"]);
    const sizeG = MENU.sizes.find((s) => s.code === "G")!;
    expect(pedidos[0].total).toBe(sizeG.price); // preço do servidor, nunca o 999 enviado pelo cliente
  });

  it("rejeita sabor repetido (meio a meio do mesmo sabor duas vezes)", async () => {
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa, flavorCalabresa] } }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("rejeita sabor esgotado", async () => {
    store.set("esgotados", ["Calabresa"]);
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [{ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("continua aceitando itens legados (name/detail) normalmente quando misturados com um item por ID no mesmo pedido", async () => {
    const res = await POST(postReq({
      ...pizzaBasePayload,
      itens: [
        { kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } },
        { kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 },
      ],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Pizza G Calabresa", "Refrigerante 2L"]);
    const refri = MENU.bebidas.find((b) => b.name === "Refrigerante 2L")!;
    expect(pedidos[0].total).toBe(45 + refri.price); // Pizza G Calabresa (catálogo oficial 2026) + Refrigerante (legado)
  });
});

describe("POST /api/pedido-app — seleção estruturada de produto simples por ID (Fase 6)", () => {
  const simpleCatalog = buildSimpleCatalog(MENU);
  const productIdCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.id;
  const productIdMacarronada = simpleCatalog.macarronadas.find((l) => l.name === "Macarronada de Carne")!.id;
  const sizeGMacarronada = simpleCatalog.macarronadas.find((l) => l.name === "Macarronada de Carne")!.sizes!.find((s) => s.code === "G")!.id;
  const addOnBaconMacarronada = simpleCatalog.macarronadas.find((l) => l.name === "Macarronada de Carne")!.addOnGroup!.options.find((o) => o.label === "Bacon")!.id;
  const addOnOvoMacarronada = simpleCatalog.macarronadas.find((l) => l.name === "Macarronada de Carne")!.addOnGroup!.options.find((o) => o.label === "Ovo")!.id;
  const productIdLaranja = simpleCatalog.sucos.find((s) => s.name === "Laranja")!.id;
  // Sabor do Calzone vem da lista OFICIAL e fixa do cardápio 2026
  // (CALZONE_FLAVORS, ver @/lib/catalog/officialMenu2026) — cada sabor com
  // preço próprio, nunca fixo por produto.
  const flavorCalabresaCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.flavors!.find((f) => f.name === "Calabresa")!.id;

  const simplePayload = {
    cliente: "Lucas Brito",
    telefone: "(99) 99999-9999",
    tipoEntrega: "retirada" as const,
    pagamento: "Dinheiro",
    troco: "Sem troco",
  };

  it("Calzone: calcula o preço nativamente e ignora name/detail/price adulterados pelo cliente", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{
        kind: "simple",
        name: "Produto Inventado",
        detail: "sabor inventado",
        price: 0.01,
        qty: 1,
        simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone },
      }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; itensDetalhados: { name: string; detail?: string; price: number }[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Calzone Sabor: Calabresa"]);
    expect(pedidos[0].itensDetalhados[0]).toMatchObject({ name: "Calzone", detail: "Sabor: Calabresa", price: 30 });
    expect(pedidos[0].total).toBe(30); // cardápio oficial 2026 — Calzone Calabresa = R$30
  });

  it("REGRESSÃO — 'Mini-Pizza' não existe mais como produto simples (virou tamanho de pizza, decisão comercial aprovada): productId inexistente é rejeitado com 400", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: "product-mini-pizza", flavorId: flavorCalabresaCalzone } }],
    }));
    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("Macarronada: exige tamanho e calcula o preço por tamanho", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdMacarronada, sizeId: sizeGMacarronada } }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Macarronada de Carne Tamanho G"]);
    expect(pedidos[0].total).toBe(50); // cardápio oficial 2026 — Macarronada de Carne, tamanho G
  });

  it("Macarronada: soma adicional oficial de Bacon ou Ovo, R$10 cada, sem confiar no preço do cliente", async () => {
    const resBacon = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdMacarronada, sizeId: sizeGMacarronada, addOnId: addOnBaconMacarronada } }],
    }));
    expect(resBacon.status).toBe(200);
    let pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Macarronada de Carne Tamanho G + Bacon"]);
    expect(pedidos[0].total).toBe(60);

    store.delete("pedidos");

    const resOvo = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "", price: 999, qty: 1, simpleSelection: { productId: productIdMacarronada, sizeId: sizeGMacarronada, addOnId: addOnOvoMacarronada } }],
    }));
    expect(resOvo.status).toBe(200);
    pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Macarronada de Carne Tamanho G + Ovo"]);
    expect(pedidos[0].total).toBe(60);
  });

  it("suco com leite: soma o adicional oficial", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdLaranja, milk: "com" } }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Laranja com leite"]);
    expect(pedidos[0].total).toBe(11); // cardápio oficial 2026 — Laranja (R$10) + leite (R$1)
  });

  it("rejeita productId inexistente com 400, e NUNCA cria o pedido mesmo com name/detail legados válidos no mesmo item", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{
        kind: "simple",
        name: "Calzone", // válido no formato legado
        detail: "Sabor: Calabresa", // válido no formato legado
        price: 35,
        qty: 1,
        simpleSelection: { productId: "product-inexistente", flavorId: flavorCalabresaCalzone },
      }],
    }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Item inválido");
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("simpleSelection: null com name/detail legado válido é tratado como formato estruturado inválido — 400, nunca cria pelo caminho legado", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1, simpleSelection: null }],
    }));

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Item inválido");
    expect(store.get("pedidos")).toBeUndefined();
  });

  it.each([false, 0, "", "texto", 42, [], {}])(
    "simpleSelection malformado (%p) com name/detail legado válido é tratado como formato estruturado inválido — 400, nunca cai no legado",
    async (valor) => {
      const res = await POST(postReq({
        ...simplePayload,
        itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1, simpleSelection: valor }],
      }));

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("Item inválido");
      expect(store.get("pedidos")).toBeUndefined();
    }
  );

  it("ausência total de simpleSelection continua 100% legado (name/detail funcionam normalmente)", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 999, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const calzone = MENU.lanches.find((l) => l.name === "Calzone")!;
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Calzone Sabor: Calabresa"]);
    expect(pedidos[0].total).toBe(calzone.price); // preço do servidor, nunca o 999 enviado pelo cliente
  });

  it("continua aceitando itens legados (name/detail) normalmente quando misturados com um item por ID no mesmo pedido", async () => {
    const res = await POST(postReq({
      ...simplePayload,
      itens: [
        { kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone } },
        { kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 },
      ],
    }));

    expect(res.status).toBe(200);
    const refri = MENU.bebidas.find((b) => b.name === "Refrigerante 2L")!;
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Calzone Sabor: Calabresa", "Refrigerante 2L"]);
    expect(pedidos[0].total).toBe(30 + refri.price); // Calzone Calabresa (30, catálogo oficial) + Refrigerante (legado)
  });

  it("continua aceitando itens de pizza por ID normalmente quando misturados com um item simples por ID no mesmo pedido", async () => {
    const pizzaCatalog = buildPizzaCatalog(MENU);
    const sizeIdG = pizzaCatalog.sizes.find((s) => s.code === "G")!.id;
    const flavorCalabresaPizza = pizzaCatalog.flavors.find((f) => f.name === "Calabresa")!.id;
    const res = await POST(postReq({
      ...simplePayload,
      itens: [
        { kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresaPizza] } },
        { kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone } },
      ],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Pizza G Calabresa", "Calzone Sabor: Calabresa"]);
    expect(pedidos[0].total).toBe(45 + 30); // Pizza G Calabresa (45) + Calzone Calabresa (30), cardápio oficial 2026
  });

  it("REGRESSÃO (hardening pós-auditoria, 5ª rodada) — item com pizzaSelection E simpleSelection ao mesmo tempo é rejeitado com 400, nunca resolvido por precedência silenciosa da pizza", async () => {
    const pizzaCatalog = buildPizzaCatalog(MENU);
    const sizeIdG = pizzaCatalog.sizes.find((s) => s.code === "G")!.id;
    const flavorCalabresaPizza = pizzaCatalog.flavors.find((f) => f.name === "Calabresa")!.id;
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{
        kind: "pizza",
        name: "",
        price: 0,
        qty: 1,
        pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresaPizza] },
        simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone },
      }],
    }));

    expect(res.status).toBe(400);
    const pedidos = (store.get("pedidos") as unknown[] | undefined) ?? [];
    expect(pedidos).toHaveLength(0);
  });

  it("REGRESSÃO (BLOQUEIO 1, auditoria independente pós-6ª rodada) — Calzone em modo 'own': item legado (sem simpleSelection) com sabor fora da lista própria é rejeitado, nunca contorna flavorsMode pelo caminho legado", async () => {
    store.set("cardapio", {
      ...MENU,
      lanches: MENU.lanches.map((l) => (l.name === "Calzone" ? { ...l, flavorsMode: "own" as const } : l)),
    });
    // "Quatro Queijos" é um sabor de pizza válido, mas não está em
    // calzoneFlavors — com o Calzone em modo "own", nenhum caminho (nem o
    // legado, omitindo simpleSelection de propósito) pode aceitá-lo.
    expect(MENU.calzoneFlavors).not.toContain("Quatro Queijos");
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Quatro Queijos", price: 35, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    const pedidos = (store.get("pedidos") as unknown[] | undefined) ?? [];
    expect(pedidos).toHaveLength(0);
  });

  it("Calzone em modo 'own': item legado com sabor DENTRO da lista própria continua funcionando normalmente", async () => {
    store.set("cardapio", {
      ...MENU,
      lanches: MENU.lanches.map((l) => (l.name === "Calzone" ? { ...l, flavorsMode: "own" as const } : l)),
    });
    expect(MENU.calzoneFlavors).toContain("Calabresa");
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Calzone Sabor: Calabresa"]);
    expect(pedidos[0].total).toBe(35);
  });

  it("REGRESSÃO (BLOQUEIO 1, auditoria independente pós-7ª rodada) — Mini-Pizza (own, inalterado): item legado (sem simpleSelection) com sabor fora de miniPizzaFlavors é rejeitado, nunca contorna flavorsMode pelo caminho legado", async () => {
    // MENU real já tem Mini-Pizza em flavorsMode "own" — sem override.
    expect(MENU.miniPizzaFlavors).not.toContain("Quatro Queijos");
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "Mini-Pizza", detail: "Sabor: Quatro Queijos", price: 17, qty: 1 }],
    }));

    expect(res.status).toBe(400);
    const pedidos = (store.get("pedidos") as unknown[] | undefined) ?? [];
    expect(pedidos).toHaveLength(0);
  });

  it("Mini-Pizza: item legado com sabor DENTRO de miniPizzaFlavors continua funcionando normalmente", async () => {
    expect(MENU.miniPizzaFlavors).toContain("Calabresa");
    const res = await POST(postReq({
      ...simplePayload,
      itens: [{ kind: "simple", name: "Mini-Pizza", detail: "Sabor: Calabresa", price: 17, qty: 1 }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as { itens: string[]; total: number }[];
    expect(pedidos[0].itens).toEqual(["Mini-Pizza Sabor: Calabresa"]);
    expect(pedidos[0].total).toBe(17);
  });
});

describe("POST /api/pedido-app — snapshotOficial (Fase 3)", () => {
  const catalog = buildPizzaCatalog(MENU);
  const sizeIdG = catalog.sizes.find((s) => s.code === "G")!.id;
  const flavorCalabresa = catalog.flavors.find((f) => f.name === "Calabresa")!.id;
  const borderCatupiry = catalog.borders.find((b) => b.label === "Catupiry Original")!.id;
  // cardápio oficial 2026 — Calabresa (G) = R$45, borda Catupiry Original (G) = R$15
  const precoCalabresaG = 45;
  const precoBordaCatupiryOriginalG = 15;
  const refri = MENU.bebidas.find((b) => b.name === "Refrigerante 2L")!;
  const bairroCentro = MENU.neighborhoods.find((n) => n.name === "Centro")!;

  type PedidoComSnapshot = {
    total: number;
    taxaEntrega?: number;
    snapshotOficial?: {
      itens: {
        kind: string;
        nome: string;
        detalhe?: string;
        quantidade: number;
        precoUnitarioCents: number;
        totalCents: number;
        selecao?:
          | { sizeId: string; flavorIds: string[]; borderId?: string }
          | { productId: string; sizeId?: string; flavorId?: string; milk?: "com" | "sem" };
      }[];
      subtotalCents: number;
      descontoFidelidadeCents: number;
      taxaEntregaCents: number;
      totalCents: number;
      entrega: { tipo: string; bairro?: string };
      pagamento: string;
      criadoEm: string;
    };
  };

  it("pizza estruturada: item do snapshot carrega selecao (IDs) e preço oficial em centavos", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa], borderId: borderCatupiry } }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot).toBeDefined();
    expect(snapshot.itens).toEqual([{
      kind: "pizza",
      nome: "Pizza G",
      detalhe: "Calabresa · borda Catupiry Original",
      quantidade: 1,
      precoUnitarioCents: Math.round((precoCalabresaG + precoBordaCatupiryOriginalG) * 100),
      totalCents: Math.round((precoCalabresaG + precoBordaCatupiryOriginalG) * 100),
      selecao: { sizeId: sizeIdG, flavorIds: [flavorCalabresa], borderId: borderCatupiry },
    }]);
  });

  it("pizzaSelection com propriedade extra adulterada: pedido é aceito normalmente (campos oficiais válidos), mas o campo extra nunca chega ao snapshot", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{
        kind: "pizza", name: "", price: 0, qty: 1,
        pizzaSelection: {
          sizeId: sizeIdG,
          flavorIds: [flavorCalabresa],
          borderId: borderCatupiry,
          // Propriedades fora do contrato oficial — nunca devem sobreviver ao snapshot.
          precoUnitarioCents: 1,
          admin: true,
        },
      }],
    }));

    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const selecao = pedidos[0].snapshotOficial!.itens[0].selecao!;
    expect(selecao).toEqual({ sizeId: sizeIdG, flavorIds: [flavorCalabresa], borderId: borderCatupiry });
    expect(Object.keys(selecao).sort()).toEqual(["borderId", "flavorIds", "sizeId"]);
    expect(selecao).not.toHaveProperty("precoUnitarioCents");
    expect(selecao).not.toHaveProperty("admin");
  });

  it("item legado: snapshot não tem selecao, preço vem de officialUnitPrice (nunca do price do cliente)", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 999999, qty: 1 }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot.itens[0]).not.toHaveProperty("selecao");
    expect(snapshot.itens[0].precoUnitarioCents).toBe(Math.round(refri.price * 100));
    expect(snapshot.itens[0].precoUnitarioCents).not.toBe(999999 * 100);
  });

  it("carrinho misto (item novo por ID + item legado): snapshot traz os dois corretamente", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [
        { kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } },
        { kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 },
      ],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot.itens).toHaveLength(2);
    expect(snapshot.itens[0].selecao).toBeDefined();
    expect(snapshot.itens[1]).not.toHaveProperty("selecao");
    expect(snapshot.subtotalCents).toBe(Math.round((precoCalabresaG + refri.price) * 100));
  });

  it("quantidade > 1: totalCents do item = precoUnitarioCents * quantidade", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 3 }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const item = pedidos[0].snapshotOficial!.itens[0];
    expect(item.quantidade).toBe(3);
    expect(item.totalCents).toBe(item.precoUnitarioCents * 3);
  });

  it("preço adulterado no payload não afeta o snapshot (nem pizza por ID, nem item legado)", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 0.01, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    expect(pedidos[0].snapshotOficial!.itens[0].precoUnitarioCents).toBe(Math.round(precoCalabresaG * 100));
  });

  it("total/taxa adulterados no payload (campos que nem existem no contrato do servidor) não afetam o snapshot", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "delivery", bairro: "Centro", rua: "Rua X", numero: "1",
      pagamento: "Dinheiro", troco: "Sem troco",
      // total/taxaEntrega adulterados — nem existem no tipo PedidoApp do servidor.
      total: 1, taxaEntrega: 0,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot.taxaEntregaCents).toBe(Math.round(bairroCentro.fee * 100));
    expect(snapshot.totalCents).toBe(Math.round((refri.price + bairroCentro.fee) * 100));
    expect(snapshot.totalCents).not.toBe(100); // não aceitou o total:1 adulterado
  });

  it("pede uma nova conferência quando a taxa exibida é menor que a atual", async () => {
    const res = await POST(postReq({
      cliente: "Cliente de teste", telefone: "(99) 99999-9999", tipoEntrega: "delivery",
      bairro: "Centro", rua: "Rua X", numero: "1", pagamento: "Dinheiro", troco: "Sem troco",
      taxaEntregaVista: 1,
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 }],
    }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, code: "taxa_entrega_mudou" });
    expect(store.get("pedidos")).toBeFalsy();
  });

  it("taxa de entrega oficial (bairro real) aparece corretamente em centavos no snapshot", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "delivery", bairro: "Centro", rua: "Rua X", numero: "1",
      pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "simple", name: "Refrigerante 2L", detail: "", price: 15, qty: 1 }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot.entrega).toEqual({ tipo: "delivery", bairro: "Centro" });
    expect(snapshot.taxaEntregaCents).toBe(Math.round(bairroCentro.fee * 100));
  });

  it("seleção estruturada inválida: pedido é rejeitado (400) e nenhum snapshot é criado", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "pizza", name: "Pizza G", detail: "Calabresa", price: 50, qty: 1, pizzaSelection: { sizeId: "size-inexistente", flavorIds: [flavorCalabresa] } }],
    }));
    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("snapshot persistido é consistente com o total oficial gravado no pedido (subtotal + taxa = total, sem resgate)", async () => {
    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "delivery", bairro: "Centro", rua: "Rua X", numero: "1",
      pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "pizza", name: "", price: 0, qty: 1, pizzaSelection: { sizeId: sizeIdG, flavorIds: [flavorCalabresa] } }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const pedido = pedidos[0];
    const snapshot = pedido.snapshotOficial!;
    expect(snapshot.totalCents).toBe(Math.round(pedido.total * 100));
    expect(snapshot.descontoFidelidadeCents).toBe(0); // sem resgate
    expect(snapshot.subtotalCents - snapshot.descontoFidelidadeCents + snapshot.taxaEntregaCents).toBe(snapshot.totalCents);
    const somaItens = snapshot.itens.reduce((s, i) => s + i.totalCents, 0);
    expect(somaItens).toBe(snapshot.subtotalCents);
  });

  it("produto simples estruturado (Fase 6): item do snapshot carrega selecao (productId/flavorId) e preço oficial em centavos", async () => {
    const simpleCatalog = buildSimpleCatalog(MENU);
    const productIdCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.id;
    const flavorCalabresaCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.flavors!.find((f) => f.name === "Calabresa")!.id;

    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone } }],
    }));
    expect(res.status).toBe(200);
    const pedidos = store.get("pedidos") as PedidoComSnapshot[];
    const snapshot = pedidos[0].snapshotOficial!;
    expect(snapshot.itens).toEqual([{
      kind: "simple",
      nome: "Calzone",
      detalhe: "Sabor: Calabresa",
      quantidade: 1,
      precoUnitarioCents: 3000, // cardápio oficial 2026 — Calzone Calabresa = R$30
      totalCents: 3000,
      selecao: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone },
    }]);
  });

  it("REGRESSÃO — sabor esgota entre a montagem e o envio: rejeitado com 400, nunca cria o pedido com o preço/nome adulterado", async () => {
    const simpleCatalog = buildSimpleCatalog(MENU);
    const productIdCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.id;
    const flavorCalabresaCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.flavors!.find((f) => f.name === "Calabresa")!.id;
    store.set("esgotados", ["Calabresa"]);

    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "simple", name: "Calzone", detail: "Sabor: Calabresa", price: 35, qty: 1, simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone } }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("REGRESSÃO — produto inteiro esgota entre a montagem e o envio: rejeitado com 400", async () => {
    const simpleCatalog = buildSimpleCatalog(MENU);
    const productIdCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.id;
    const flavorCalabresaCalzone = simpleCatalog.calzone.find((l) => l.name === "Calzone")!.flavors!.find((f) => f.name === "Calabresa")!.id;
    store.set("esgotados", ["Calzone"]);

    const res = await POST(postReq({
      cliente: "Lucas Brito", telefone: "(99) 99999-9999", tipoEntrega: "retirada", pagamento: "Dinheiro", troco: "Sem troco",
      itens: [{ kind: "simple", name: "", price: 0, qty: 1, simpleSelection: { productId: productIdCalzone, flavorId: flavorCalabresaCalzone } }],
    }));

    expect(res.status).toBe(400);
    expect(store.get("pedidos")).toBeUndefined();
  });
});

describe("Pix privado de R$ 0,01 — teste operacional isolado", () => {
  function preparar() {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_PROJECT_ID", VERCEL_PROJECT_CHEFEBOT_OFICIAL);
    vi.stubEnv("CHEFEBOT_PIX_TESTE_CHAVE", "ad".repeat(32));
    vi.stubEnv("CHEFEBOT_PIX_TESTE_OPERADOR", "operador-pix");
    vi.stubEnv("CHEFEBOT_PIX_TESTE_ATE", new Date(Date.now() + 10 * 60_000).toISOString());
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
  }
  function request(token = "admin-pix-sintetico", body: unknown = { confirmar: true }, origin = ORIGEM_PIX_TESTE) {
    return new NextRequest(ORIGEM_PIX_TESTE + "/api/admin/pix-teste", { method: "POST",
      headers: { "content-type": "application/json", origin, ...(token ? { cookie: "auth-token=" + token } : {}) },
      body: JSON.stringify(body),
    });
  }
  it("não faz pedido em instalação desligada, fora da janela, Preview ou projeto legado", async () => {
    preparar();
    vi.stubEnv("CHEFEBOT_PIX_TESTE_ATE", new Date(Date.now() - 1_000).toISOString());
    expect((await PIX_TESTE(request())).status).toBe(404);
    vi.stubEnv("CHEFEBOT_PIX_TESTE_ATE", new Date(Date.now() + 31 * 60_000).toISOString());
    expect((await PIX_TESTE(request())).status).toBe(404);
    preparar();
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await PIX_TESTE(request())).status).toBe(404);
    preparar();
    vi.stubEnv("VERCEL_PROJECT_ID", "projeto-legado-sintetico");
    expect((await PIX_TESTE(request())).status).toBe(404);
    preparar();
    vi.stubEnv("CHEFEBOT_PIX_TESTE_CHAVE", "");
    expect((await PIX_TESTE(request())).status).toBe(404);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
  });
  it("aceita somente a sessão designada e a origem oficial; o operador não fornece preço", async () => {
    preparar();
    expect((await PIX_TESTE(request(""))).status).toBe(404);
    expect((await PIX_TESTE(request("atendente-sintetico"))).status).toBe(404);
    expect((await PIX_TESTE(request("dev-pix-sintetico"))).status).toBe(404);
    expect((await PIX_TESTE(request("admin-pix-sintetico", { confirmar: true }, "https://outra.example"))).status).toBe(404);
    expect((await PIX_TESTE(request("admin-pix-sintetico", { confirmar: true, total: 3 }))).status).toBe(400);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
  });
  it("não permite usar o item reservado pela rota pública, mesmo com o cookie do operador", async () => {
    preparar();
    const publico = new NextRequest(ORIGEM_PIX_TESTE + "/api/pedido-app", { method: "POST",
      headers: { "content-type": "application/json", cookie: "auth-token=admin-pix-sintetico" },
      body: JSON.stringify({ ...basePayload, itens: [{ kind: "simple", name: NOME_PIX_TESTE, price: 0.01, qty: 1 }] }),
    });
    expect((await POST(publico)).status).toBe(400);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
  });
  it("reenvios com a mesma ativação resultam em um pedido de retirada e um Pix de um centavo", async () => {
    preparar();
    const a = await PIX_TESTE(request());
    expect(a.status).toBe(200);
    expect(a.headers.get("cache-control")).toContain("no-store");
    const primeiro = await a.json();
    expect(primeiro).toMatchObject({ ok: true, total: 0.01, pix: {provider: "mercadopago", valorEsperado: 0.01} });
    const b = await PIX_TESTE(request());
    expect((await b.json()).pedidoId).toBe(primeiro.pedidoId);
    vi.stubEnv("CHEFEBOT_PIX_TESTE_ATE", new Date(Date.now() + 15 * 60_000).toISOString());
    expect((await (await PIX_TESTE(request())).json()).pedidoId).toBe(primeiro.pedidoId);
    expect(store.get("pedidos")).toMatchObject([{ id: primeiro.pedidoId, tipoEntrega: "retirada", status: "novo", pagamento: "Pix", testeOperacional: "pix_privado", telefone: "" }]);
    expect(store.get("pedidos")).toHaveLength(1);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledWith(expect.objectContaining({ valorEsperado: 0.01 }));
  });
  it("se o provedor não gerar o Pix automático, não usa Pix manual nem coloca pedido na fila", async () => {
    preparar();
    criarCobrancaPixMercadoPagoMock.mockRejectedValueOnce(new Error("provador de sandbox recusa valor"));
    const r = await PIX_TESTE(request());
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ ok: false });
    expect(store.get("pedidos")).toBeUndefined();
  });
});

describe("Delivery com pino antes do Pix, sem enviar cobrança real", () => {
  const centro = { lat: -4.2109, lng: -44.451, precisao: 12, confirmado: true };
  const semArea = { lat: -4.231, lng: -44.48, precisao: 12, confirmado: true };
  const id = "web-checkout-" + "8ec9".repeat(8);
  const dados = { ...basePayload, email: "cliente@example.com", clientRequestId: id };
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_CHEFE_CHECKOUT_GPS_OBRIGATORIO", "1");
    vi.stubEnv("PIX_PROVIDER", "mercadopago");
  });

  it("não chama Pix sem coordenada ou com bairro diferente de uma área confirmada", async () => {
    expect((await POST(postReq(dados))).status).toBe(422);
    expect((await POST(postReq({ ...dados, bairro: "Santo Antonio", pinoCheckout: centro }))).status).toBe(422);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    expect(store.get("pedidos")).toBeUndefined();
  });

  it.each(["Santo Antonio", "Proximo ao posto Recreio"])("mantém pino e taxa em %s, inclusive após reenviar", async (bairro) => {
    store.set("cardapio", { neighborhoods: [{ name: bairro, fee: 5 }] });
    const responderPix = criarCobrancaPixMercadoPagoMock.getMockImplementation()!;
    criarCobrancaPixMercadoPagoMock.mockImplementationOnce((entrada: { pedidoId: string }) => {
      expect(store.get("destino-gps:pedido:" + entrada.pedidoId)).toMatchObject({ lat: semArea.lat, lng: semArea.lng });
      return responderPix(entrada);
    });
    const payload = { ...dados, bairro, pinoCheckout: semArea };
    const primeiro = await POST(postReq(payload));
    expect(primeiro.status).toBe(200);
    const corpo = await primeiro.json();
    expect(corpo).not.toHaveProperty("pinoCheckout");
    expect((store.get("pedidos") as PedidoSalvo[])[0].taxaEntrega).toBe(5);
    const segundo = await POST(postReq(payload));
    expect(segundo.status).toBe(200);
    expect((await segundo.json()).pedidoId).toBe(corpo.pedidoId);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
    expect((store.get("pedidos") as PedidoSalvo[])).toHaveLength(1);
  });

  it("aceita o pino escolhido no mapa sem precisão de GPS e mantém a taxa oficial", async () => {
    const pinoCheckout = { lat: semArea.lat, lng: semArea.lng, origem: "mapa", confirmado: true };
    const bairro = "Santo Antonio";
    store.set("cardapio", { neighborhoods: [{ name: bairro, fee: 5 }] });
    const resposta = await POST(postReq({ ...dados, bairro, pinoCheckout }));
    expect(resposta.status).toBe(200);
    const { pedidoId } = await resposta.json();
    expect(store.get("destino-gps:pedido:" + pedidoId)).toMatchObject({ lat: semArea.lat, lng: semArea.lng });
    expect(store.get("pedidos")).toMatchObject([{ id: pedidoId, taxaEntrega: 5 }]);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
  });

  it("se a gravação privada do pino falhar, não chama Pix nem cria pedido", async () => {
    redisMock.set.mockImplementation(async (chave, valor, opts) =>
      chave.startsWith("destino-gps:pedido:") ? null : defaultSetImpl(chave, valor, opts));
    const resposta = await POST(postReq({ ...dados, pinoCheckout: centro }));
    expect(resposta.status).toBeGreaterThanOrEqual(500);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    expect(store.get("pedidos")).toBeUndefined();
  });
});

describe("GPS confirmado no fluxo novo, sem cobrança real",()=>{
  const centro={lat:-4.2109,lng:-44.451,precisao:12,confirmado:true};
  const id="web-checkout-"+"b87e".repeat(8);
  const dados={...basePayload,bairro:"Centro",email:"cliente@example.com",clientRequestId:id};
  beforeEach(()=>{
    vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
    vi.stubEnv("AUTH_SECRET","x".repeat(32));
    vi.stubEnv("PIX_PROVIDER","mercadopago");
  });
  it("impede delivery sem prova ou com pino manual antes de criar Pix",async()=>{
    const r=await POST(postReq({...dados,pinoCheckout:centro}));
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({code:"gps_obrigatorio"});
    const m=await POST(postReq({...dados,pinoCheckout:{...centro,origem:"mapa"}}));
    expect(m.status).toBe(422);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    expect(store.get("pedidos")).toBeUndefined();
  });
  it("aceita confirmação válida e refaz leitura do Pix já criado mesmo sem prova nova",async()=>{
    const {emitirGpsCheckout}=await import("@/lib/gpsCheckoutToken.server");
    const prova=emitirGpsCheckout(centro,"Centro")!;
    const r=await POST(postReq({...dados,pinoCheckout:centro,...prova}));
    expect(r.status).toBe(200);
    const outro=await POST(postReq({...dados,pinoCheckout:centro}));
    expect(outro.status).toBe(200);
    expect((await outro.json()).pedidoId).toBe((await r.json()).pedidoId);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
  });
  it("aceita pino manual validado e mantém a taxa do bairro",async()=>{
    const {emitirGpsCheckout}=await import("@/lib/gpsCheckoutToken.server");
    const pinoCheckout={lat:centro.lat,lng:centro.lng,origem:"mapa",confirmado:true};
    const errado=emitirGpsCheckout(pinoCheckout,"Centro")!;
    expect((await POST(postReq({...dados,pinoCheckout,...errado}))).status).toBe(422);
    expect(criarCobrancaPixMercadoPagoMock).not.toHaveBeenCalled();
    const prova=emitirGpsCheckout(pinoCheckout,"Centro",Date.now(),"mapa")!;
    const certo=await POST(postReq({...dados,pinoCheckout,...prova}));
    expect(certo.status).toBe(200);
    expect(store.get("pedidos")).toMatchObject([{bairro:"Centro",taxaEntrega:3}]);
    expect(criarCobrancaPixMercadoPagoMock).toHaveBeenCalledTimes(1);
  });
  it.each([false,true])("só lembra depois da entrega registrada: título %s",async nomear=>{
    efeitosPosResposta.length=0;
    const {emitirGpsCheckout}=await import("@/lib/gpsCheckoutToken.server");
    const prova=emitirGpsCheckout(centro,"Centro")!;
    const cookie=await criarTokenCliente({clienteId:"cliente-teste-a",telefone:"99999999999"});
    const req=(body:unknown,auth?:string)=>new NextRequest("https://chefedapizza.com.br/api/pedido-app",{
      method:"POST",headers:{"content-type":"application/json",...(auth?{cookie:"cliente-token="+auth}:{})},body:JSON.stringify(body)
    });
    const a=await POST(req({...dados,pinoCheckout:centro,nomearMinhaCasa:nomear},cookie));
    expect(a.status).toBe(422);
    expect(efeitosPosResposta).toHaveLength(0);
    const b=await POST(req({...dados,pinoCheckout:centro,...prova,nomearMinhaCasa:nomear},cookie));
    expect(b.status).toBe(200);
    expect(await b.json()).toMatchObject({memoriaEndereco:{tipo:"conta"}});
    expect(store.get("pedidos")).toHaveLength(1);
    expect(efeitosPosResposta).toHaveLength(1);
    await efeitosPosResposta[0]();
    const registro=[...store].find(([k])=>k.startsWith("cliente:ultimo-endereco-entrega:v1:"))?.[1];
    expect(registro).toMatchObject({endereco:{bairro:"Centro",rua:dados.rua,numero:dados.numero},minhaCasa:nomear});
    await POST(req({...dados,pinoCheckout:centro,...prova,nomearMinhaCasa:nomear},cookie));
    expect(efeitosPosResposta).toHaveLength(1);
  });
  it("continua aceitando retirada sem GPS",async()=>{
    const r=await POST(postReq({...dados,tipoEntrega:"retirada",pagamento:"Dinheiro",troco:"Sem troco"}));
    expect(r.status).toBe(200);
  });
});

describe("POST /api/pedido-app — bairro não atendido", () => {
  it("recusa delivery público para bairro fora da lista, sem gravar e sem cobrar taxa zero", async () => {
    const r = await POST(postReq({ ...basePayload, pagamento: "Dinheiro", troco: "Sem troco", bairro: "Bairro Inexistente Sintético" }));
    expect(r.status).toBe(422);
    expect((await r.json()).code).toBe("bairro_nao_atendido");
    expect(store.get("pedidos")).toBeUndefined();
  });

  it("bairro da lista com caixa/espaços diferentes continua aceito", async () => {
    const r = await POST(postReq({ ...basePayload, pagamento: "Dinheiro", troco: "Sem troco", bairro: "  centro " }));
    expect(r.status).toBe(200);
  });
});
