// Pré-processamento do áudio: cortar silêncio antes de transcrever
// (menos tempo de modelo, menos erro). Aqui fica o MODELO puro da decisão;
// quem corta de verdade é o worker faster-whisper (vad_filter / Silero VAD
// embutido) — ver services/faster-whisper/.
//
// A interface permite trocar o cortador sem mexer no fluxo.
//
// Correções da auditoria 2026-12-31 (item 8): trechos fora da duração,
// NaN/negativos e plano inválido são clampados — duração útil nunca é
// negativa nem maior que a original, economia fica sempre em 0..1.

export interface TrechoAudio {
  inicioSeg: number;
  fimSeg: number;
}

export interface PlanoPreProcessamento {
  cortarSilencio: boolean;
  normalizarVolume: boolean;
  /** teto de segundos que o worker processa, mesmo se o áudio for maior. */
  maxSegundosProcessados: number;
  /** silêncio mínimo (seg) para considerar corte. */
  silencioMinimoSeg: number;
  /** folga mantida nas bordas da fala para não cortar palavra. */
  folgaSeg: number;
}

export const PLANO_PADRAO: PlanoPreProcessamento = {
  cortarSilencio: true,
  normalizarVolume: true,
  maxSegundosProcessados: 120,
  silencioMinimoSeg: 0.7,
  folgaSeg: 0.2,
};

export interface ResultadoCorte {
  trechosMantidos: TrechoAudio[];
  duracaoOriginalSeg: number;
  duracaoUtilSeg: number;
  /** 0..1 — fração do áudio que era silêncio removido. */
  economia: number;
  /** true se não sobrou fala nenhuma (só silêncio/ruído). */
  semFala: boolean;
}

function naoNegativo(valor: number): number {
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
}

function clamp01(valor: number): number {
  if (!Number.isFinite(valor)) return 0;
  return Math.min(1, Math.max(0, valor));
}

/**
 * Dado os trechos COM fala detectados pelo VAD, decide o que manter:
 * junta trechos separados por silêncio curto, aplica folga nas bordas e
 * limita ao teto de segundos processados. Trechos são clampados para
 * dentro de [0, duração]; inválidos (NaN, fim<=início) são descartados.
 */
export function planejarCorteSilencio(
  trechosComFala: TrechoAudio[],
  duracaoOriginalBruta: number,
  planoBruto: PlanoPreProcessamento = PLANO_PADRAO,
): ResultadoCorte {
  const plano = planoBruto ?? PLANO_PADRAO;
  const duracaoOriginalSeg = naoNegativo(duracaoOriginalBruta);
  // Infinity no plano é "sem teto/sem limite", não zero: maxSegundos
  // Infinity vira a duração inteira, folga Infinity é clampada pela
  // duração nas bordas, silêncio mínimo Infinity junta todos os trechos.
  const maxSegundos =
    plano.maxSegundosProcessados === Number.POSITIVE_INFINITY
      ? duracaoOriginalSeg
      : naoNegativo(plano.maxSegundosProcessados);
  const folga =
    plano.folgaSeg === Number.POSITIVE_INFINITY
      ? duracaoOriginalSeg
      : naoNegativo(plano.folgaSeg);
  const silencioMinimo =
    plano.silencioMinimoSeg === Number.POSITIVE_INFINITY
      ? Number.POSITIVE_INFINITY
      : naoNegativo(plano.silencioMinimoSeg);

  const ordenados = [...(Array.isArray(trechosComFala) ? trechosComFala : [])]
    .filter((t) => Number.isFinite(t.inicioSeg) && Number.isFinite(t.fimSeg))
    .map((t) => ({
      inicioSeg: Math.min(Math.max(0, t.inicioSeg), duracaoOriginalSeg),
      fimSeg: Math.min(Math.max(0, t.fimSeg), duracaoOriginalSeg),
    }))
    .filter((t) => t.fimSeg > t.inicioSeg)
    .sort((a, b) => a.inicioSeg - b.inicioSeg);

  if (duracaoOriginalSeg <= 0 || maxSegundos <= 0) {
    return {
      trechosMantidos: [],
      duracaoOriginalSeg,
      duracaoUtilSeg: 0,
      economia: duracaoOriginalSeg > 0 ? 1 : 0,
      semFala: true,
    };
  }

  // Sem trechos do VAD mas SEM cortar silêncio: mantém o áudio inteiro
  // até o teto (antes: semFala mesmo com cortarSilencio=false).
  if (!plano.cortarSilencio) {
    const util = Math.min(duracaoOriginalSeg, maxSegundos);
    return {
      trechosMantidos: [{ inicioSeg: 0, fimSeg: util }],
      duracaoOriginalSeg,
      duracaoUtilSeg: util,
      economia: clamp01(1 - util / duracaoOriginalSeg),
      semFala: false,
    };
  }

  if (ordenados.length === 0) {
    // Cortando silêncio e o VAD não achou fala: só silêncio/ruído.
    return {
      trechosMantidos: [],
      duracaoOriginalSeg,
      duracaoUtilSeg: 0,
      economia: 1,
      semFala: true,
    };
  }

  const mantidos: TrechoAudio[] = [];
  for (const trecho of ordenados) {
    const comFolga: TrechoAudio = {
      inicioSeg: Math.max(0, trecho.inicioSeg - folga),
      fimSeg: Math.min(duracaoOriginalSeg, trecho.fimSeg + folga),
    };
    if (comFolga.fimSeg <= comFolga.inicioSeg) continue;
    const ultimo = mantidos[mantidos.length - 1];
    // Silêncio curto entre falas fica (não vale cortar); longo sai.
    if (ultimo && comFolga.inicioSeg - ultimo.fimSeg < silencioMinimo) {
      ultimo.fimSeg = Math.max(ultimo.fimSeg, comFolga.fimSeg);
    } else {
      mantidos.push(comFolga);
    }
  }

  // Aplica o teto de segundos processados cortando o excedente do fim.
  let restante = maxSegundos;
  const limitados: TrechoAudio[] = [];
  for (const trecho of mantidos) {
    if (restante <= 0) break;
    const duracao = trecho.fimSeg - trecho.inicioSeg;
    if (duracao <= restante) {
      limitados.push(trecho);
      restante -= duracao;
    } else {
      limitados.push({ inicioSeg: trecho.inicioSeg, fimSeg: trecho.inicioSeg + restante });
      restante = 0;
    }
  }

  const duracaoUtilSeg = Math.min(
    duracaoOriginalSeg,
    limitados.reduce((soma, t) => soma + Math.max(0, t.fimSeg - t.inicioSeg), 0),
  );
  return {
    trechosMantidos: limitados,
    duracaoOriginalSeg,
    duracaoUtilSeg,
    economia: clamp01(1 - duracaoUtilSeg / duracaoOriginalSeg),
    semFala: duracaoUtilSeg === 0,
  };
}

/** Interface do cortador real (implementado no worker Python). */
export interface CortadorSilencio {
  cortar(audioBase64: string, plano: PlanoPreProcessamento): Promise<ResultadoCorte>;
}
