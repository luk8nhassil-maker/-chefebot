// Medição do áudio: tempo, memória estimada, custo e alerta de limite.
//
// Custo por áudio é ZERO (faster-whisper local, sem chave/serviço pago).
// O custo real é a memória do serviço separado no Railway enquanto o
// modelo está carregado — por isso o worker dorme/descarrega ocioso
// (workerCicloVida.ts) e aqui medimos GB-hora carregado.
//
// Preço do Railway NÃO é chutado: entra como parâmetro quando Lucas/coordenador
// confirmar o valor vigente; sem preço, o custo sai null (só GB-hora).

import type { ModeloWhisper } from "./tipos";

/**
 * Memória estimada (MB) do modelo quantizado int8 carregado + runtime.
 * ESTIMATIVA para planejar — medir de verdade no teste fora de produção
 * (services/faster-whisper/README.md) e corrigir estes números.
 */
export const MEMORIA_ESTIMADA_MB: Record<ModeloWhisper, number> = {
  base: 400,
  small: 900,
};

export interface RegistroTranscricao {
  emMs: number;
  modelo: ModeloWhisper;
  duracaoAudioSeg: number;
  duracaoUtilSeg: number; // após corte de silêncio
  tempoMs: number; // relógio de parede da transcrição
  confianca: number;
  resultado: "entendeu" | "incerto" | "nao_entendeu" | "erro" | "cancelado";
  tentativas: number;
  /** memória medida pelo worker, quando ele reportar; senão estimada. */
  memoriaMedidaMB?: number | null;
}

export interface ResumoMetricas {
  totalAudios: number;
  tempoMedioMs: number;
  tempoPiorMs: number;
  /** segundos de áudio útil por segundo de processamento (>1 = mais rápido que tempo real). */
  velocidadeMedia: number;
  taxaNaoEntendeu: number; // 0..1
  economiaSilencioMedia: number; // 0..1
  custoPorAudio: 0; // local, sem serviço pago
}

function naoNegativo(valor: number): number {
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
}

function clamp01(valor: number): number {
  if (!Number.isFinite(valor)) return 0;
  return Math.min(1, Math.max(0, valor));
}

export function resumirMetricas(registros: RegistroTranscricao[]): ResumoMetricas {
  if (registros.length === 0) {
    return {
      totalAudios: 0,
      tempoMedioMs: 0,
      tempoPiorMs: 0,
      velocidadeMedia: 0,
      taxaNaoEntendeu: 0,
      economiaSilencioMedia: 0,
      custoPorAudio: 0,
    };
  }
  const somaTempo = registros.reduce((s, r) => s + naoNegativo(r.tempoMs), 0);
  const somaUtil = registros.reduce((s, r) => s + naoNegativo(r.duracaoUtilSeg), 0);
  const naoEntendeu = registros.filter(
    (r) => r.resultado === "nao_entendeu" || r.resultado === "erro",
  ).length;
  const economia =
    registros.reduce(
      (s, r) =>
        s +
        (naoNegativo(r.duracaoAudioSeg) > 0
          ? clamp01(1 - naoNegativo(r.duracaoUtilSeg) / naoNegativo(r.duracaoAudioSeg))
          : 0),
      0,
    ) / registros.length;
  return {
    totalAudios: registros.length,
    tempoMedioMs: somaTempo / registros.length,
    tempoPiorMs: Math.max(...registros.map((r) => naoNegativo(r.tempoMs))),
    // Teto de sanidade do painel: útil absurdo/tempo ~0 não vira
    // velocidade astronômica nem Infinity (menor da reauditoria 2).
    velocidadeMedia:
      somaTempo > 0
        ? Math.min(1000, naoNegativo(somaUtil / (somaTempo / 1000)))
        : 0,
    taxaNaoEntendeu: naoEntendeu / registros.length,
    economiaSilencioMedia: clamp01(economia),
    custoPorAudio: 0,
  };
}

export interface CustoMemoria {
  /** GB-hora com modelo carregado no período. */
  gbHora: number;
  /** custo estimado; null enquanto o preço/GB-hora não for informado. */
  custoEstimado: number | null;
}

/**
 * Custo da memória: só conta o tempo com modelo CARREGADO (acordado),
 * não o mês inteiro — é o ganho de dormir/descarregar.
 */
export function custoMemoriaCarregada(
  modelo: ModeloWhisper,
  segundosCarregado: number,
  precoPorGbHora?: number | null,
  memoriaMB: number = MEMORIA_ESTIMADA_MB[modelo],
): CustoMemoria {
  const gbHora = (naoNegativo(memoriaMB) / 1024) * (naoNegativo(segundosCarregado) / 3600);
  const precoValido =
    precoPorGbHora != null && Number.isFinite(precoPorGbHora) && precoPorGbHora >= 0;
  return {
    gbHora,
    custoEstimado: precoValido ? gbHora * (precoPorGbHora as number) : null,
  };
}

export interface LimitesAlerta {
  tempoMedioMaxMs: number;
  taxaNaoEntendeuMax: number; // 0..1
  audiosPorDiaMax: number;
  memoriaMaxMB: number;
}

export const LIMITES_PADRAO: LimitesAlerta = {
  tempoMedioMaxMs: 15_000,
  taxaNaoEntendeuMax: 0.3,
  audiosPorDiaMax: 500,
  memoriaMaxMB: 1024,
};

export interface AlertaAudio {
  tipo: "tempo_medio" | "taxa_nao_entendeu" | "volume_dia" | "memoria";
  detalhe: string;
}

/** Alertas de limite para o painel Dev (não manda mensagem sozinho). */
export function avaliarAlertas(
  registrosDoDia: RegistroTranscricao[],
  modeloAtual: ModeloWhisper,
  limitesBrutos: LimitesAlerta = LIMITES_PADRAO,
): AlertaAudio[] {
  // Limite NaN/Infinity volta ao padrão (comparação com NaN é sempre
  // falsa: alerta nunca dispararia em silêncio).
  const limite = (valor: unknown, padrao: number) =>
    typeof valor === "number" && Number.isFinite(valor) && valor >= 0
      ? valor
      : padrao;
  const limites: LimitesAlerta = {
    tempoMedioMaxMs: limite(
      limitesBrutos?.tempoMedioMaxMs,
      LIMITES_PADRAO.tempoMedioMaxMs,
    ),
    taxaNaoEntendeuMax: limite(
      limitesBrutos?.taxaNaoEntendeuMax,
      LIMITES_PADRAO.taxaNaoEntendeuMax,
    ),
    audiosPorDiaMax: limite(
      limitesBrutos?.audiosPorDiaMax,
      LIMITES_PADRAO.audiosPorDiaMax,
    ),
    memoriaMaxMB: limite(limitesBrutos?.memoriaMaxMB, LIMITES_PADRAO.memoriaMaxMB),
  };
  const alertas: AlertaAudio[] = [];
  const resumo = resumirMetricas(registrosDoDia);
  if (resumo.totalAudios > 0 && resumo.tempoMedioMs > limites.tempoMedioMaxMs) {
    alertas.push({
      tipo: "tempo_medio",
      detalhe: `tempo médio ${Math.round(resumo.tempoMedioMs)}ms acima de ${limites.tempoMedioMaxMs}ms`,
    });
  }
  if (resumo.totalAudios >= 10 && resumo.taxaNaoEntendeu > limites.taxaNaoEntendeuMax) {
    alertas.push({
      tipo: "taxa_nao_entendeu",
      detalhe: `não-entendeu ${(resumo.taxaNaoEntendeu * 100).toFixed(0)}% acima de ${(limites.taxaNaoEntendeuMax * 100).toFixed(0)}%`,
    });
  }
  if (resumo.totalAudios > limites.audiosPorDiaMax) {
    alertas.push({
      tipo: "volume_dia",
      detalhe: `${resumo.totalAudios} áudios no dia acima de ${limites.audiosPorDiaMax}`,
    });
  }
  // Sem áudio no dia não há modelo carregado: nada de alerta de memória
  // só pela estimativa do modelo (menor da reauditoria 2).
  const memoria =
    resumo.totalAudios === 0
      ? 0
      : Math.max(
          MEMORIA_ESTIMADA_MB[modeloAtual] ?? 0,
          ...registrosDoDia.map((r) => naoNegativo(r.memoriaMedidaMB ?? 0)),
        );
  if (memoria > limites.memoriaMaxMB) {
    alertas.push({
      tipo: "memoria",
      detalhe: `memória ${memoria}MB acima de ${limites.memoriaMaxMB}MB`,
    });
  }
  return alertas;
}
