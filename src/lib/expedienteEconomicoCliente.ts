import { dataLocalISO, horarioNaData, lerSemana, type ConfigHorario } from "@/lib/horarioFuncionamento";

export const DIAS_EXPEDIENTE_CLIENTE = [
  "Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb",
] as const;

type Preferencias = {
  modoEconomicoCliente?: boolean;
  diasExpedienteCliente?: number[];
};

export type AgendaEconomicaCliente = {
  emExpediente: boolean;
  proximaMudancaEm: number | null;
};

export function diasExpedienteValidos(dias: unknown): dias is number[] {
  return Array.isArray(dias) && dias.length > 0 && dias.length <= 7 &&
    dias.every(dia => Number.isInteger(dia) && dia >= 0 && dia <= 6) &&
    new Set(dias).size === dias.length;
}

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
// O expediente é de Alto Alegre do Maranhão, UTC−03 o ano todo.
const DESLOCAMENTO_MARANHAO = -3 * HORA;

/** Só controla as consultas do link. Não altera a regra de venda ou do bot. */
export function agendaEconomicaCliente(
  config: Preferencias & ConfigHorario,
  agora: number,
): AgendaEconomicaCliente | undefined {
  if (config.modoEconomicoCliente !== true) return;
  const { diasExpedienteCliente: dias } = config;
  const semana = lerSemana(config);
  if (!semana || (dias !== undefined && !diasExpedienteValidos(dias))) return;

  const local = agora + DESLOCAMENTO_MARANHAO;
  const meiaNoite = Math.floor(local / DIA) * DIA;
  const diaDaSemana = new Date(meiaNoite).getUTCDay();
  // Começa em ontem: um expediente pode atravessar a meia-noite.
  const turnos: { inicio: number; fim: number }[] = [];
  for (let dia = -1; dia <= 8; dia++) {
    const diaSemana = (diaDaSemana + dia + 7) % 7;
    if (dias && !dias.includes(diaSemana)) continue;
    const horario = horarioNaData(config, dataLocalISO(agora, dia));
    if (!horario) continue;
    const base = meiaNoite + dia * DIA - DESLOCAMENTO_MARANHAO;
    const inicio = base + horario.inicio * MINUTO;
    const fim = base + horario.fim * MINUTO;
    const anterior = turnos.at(-1);
    // Em 24h não há transição entre dois dias consecutivos abertos.
    if (anterior && anterior.fim >= inicio) anterior.fim = fim;
    else turnos.push({ inicio, fim });
  }
  const atual = turnos.find(t => agora < t.fim);
  if (!atual) return;
  if (agora < atual.inicio) return { emExpediente: false, proximaMudancaEm: atual.inicio };
  const semPausa = atual.fim - atual.inicio >= 10 * DIA;
  return { emExpediente: true, proximaMudancaEm: semPausa ? null : atual.fim };
}
