import { FUSO_EXPEDIENTE, HORA_VIRADA_EXPEDIENTE } from "@/lib/expedienteOperacional";

// Regra única do horário da loja (site, criação de pedido, robô e avisos).
// Os minutos ficam em campos próprios e opcionais: o que já está salvo só com
// horas inteiras continua valendo, sem migração.
export type HorarioSalvo = {
  horaAbertura: number;
  minutoAbertura?: number;
  horaFechamento: number;
  minutoFechamento?: number;
};

/** Minutos desde 00:00. `fim` passa de 1440 quando fecha depois da meia-noite. */
export type Horario = { inicio: number; fim: number };

const DIA_MIN = 24 * 60;
const VIRADA_MIN = HORA_VIRADA_EXPEDIENTE * 60;

export const ERRO_HORARIO =
  "Horário inválido. O fechamento precisa ser depois da abertura; se for de madrugada, até as 3h.";

const inteiroEntre = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Interpreta o horário salvo ou enviado; null quando não é um horário válido. */
export function lerHorario(config: Partial<HorarioSalvo> | null | undefined): Horario | null {
  if (!config) return null;
  const { horaAbertura, horaFechamento, minutoAbertura = 0, minutoFechamento = 0 } = config;
  if (!inteiroEntre(horaAbertura, 0, 23) || !inteiroEntre(horaFechamento, 0, 24) ||
    !inteiroEntre(minutoAbertura, 0, 59) || !inteiroEntre(minutoFechamento, 0, 59)) return null;

  const inicio = horaAbertura * 60 + minutoAbertura;
  const fim = horaFechamento * 60 + minutoFechamento || DIA_MIN;
  if (fim > DIA_MIN) return null;
  if (fim > inicio) return { inicio, fim };
  // Madrugada só até a virada do expediente: depois disso é erro de digitação
  // (ex.: 18h às 10h) e cairia no caixa do dia seguinte.
  if (fim <= VIRADA_MIN && inicio >= VIRADA_MIN) return { inicio, fim: fim + DIA_MIN };
  return null;
}

/** Campos canônicos para gravar: meia-noite como 24h e minutos sempre explícitos. */
export function horarioParaSalvar({ inicio, fim }: Horario): Required<HorarioSalvo> {
  const fimNoDia = fim > DIA_MIN ? fim - DIA_MIN : fim;
  return {
    horaAbertura: Math.floor(inicio / 60),
    minutoAbertura: inicio % 60,
    horaFechamento: Math.floor(fimNoDia / 60),
    minutoFechamento: fimNoDia % 60,
  };
}

export function minutoLocal(agora: number): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: FUSO_EXPEDIENTE, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(agora);
  const pegar = (tipo: string) => Number(partes.find(p => p.type === tipo)?.value);
  return pegar("hour") * 60 + pegar("minute");
}

export function estaAbertoEm({ inicio, fim }: Horario, agora: number): boolean {
  const minuto = minutoLocal(agora);
  return (minuto >= inicio && minuto < fim) || minuto + DIA_MIN < fim;
}

/** 1080 vira "18h"; 1111 vira "18h31". */
export function formatarHora(minutos: number): string {
  const doDia = minutos > DIA_MIN ? minutos - DIA_MIN : minutos;
  const minuto = doDia % 60;
  return `${Math.floor(doDia / 60)}h${minuto ? String(minuto).padStart(2, "0") : ""}`;
}

/** Valor de <input type="time">; meia-noite aparece como 00:00. */
export function paraCampoHora(hora: number, minuto = 0): string {
  return `${String(hora % 24).padStart(2, "0")}:${String(minuto).padStart(2, "0")}`;
}

export function deCampoHora(valor: string): { hora: number; minuto: number } | null {
  const partes = /^(\d{2}):(\d{2})/.exec(valor);
  return partes ? { hora: Number(partes[1]), minuto: Number(partes[2]) } : null;
}
