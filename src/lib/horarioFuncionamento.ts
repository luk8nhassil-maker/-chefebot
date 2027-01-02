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

/** Um dia da semana: horário ou null = fechado. Índice 0=domingo … 6=sábado. */
export type DiaHorarioSalvo = HorarioSalvo | null;
/** Dia diferente (Natal/Ano Novo): vale só naquela data, depois volta ao normal sozinho. */
export type DiaDiferenteSalvo = { data: string; horario: DiaHorarioSalvo };
export type ConfigHorario = Partial<HorarioSalvo> & { horariosSemana?: unknown; diasDiferentes?: unknown };
export const NOMES_DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;
export const NOMES_DIAS_CURTOS = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"] as const;
/** Ordem de exibição seg→dom (índices getDay). */
export const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0] as const;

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

/**
 * Semana inteira a partir da config. Sem `horariosSemana` (config antiga),
 * o horário único vale todos os dias — nada muda até alguém salvar a semana.
 * Semana presente mas inválida devolve null (não inventa horário).
 */
export function lerSemana(config: ConfigHorario | null | undefined): (Horario | null)[] | null {
  if (!config) return null;
  if (config.horariosSemana === undefined) {
    const unico = lerHorario(config);
    return unico ? Array.from({ length: 7 }, () => unico) : null;
  }
  if (!Array.isArray(config.horariosSemana) || config.horariosSemana.length !== 7) return null;
  const semana: (Horario | null)[] = [];
  for (const dia of config.horariosSemana) {
    if (dia === null) { semana.push(null); continue; }
    const horario = lerHorario(dia as Partial<HorarioSalvo>);
    if (!horario) return null;
    semana.push(horario);
  }
  return semana;
}

/** Forma canônica para gravar a semana (null = fechado naquele dia). */
export function semanaParaSalvar(semana: (Horario | null)[]): DiaHorarioSalvo[] {
  return semana.map(dia => (dia ? horarioParaSalvar(dia) : null));
}

const DATA_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
export function dataISOValida(data: unknown): data is string {
  if (typeof data !== "string" || !DATA_ISO_RE.test(data)) return false;
  const [a, m, d] = data.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
/** Dias diferentes válidos, um por data (último vence), ordenados. Inválido = null. */
export function lerDiasDiferentes(config: ConfigHorario | null | undefined): { data: string; horario: Horario | null }[] | null {
  if (!config || config.diasDiferentes === undefined) return [];
  if (!Array.isArray(config.diasDiferentes)) return null;
  const mapa = new Map<string, Horario | null>();
  for (const item of config.diasDiferentes as DiaDiferenteSalvo[]) {
    if (!item || !dataISOValida(item.data)) return null;
    if (item.horario === null) { mapa.set(item.data, null); continue; }
    const horario = lerHorario(item.horario);
    if (!horario) return null;
    mapa.set(item.data, horario);
  }
  return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([data, horario]) => ({ data, horario }));
}
export function diasDiferentesParaSalvar(dias: { data: string; horario: Horario | null }[]): DiaDiferenteSalvo[] {
  return dias.map(d => ({ data: d.data, horario: d.horario ? horarioParaSalvar(d.horario) : null }));
}
/** Data local da loja (AAAA-MM-DD) deslocada em dias. */
export function dataLocalISO(agora: number, deslocarDias = 0): string {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_EXPEDIENTE, year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
  const [a, m, d] = partes.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d + deslocarDias));
  return dt.toISOString().slice(0, 10);
}
/** Horário que vale numa data: dia diferente manda, senão o da semana. */
export function horarioNaData(config: ConfigHorario | null | undefined, dataISO: string): Horario | null {
  const semana = lerSemana(config);
  if (!semana) return null;
  const diferente = lerDiasDiferentes(config)?.find(d => d.data === dataISO);
  if (diferente) return diferente.horario;
  return semana[new Date(`${dataISO}T12:00:00Z`).getUTCDay()];
}
export function horarioHojeConfig(config: ConfigHorario | null | undefined, agora: number): Horario | null {
  return horarioNaData(config, dataLocalISO(agora));
}

export function diaLocal(agora: number): number {
  const nome = new Intl.DateTimeFormat("en-US", { timeZone: FUSO_EXPEDIENTE, weekday: "short" }).format(agora);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(nome);
}

/** Horário que manda agora: o de hoje, ou o de ontem varando a madrugada. */
export function horarioVigente(semana: (Horario | null)[], agora: number): Horario | null {
  const dia = diaLocal(agora);
  const minuto = minutoLocal(agora);
  const hoje = semana[dia];
  if (hoje && minuto >= hoje.inicio && minuto < Math.min(hoje.fim, DIA_MIN)) return hoje;
  const ontem = semana[(dia + 6) % 7];
  if (ontem && ontem.fim > DIA_MIN && minuto + DIA_MIN < ontem.fim) return ontem;
  return null;
}

/** Expediente em andamento agora (o de hoje ou o de ontem varando a madrugada); null = fechada. */
export function horarioAbertoAgora(config: ConfigHorario | null | undefined, agora: number): Horario | null {
  if (!lerSemana(config) || lerDiasDiferentes(config) === null) return null;
  const minuto = minutoLocal(agora);
  const hoje = horarioNaData(config, dataLocalISO(agora));
  if (hoje && minuto >= hoje.inicio && minuto < Math.min(hoje.fim, DIA_MIN)) return hoje;
  const ontem = horarioNaData(config, dataLocalISO(agora, -1));
  return ontem && ontem.fim > DIA_MIN && minuto + DIA_MIN < ontem.fim ? ontem : null;
}
export function estaAbertoConfig(config: ConfigHorario | null | undefined, agora: number): boolean {
  return horarioAbertoAgora(config, agora) !== null;
}
/** Próxima abertura já contando dias diferentes: "hoje/amanhã/segunda/dia 26/12 às 18h". */
export function descreverProximaAberturaConfig(config: ConfigHorario | null | undefined, agora: number): string | null {
  if (!lerSemana(config)) return null;
  const minuto = minutoLocal(agora);
  for (let daqui = 0; daqui <= 62; daqui++) {
    const data = dataLocalISO(agora, daqui);
    const horario = horarioNaData(config, data);
    if (!horario) continue;
    if (daqui === 0 && minuto >= horario.inicio) continue;
    const quando = daqui === 0 ? "hoje" : daqui === 1 ? "amanhã"
      : daqui <= 7 ? NOMES_DIAS[new Date(`${data}T12:00:00Z`).getUTCDay()]
      : `dia ${data.slice(8, 10)}/${data.slice(5, 7)}`;
    return `${quando} às ${formatarHora(horario.inicio)}`;
  }
  return null;
}

/** Próxima abertura a partir de agora (hoje mais tarde ou nos próximos dias). */
export function proximaAbertura(semana: (Horario | null)[], agora: number): { dia: number; daquiDias: number; inicio: number } | null {
  const dia = diaLocal(agora);
  const minuto = minutoLocal(agora);
  for (let daqui = 0; daqui <= 7; daqui++) {
    const d = (dia + daqui) % 7;
    const horario = semana[d];
    if (!horario) continue;
    if (daqui === 0 && minuto >= horario.inicio) continue;
    return { dia: d, daquiDias: daqui, inicio: horario.inicio };
  }
  return null;
}

/** "hoje às 18h" / "amanhã às 18h" / "segunda às 18h". */
export function descreverProximaAbertura(semana: (Horario | null)[], agora: number): string | null {
  const proxima = proximaAbertura(semana, agora);
  if (!proxima) return null;
  const quando = proxima.daquiDias === 0 ? "hoje" : proxima.daquiDias === 1 ? "amanhã" : NOMES_DIAS[proxima.dia];
  return `${quando} às ${formatarHora(proxima.inicio)}`;
}

export function descreverDia(horario: Horario | null): string {
  if (!horario) return "Fechado";
  if (horario.inicio === 0 && horario.fim === DIA_MIN) return "24 horas";
  return `das ${formatarHora(horario.inicio)} às ${formatarHora(horario.fim)}`;
}

/**
 * Resumo da semana em palavra simples (Lucas, 2027-01-02): diz só quando
 * funciona, conforme os dias marcados — "Todos os dias, das 18h às 23h",
 * desmarcou domingo vira "Segunda a sábado, das 18h às 23h". Dias seguidos
 * com o mesmo horário viram faixa; horários diferentes ganham frase própria.
 */
export function descreverSemana(semana: (Horario | null)[]): string {
  type Grupo = { dias: number[]; horario: Horario };
  const grupos: Grupo[] = [];
  let posicaoAnterior = -2;
  for (const [posicao, dia] of ORDEM_DIAS.entries()) {
    const horario = semana[dia];
    if (!horario) continue;
    const ultimo = grupos[grupos.length - 1];
    const seguido = ultimo && posicao === posicaoAnterior + 1;
    posicaoAnterior = posicao;
    if (ultimo && seguido && ultimo.horario.inicio === horario.inicio && ultimo.horario.fim === horario.fim) {
      ultimo.dias.push(dia);
    } else {
      grupos.push({ dias: [dia], horario });
    }
  }
  if (grupos.length === 0) return "Fechado todos os dias";
  const nome = (dia: number) => NOMES_DIAS[dia][0].toUpperCase() + NOMES_DIAS[dia].slice(1);
  const faixa = (dias: number[]) => dias.length === 1
    ? nome(dias[0])
    : dias.length === 2
      ? `${nome(dias[0])} e ${NOMES_DIAS[dias[1]]}`
      : `${nome(dias[0])} a ${NOMES_DIAS[dias[dias.length - 1]]}`;
  const mesmoHorario = grupos.every(g => g.horario.inicio === grupos[0].horario.inicio && g.horario.fim === grupos[0].horario.fim);
  if (mesmoHorario) {
    const total = grupos.reduce((soma, g) => soma + g.dias.length, 0);
    const quando = total === 7
      ? "Todos os dias"
      : grupos.map((g, i) => i === 0 ? faixa(g.dias) : faixa(g.dias)[0].toLowerCase() + faixa(g.dias).slice(1))
          .join(", ").replace(/, ([^,]*)$/, " e $1");
    return `${quando}, ${descreverDia(grupos[0].horario)}`;
  }
  return grupos.map(g => `${faixa(g.dias)}, ${descreverDia(g.horario)}`).join("; ");
}
