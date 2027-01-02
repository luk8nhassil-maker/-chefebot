import type { ItemSinal, Nivel } from "./sinalWhatsapp";

// Traduz o diagnóstico e o teste real do WhatsApp em palavras comuns.
// Função pura, sem I/O. O que não deu para conferir nunca fica verde.

export type EstadoTeste =
  | "created" | "outbound_sent" | "outbound_failed" | "inbound_received"
  | "acknowledgement_sent" | "acknowledgement_failed" | "roundtrip_ok" | "expired";

export type Teste = {
  revision?: number; token: string; phoneMascarado: string; state: EstadoTeste; createdAt: number; expiresAt: number;
  outboundAt?: number; outboundLatencyMs?: number; outboundAttempts?: number; outboundHttpStatus?: number;
  outboundMessageIdMasked?: string; outboundError?: string; inboundAt?: number;
  ackAttempts?: number; ackHttpStatus?: number; ackMessageIdMasked?: string; ackError?: string;
};
export type ItemDuvida = {
  hasJob: boolean; state: string; leaseRecovery: boolean; linkedToLastCanary: boolean; sameAuthorizedPhone: boolean;
  exactCanaryText: boolean; canaryDedupe: boolean; withinLastTestWindow: boolean; olderThan20Min: boolean;
};
export type DadosTecnico = {
  providerConfigured: boolean;
  providerConnectionState: { erro?: string; estado?: unknown };
  webhookConfigured: { erro?: string; urlConfigurada?: string; apontaParaProducao?: boolean; eventosOk?: boolean };
  inboundLastSeenAt: number | null;
  outboundLastSuccessAt: number | null;
  botGlobalEnabled: boolean | null;
  canaryPhoneConfigured: boolean;
  canaryPhoneMascarado: string | null;
  manualConversation: boolean;
  canary: Teste | null;
  quarantine?: { total: number; lastCanaryHasJobId: boolean; items: ItemDuvida[] };
};
type Linha = ItemSinal & { titulo?: string; acao?: string };

const SUPORTE = "Avise o suporte.";
const ESPERE = "Espere alguns minutos e toque em Atualizar. Se continuar assim, avise o suporte.";

function linhas(d: DadosTecnico): Linha[] {
  const { erro, estado } = d.providerConnectionState;
  const conexao: Linha = !d.providerConfigured
    ? { nome: "Conexão", nivel: "problema", texto: "O WhatsApp não está configurado neste sistema", titulo: "O WhatsApp não está configurado", acao: SUPORTE }
    : erro || estado === undefined || estado === null
      ? { nome: "Conexão", nivel: "atencao", texto: "Não deu para conferir agora", titulo: "Não consegui conferir a conexão", acao: ESPERE }
      : estado === "open"
        ? { nome: "Conexão", nivel: "ok", texto: "WhatsApp conectado" }
        : estado === "connecting"
          ? { nome: "Conexão", nivel: "atencao", texto: "Tentando conectar", titulo: "O WhatsApp está tentando conectar", acao: ESPERE }
          : { nome: "Conexão", nivel: "problema", texto: "WhatsApp desconectado", titulo: "WhatsApp desconectado: o robô parou", acao: "Abra o painel da loja e leia o QR Code com o celular da loja." };

  const w = d.webhookConfigured;
  const entrada: Linha = w.erro
    ? { nome: "Mensagens entrando", nivel: "atencao", texto: "Não deu para conferir agora", titulo: "Não consegui conferir se as mensagens entram", acao: ESPERE }
    : w.apontaParaProducao && w.eventosOk
      ? { nome: "Mensagens entrando", nivel: "ok", texto: "O WhatsApp entrega as mensagens dos clientes para o robô" }
      : { nome: "Mensagens entrando", nivel: "problema", texto: w.apontaParaProducao ? "Falta ligar o aviso de mensagem nova" : "O WhatsApp está mandando as mensagens para outro endereço", titulo: "As mensagens dos clientes podem não chegar no robô", acao: SUPORTE };

  const robo: Linha = d.botGlobalEnabled === true
    ? { nome: "Robô", nivel: "ok", texto: "Robô novo ligado, respondendo os clientes" }
    : d.botGlobalEnabled === false
      ? { nome: "Robô", nivel: "atencao", texto: "Robô novo pausado: quem responde é o robô antigo", titulo: "O robô novo está pausado", acao: "Se não foi de propósito, ative de novo na tela de Pedidos." }
      : { nome: "Robô", nivel: "atencao", texto: "Não deu para conferir se está ligado", titulo: "Não consegui conferir o robô", acao: ESPERE };

  const n = d.quarantine?.total ?? 0;
  const duvida: Linha[] = n === 0 ? [] : [n < 0
    ? { nome: "Mensagens com dúvida", nivel: "atencao", texto: "Não deu para conferir agora", titulo: "Não consegui conferir tudo", acao: ESPERE }
    : { nome: "Mensagens com dúvida", nivel: "atencao", texto: `${n === 1 ? "1 mensagem sem" : `${n} mensagens sem`} saber se foi enviada. O teste pode ficar travado até o suporte olhar`, titulo: `Tem ${n === 1 ? "1 mensagem" : `${n} mensagens`} com dúvida`, acao: SUPORTE }];

  return [conexao, entrada, robo, ...duvida];
}

export function resumirTecnico(d: DadosTecnico): { nivel: Nivel; titulo: string; acao: string | null; itens: ItemSinal[] } {
  const itens = linhas(d);
  const pior = itens.find((i) => i.nivel === "problema") ?? itens.find((i) => i.nivel === "atencao");
  return {
    nivel: pior?.nivel ?? "ok",
    titulo: pior?.titulo ?? "O WhatsApp está pronto",
    acao: pior?.acao ?? null,
    itens: itens.map(({ nome, nivel, texto }) => ({ nome, nivel, texto })),
  };
}

const MOTIVOS: Record<string, string> = {
  http_400_numero_invalido: "O número de teste está escrito errado.",
  http_400_numero_nao_registrado: "O número de teste não tem WhatsApp.",
  http_400_nao_aceitavel: "O WhatsApp recusou a mensagem, mesmo conectado.",
  http_400_sessao_indisponivel: "O WhatsApp da loja não estava pronto para enviar.",
  http_400_formato_invalido: "O WhatsApp recusou o formato da mensagem.",
  http_400: "O WhatsApp recusou a mensagem e não disse o motivo.",
};
export const motivoFalha = (codigo: unknown) =>
  (typeof codigo === "string" && MOTIVOS[codigo]) || "O WhatsApp não confirmou o envio.";

/** Ainda pode mudar sozinho? Quem decide o vencimento é o servidor (`expired`). */
export const testeEmAberto = (t: Teste | null) =>
  !!t && ["created", "outbound_sent", "inbound_received", "acknowledgement_sent"].includes(t.state);

/** Uma leitura atrasada nunca faz o teste voltar um passo. */
export function testeMaisNovo(atual: Teste | null, lido: Teste | null): Teste | null {
  if (!atual || !lido) return lido;
  if (atual.token !== lido.token) return lido.createdAt >= atual.createdAt ? lido : atual;
  return (lido.revision ?? 0) >= (atual.revision ?? 0) ? lido : atual;
}

/** De quanto em quanto tempo olhar o teste: rápido no começo, calmo depois, e para. */
export function proximaConsulta(esperandoMs: number): number | null {
  if (esperandoMs < 2 * 60_000) return 3_000;
  return esperandoMs < 15 * 60_000 ? 10_000 : null;
}

/** O que aconteceu no último teste, e o que falta fazer. */
export function resumirTeste(t: Teste, agora: number): { nivel: Nivel; titulo: string; acao: string | null; passos: ItemSinal[] } {
  const espera = t.state === "created" || t.state === "outbound_sent";
  // A tela pode ficar aberta depois do prazo: confere de novo aqui.
  const venceu = t.state === "expired" || (espera && agora > t.expiresAt);
  const respondeu = !!t.inboundAt || ["inbound_received", "acknowledgement_sent", "acknowledgement_failed", "roundtrip_ok"].includes(t.state);
  const enviou = respondeu || !!t.outboundAt || t.state === "outbound_sent";
  const falhouEnvio = t.state === "outbound_failed";
  const falhouFim = t.state === "acknowledgement_failed";
  const ok = t.state === "roundtrip_ok";

  const passos: ItemSinal[] = [
    { nome: "1. Mensagem enviada", nivel: falhouEnvio ? "problema" : enviou ? "ok" : "atencao", texto: falhouEnvio ? motivoFalha(t.outboundError) : enviou ? "O WhatsApp aceitou o envio" : venceu ? "Não deu para confirmar" : "Enviando" },
    { nome: "2. Resposta do celular de teste", nivel: respondeu ? "ok" : "atencao", texto: respondeu ? "Chegou no robô" : falhouEnvio ? "Não chegou nesta parte" : venceu ? "Ninguém respondeu a tempo" : `Falta responder com o código ${t.token}` },
    { nome: "3. Robô confirmou", nivel: ok ? "ok" : falhouFim ? "problema" : "atencao", texto: ok ? "Ida e volta completa" : falhouFim ? motivoFalha(t.ackError) : t.state === "acknowledgement_sent" ? "Enviada, falta conferir" : respondeu ? "Enviando a confirmação" : falhouEnvio || venceu ? "Não chegou nesta parte" : "Vem depois da resposta" },
  ];
  if (ok) return { nivel: "ok", titulo: "Deu certo: o robô enviou e recebeu", acao: null, passos };
  if (falhouEnvio) return { nivel: "problema", titulo: "A mensagem de teste não saiu", acao: "Não repita o teste. Avise o suporte.", passos };
  if (falhouFim) return { nivel: "problema", titulo: "O robô recebeu, mas não conseguiu confirmar", acao: "Não repita o teste. Avise o suporte.", passos };
  if (venceu) return { nivel: "atencao", titulo: respondeu ? "O teste não terminou a tempo" : "O teste venceu sem resposta", acao: "Faça outro teste quando estiver com o celular na mão.", passos };
  if (respondeu) return { nivel: "atencao", titulo: "Quase lá: o robô está confirmando", acao: "Espere um pouco. Esta tela muda sozinha.", passos };
  return { nivel: "atencao", titulo: t.state === "created" ? "O teste está sendo enviado" : "Falta responder no celular", acao: t.state === "created" ? "Espere um pouco. Esta tela muda sozinha." : `Responda só com o código ${t.token}. Esta tela muda sozinha quando a resposta chegar.`, passos };
}

/** Resposta do botão de teste. O servidor fala técnico; aqui vira frase. */
export function explicarRecusaTeste(status: number, retryAfterSeconds?: number): string {
  if (status === 409) return "O teste não foi feito: tem mensagem com dúvida. Nada foi enviado. Avise o suporte.";
  if (status === 429) {
    const min = Math.max(1, Math.ceil((retryAfterSeconds ?? 300) / 60));
    return `Espere ${min === 1 ? "1 minuto" : `${min} minutos`} para fazer outro teste. Nada foi enviado.`;
  }
  if (status === 401 || status === 403) return "Você precisa entrar de novo para fazer o teste. Nada foi enviado.";
  if (status === 503) return "O teste não foi feito: o sistema não está pronto para testar agora. Nada foi enviado.";
  return "Não sei se o teste foi feito. Toque em Atualizar antes de tentar de novo.";
}

/** Frase para gente; `codigo` guarda todas as marcações para o suporte. */
export function explicarDuvida(i: ItemDuvida): { texto: string; codigo: string } {
  const doTeste = i.linkedToLastCanary || i.exactCanaryText || i.canaryDedupe;
  const texto = !i.hasJob ? "O registro dela sumiu"
    : doTeste ? "É a mensagem do último teste"
    : i.sameAuthorizedPhone ? "Foi para o número de teste"
    : "Foi para outro número, pode ser de cliente";
  const sim = (b: boolean) => (b ? "S" : "N");
  return {
    texto: `${texto}${i.hasJob ? i.olderThan20Min ? ", há mais de 20 minutos" : ", há menos de 20 minutos" : ""}`,
    codigo: `${i.state} ${[i.hasJob, i.leaseRecovery, i.linkedToLastCanary, i.sameAuthorizedPhone, i.exactCanaryText, i.canaryDedupe, i.withinLastTestWindow, i.olderThan20Min].map(sim).join("")}`,
  };
}
