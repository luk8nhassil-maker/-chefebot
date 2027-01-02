import type { BehaviorTimelineEvent } from "./behaviorAnalyticsRead";
import type { RitmoCompraCliente } from "./purchaseTiming";

// Traduz os registros de navegação de um cliente em uma história simples:
// o que fez, até onde foi e o que deu errado. Função pura, sem I/O.
// Falta de registro não prova que a pessoa não fez: nunca dá veredito verde.

export type Evento = Pick<BehaviorTimelineEvent, "eventId" | "sessionId" | "type" | "occurredAtMs" | "context">;
export type RespostaJornada = {
  periodoDias: number;
  timeline: { events: Evento[]; truncated: boolean };
  summary: { searches: number; productViews: number; totalEngagementSeconds: number; medianDaysBetweenSessions: number | null };
  purchaseTiming: Pick<RitmoCompraCliente, "janelaAnaliseDias" | "pedidosAnalisados" | "faseMes" | "confianca" | "janelaProvavel" | "diaSemanaMaisForte" | "horarioMaisForte" | "distribuicaoMes">;
};
type Numero = { nome: string; valor: number; texto: string };

const br = (n: number) => n.toLocaleString("pt-BR");
const plural = (n: number, um: string, varios: string) => `${br(n)} ${n === 1 ? um : varios}`;

const TELA: Record<string, string> = {
  "sc-start": "início do cardápio", "sc-list": "lista de produtos", "sc-novidades": "novidades", "sc-promo": "promoções",
  "flavor-modal": "escolha do sabor", "sc-build": "montar a pizza", "sc-border": "escolha da borda", "sc-addons": "adicionais",
  "sc-suco-leite": "suco com ou sem leite", "sc-macarronada-size": "tamanho da macarronada", "sc-macarronada-addon": "adicionais da macarronada",
  "sc-cart": "sacola", "sc-delivery": "entrega", "sc-pay": "pagamento", "sc-done": "pedido feito",
  cliente: "minha conta", telefone: "entrar com o telefone", otp: "código de entrada", nome: "nome do cliente", confirmar: "confirmar dados", perfil: "perfil",
  carregando: "minha conta", ranking: "ranking", "cliente-pedidos": "meus pedidos", pedido_detalhe: "detalhes do pedido", rastrear: "acompanhar o pedido",
};
const FALHA: Record<string, string> = {
  request_rejected: "o sistema não aceitou o pedido",
  service_unavailable: "o sistema estava com problema",
  network_error: "a internet falhou no meio",
};

function descrever(e: Evento, produtos: ReadonlyMap<string, string>): string {
  const c = e.context;
  const produto = c.productId ? produtos.get(c.productId) : undefined;
  switch (e.type) {
    case "app_open": return "Entrou no site";
    case "whatsapp_link_verified": return "Veio pelo link do WhatsApp da loja";
    case "screen_view": return c.screen && TELA[c.screen] ? `Abriu: ${TELA[c.screen]}` : "Abriu uma tela";
    case "search_used": return "Usou a busca";
    case "category_view": return "Abriu uma categoria do cardápio";
    case "product_view": return produto ? `Olhou: ${produto}` : "Olhou um produto";
    case "cart_add": return produto ? `Pôs na sacola: ${produto}` : "Pôs um produto na sacola";
    case "cart_remove": return "Tirou um produto da sacola";
    case "cart_quantity_change": return "Mudou a quantidade na sacola";
    case "cart_state": return typeof c.cartItems !== "number" ? "Mexeu na sacola" : c.cartItems === 0 ? "Sacola vazia" : `Sacola com ${plural(c.cartItems, "item", "itens")}`;
    case "checkout_start": return "Começou a fechar o pedido";
    case "delivery_step_view": return "Chegou na parte da entrega";
    case "payment_step_view": return "Chegou na parte do pagamento";
    case "order_submit_attempt": return "Tocou para enviar o pedido";
    case "action_result": return c.outcome === "success" ? "O site avisou que o pedido foi enviado" : `Não conseguiu enviar: ${FALHA[c.failureCode ?? ""] ?? "motivo não guardado"}`;
    case "order_created": return "Pedido feito";
    case "ranking_open": return "Abriu o ranking";
    case "cofre_open": return "Abriu o cofre";
    case "fidelity_open": return "Abriu os pontos";
    case "page_exit": return "Saiu da tela";
    default: return "Outra ação";
  }
}

const falhou = (e: Evento) => e.type === "action_result" && e.context.outcome === "failure";

// Do mais longe para o mais perto: até onde a visita chegou.
const ETAPAS: Array<{ tipos: string[]; texto: string }> = [
  { tipos: ["order_submit_attempt", "action_result"], texto: "Tentou enviar o pedido" },
  { tipos: ["payment_step_view"], texto: "Parou no pagamento" },
  { tipos: ["checkout_start", "delivery_step_view"], texto: "Parou na entrega" },
  { tipos: ["cart_add", "cart_remove", "cart_quantity_change"], texto: "Parou com a sacola" },
  { tipos: ["product_view", "category_view", "search_used"], texto: "Só olhou o cardápio" },
];

function montarVisita(eventos: Evento[], produtos: ReadonlyMap<string, string>) {
  const ordem = [...eventos].sort((a, b) => a.occurredAtMs - b.occurredAtMs);
  const passos: Array<{ id: string; em: number; texto: string; vezes: number; erro: boolean; pedido: boolean }> = [];
  for (const e of ordem) {
    const texto = descrever(e, produtos);
    const ultimo = passos.at(-1);
    if (ultimo?.texto === texto) ultimo.vezes++;
    else passos.push({ id: e.eventId, em: e.occurredAtMs, texto, vezes: 1, erro: falhou(e), pedido: e.type === "order_created" });
  }
  const tipos = new Set<string>(ordem.map((e) => e.type));
  const pediu = ordem.some((e) => e.type === "order_created" || (e.type === "action_result" && e.context.outcome === "success"));
  const falhas = ordem.filter(falhou).length;
  return {
    id: ordem[0].sessionId,
    inicio: ordem[0].occurredAtMs,
    fim: ordem[ordem.length - 1].occurredAtMs,
    etapa: pediu ? "Fez o pedido" : ETAPAS.find((x) => x.tipos.some((t) => tipos.has(t)))?.texto ?? "Só entrou",
    pediu,
    fechamento: tipos.has("checkout_start") || tipos.has("delivery_step_view") || tipos.has("payment_step_view") || tipos.has("order_submit_attempt"),
    falhas,
    passos,
  };
}

const DIA: Record<string, string> = { domingo: "no domingo", segunda: "na segunda", terca: "na terça", quarta: "na quarta", quinta: "na quinta", sexta: "na sexta", sabado: "no sábado" };
const FASE: Record<string, string> = { inicio: "Costuma comprar no começo do mês", meio: "Costuma comprar no meio do mês", fim: "Costuma comprar no fim do mês", distribuido: "Não tem uma época certa do mês" };
const CERTEZA: Record<string, string> = { alta: "Dá para confiar: o costume se repete bastante.", media: "É um bom palpite, mas pode mudar.", baixa: "É só um palpite: ainda há poucos sinais." };

function resumirCostume(p: RespostaJornada["purchaseTiming"]) {
  const base = `${plural(p.pedidosAnalisados, "pedido entregue", "pedidos entregues")} nos últimos ${p.janelaAnaliseDias} dias`;
  if (p.pedidosAnalisados < 3 || !FASE[p.faseMes]) {
    return { titulo: "Ainda não dá para saber", texto: `São precisos 3 pedidos entregues. Este cliente tem ${br(p.pedidosAnalisados)} nos últimos ${p.janelaAnaliseDias} dias.`, certeza: null, meses: null };
  }
  const partes = [
    p.faseMes !== "distribuido" && p.janelaProvavel ? `entre os dias ${p.janelaProvavel.inicioDia} e ${p.janelaProvavel.fimDia}` : null,
    p.diaSemanaMaisForte ? `mais ${DIA[p.diaSemanaMaisForte.label] ?? p.diaSemanaMaisForte.label}` : null,
    p.horarioMaisForte ? `das ${p.horarioMaisForte.inicioHora}h às ${p.horarioMaisForte.fimHora}h` : null,
  ].filter(Boolean).join(", ");
  return {
    titulo: FASE[p.faseMes],
    texto: `${partes ? `${partes[0].toUpperCase()}${partes.slice(1)}. ` : ""}Conta feita com ${base}.`,
    certeza: CERTEZA[p.confianca] ?? null,
    meses: [
      { nome: "Dias 1 a 10", valor: p.distribuicaoMes.inicio },
      { nome: "Dias 11 a 20", valor: p.distribuicaoMes.meio },
      { nome: "Dias 21 a 31", valor: p.distribuicaoMes.fim },
    ],
  };
}

export function resumirJornada(r: RespostaJornada, produtos: ReadonlyMap<string, string> = new Map()) {
  const porVisita = new Map<string, Evento[]>();
  for (const e of r.timeline.events) porVisita.set(e.sessionId, [...(porVisita.get(e.sessionId) ?? []), e]);
  const visitas = [...porVisita.values()].map((v) => montarVisita(v, produtos)).sort((a, b) => b.inicio - a.inicio);

  const comPedido = visitas.filter((v) => v.pediu).length;
  const naoTerminou = visitas.filter((v) => v.fechamento && !v.pediu).length;
  const comErro = visitas.filter((v) => v.falhas > 0);
  const ultima = visitas[0] ?? null;
  // Só fica em aberto se o cliente não pediu na mesma visita nem depois.
  const erroAberto = comErro.some((v) => !visitas.some((o) => o.pediu && o.inicio >= v.inicio));

  const vistos = new Map<string, number>();
  for (const e of r.timeline.events) if (e.type === "product_view" && e.context.productId) vistos.set(e.context.productId, (vistos.get(e.context.productId) ?? 0) + 1);
  const repetido = [...vistos].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])[0];

  const minutos = Math.round(r.summary.totalEngagementSeconds / 60);
  const intervalo = r.summary.medianDaysBetweenSessions;
  return {
    nivel: (erroAberto ? "atencao" : "neutro") as "atencao" | "neutro",
    titulo: !ultima ? "Nenhum registro deste cliente"
      : erroAberto ? "O pedido deu erro na hora de enviar"
      : comPedido > 0 ? `Pediu em ${br(comPedido)} de ${plural(visitas.length, "visita", "visitas")}`
      : `Entrou ${plural(visitas.length, "vez", "vezes")} e não pediu pelo site`,
    frase: !ultima ? `Nada nos últimos ${r.periodoDias} dias. Só aparece quem entrou na conta, pediu pelo site ou abriu o link do WhatsApp da loja.`
      : erroAberto ? "Depois do erro, não aparece nenhum pedido deste cliente. Vale perguntar se ele conseguiu pedir."
      : null,
    ultima,
    numeros: [
      { nome: visitas.length === 1 ? "Visita" : "Visitas", valor: visitas.length, texto: `Nos últimos ${r.periodoDias} dias` },
      { nome: "Com pedido", valor: comPedido, texto: "Terminou e pediu pelo site" },
      { nome: "Quase pediu", valor: naoTerminou, texto: "Chegou na entrega ou no pagamento e não pediu" },
      { nome: "Com erro ao enviar", valor: comErro.length, texto: "O pedido não foi na hora" },
    ] as Numero[],
    repetido: repetido ? `Olhou ${produtos.get(repetido[0]) ?? "o mesmo produto"} ${br(repetido[1])} vezes. Pode estar com vontade ou em dúvida.` : null,
    costume: resumirCostume(r.purchaseTiming),
    outros: [
      { nome: "Buscas", valor: r.summary.searches, texto: "Vezes que usou a busca" },
      { nome: "Produtos olhados", valor: r.summary.productViews, texto: "Contando os repetidos" },
      { nome: "Mexidas na sacola", valor: r.timeline.events.filter((e) => ["cart_add", "cart_remove", "cart_quantity_change"].includes(e.type)).length, texto: "Pôs, tirou ou mudou a quantidade" },
    ] as Numero[],
    tempo: minutos < 1 ? "menos de 1 minuto" : plural(minutos, "minuto", "minutos"),
    volta: intervalo === null ? null : intervalo < 1 ? "Costuma voltar no mesmo dia." : `Costuma voltar a cada ${plural(Math.round(intervalo), "dia", "dias")}.`,
    visitas,
    incompleto: r.timeline.truncated,
  };
}
