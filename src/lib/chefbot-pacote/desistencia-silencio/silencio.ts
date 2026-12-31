// Silêncio — resgate único aos 10 min, desistência aos 30 min.
// Módulo puro: recebe o estado e o "agora", devolve decisão. Quem agenda,
// envia e persiste é a integração (área 12). Clique sozinho NÃO zera o
// relógio: só atividade confirmada (pedido com número igual ao do WhatsApp
// que recebeu o código — regra da área 1) ou mensagem do cliente.

export const RESGATE_APOS_MS = 10 * 60 * 1000;
// Janela máxima do resgate (auditoria F6): se a primeira avaliação só
// acontecer muito depois dos 10 min, não manda resgate atrasado colado na
// desistência dos 30 — espera e encerra em silêncio aos 30.
export const RESGATE_ATE_MS = 20 * 60 * 1000;
export const DESISTENCIA_APOS_MS = 30 * 60 * 1000;

// ATENÇÃO: o arquivo aprovado diz "uma única mensagem de resgate curta com
// link", sem texto exato. Este texto é proposta — precisa do OK do Lucas
// antes de ligar. A integração pode anexar o código ?c= da área 1 ao link.
export const MENSAGEM_RESGATE_PROPOSTA =
  "Oi! Ainda quer pedir? Pelo link você monta seu pedido na hora, sem esperar: chefedapizza.com.br/cardapio 😊";

export type FasePedido = "sem-pedido" | "montando" | "cozinha" | "entrega" | "entregue";

export interface EstadoSilencio {
  conversaAtiva: boolean;
  /** Última mensagem do cliente OU atividade confirmada (epoch ms). */
  ultimaAtividadeConfirmadaEm: number | null;
  /** Quando o resgate deste episódio de silêncio foi enviado; null = ainda não. */
  resgateEnviadoEm: number | null;
  fasePedido: FasePedido;
}

export const ESTADO_SILENCIO_INICIAL: EstadoSilencio = {
  conversaAtiva: false,
  ultimaAtividadeConfirmadaEm: null,
  resgateEnviadoEm: null,
  fasePedido: "sem-pedido",
};

export type EventoSilencio =
  | { tipo: "mensagem-cliente" }
  /** Pedido/atividade com número igual ao dono do código (área 1 confirma). */
  | { tipo: "atividade-confirmada" }
  /** Clique/abertura do link sem prova de quem clicou: não zera nada. */
  | { tipo: "clique-sozinho" }
  | { tipo: "pedido-na-cozinha" }
  | { tipo: "pedido-saiu-entrega" }
  | { tipo: "pedido-entregue" }
  | { tipo: "resgate-enviado" }
  /** Integração abre conversa nova de verdade (ex.: cliente volta outro dia
   *  querendo pedir). Sem este evento, mensagem após entregue é só
   *  agradecimento/conversa encerrada — não reabre relógio de resgate. */
  | { tipo: "nova-conversa" }
  | { tipo: "conversa-encerrada" };

/** Aplica um evento e devolve um estado novo (não altera o recebido). */
export function registrarEventoSilencio(
  estado: EstadoSilencio,
  evento: EventoSilencio,
  agora: number,
): EstadoSilencio {
  switch (evento.tipo) {
    case "mensagem-cliente":
      // Após entregue, "chegou, obrigado" NÃO reabre episódio de silêncio
      // (auditoria F6): mantém fase entregue, sem resgate nem desistência.
      // Conversa nova de verdade entra pelo evento "nova-conversa".
      if (estado.fasePedido === "entregue") return estado;
      // Novo episódio de silêncio: o resgate pode acontecer de novo, uma vez.
      return { ...estado, conversaAtiva: true, ultimaAtividadeConfirmadaEm: agora, resgateEnviadoEm: null };
    case "atividade-confirmada":
      // Atividade confirmada após entregue é pedido novo montando.
      return {
        ...estado,
        conversaAtiva: true,
        ultimaAtividadeConfirmadaEm: agora,
        resgateEnviadoEm: null,
        fasePedido: estado.fasePedido === "entregue" ? "montando" : estado.fasePedido,
      };
    case "nova-conversa":
      return {
        conversaAtiva: true,
        ultimaAtividadeConfirmadaEm: agora,
        resgateEnviadoEm: null,
        fasePedido: "sem-pedido",
      };
    case "clique-sozinho":
      return estado;
    case "pedido-na-cozinha":
      return { ...estado, fasePedido: "cozinha" };
    case "pedido-saiu-entrega":
      return { ...estado, fasePedido: "entrega" };
    case "pedido-entregue":
      return { ...estado, fasePedido: "entregue" };
    case "resgate-enviado":
      return { ...estado, resgateEnviadoEm: agora };
    case "conversa-encerrada":
      return { ...ESTADO_SILENCIO_INICIAL };
  }
}

export interface DecisaoSilencio {
  acao: "nada" | "resgate" | "desistencia-silencio" | "espera";
  mensagem: string | null;
  contemLink: boolean;
  /** Desistência por silêncio zera sem despedida e sem mandar nada. */
  zerarContagem: boolean;
  encerrarConversa: boolean;
  /** Próximo instante em que vale reavaliar (epoch ms); null = sem relógio. */
  proximaAvaliacaoEm: number | null;
}

const NADA: DecisaoSilencio = {
  acao: "nada", mensagem: null, contemLink: false,
  zerarContagem: false, encerrarConversa: false, proximaAvaliacaoEm: null,
};

export function avaliarSilencio(estado: EstadoSilencio, agora: number): DecisaoSilencio {
  if (!estado.conversaAtiva || estado.ultimaAtividadeConfirmadaEm === null) return NADA;
  // Cozinha/entrega/entregue: silêncio é espera ou conversa encerrada,
  // nunca desistência nem resgate (F6: quem recebeu não recebe
  // "ainda quer pedir?" 10 min depois do obrigado).
  if (
    estado.fasePedido === "cozinha" ||
    estado.fasePedido === "entrega" ||
    estado.fasePedido === "entregue"
  ) {
    return { ...NADA, acao: "espera" };
  }
  const silencioMs = agora - estado.ultimaAtividadeConfirmadaEm;
  if (silencioMs >= DESISTENCIA_APOS_MS) {
    // Mesmo que o resgate nunca tenha saído, aos 30 min não manda mais nada.
    return {
      acao: "desistencia-silencio", mensagem: null, contemLink: false,
      zerarContagem: true, encerrarConversa: true, proximaAvaliacaoEm: null,
    };
  }
  if (
    silencioMs >= RESGATE_APOS_MS &&
    silencioMs < RESGATE_ATE_MS &&
    estado.resgateEnviadoEm === null
  ) {
    return {
      acao: "resgate", mensagem: MENSAGEM_RESGATE_PROPOSTA, contemLink: true,
      zerarContagem: false, encerrarConversa: false,
      proximaAvaliacaoEm: estado.ultimaAtividadeConfirmadaEm + DESISTENCIA_APOS_MS,
    };
  }
  return {
    ...NADA,
    proximaAvaliacaoEm:
      estado.resgateEnviadoEm === null && silencioMs < RESGATE_APOS_MS
        ? estado.ultimaAtividadeConfirmadaEm + RESGATE_APOS_MS
        : estado.ultimaAtividadeConfirmadaEm + DESISTENCIA_APOS_MS,
  };
}
