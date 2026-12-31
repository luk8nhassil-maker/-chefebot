// Decisão de transcrever ou não — só gasta quando precisa.
//
// Ordem das regras (a primeira que bate decide):
// bloqueado > grupo > atendente/pausado > cozinha/entrega > fechado >
// cache (mesmo áudio) > duração > tentativas > transcrever.
//
// Correções da auditoria 2026-12-31 (auditoria-audio.md, itens 4, 5 e 8):
// - estados combinados resolvidos aqui (resolverEstadoAudio), não na mão
//   da integração;
// - reentrega do webhook (mesmo messageId) NÃO conta insistência de novo;
//   reenvio (id novo, mesmo hash) conta;
// - status cozinha/entrega e aviso de painel têm throttle por conversa;
// - duração/tentativas NaN ou inválidas não transcrevem; cache só com
//   espaços não é cache;
// - revalidarAntesDeTranscrever: a foto do estado na chegada não basta —
//   a fila revalida com o estado ATUAL antes de executar (fila.ts).

import {
  CONFIG_AUDIO_PADRAO,
  configAudioSegura,
  ehModeloWhisperPermitido,
  linkSeguro,
  type AudioRecebido,
  type ConfigAudio,
  type ContextoDecisaoAudio,
  type EstadoConversaAudio,
  type ModeloWhisper,
  type SinaisEstadoAudio,
} from "./tipos";

export type AcaoAudio =
  | "transcrever"
  | "reusar_cache"
  | "ignorar_silencioso" // bloqueado/grupo: sem resposta, sem aviso, sem contagem
  | "registrar_para_atendente" // atendente assumiu/pausado: registra, não gasta
  | "responder_status" // cozinha/entrega: status do pedido, sem link
  | "quieto_status" // cozinha/entrega, mas status já respondido há pouco (throttle)
  | "avisar_fechado" // primeira vez fechado: avisa uma vez, sem link
  | "quieto_fechado" // insistência com loja fechada: silêncio
  | "pedir_texto" // áudio longo/inválido demais ou tentativas esgotadas
  | "curto_demais"; // toque acidental: conta insistência, sem gasto

export interface DecisaoAudio {
  acao: AcaoAudio;
  motivo: string;
  /** modelo a usar quando acao === "transcrever". */
  modelo?: ModeloWhisper;
  /** texto já conhecido quando acao === "reusar_cache". */
  textoCache?: string;
  /** conta como uma insistência na sequência do link (áreas 1/2). */
  contaInsistencia: boolean;
  /** avisa a atendente no painel (agrupado/throttle), sem chamar/escalar. */
  avisarPainel: boolean;
  /** registra a chegada no histórico da conversa. */
  registrarHistorico: boolean;
}

/**
 * Prioridade dos estados combinados, testada aqui:
 * bloqueado > atendente > bot pausado > cozinha > entrega > fechado > livre.
 * (Atendente + cozinha = atendente: nunca mandar status com ela no comando.
 * Cozinha + fechado = cozinha: o pedido existe, o status é a resposta.)
 */
export function resolverEstadoAudio(sinais: SinaisEstadoAudio): EstadoConversaAudio {
  if (sinais.bloqueado) return "bloqueado";
  if (sinais.atendenteAssumiu) return "atendente_assumiu";
  if (sinais.botPausadoGlobal) return "bot_pausado_global";
  if (sinais.pedidoNaCozinha) return "cozinha";
  if (sinais.pedidoNaEntrega) return "entrega";
  if (sinais.lojaFechada) return "loja_fechada";
  return "livre";
}

function decisao(parcial: Partial<DecisaoAudio> & Pick<DecisaoAudio, "acao" | "motivo">): DecisaoAudio {
  return {
    contaInsistencia: false,
    avisarPainel: false,
    registrarHistorico: true,
    ...parcial,
  };
}

/** true se o último evento foi há menos que o intervalo (throttle ativo). */
function dentroDoThrottle(
  agoraMs: number | undefined,
  ultimoEmMs: number | null | undefined,
  intervaloMs: number,
): boolean {
  if (agoraMs === undefined || !Number.isFinite(agoraMs)) return false;
  if (ultimoEmMs === null || ultimoEmMs === undefined || !Number.isFinite(ultimoEmMs)) return false;
  if (!Number.isFinite(intervaloMs) || intervaloMs <= 0) return false;
  // Carimbo no futuro (relógio voltou/carimbo errado) não pode travar o
  // throttle até o futuro + intervalo: responde e a integração regrava.
  const decorrido = agoraMs - ultimoEmMs;
  return decorrido >= 0 && decorrido < intervaloMs;
}

export function decidirTranscricao(
  audio: AudioRecebido,
  contexto: ContextoDecisaoAudio,
  configBruta: ConfigAudio = CONFIG_AUDIO_PADRAO,
): DecisaoAudio {
  // NaN/Infinity em duração/tentativas/throttle volta ao padrão são.
  const config = configAudioSegura(configBruta);
  if (contexto.estado === "bloqueado") {
    return decisao({
      acao: "ignorar_silencioso",
      motivo: "numero_bloqueado",
      registrarHistorico: false,
    });
  }

  if (audio.ehGrupo) {
    return decisao({
      acao: "ignorar_silencioso",
      motivo: "grupo",
      registrarHistorico: false,
    });
  }

  const avisarPainel = !dentroDoThrottle(
    contexto.agoraMs,
    contexto.ultimoAvisoPainelEmMs,
    config.intervaloMinAvisoPainelMs,
  );

  // Atendente assumiu (ou bot pausado global): não baixa, não transcreve,
  // não responde. Só registra para ela ouvir no WhatsApp e avisa o painel
  // (com throttle: 5 áudios seguidos = 1 aviso).
  if (contexto.estado === "atendente_assumiu" || contexto.estado === "bot_pausado_global") {
    return decisao({
      acao: "registrar_para_atendente",
      motivo: contexto.estado,
      avisarPainel,
    });
  }

  // Pedido na cozinha ou saiu para entrega: segue o status, sem link e sem
  // gastar transcrição. Status repetido dentro do intervalo fica quieto
  // (5 áudios na cozinha ≠ 5 status). Aviso no painel para a atendente
  // ouvir se for urgente (cancelar/mudar por áudio não é detectado sem
  // transcrever — troca consciente de economia; ver relatório da área).
  if (contexto.estado === "cozinha" || contexto.estado === "entrega") {
    if (
      dentroDoThrottle(contexto.agoraMs, contexto.ultimoStatusEmMs, config.intervaloMinStatusMs)
    ) {
      return decisao({ acao: "quieto_status", motivo: `${contexto.estado}_status_recente` });
    }
    return decisao({
      acao: "responder_status",
      motivo: contexto.estado,
      avisarPainel,
    });
  }

  // Loja fechada: avisa uma vez (sem link, com horário — área loja fechada
  // monta o texto) e depois fica quieto na insistência. Não gasta Whisper.
  if (contexto.estado === "loja_fechada") {
    return contexto.jaAvisouFechado
      ? decisao({ acao: "quieto_fechado", motivo: "loja_fechada_insistencia" })
      : decisao({ acao: "avisar_fechado", motivo: "loja_fechada" });
  }

  // Mesmo áudio de novo: reusa o texto, nunca transcreve duas vezes.
  // Reentrega (mesmo messageId) não conta insistência; reenvio conta.
  // Cache só com espaços não é texto conhecido.
  const textoCache = contexto.transcricaoEmCache?.trim();
  if (textoCache) {
    return decisao({
      acao: "reusar_cache",
      motivo: contexto.reentregaMesmoId ? "reentrega_mesmo_id" : "mesmo_audio_reenvio",
      textoCache,
      contaInsistencia: !contexto.reentregaMesmoId,
    });
  }

  const duracao = audio.duracaoSeg;
  if (duracao !== null && (!Number.isFinite(duracao) || duracao < 0)) {
    return decisao({
      acao: "pedir_texto",
      motivo: "duracao_invalida",
      contaInsistencia: true,
    });
  }
  if (duracao !== null && duracao < config.duracaoMinimaSeg) {
    return decisao({
      acao: "curto_demais",
      motivo: "duracao_minima",
      contaInsistencia: true,
    });
  }
  if (duracao !== null && duracao > config.duracaoMaximaSeg) {
    return decisao({
      acao: "pedir_texto",
      motivo: "duracao_maxima",
      contaInsistencia: true,
    });
  }

  const tentativas = contexto.tentativasDesteAudio ?? 0;
  if (!Number.isFinite(tentativas) || tentativas >= config.maxTentativasPorAudio) {
    return decisao({
      acao: "pedir_texto",
      motivo: "tentativas_esgotadas",
      contaInsistencia: true,
    });
  }

  // Config fora da allowlist (cast/JSON/env): nunca mandar o worker
  // recusar todo áudio em modelo_nao_permitido (reauditoria item E).
  // Pede texto com link e avisa o painel para corrigirem a config.
  if (!ehModeloWhisperPermitido(config.modeloLeve)) {
    return decisao({
      acao: "pedir_texto",
      motivo: "modelo_nao_permitido",
      contaInsistencia: true,
      avisarPainel: true,
    });
  }

  // Precisa transcrever: modelo leve primeiro. Duração desconhecida também
  // transcreve — o worker corta no teto ANTES de processar (worker.py).
  return decisao({
    acao: "transcrever",
    motivo: duracao === null ? "duracao_desconhecida" : "ok",
    modelo: config.modeloLeve,
    contaInsistencia: true,
  });
}

/**
 * Revalidação na EXECUÇÃO (auditoria item 5): o job pode esperar na fila
 * enquanto a atendente assume / pedido entra na cozinha / loja fecha.
 * A integração passa esta decisão (com o estado ATUAL, resolvido por
 * resolverEstadoAudio) como `revalidar` do job na fila: só executa se
 * continuar "transcrever". Qualquer outra ação vira desfecho
 * "nao_executado" CARREGANDO esta decisão nova inteira (reauditoria
 * item E: inclusive textoCache quando barrou por cache) — a integração
 * age conforme a decisão nova (status, registrar, reusar cache...),
 * sem re-decidir, sem re-buscar cache e sem gastar Whisper.
 */
export function revalidarAntesDeTranscrever(
  audio: AudioRecebido,
  contextoAtual: ContextoDecisaoAudio,
  config: ConfigAudio = CONFIG_AUDIO_PADRAO,
): { podeExecutar: boolean; motivo: string; decisao: DecisaoAudio } {
  const decisaoAtual = decidirTranscricao(audio, contextoAtual, config);
  return {
    podeExecutar: decisaoAtual.acao === "transcrever",
    motivo: decisaoAtual.acao === "transcrever" ? "ok" : decisaoAtual.motivo,
    decisao: decisaoAtual,
  };
}

/** Mensagem curta quando não dá para transcrever (longo/tentativas). */
export function mensagemPedirTexto(link: string): string {
  return (
    "Recebi seu áudio 🙏 Ele ficou longo pra eu ouvir aqui. " +
    `Você pode escrever rapidinho ou pedir direto pelo link: ${linkSeguro(link)}`
  );
}
