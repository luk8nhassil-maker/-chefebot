// Ciclo de vida do worker faster-whisper (serviço separado, fora da
// produção por enquanto): acorda SÓ quando chega áudio, descarrega o
// modelo e dorme depois de ocioso — não paga memória parado.
//
// Máquina de estados pura (reducer): a integração executa os efeitos
// (subir processo, carregar modelo, matar processo) e devolve os eventos.
//
// Correções da auditoria 2026-12-31 (item 2) — nunca travar com job:
// - Áudio durante "descarregando": ao terminar de descarregar com job
//   pendente, ACORDA de novo (efeito acordar_worker) em vez de dormir
//   com o cliente sem resposta.
// - "dormindo" com job pendente (qualquer caminho) acorda no tick.
// - Falha/timeout ao carregar o modelo tem saída: tenta de novo até o
//   limite e depois vai para "falhou" com efeito desistir_e_avisar —
//   a integração resolve os jobs pendentes (pedir texto com link +
//   avisar painel), esvazia a fila e o ciclo volta a dormir. Áudio novo
//   em "falhou" tenta acordar de novo (chance nova, contador zerado).
//
// Correção da reauditoria 2 (item F): sair de "falhou" (ou de uma falha
// de carga sem job) NÃO vai direto a "dormindo" sem efeito — o processo
// do worker pode estar vivo sem modelo (biblioteca ausente/OOM) e
// "dormindo = sem processo" seria mentira pagando runtime parado. Vai a
// "descarregando" com efeito descarregar_modelo (a integração manda o
// comando descarregar, que encerra o processo — item B; se o processo
// já morreu sozinho pelo vigia, mandar o comando é no-op do supervisor)
// e só o evento "descarregou" leva a "dormindo". Áudio que chega
// durante esse descarregar acorda de novo no "descarregou", como sempre.
// Contrato do efeito acordar_worker (retry inclusive): garantir UM
// processo só — reusar o vivo sem modelo ou matar antes de subir outro,
// nunca subir um processo novo por tentativa de carga (vazaria um por
// retry). O vigia do worker.py também se autolimpa sem modelo (item F),
// então mesmo se a integração esquecer o efeito, o processo morre ocioso.

import {
  CONFIG_AUDIO_PADRAO,
  configAudioSegura,
  type ConfigAudio,
} from "./tipos";

export type EstadoWorker =
  | "dormindo" // sem processo/modelo: memória zero
  | "acordando" // subindo processo + carregando modelo leve
  | "pronto" // modelo carregado, esperando job
  | "transcrevendo"
  | "descarregando" // soltando modelo/processo
  | "falhou"; // carga falhou até o limite: aguardando a integração resolver

export interface CicloVidaWorker {
  estado: EstadoWorker;
  /** jobs esperando (fila.ts é a dona; aqui só o contador p/ decidir). */
  jobsPendentes: number;
  /** quando ficou ocioso (pronto sem job); null se ocupado/dormindo. */
  ociosoDesdeMs: number | null;
  /** acumulado de segundos com modelo carregado (p/ custo, metricas.ts). */
  segundosCarregadoAcumulados: number;
  /** quando o modelo terminou de carregar nesta acordada. */
  carregadoDesdeMs: number | null;
  /** quando começou a acordar (p/ timeout de carga no tick). */
  acordandoDesdeMs: number | null;
  /** falhas de carga seguidas nesta acordada. */
  falhasCargaSeguidas: number;
}

export const CICLO_INICIAL: CicloVidaWorker = {
  estado: "dormindo",
  jobsPendentes: 0,
  ociosoDesdeMs: null,
  segundosCarregadoAcumulados: 0,
  carregadoDesdeMs: null,
  acordandoDesdeMs: null,
  falhasCargaSeguidas: 0,
};

export type EventoWorker =
  | { tipo: "audio_chegou" }
  | { tipo: "modelo_carregado" }
  | { tipo: "falha_carga" } // processo/modelo não subiu (erro reportado)
  | { tipo: "job_iniciado" }
  | { tipo: "job_terminou" }
  | {
      tipo: "fila_esvaziou"; // ex.: atendente cancelou tudo / jobs resolvidos
      /**
       * Jobs que RESTAM na fila de verdade (fila.tamanho) quando o evento
       * foi gerado. A integração deve passar: um fila_esvaziou antigo
       * (gerado antes de um áudio novo entrar) sem este campo zeraria o
       * contador do job novo. Sem o campo, vale o comportamento antigo
       * (0) — sem a informação não dá para distinguir antigo de legítimo.
       */
      jobsPendentesRestantes?: number;
    }
  | { tipo: "descarregou" }
  | { tipo: "tick" }; // relógio: ociosidade, timeout de carga, auto-cura

export type EfeitoWorker =
  | "acordar_worker" // subir processo + carregar modelo leve
  | "descarregar_modelo" // soltar modelo/processo e dormir
  | "desistir_e_avisar" // carga falhou até o limite: resolver jobs sem Whisper
  | "nenhum";

export interface TransicaoWorker {
  ciclo: CicloVidaWorker;
  efeito: EfeitoWorker;
}

export function avancarCicloWorker(
  ciclo: CicloVidaWorker,
  evento: EventoWorker,
  agoraMs: number,
  configBruta: ConfigAudio = CONFIG_AUDIO_PADRAO,
): TransicaoWorker {
  // NaN em ocioso/prazo/tentativas volta ao padrão (nunca dorme/nunca
  // desiste era o menor "config do ciclo sem guarda").
  const config = configAudioSegura(configBruta);
  const nenhum = (c: CicloVidaWorker): TransicaoWorker => ({ ciclo: c, efeito: "nenhum" });
  const acordar = (c: CicloVidaWorker): TransicaoWorker => ({
    ciclo: { ...c, estado: "acordando", acordandoDesdeMs: agoraMs, ociosoDesdeMs: null },
    efeito: "acordar_worker",
  });

  // Saída comum de falha/timeout de carga: retry limitado ou desistir.
  const falhouCarga = (c: CicloVidaWorker): TransicaoWorker => {
    const falhas = c.falhasCargaSeguidas + 1;
    if (c.jobsPendentes > 0 && falhas < config.maxTentativasCargaWorker) {
      return acordar({ ...c, falhasCargaSeguidas: falhas });
    }
    if (c.jobsPendentes === 0) {
      // Nada esperando, mas o processo pode estar vivo sem modelo
      // (item F): descarrega/encerra antes de dormir, sem avisar.
      return {
        ciclo: {
          ...c,
          estado: "descarregando",
          acordandoDesdeMs: null,
          falhasCargaSeguidas: 0,
        },
        efeito: "descarregar_modelo",
      };
    }
    return {
      ciclo: { ...c, estado: "falhou", acordandoDesdeMs: null, falhasCargaSeguidas: falhas },
      efeito: "desistir_e_avisar",
    };
  };

  switch (evento.tipo) {
    case "audio_chegou": {
      const comJob = { ...ciclo, jobsPendentes: ciclo.jobsPendentes + 1, ociosoDesdeMs: null };
      if (ciclo.estado === "dormindo") return acordar(comJob);
      if (ciclo.estado === "falhou") {
        // Áudio novo depois de desistir: chance nova de acordar.
        return acordar({ ...comJob, falhasCargaSeguidas: 0 });
      }
      // acordando/pronto/transcrevendo: já está a caminho.
      // descarregando: o "descarregou" com pendente acorda de novo.
      return nenhum(comJob);
    }
    case "modelo_carregado": {
      if (ciclo.estado !== "acordando") return nenhum(ciclo);
      const carregado = {
        ...ciclo,
        carregadoDesdeMs: agoraMs,
        acordandoDesdeMs: null,
        falhasCargaSeguidas: 0,
      };
      // Se a fila esvaziou enquanto acordava (atendente cancelou), não
      // fica carregado à toa: descarrega já.
      if (ciclo.jobsPendentes === 0) {
        return {
          ciclo: { ...carregado, estado: "descarregando" },
          efeito: "descarregar_modelo",
        };
      }
      return nenhum({ ...carregado, estado: "pronto", ociosoDesdeMs: null });
    }
    case "falha_carga": {
      if (ciclo.estado !== "acordando") return nenhum(ciclo);
      return falhouCarga(ciclo);
    }
    case "job_iniciado": {
      if (ciclo.estado !== "pronto") return nenhum(ciclo);
      return nenhum({
        ...ciclo,
        estado: "transcrevendo",
        jobsPendentes: Math.max(0, ciclo.jobsPendentes - 1),
        ociosoDesdeMs: null,
      });
    }
    case "job_terminou": {
      if (ciclo.estado !== "transcrevendo") return nenhum(ciclo);
      return nenhum({
        ...ciclo,
        estado: "pronto",
        ociosoDesdeMs: ciclo.jobsPendentes > 0 ? null : agoraMs,
      });
    }
    case "fila_esvaziou": {
      const restantes =
        typeof evento.jobsPendentesRestantes === "number" &&
        Number.isFinite(evento.jobsPendentesRestantes) &&
        evento.jobsPendentesRestantes > 0
          ? Math.floor(evento.jobsPendentesRestantes)
          : 0;
      const zerado = { ...ciclo, jobsPendentes: restantes };
      if (ciclo.estado === "pronto") {
        return nenhum({
          ...zerado,
          ociosoDesdeMs:
            restantes > 0 ? null : (ciclo.ociosoDesdeMs ?? agoraMs),
        });
      }
      if (ciclo.estado === "falhou") {
        if (restantes > 0) {
          // Ainda há job sem resolver: continua falhou (desistir já foi
          // emitido); não dorme por cima de job pendente.
          return nenhum(zerado);
        }
        // Integração resolveu os jobs sem Whisper. Item F: processo pode
        // estar vivo sem modelo — descarregar (encerra) antes de dormir;
        // "dormindo" só depois do evento "descarregou".
        return {
          ciclo: { ...zerado, estado: "descarregando", falhasCargaSeguidas: 0 },
          efeito: "descarregar_modelo",
        };
      }
      return nenhum(zerado);
    }
    case "tick": {
      // Auto-cura: dormindo com job pendente nunca pode ficar parado.
      if (ciclo.estado === "dormindo" && ciclo.jobsPendentes > 0) {
        return acordar(ciclo);
      }
      // Auto-cura: acordando sem carimbo de início nunca estouraria o
      // prazo de carga — o tick carimba e o timeout passa a valer.
      if (ciclo.estado === "acordando" && ciclo.acordandoDesdeMs === null) {
        return nenhum({ ...ciclo, acordandoDesdeMs: agoraMs });
      }
      // Timeout de carga: acordando há tempo demais = falha de carga.
      if (
        ciclo.estado === "acordando" &&
        ciclo.acordandoDesdeMs !== null &&
        (agoraMs - ciclo.acordandoDesdeMs) / 1000 >= config.prazoCargaWorkerSeg
      ) {
        return falhouCarga(ciclo);
      }
      // Auto-cura: pronto sem job e sem carimbo ocioso nunca dormia
      // (modelo carregado pagando memória) — o tick começa a contagem.
      if (
        ciclo.estado === "pronto" &&
        ciclo.jobsPendentes === 0 &&
        ciclo.ociosoDesdeMs === null
      ) {
        return nenhum({ ...ciclo, ociosoDesdeMs: agoraMs });
      }
      if (ciclo.estado !== "pronto" || ciclo.jobsPendentes > 0 || ciclo.ociosoDesdeMs === null) {
        return nenhum(ciclo);
      }
      const ociosoSeg = (agoraMs - ciclo.ociosoDesdeMs) / 1000;
      if (ociosoSeg < config.ociosoParaDormirSeg) return nenhum(ciclo);
      return {
        ciclo: { ...ciclo, estado: "descarregando", ociosoDesdeMs: null },
        efeito: "descarregar_modelo",
      };
    }
    case "descarregou": {
      if (ciclo.estado !== "descarregando") return nenhum(ciclo);
      const carregadoSeg =
        ciclo.carregadoDesdeMs === null
          ? 0
          : Math.max(0, (agoraMs - ciclo.carregadoDesdeMs) / 1000);
      const base: CicloVidaWorker = {
        ...ciclo,
        ociosoDesdeMs: null,
        segundosCarregadoAcumulados: ciclo.segundosCarregadoAcumulados + carregadoSeg,
        carregadoDesdeMs: null,
        acordandoDesdeMs: null,
        falhasCargaSeguidas: 0,
      };
      // Áudio chegou enquanto descarregava: acorda de novo na hora,
      // nunca dorme com job pendente (cliente sem resposta).
      if (ciclo.jobsPendentes > 0) return acordar(base);
      return nenhum({ ...base, estado: "dormindo" });
    }
  }
}
