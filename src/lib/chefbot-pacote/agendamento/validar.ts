// Validação do dia/hora escolhido + geração dos horários do calendário.
// Regras: não pode passado, precisa da antecedência mínima configurável,
// dentro do horizonte máximo, dentro do horário da loja (gancho área 6,
// incluindo fechamento depois da meia-noite) e fora de feriado/fechamento
// programado (gancho área 6).

import {
  diaISOLocal,
  epochDeISOComFuso,
  epochDoDiaMinuto,
  minutoLocalDoDia,
  somarDiasISO,
} from "./fuso";
import { resolverConfig, type ConfigAgendamento } from "./tipos";

export type ErroAgendamento =
  | "horario_invalido"
  | "passado"
  | "antecedencia"
  | "fora_do_horizonte"
  | "loja_fechada_no_dia"
  | "fora_do_horario_da_loja";

export type ResultadoValidacao =
  | { ok: true; agendadoParaISO: string }
  | { ok: false; erro: ErroAgendamento; mensagem: string };

const MENSAGENS: Record<ErroAgendamento, string> = {
  horario_invalido: "Escolha um dia e um horário válidos.",
  passado: "Esse horário já passou. Escolha outro.",
  antecedencia: "Precisamos de um tempinho pra preparar. Escolha um horário um pouco mais pra frente.",
  fora_do_horizonte: "Esse dia está muito longe. Escolha um dia mais perto.",
  loja_fechada_no_dia: "Nesse dia a loja não abre. Escolha outro dia.",
  fora_do_horario_da_loja: "Nesse horário a loja está fechada. Escolha outro horário.",
};

/**
 * O instante cai dentro do expediente de algum dia?
 * Expediente que fecha depois da meia-noite (fimMin > 1440) cobre a
 * madrugada do dia seguinte: 01:00 de sábado pertence à sexta 18h–02h.
 * Retorna o dia "dono" do expediente, ou null se fora de qualquer um.
 */
function diaDoExpediente(
  epochMs: number,
  config: ReturnType<typeof resolverConfig>,
): string | null {
  const dia = diaISOLocal(epochMs);
  const minuto = minutoLocalDoDia(epochMs);

  const hoje = config.horarioDaLoja(dia);
  if (hoje && minuto >= hoje.inicioMin && minuto < hoje.fimMin) return dia;

  const ontemISO = somarDiasISO(dia, -1);
  const ontem = config.horarioDaLoja(ontemISO);
  if (ontem && ontem.fimMin > 1440 && minuto + 1440 < ontem.fimMin) {
    return ontemISO;
  }
  return null;
}

/**
 * Valida a hora escolhida (cliente e servidor usam a mesma função).
 *
 * DECISÃO (auditoria item 7): hora fora do slot da tela (ex.: 19:37:59) é
 * ACEITA de propósito. O slot de 15 min é a oferta da tela, não regra da
 * cozinha; quem chama a API direto agenda no minuto que quiser, desde que
 * passe em antecedência, horizonte, expediente e feriado. Se um dia houver
 * capacidade por slot, aí sim alinhar/recusar aqui.
 */
export function validarAgendamento(
  agendadoParaISO: string,
  agoraISO: string,
  configBruta: ConfigAgendamento,
): ResultadoValidacao {
  const config = resolverConfig(configBruta);
  // ISO de entrada exige fuso explícito e data real (reauditoria item C):
  // sem fuso, o processo em UTC deslocava a hora; 30/02 virava 02/03.
  const alvo = epochDeISOComFuso(agendadoParaISO);
  const agora = epochDeISOComFuso(agoraISO);
  if (alvo === null || agora === null) {
    return { ok: false, erro: "horario_invalido", mensagem: MENSAGENS.horario_invalido };
  }
  if (alvo <= agora) {
    return { ok: false, erro: "passado", mensagem: MENSAGENS.passado };
  }
  if (alvo < agora + config.antecedenciaMinimaMin * 60000) {
    return { ok: false, erro: "antecedencia", mensagem: MENSAGENS.antecedencia };
  }
  const limite = epochDoDiaMinuto(
    somarDiasISO(diaISOLocal(agora), config.horizonteMaxDias),
    1440,
  );
  if (alvo > limite) {
    return { ok: false, erro: "fora_do_horizonte", mensagem: MENSAGENS.fora_do_horizonte };
  }

  const dono = diaDoExpediente(alvo, config);
  if (!dono) {
    // Distingue "dia fechado/feriado" de "hora fora do expediente" pra
    // mensagem certa: se o dia do alvo nem abre (ou é feriado), é o dia.
    const diaAlvo = diaISOLocal(alvo);
    const motivo = config.diaFechado?.(diaAlvo) ?? null;
    if (motivo || !config.horarioDaLoja(diaAlvo)) {
      return {
        ok: false,
        erro: "loja_fechada_no_dia",
        mensagem: motivo ?? MENSAGENS.loja_fechada_no_dia,
      };
    }
    return {
      ok: false,
      erro: "fora_do_horario_da_loja",
      mensagem: MENSAGENS.fora_do_horario_da_loja,
    };
  }

  // Feriado/fechamento do dia dono do expediente barra mesmo dentro da hora.
  const motivoDono = config.diaFechado?.(dono) ?? null;
  if (motivoDono) {
    return { ok: false, erro: "loja_fechada_no_dia", mensagem: motivoDono };
  }

  // Último horário agendável: minutosAntesDoFechamento antes de fechar.
  const horario = config.horarioDaLoja(dono)!;
  const fechamento = epochDoDiaMinuto(dono, horario.fimMin);
  if (alvo > fechamento - config.minutosAntesDoFechamento * 60000) {
    return {
      ok: false,
      erro: "fora_do_horario_da_loja",
      mensagem: MENSAGENS.fora_do_horario_da_loja,
    };
  }

  return { ok: true, agendadoParaISO: new Date(alvo).toISOString() };
}

export type DiaCalendario = {
  diaISO: string;
  /**
   * true = existe pelo menos um horário válido clicável nesse dia
   * (inclusive só a madrugada herdada do expediente anterior).
   * Invariante: aberto === (horariosDoDia(diaISO).length > 0) — calendário
   * e horários nunca discordam (auditoria item 4).
   */
  aberto: boolean;
  /** Motivo do feriado/fechamento, só quando o dia está fechado de vez. */
  motivoFechado: string | null;
};

/** Dias mostrados no calendário: hoje até o horizonte máximo. */
export function diasDoCalendario(
  agoraISO: string,
  configBruta: ConfigAgendamento,
): DiaCalendario[] {
  const config = resolverConfig(configBruta);
  const hoje = diaISOLocal(Date.parse(agoraISO));
  const dias: DiaCalendario[] = [];
  for (let i = 0; i <= config.horizonteMaxDias; i++) {
    const diaISO = somarDiasISO(hoje, i);
    // Uma regra só: o dia abre na tela se tiver horário válido. Ex.: loja
    // 18h–02h e feriado em 02/01 — o expediente de 02/01 está barrado, mas
    // a madrugada herdada de 01/01 (00:00–01:30 de 02/01) é válida, então
    // o chip de 02/01 nasce clicável e mostra só esses horários. E dia
    // aberto mas sem slot restante (hoje, já tarde) nasce desligado.
    const aberto = horariosDoDia(diaISO, agoraISO, configBruta).length > 0;
    dias.push({
      diaISO,
      aberto,
      motivoFechado: aberto ? null : (config.diaFechado?.(diaISO) ?? null),
    });
  }
  return dias;
}

/**
 * Horários oferecidos num dia do calendário (ISO UTC, em ordem).
 * Inclui a madrugada vinda do expediente do dia anterior (ex.: loja
 * 18h–02h oferece 00:00–01:30 no dia seguinte) e já filtra passado,
 * antecedência e feriado — só devolve o que validarAgendamento aceita.
 */
export function horariosDoDia(
  diaISO: string,
  agoraISO: string,
  configBruta: ConfigAgendamento,
): string[] {
  const config = resolverConfig(configBruta);
  const candidatos = new Set<number>();

  const coletar = (diaDono: string, deMin: number, ateMin: number) => {
    const horario = config.horarioDaLoja(diaDono);
    if (!horario) return;
    const inicio = Math.max(horario.inicioMin, deMin);
    const fim = Math.min(
      horario.fimMin - config.minutosAntesDoFechamento,
      ateMin,
    );
    // Alinha o primeiro slot no passo (ex.: 18:00, 18:15, 18:30...).
    const passo = Math.max(1, config.intervaloSlotMin);
    const primeiro = Math.ceil(inicio / passo) * passo;
    for (let m = primeiro; m <= fim; m += passo) {
      candidatos.add(epochDoDiaMinuto(diaDono, m));
    }
  };

  // Expediente do próprio dia (parte antes da meia-noite) e madrugada
  // herdada do dia anterior (parte depois da meia-noite).
  coletar(diaISO, 0, 1439);
  coletar(somarDiasISO(diaISO, -1), 1440, 1440 + 1439);

  return [...candidatos]
    .sort((a, b) => a - b)
    .map((epoch) => new Date(epoch).toISOString())
    .filter((iso) => diaISOLocal(Date.parse(iso)) === diaISO)
    .filter((iso) => validarAgendamento(iso, agoraISO, configBruta).ok);
}
