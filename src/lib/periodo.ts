import { diaLocalizacaoCheckout as diaDaLoja } from "./localizacaoCheckoutMetricas";

// Os mesmos períodos em todas as telas. Contam dias corridos até hoje, no
// horário da loja: "Semana" são os últimos 7 dias, não de segunda a domingo.

export const PERIODOS = {
  hoje: { nome: "Hoje", dias: 1, texto: "hoje" },
  semana: { nome: "Semana", dias: 7, texto: "nos últimos 7 dias" },
  mes: { nome: "Mês", dias: 30, texto: "nos últimos 30 dias" },
  ano: { nome: "Ano", dias: 365, texto: "nos últimos 12 meses" },
} as const;
export type Periodo = keyof typeof PERIODOS;
export const TODOS_PERIODOS = Object.keys(PERIODOS) as Periodo[];

/** Validade das contagens por dia: um ano, com folga para o Ano fechar inteiro. */
export const TTL_CONTAGEM_SEG = 400 * 24 * 60 * 60;
const DIA_MS = 24 * 60 * 60_000;

export const lerPeriodo = <P extends Periodo | null>(valor: unknown, padrao: P): Periodo | P =>
  typeof valor === "string" && Object.hasOwn(PERIODOS, valor) ? (valor as Periodo) : padrao;

/** Começo do primeiro dia do período. A loja fica em UTC-3 o ano todo. */
export function inicioDoPeriodo(periodo: Periodo, agora = Date.now()): number {
  return Date.parse(`${diaDaLoja(new Date(agora - (PERIODOS[periodo].dias - 1) * DIA_MS))}T00:00:00-03:00`);
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2027-01-02" → "02/01". */
export const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
/** "2027-01" → "jan/27". */
export const mesCurto = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(2, 4)}`;

/** Muitos dias não cabem em barras: junta por mês. `null` = mês sem nenhum dado. */
export function juntarPorMes(dias: Array<{ dia: string; valor: number | null }>): Array<{ mes: string; valor: number | null }> {
  const meses = new Map<string, number | null>();
  for (const { dia, valor } of dias) {
    const mes = dia.slice(0, 7), antes = meses.get(mes) ?? null;
    meses.set(mes, valor === null ? antes : (antes ?? 0) + valor);
  }
  return [...meses].map(([mes, valor]) => ({ mes, valor }));
}

/** Aviso quando os números não cobrem o período inteiro. `primeiro` é o dia mais antigo com dado. */
export function avisoDesde(periodo: Periodo, primeiro: string | null, agora = Date.now()): string | null {
  if (!primeiro || primeiro <= diaDaLoja(new Date(inicioDoPeriodo(periodo, agora)))) return null;
  return `Só há números desde ${diaCurto(primeiro)}. Este período vai se completando com o tempo.`;
}
