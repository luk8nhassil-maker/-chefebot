// Resultado da transcrição: certeza/dúvida igual ao texto, sem fingir.
//
// - Entendeu: o texto entra no MESMO caminho do texto digitado, com os
//   ganchos das áreas 1/2 (certeza para na hora; dúvida acolhe e volta ao
//   link, nunca pergunta "quer que eu encerre?").
// - Incerto no modelo leve: tenta o modelo maior UMA vez.
// - Não entendeu: não encerra, não finge que entendeu, conta insistência
//   e pede para repetir/escrever COM link. Só depois de insistir sem
//   entender é que chama a atendente — e aí também com link (corrige a
//   falha atual, que escalava sem link na primeira falha).
//
// Correções da auditoria 2026-12-31 (item 6): só sobe de modelo se o
// atual for o leve E o maior for diferente dele (nunca repete o mesmo
// modelo); confiança NaN/infinita e tentativas NaN não sobem nem fingem.

import {
  CONFIG_AUDIO_PADRAO,
  configAudioSegura,
  ehModeloWhisperPermitido,
  linkSeguro,
  type ConfigAudio,
  type ModeloWhisper,
} from "./tipos";

export interface TranscricaoBruta {
  texto: string;
  /** confiança média 0..1 (worker deriva de avg_logprob/no_speech_prob). */
  confianca: number;
  modelo: ModeloWhisper;
  /** duração útil após corte de silêncio, quando conhecida. */
  duracaoUtilSeg?: number | null;
}

/** Gancho das áreas 1/2: classifica o texto igual ao texto digitado. */
export type ClassificadorTexto = (texto: string) => "certeza" | "duvida" | "neutro";

export type AcaoResultado =
  | "tratar_como_texto" // entendeu: segue o fluxo normal do texto
  | "tentar_modelo_maior" // incerto no leve: uma tentativa no maior
  | "nao_entendeu" // pede repetir/escrever, com link, conta insistência
  | "chamar_atendente_com_link"; // insistiu e não entendeu: humana + link

export interface ResultadoAudio {
  acao: AcaoResultado;
  /** texto transcrito (só quando entendeu ou vai tentar modelo maior). */
  texto?: string;
  /** classificação certeza/dúvida/neutro quando entendeu. */
  classificacao?: "certeza" | "duvida" | "neutro";
  /** modelo da próxima tentativa, quando acao === "tentar_modelo_maior". */
  proximoModelo?: ModeloWhisper;
  /** mensagem pronta para o cliente, quando houver resposta direta. */
  mensagemCliente?: string;
  contaInsistencia: boolean;
  /** nunca true aqui: não-entendeu jamais encerra a conversa. */
  encerraConversa: false;
}

export interface ContextoResultado {
  /** tentativas já feitas neste áudio (leve conta 1). */
  tentativasFeitas: number;
  /** "não entendi" seguidos nesta conversa antes deste áudio. */
  naoEntendeuSeguidos: number;
  classificar?: ClassificadorTexto;
  link?: string;
}

const TEXTO_MINIMO = 2; // menos que isso é ruído, não frase

export function interpretarResultado(
  transcricao: TranscricaoBruta | null,
  contexto: ContextoResultado,
  configBruta: ConfigAudio = CONFIG_AUDIO_PADRAO,
): ResultadoAudio {
  const config = configAudioSegura(configBruta);
  const link = linkSeguro(contexto.link);
  const texto =
    typeof transcricao?.texto === "string" ? transcricao.texto.trim() : "";
  const confiancaBruta = transcricao?.confianca;
  const confiancaValida =
    typeof confiancaBruta === "number" && Number.isFinite(confiancaBruta);
  const confianca = confiancaValida ? Math.min(1, Math.max(0, confiancaBruta)) : 0;
  const entendeu =
    transcricao !== null &&
    texto.length >= TEXTO_MINIMO &&
    confiancaValida &&
    confianca >= config.confiancaMinima;

  if (entendeu) {
    return {
      acao: "tratar_como_texto",
      texto,
      classificacao: contexto.classificar ? contexto.classificar(texto) : "neutro",
      contaInsistencia: true,
      encerraConversa: false,
    };
  }

  // Incerto (veio texto, confiança baixa mas válida) NO MODELO LEVE e
  // ainda cabe tentativa: modelo maior uma vez. Já no maior (ou confiança
  // inválida, ou tentativas inválidas/esgotadas) nunca repete o modelo.
  // Item H: subir é SÓ base -> small. Config invertida (leve small,
  // maior base) nunca "sobe" para o modelo menor gastando a tentativa.
  const tentativas = contexto.tentativasFeitas;
  const podeSubir =
    transcricao !== null &&
    texto.length >= TEXTO_MINIMO &&
    confiancaValida &&
    transcricao.modelo === config.modeloLeve &&
    transcricao.modelo === "base" &&
    config.modeloMaior === "small" &&
    ehModeloWhisperPermitido(config.modeloMaior) &&
    Number.isFinite(tentativas) &&
    tentativas < config.maxTentativasPorAudio;
  if (podeSubir) {
    return {
      acao: "tentar_modelo_maior",
      texto,
      proximoModelo: config.modeloMaior,
      contaInsistencia: false, // ainda é o mesmo áudio/insistência
      encerraConversa: false,
    };
  }

  // Não entendeu (vazio, ruído, erro do worker ou incerto sem subida).
  const seguidosAntes =
    Number.isFinite(contexto.naoEntendeuSeguidos) && contexto.naoEntendeuSeguidos > 0
      ? contexto.naoEntendeuSeguidos
      : 0;
  const seguidos = seguidosAntes + 1;
  if (seguidos >= config.maxNaoEntendeuSeguidos) {
    return {
      acao: "chamar_atendente_com_link",
      mensagemCliente:
        "Recebi seu áudio 🙏 Não consegui ouvir direito aqui, já chamei a atendente pra te ajudar. " +
        `Se quiser adiantar, pelo link você pede na hora: ${link}`,
      contaInsistencia: true,
      encerraConversa: false,
    };
  }
  return {
    acao: "nao_entendeu",
    mensagemCliente:
      "Recebi seu áudio 🙏 Não consegui ouvir direito. " +
      `Você pode escrever rapidinho ou pedir direto pelo link: ${link}`,
    contaInsistencia: true,
    encerraConversa: false,
  };
}
