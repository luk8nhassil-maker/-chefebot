// Conversões de data/hora no fuso America/Sao_Paulo, sem dependência nova.
// Tudo que o cliente escolhe no calendário é hora local da loja; o que se
// guarda/dispara é o instante absoluto (ISO UTC).

import { FUSO_AGENDAMENTO } from "./tipos";

export type PartesLocais = {
  ano: number;
  mes: number; // 1-12
  dia: number; // 1-31
  hora: number; // 0-23
  minuto: number; // 0-59
};

const formatador = new Intl.DateTimeFormat("en-US", {
  timeZone: FUSO_AGENDAMENTO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const ISO_COM_FUSO =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?([Zz]|[+-]\d{2}:?\d{2})$/;

/**
 * Epoch ms de um ISO de ENTRADA, ou null se inválido (reauditoria item C).
 * Exige fuso explícito (Z ou offset): sem fuso, o instante depende do
 * fuso do processo (produção em UTC deslocava a hora da loja em 3h).
 * Valida os componentes um a um: dia que não existe (30/02, 29/02 em ano
 * comum), hora 24, minuto 60 etc. são recusados — Date.parse sozinho
 * aceitava e deslocava pra outro dia em silêncio.
 */
export function epochDeISOComFuso(iso: string): number | null {
  if (typeof iso !== "string") return null;
  const m = ISO_COM_FUSO.exec(iso);
  if (!m) return null;
  const [, anoS, mesS, diaS, horaS, minutoS, segundoS, fracaoS, fusoS] = m;
  const ano = Number(anoS);
  const mes = Number(mesS);
  const dia = Number(diaS);
  const hora = Number(horaS);
  const minuto = Number(minutoS);
  const segundo = segundoS ? Number(segundoS) : 0;
  const ms = fracaoS ? Number(fracaoS.padEnd(3, "0").slice(0, 3)) : 0;
  if (mes < 1 || mes > 12 || hora > 23 || minuto > 59 || segundo > 59) {
    return null;
  }
  const bissexto = ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0);
  const diasNoMes = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (dia < 1 || dia > diasNoMes[mes - 1]) return null;

  let offsetMin = 0;
  if (fusoS !== "Z" && fusoS !== "z") {
    const digitos = fusoS.slice(1).replace(":", "");
    const offHora = Number(digitos.slice(0, 2));
    const offMinuto = Number(digitos.slice(2, 4));
    // Maior offset real é 14:00; além disso é erro de entrada.
    if (offMinuto > 59 || offHora * 60 + offMinuto > 14 * 60) return null;
    offsetMin = (fusoS[0] === "-" ? -1 : 1) * (offHora * 60 + offMinuto);
  }

  const d = new Date(0);
  d.setUTCFullYear(ano, mes - 1, dia);
  d.setUTCHours(hora, minuto, segundo, ms);
  return d.getTime() - offsetMin * 60000;
}

/** Partes locais (America/Sao_Paulo) de um instante absoluto. */
export function partesLocais(epochMs: number): PartesLocais {
  const partes = formatador.formatToParts(epochMs);
  const pegar = (tipo: string) =>
    Number(partes.find((p) => p.type === tipo)?.value);
  return {
    ano: pegar("year"),
    mes: pegar("month"),
    dia: pegar("day"),
    hora: pegar("hour") % 24,
    minuto: pegar("minute"),
  };
}

/** Deslocamento do fuso (ms) num instante: local = UTC + deslocamento. */
function deslocamentoMs(epochMs: number): number {
  const p = partesLocais(epochMs);
  const comoUtc = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto);
  // Zera segundos/ms do instante pra comparar na mesma precisão.
  const truncado = Math.floor(epochMs / 60000) * 60000;
  return comoUtc - truncado;
}

/** Instante absoluto (epoch ms) de uma data/hora local da loja. */
export function epochDeLocal(p: PartesLocais): number {
  const comoUtc = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto);
  // Duas passadas resolvem viradas de horário de verão, se um dia voltarem.
  let epoch = comoUtc - deslocamentoMs(comoUtc);
  epoch = comoUtc - deslocamentoMs(epoch);
  return epoch;
}

export function diaISODe(p: Pick<PartesLocais, "ano" | "mes" | "dia">): string {
  const mm = String(p.mes).padStart(2, "0");
  const dd = String(p.dia).padStart(2, "0");
  return `${p.ano}-${mm}-${dd}`;
}

/** "AAAA-MM-DD" local de um instante absoluto. */
export function diaISOLocal(epochMs: number): string {
  return diaISODe(partesLocais(epochMs));
}

export function somarDiasISO(diaISO: string, dias: number): string {
  const [ano, mes, dia] = diaISO.split("-").map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia + dias));
  return diaISODe({
    ano: d.getUTCFullYear(),
    mes: d.getUTCMonth() + 1,
    dia: d.getUTCDate(),
  });
}

/** Epoch ms de um dia local + minutos desde 00:00 (pode passar de 1440). */
export function epochDoDiaMinuto(diaISO: string, minutoDoDia: number): number {
  const [ano, mes, dia] = diaISO.split("-").map(Number);
  return epochDeLocal({ ano, mes, dia, hora: 0, minuto: 0 }) + minutoDoDia * 60000;
}

/** Minutos desde 00:00 local de um instante absoluto. */
export function minutoLocalDoDia(epochMs: number): number {
  const p = partesLocais(epochMs);
  return p.hora * 60 + p.minuto;
}

const formatadorDiaSemana = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_AGENDAMENTO,
  weekday: "short",
});

/**
 * Ex.: "sáb., 02/01 às 19:30" (sempre no fuso da loja).
 * Montado por partes — replace no texto formatado punha o "às" no lugar
 * errado ("sáb., às 02/01, 19:30", auditoria item 6).
 */
export function rotuloDataHora(epochMs: number): string {
  const p = partesLocais(epochMs);
  const dd = String(p.dia).padStart(2, "0");
  const mm = String(p.mes).padStart(2, "0");
  const hh = String(p.hora).padStart(2, "0");
  const min = String(p.minuto).padStart(2, "0");
  return `${formatadorDiaSemana.format(epochMs)}, ${dd}/${mm} às ${hh}:${min}`;
}

const formatadorHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_AGENDAMENTO,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function rotuloHora(epochMs: number): string {
  return formatadorHora.format(epochMs);
}

const formatadorDia = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_AGENDAMENTO,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});

/** Ex.: "sex. 02/01" pro chip do calendário. */
export function rotuloDia(diaISO: string): string {
  return formatadorDia.format(epochDoDiaMinuto(diaISO, 12 * 60));
}
