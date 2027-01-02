import { MINUTOS_PROCESSADOR_RECENTE } from "./recuperacaoFilaWhatsapp";
import type { InboxQueueHealth, InboxScheduleHealth } from "./whatsappInboxReadiness";
import type { ResumoTrafego } from "./whatsappTrafficPeak";
import type { ItemSinal, Nivel } from "./sinalWhatsapp";

// Traduz a fila de mensagens RECEBIDAS em "o robô está lendo os clientes?".
// Função pura, sem I/O. O que não deu para conferir nunca fica verde.

export type DadosFilaEntrada = {
  checkedAt: number;
  rollout: string;
  allowedPhoneCount: number;
  active: boolean;
  agendaRecuperacao: InboxScheduleHealth;
  queue: InboxQueueHealth;
  trafego: ResumoTrafego;
};
type Linha = ItemSinal & { titulo?: string; acao?: string };

const MINUTO = 60_000;
/** Mesmo limite de avaliarSaudeInbox: duas rodadas da agenda mais folga. */
const CONFERENCIA_PARADA_MS = MINUTOS_PROCESSADOR_RECENTE * MINUTO;
const SUPORTE = "Avise o suporte.";
const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

function haQuanto(ms: number): string {
  const min = Math.floor(ms / MINUTO);
  if (min < 1) return "agora há pouco";
  if (min < 60) return `há ${plural(min, "minuto", "minutos")}`;
  const h = Math.floor(min / 60);
  return h < 24 ? `há ${plural(h, "hora", "horas")}` : `há ${plural(Math.floor(h / 24), "dia", "dias")}`;
}

export function resumirFilaEntrada(d: DadosFilaEntrada): { nivel: Nivel; titulo: string; acao: string | null; itens: ItemSinal[] } {
  const q = d.queue;
  const conferida = q.lastWorkerAt > 0 && q.lastWorkerAt <= d.checkedAt ? q.lastWorkerAt : null;
  const parada = conferida === null || d.checkedAt - conferida > CONFERENCIA_PARADA_MS;
  const incertas = Math.max(q.ambiguousTotal, q.unresolved);
  const contasBatem = [q.queuedTotal, q.doneTotal, q.pending, q.inFlight].every((n) => Number.isSafeInteger(n) && n >= 0)
    && q.doneTotal + q.pending === q.queuedTotal && q.inFlight <= q.pending;

  const esperando: Linha = q.pending > 0
    ? parada
      ? { nome: "Esperando", nivel: "problema", texto: `${plural(q.pending, "mensagem parada", "mensagens paradas")}`, titulo: `Tem ${plural(q.pending, "mensagem parada", "mensagens paradas")} sem o robô ler`, acao: SUPORTE }
      : { nome: "Esperando", nivel: "atencao", texto: `${plural(q.pending, "mensagem esperando", "mensagens esperando")} o robô ler`, titulo: `Tem ${plural(q.pending, "mensagem esperando", "mensagens esperando")}`, acao: "Costuma andar sozinho em poucos minutos. Se continuar, avise o suporte." }
    : { nome: "Esperando", nivel: "ok", texto: "Nenhuma mensagem esperando" };

  const duvida: Linha = incertas > 0
    ? { nome: "Com dúvida", nivel: "problema", texto: `${plural(incertas, "mensagem", "mensagens")} sem saber se o robô terminou de ler`, titulo: `O sistema ficou em dúvida sobre ${plural(incertas, "mensagem", "mensagens")}`, acao: SUPORTE }
    : !contasBatem
      ? { nome: "Com dúvida", nivel: "problema", texto: `A conta não fecha: entraram ${q.queuedTotal}, foram lidas ${q.doneTotal} e ${q.pending} esperam`, titulo: "A conta das mensagens não fecha", acao: SUPORTE }
      : { nome: "Com dúvida", nivel: "ok", texto: "Nenhuma" };

  const agenda = d.agendaRecuperacao;
  const nome = "Conferência automática";
  const conferencia: Linha = agenda === "ausente" || agenda === "incorreta"
    ? { nome, nivel: "problema", texto: agenda === "ausente" ? "Não está programada" : "Programada do jeito errado", titulo: "A conferência automática não está certa", acao: SUPORTE }
    : parada
      ? { nome, nivel: "atencao", texto: conferida === null ? "Ainda não aconteceu" : `Parada: a última foi ${haQuanto(d.checkedAt - conferida)}`, titulo: "A conferência automática está atrasada", acao: "Espere alguns minutos. Se continuar assim, avise o suporte." }
      : agenda !== "ok"
        ? { nome, nivel: "atencao", texto: `A última foi ${haQuanto(d.checkedAt - conferida)}, mas não deu para conferir a programação`, titulo: "Não consegui conferir tudo", acao: "Espere alguns minutos. Se continuar assim, avise o suporte." }
        : { nome, nivel: "ok", texto: `A última foi ${haQuanto(d.checkedAt - conferida)}. O sistema confere a cada 15 minutos` };

  const quem: Linha = !d.active
    ? { nome: "Quem passa pela fila", nivel: "problema", texto: "Ninguém: a fila está desligada", titulo: "A fila está desligada", acao: SUPORTE }
    : d.rollout === "all"
      ? { nome: "Quem passa pela fila", nivel: "ok", texto: "Todos os clientes" }
      : { nome: "Quem passa pela fila", nivel: "ok", texto: `Só ${plural(d.allowedPhoneCount, "número escolhido", "números escolhidos")}. Os outros clientes falam direto com o robô` };

  const itens = [esperando, duvida, conferencia, quem];
  const pior = quem.nivel === "problema" ? quem
    : itens.find((i) => i.nivel === "problema") ?? itens.find((i) => i.nivel === "atencao");
  const limpos = itens.map(({ nome, nivel, texto }) => ({ nome, nivel, texto }));
  if (pior) return { nivel: pior.nivel, titulo: pior.titulo!, acao: pior.acao ?? null, itens: limpos };
  if (q.doneTotal === 0) return { nivel: "atencao", titulo: "Nenhuma mensagem passou pela fila ainda", acao: null, itens: limpos };
  return { nivel: "ok", titulo: "Tudo certo: nenhuma mensagem parada", acao: null, itens: limpos };
}

const diaMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaDaSemana = (dia: string) => SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()];
const faixaHora = (h: number) => `das ${h}h às ${h + 1}h`;

export type Movimento = {
  total: number;
  /** Do mais novo para o mais antigo. `null` = o sistema ainda não contava. */
  dias: Array<{ nome: string; valor: number | null; destaque?: boolean }>;
  horasHoje: Array<{ nome: string; valor: number }>;
  horaCheia: string | null;
  minutoCheio: string | null;
  contaDesde: string | null;
};

/** `trafego.dias` vem do mais antigo para hoje. */
export function resumirMovimento(t: ResumoTrafego): Movimento {
  const inicio = t.desde === null ? null : new Intl.DateTimeFormat("en-CA", { timeZone: t.fuso }).format(new Date(t.desde));
  const hoje = t.dias.at(-1);
  const dias = [...t.dias].reverse().map((d, i) => ({
    nome: i === 0 ? "Hoje" : i === 1 ? "Ontem" : `${diaDaSemana(d.data)}, ${diaMes(d.data)}`,
    valor: d.total === 0 && (inicio === null || d.data < inicio) ? null : d.total,
    destaque: i === 0,
  }));
  return {
    total: t.total7d,
    dias,
    horasHoje: (hoje?.horas ?? []).map((valor, h) => ({ nome: `${h}h às ${h + 1}h`, valor })).filter((h) => h.valor > 0),
    horaCheia: t.picoHora ? `${diaMes(t.picoHora.data)}, ${faixaHora(t.picoHora.hora)}: ${plural(t.picoHora.mensagens, "mensagem", "mensagens")}` : null,
    minutoCheio: t.picoMinuto ? `${diaMes(t.picoMinuto.quando)}, às ${t.picoMinuto.quando.slice(11, 16).replace(":", "h")}: ${plural(t.picoMinuto.mensagens, "mensagem", "mensagens")}` : null,
    contaDesde: inicio ? diaMes(inicio) : null,
  };
}
