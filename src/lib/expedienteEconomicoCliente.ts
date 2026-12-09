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

const HORA = 3_600_000;
const DIA = 24 * HORA;
// O expediente é de Alto Alegre do Maranhão, UTC−03 o ano todo.
const DESLOCAMENTO_MARANHAO = -3 * HORA;

/** Só controla as consultas do link. Não altera a regra de venda ou do bot. */
export function agendaEconomicaCliente(
  config: Preferencias & { horaAbertura: number; horaFechamento: number },
  agora: number,
): AgendaEconomicaCliente | undefined {
  if (config.modoEconomicoCliente !== true) return;
  const { horaAbertura: inicio, horaFechamento: fim, diasExpedienteCliente: dias } = config;
  if (!Number.isInteger(inicio) || !Number.isInteger(fim) || inicio < 0 || fim > 24 ||
    inicio >= fim || (dias !== undefined && !diasExpedienteValidos(dias))) return;

  const local = agora + DESLOCAMENTO_MARANHAO;
  const meiaNoite = Math.floor(local / DIA) * DIA;
  const diaDaSemana = new Date(meiaNoite).getUTCDay();
  const diaAtivo = (adiante: number) => dias?.includes((diaDaSemana + adiante) % 7) ?? true;
  const hora = (local - meiaNoite) / HORA;
  const emExpediente = diaAtivo(0) && hora >= inicio && hora < fim;
  const instante = (adiante: number, limite: number) => meiaNoite + adiante * DIA + limite * HORA - DESLOCAMENTO_MARANHAO;

  if (!emExpediente) {
    if (diaAtivo(0) && hora < inicio) return { emExpediente, proximaMudancaEm: instante(0, inicio) };
    for (let dia = 1; dia <= 7; dia++) {
      if (diaAtivo(dia)) return { emExpediente, proximaMudancaEm: instante(dia, inicio) };
    }
  }
  if (fim < 24 || inicio > 0) return { emExpediente, proximaMudancaEm: instante(0, fim) };
  // Em 24h não há transição entre dois dias consecutivos abertos.
  for (let dia = 1; dia <= 7; dia++) {
    if (!diaAtivo(dia)) return { emExpediente, proximaMudancaEm: instante(dia, 0) };
  }
  return { emExpediente, proximaMudancaEm: null };
}
