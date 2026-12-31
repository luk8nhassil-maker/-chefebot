// Área 3/12 (Áudio) — tipos compartilhados do pacote ChefBot.
// Módulos puros: sem rede, sem Redis, sem chave, sem serviço pago.
// A integração (área 12/coordenador) liga estes tipos no webhook real.

/** Estado da conversa/pedido no momento em que o áudio do cliente chega. */
export type EstadoConversaAudio =
  | "livre" // sem pedido ativo, robô atendendo
  | "atendente_assumiu" // manual:{phone} — humana no comando
  | "bot_pausado_global" // "Você no comando"
  | "cozinha" // pedido confirmado em preparo
  | "entrega" // pedido saiu para entrega
  | "loja_fechada" // fora de horário / fechar agora / feriado
  | "bloqueado"; // número bloqueado no painel

/**
 * Sinais brutos (podem vir combinados: atendente + cozinha, cozinha +
 * fechado...). Quem resolve a prioridade é `resolverEstadoAudio`
 * (decisao.ts) — a integração NÃO escolhe "o" estado na mão.
 */
export interface SinaisEstadoAudio {
  bloqueado?: boolean;
  atendenteAssumiu?: boolean;
  botPausadoGlobal?: boolean;
  pedidoNaCozinha?: boolean;
  pedidoNaEntrega?: boolean;
  lojaFechada?: boolean;
}

export interface AudioRecebido {
  /** id da mensagem na Evolution (key.id), quando houver. */
  messageId?: string | null;
  /** hash do conteúdo do áudio (ver dedupe.ts), quando já calculado. */
  hashConteudo?: string | null;
  /** duração em segundos (audioMessage.seconds); null = desconhecida. */
  duracaoSeg: number | null;
  /** true se veio de grupo — robô nunca responde em grupo. */
  ehGrupo?: boolean;
}

export interface ContextoDecisaoAudio {
  estado: EstadoConversaAudio;
  /** loja fechada avisa uma vez; true se o aviso de fechado já foi dado. */
  jaAvisouFechado?: boolean;
  /** resultado já conhecido deste mesmo áudio (dedupe), se houver. */
  transcricaoEmCache?: string | null;
  /**
   * true quando o cache bateu pelo MESMO messageId (reentrega do webhook):
   * não é insistência nova, não conta na sequência do link. Cache batido
   * só pelo hash com id novo é reenvio do cliente: conta.
   */
  reentregaMesmoId?: boolean;
  /** quantas tentativas de transcrição este áudio já teve. */
  tentativasDesteAudio?: number;
  /** relógio da integração (ms) — sem ele não há throttle de status/aviso. */
  agoraMs?: number;
  /** quando o último status cozinha/entrega foi respondido nesta conversa. */
  ultimoStatusEmMs?: number | null;
  /** quando o último aviso de painel foi emitido nesta conversa. */
  ultimoAvisoPainelEmMs?: number | null;
}

export interface ConfigAudio {
  /** acima disso não transcreve: pede texto/áudio mais curto. */
  duracaoMaximaSeg: number;
  /** abaixo disso é toque acidental/ruído: não gasta transcrição. */
  duracaoMinimaSeg: number;
  /** tentativas por áudio (leve + maior contam aqui). */
  maxTentativasPorAudio: number;
  /** tamanho máximo da fila (um áudio por vez). */
  maxFila: number;
  /** modelo leve primeiro; maior só se incerto. */
  modeloLeve: ModeloWhisper;
  modeloMaior: ModeloWhisper;
  /** confiança mínima (0..1) para aceitar a transcrição do modelo leve. */
  confiancaMinima: number;
  /** "não entendi" seguidos antes de chamar a atendente (com link). */
  maxNaoEntendeuSeguidos: number;
  /** segundos ocioso até o worker descarregar o modelo e dormir. */
  ociosoParaDormirSeg: number;
  /** prazo (seg) para o worker carregar o modelo; estourou = falha de carga. */
  prazoCargaWorkerSeg: number;
  /** tentativas de carga do worker antes de desistir e avisar. */
  maxTentativasCargaWorker: number;
  /** intervalo mínimo (ms) entre respostas de status na mesma conversa. */
  intervaloMinStatusMs: number;
  /** intervalo mínimo (ms) entre avisos de painel na mesma conversa. */
  intervaloMinAvisoPainelMs: number;
}

/**
 * Allowlist dura, IGUAL à do worker Python (MODELOS_PERMITIDOS em
 * services/faster-whisper/worker.py): só base/small. Reauditoria item E:
 * antes o tipo aceitava tiny/medium e config legítima modeloLeve:"tiny"
 * fazia TODO áudio morrer em modelo_nao_permitido no worker. Ampliar a
 * allowlist exige mudar os dois lados juntos (e medir memória antes).
 */
export type ModeloWhisper = "base" | "small";

export const MODELOS_WHISPER_PERMITIDOS: readonly ModeloWhisper[] = [
  "base",
  "small",
];

/** Guarda em runtime p/ config vinda de fora do tipo (JSON/env/cast). */
export function ehModeloWhisperPermitido(
  valor: unknown,
): valor is ModeloWhisper {
  return valor === "base" || valor === "small";
}

export const CONFIG_AUDIO_PADRAO: ConfigAudio = {
  duracaoMaximaSeg: 120,
  duracaoMinimaSeg: 0.6,
  maxTentativasPorAudio: 2,
  maxFila: 20,
  modeloLeve: "base",
  modeloMaior: "small",
  confiancaMinima: 0.55,
  maxNaoEntendeuSeguidos: 2,
  ociosoParaDormirSeg: 120,
  prazoCargaWorkerSeg: 60,
  maxTentativasCargaWorker: 3,
  intervaloMinStatusMs: 5 * 60 * 1000,
  intervaloMinAvisoPainelMs: 5 * 60 * 1000,
};

/** Link oficial do cardápio (sem código de clique; área do link adiciona). */
export const LINK_CARDAPIO = "chefedapizza.com.br/cardapio";

/**
 * Link utilizável ou o oficial: link vazio/só espaços/não-string (cast,
 * JSON, env) nunca vira mensagem terminando em "pelo link: " (menor da
 * reauditoria 2). Link válido é devolvido sem espaços nas bordas.
 */
export function linkSeguro(link: unknown): string {
  return typeof link === "string" && link.trim() ? link.trim() : LINK_CARDAPIO;
}

function numeroPositivo(valor: unknown, padrao: number): number {
  return typeof valor === "number" && Number.isFinite(valor) && valor > 0
    ? valor
    : padrao;
}

function inteiroMinimo(valor: unknown, minimo: number, padrao: number): number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= minimo
    ? Math.floor(valor)
    : padrao;
}

/**
 * Config à prova de NaN/Infinity/negativo (menor da reauditoria 2:
 * config inválida sem guarda). Campo numérico inválido volta ao padrão
 * são em vez de virar fila infinita, duração que nunca barra, ciclo que
 * nunca dorme etc. Modelo NÃO é sanitizado aqui de propósito: fora da
 * allowlist continua erro visível (pedir_texto/modelo_nao_permitido +
 * aviso no painel, item E), não troca silenciosa de modelo.
 */
export function configAudioSegura(
  config: ConfigAudio = CONFIG_AUDIO_PADRAO,
): ConfigAudio {
  const c = (config ?? CONFIG_AUDIO_PADRAO) as ConfigAudio;
  const duracaoMaximaSeg = numeroPositivo(
    c.duracaoMaximaSeg,
    CONFIG_AUDIO_PADRAO.duracaoMaximaSeg,
  );
  const duracaoMinimaBruta =
    typeof c.duracaoMinimaSeg === "number" &&
    Number.isFinite(c.duracaoMinimaSeg) &&
    c.duracaoMinimaSeg >= 0
      ? c.duracaoMinimaSeg
      : CONFIG_AUDIO_PADRAO.duracaoMinimaSeg;
  const intervalo = (valor: unknown, padrao: number) =>
    typeof valor === "number" && Number.isFinite(valor) && valor >= 0
      ? valor
      : padrao;
  return {
    duracaoMaximaSeg,
    // Mínima maior que a máxima barraria tudo: clamp na máxima.
    duracaoMinimaSeg: Math.min(duracaoMinimaBruta, duracaoMaximaSeg),
    maxTentativasPorAudio: inteiroMinimo(
      c.maxTentativasPorAudio,
      1,
      CONFIG_AUDIO_PADRAO.maxTentativasPorAudio,
    ),
    maxFila: inteiroMinimo(c.maxFila, 1, CONFIG_AUDIO_PADRAO.maxFila),
    modeloLeve: c.modeloLeve,
    modeloMaior: c.modeloMaior,
    confiancaMinima:
      typeof c.confiancaMinima === "number" && Number.isFinite(c.confiancaMinima)
        ? Math.min(1, Math.max(0, c.confiancaMinima))
        : CONFIG_AUDIO_PADRAO.confiancaMinima,
    maxNaoEntendeuSeguidos: inteiroMinimo(
      c.maxNaoEntendeuSeguidos,
      1,
      CONFIG_AUDIO_PADRAO.maxNaoEntendeuSeguidos,
    ),
    ociosoParaDormirSeg: numeroPositivo(
      c.ociosoParaDormirSeg,
      CONFIG_AUDIO_PADRAO.ociosoParaDormirSeg,
    ),
    prazoCargaWorkerSeg: numeroPositivo(
      c.prazoCargaWorkerSeg,
      CONFIG_AUDIO_PADRAO.prazoCargaWorkerSeg,
    ),
    maxTentativasCargaWorker: inteiroMinimo(
      c.maxTentativasCargaWorker,
      1,
      CONFIG_AUDIO_PADRAO.maxTentativasCargaWorker,
    ),
    intervaloMinStatusMs: intervalo(
      c.intervaloMinStatusMs,
      CONFIG_AUDIO_PADRAO.intervaloMinStatusMs,
    ),
    intervaloMinAvisoPainelMs: intervalo(
      c.intervaloMinAvisoPainelMs,
      CONFIG_AUDIO_PADRAO.intervaloMinAvisoPainelMs,
    ),
  };
}
