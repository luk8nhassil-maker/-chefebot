// Regra da atendente (aprovada 2026-12-30): QUALQUER resposta humana dela
// — texto, áudio, foto, figurinha, pelo celular ou painel — pausa o robô,
// zera a contagem, cancela transcrição/resgate pendentes e não gasta
// Whisper depois. Corrige o furo atual: áudio dela pelo celular não
// pausava (o ramo fromMe da base só registra texto).
//
// Correções da auditoria 2026-12-31 (item 7):
// - Apagar/editar mensagem (protocolMessage) e pacotes de protocolo
//   sozinhos (senderKeyDistributionMessage, messageContextInfo) NÃO
//   pausam — não são resposta ao cliente.
// - Wrappers (ephemeral/viewOnce/documento com legenda) são desembrulhados
//   antes de detectar: áudio viewOnce da atendente é "audio", não "outro".
// - Grupo/status/broadcast: mensagem dela fora da conversa individual
//   nunca pausa conversa de cliente (ehConversaIndividual + opção).
//
// Correção da reauditoria 2026-12-31 (item C): remoteJid nulo/vazio/
// desconhecido PAUSA (fail-safe, igual ao tipo "outro"). Só JID
// CONHECIDO não-individual (grupo @g.us, status/broadcast, newsletter)
// não pausa. Antes, `key.remoteJid ?? null` fazia o robô responder por
// cima da atendente — o furo original da área.

export type TipoMensagemAtendente =
  | "texto"
  | "audio"
  | "foto"
  | "figurinha"
  | "video"
  | "documento"
  | "localizacao"
  | "contato"
  | "reacao"
  | "protocolo" // apagar/editar/chaves/contexto: não é resposta, não pausa
  | "outro"; // tipo desconhecido com conteúdo: pausa (fail-safe)

const WRAPPERS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
] as const;

const CHAVES_PROTOCOLO = [
  "protocolMessage",
  "senderKeyDistributionMessage",
  "messageContextInfo",
  "pollUpdateMessage",
  "keepInChatMessage",
] as const;

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  return valor !== null && typeof valor === "object"
    ? (valor as Record<string, unknown>)
    : null;
}

/** Desembrulha ephemeral/viewOnce/etc. até a mensagem de verdade. */
function desembrulhar(
  message: Record<string, unknown>,
): Record<string, unknown> {
  let atual = message;
  for (let profundidade = 0; profundidade < 5; profundidade++) {
    let proximo: Record<string, unknown> | null = null;
    for (const chave of WRAPPERS) {
      const wrapper = comoObjeto(atual[chave]);
      if (wrapper) {
        proximo = comoObjeto(wrapper.message);
        break;
      }
    }
    if (!proximo) return atual;
    atual = proximo;
  }
  return atual;
}

/**
 * Detecta o tipo da mensagem enviada pelo próprio número (fromMe) a partir
 * dos campos do payload da Evolution. Pura: recebe só o objeto `message`.
 * Sem mensagem / vazia = "protocolo" (nada que pause o robô).
 */
export function detectarTipoMensagemAtendente(
  message: Record<string, unknown> | null | undefined,
): TipoMensagemAtendente {
  if (!message || Object.keys(message).length === 0) return "protocolo";
  const m = desembrulhar(message);
  if (m.conversation || m.extendedTextMessage) return "texto";
  if (m.audioMessage || m.pttMessage) return "audio";
  if (m.imageMessage) return "foto";
  if (m.stickerMessage) return "figurinha";
  if (m.videoMessage) return "video";
  if (m.documentMessage || m.documentWithCaptionMessage) return "documento";
  if (m.locationMessage || m.liveLocationMessage) return "localizacao";
  if (m.contactMessage || m.contactsArrayMessage) return "contato";
  if (m.reactionMessage) return "reacao";
  // Só protocolo (apagar/editar/chave/contexto), sem conteúdo de resposta.
  if (CHAVES_PROTOCOLO.some((chave) => m[chave])) return "protocolo";
  return "outro";
}

/**
 * true só para conversa individual (cliente). Grupo (@g.us), status
 * (status@broadcast), broadcast e newsletter nunca pausam conversa.
 * A integração passa o remoteJid do fromMe aqui.
 */
export function ehConversaIndividual(
  remoteJid: string | null | undefined,
): boolean {
  // Item G: payload malformado (número/objeto via cast) não derruba o
  // webhook com ".trim is not a function" — não é individual conhecido.
  if (typeof remoteJid !== "string") return false;
  const jid = remoteJid.trim().toLowerCase();
  if (!jid || jid === "status@broadcast") return false;
  return jid.endsWith("@s.whatsapp.net") || jid.endsWith("@lid");
}

/**
 * true SÓ para JID conhecido fora da conversa individual: grupo
 * (@g.us), status/broadcast (@broadcast, inclui status@broadcast) e
 * newsletter (@newsletter). Nulo/vazio/desconhecido = false de
 * propósito: na dúvida pausa (fail-safe, reauditoria item C).
 */
export function ehConversaNaoIndividualConhecida(
  remoteJid: string | null | undefined,
): boolean {
  // Item G: não-string = desconhecido = pausa (fail-safe do item C),
  // nunca exceção. Domínio em maiúsculas ("123@G.US") é o mesmo grupo.
  if (typeof remoteJid !== "string") return false;
  const jid = remoteJid.trim().toLowerCase();
  if (!jid) return false;
  return (
    jid.endsWith("@g.us") ||
    jid.endsWith("@broadcast") ||
    jid.endsWith("@newsletter")
  );
}

export interface EfeitosAtendenteRespondeu {
  /** pausa robô/link nesta conversa. */
  pausarRobo: boolean;
  /** zera contagem de insistência/sequência. */
  zerarContagem: boolean;
  /** cancela transcrição pendente/rodando desta conversa (fila.ts). */
  cancelarTranscricaoPendente: boolean;
  /** cancela resgate de silêncio pendente. */
  cancelarResgate: boolean;
  /** registra no histórico como atendente (inclusive áudio: marcador). */
  registrarHistorico: boolean;
  motivo: string;
}

const SEM_EFEITO = (motivo: string): EfeitosAtendenteRespondeu => ({
  pausarRobo: false,
  zerarContagem: false,
  cancelarTranscricaoPendente: false,
  cancelarResgate: false,
  registrarHistorico: false,
  motivo,
});

/**
 * Efeitos de uma mensagem da atendente. Não pausam: eco do próprio
 * robô/painel, reação sozinha, protocolo (apagar/editar) e mensagem
 * fora da conversa individual (grupo/status/broadcast).
 */
export function efeitosAtendenteRespondeu(
  tipo: TipoMensagemAtendente,
  opcoes: {
    ehEcoDoRoboOuPainel?: boolean;
    /**
     * remoteJid do fromMe. Só grupo/status/broadcast/newsletter
     * CONHECIDO não pausa; nulo/vazio/desconhecido pausa (fail-safe).
     */
    remoteJid?: string | null;
  } = {},
): EfeitosAtendenteRespondeu {
  if (opcoes.ehEcoDoRoboOuPainel) return SEM_EFEITO("eco");
  if (ehConversaNaoIndividualConhecida(opcoes.remoteJid)) {
    return SEM_EFEITO("grupo_status_broadcast");
  }
  if (tipo === "reacao") return SEM_EFEITO("reacao_nao_e_resposta");
  if (tipo === "protocolo") return SEM_EFEITO("protocolo_nao_e_resposta");
  return {
    pausarRobo: true,
    zerarContagem: true,
    cancelarTranscricaoPendente: true,
    cancelarResgate: true,
    registrarHistorico: true,
    motivo: `atendente_${tipo}`,
  };
}

/** Marcador de histórico para áudio da atendente (sem baixar/transcrever). */
export const MARCADOR_AUDIO_ATENDENTE = "[Áudio da atendente — ouvir no WhatsApp]";
