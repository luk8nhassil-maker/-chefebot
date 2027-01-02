import type { ItemSinal, Nivel, SinalWhatsapp } from "./sinalWhatsapp";
import type { lerMonitorWhatsapp } from "./whatsappMonitoramento";

// Traduz o monitor técnico em "está tudo bem?". Função pura, sem I/O.
// Regra: o que não deu para conferir nunca fica verde.

export type SnapshotMonitor = Awaited<ReturnType<typeof lerMonitorWhatsapp>>;
export type ResumoCentral = { nivel: Nivel; titulo: string; acao: string | null; itens: ItemSinal[] };
/** O sinal geral só interessa aqui pelo veredito e pela linha de conexão. */
export type SinalGeral = Pick<SinalWhatsapp, "nivel" | "titulo" | "acao" | "itens">;
type Linha = ItemSinal & { titulo?: string; acao?: string };

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
/** A fila é conferida a cada 5 min: três rodadas perdidas já são sinal de parada. */
const CONFERENCIA_PARADA_MS = 15 * MINUTO;
const ESPERA_LONGA_MS = 5 * MINUTO;
/** A tela lê a cada 2 min: aqui ela já perdeu duas leituras. */
const LEITURA_VELHA_MS = 5 * MINUTO;

const SUPORTE = "Avise o suporte.";
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const data = (ms: number) =>
  new Date(ms).toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit" });

function minutosAtras(ms: number): string {
  const min = Math.floor(ms / MINUTO);
  if (min < 1) return "agora há pouco";
  if (min < 60) return `há ${plural(min, "minuto", "minutos")}`;
  const h = Math.floor(min / 60);
  return h < 24 ? `há ${plural(h, "hora", "horas")}` : `há ${plural(Math.floor(h / 24), "dia", "dias")}`;
}

function linhaConexao(s: SnapshotMonitor, sinal: SinalGeral | null): Linha {
  const nome = "Conexão";
  if (s.health.evolution === "disconnected") {
    return { nome, nivel: "problema", texto: "WhatsApp desconectado", titulo: "WhatsApp desconectado: o robô parou", acao: "Abra o painel da loja e leia o QR Code com o celular da loja." };
  }
  if (s.health.evolution !== "connected") {
    return { nome, nivel: "atencao", texto: "Não deu para conferir agora", titulo: "Não consegui conferir a conexão do WhatsApp", acao: "Espere alguns minutos. Se continuar assim, avise o suporte." };
  }
  // Conectado, mas o sinal geral vê mais: mensagens entrando, chegando e versão.
  if (!sinal) return { nome, nivel: "atencao", texto: "Conectado, mas não deu para conferir se as mensagens chegam", titulo: "Não consegui conferir tudo no WhatsApp", acao: "Espere alguns minutos. Se continuar assim, avise o suporte." };
  if (sinal.nivel !== "ok") {
    return { nome, nivel: sinal.nivel, texto: sinal.itens.filter((i) => i.nivel !== "ok").map((i) => `${i.nome}: ${i.texto}`).join(". ") || sinal.titulo, titulo: sinal.titulo, acao: sinal.acao ?? SUPORTE };
  }
  return { nome, nivel: "ok", texto: "WhatsApp conectado" };
}

function linhaFila(s: SnapshotMonitor, agora: number): Linha {
  const nome = "Na fila";
  const m = s.metrics;
  if (!m) return { nome, nivel: "problema", texto: "Não deu para ler a fila", titulo: "Não consegui ler a fila de mensagens", acao: SUPORTE };
  const conferida = s.health.lastSignedWorkerSuccessAt;
  const parada = conferida === null || agora - conferida > CONFERENCIA_PARADA_MS;
  const espera = m.oldestWaitingMs ?? 0;
  if (m.pending > 0 && (parada || espera > ESPERA_LONGA_MS)) {
    const quantas = plural(m.pending, "mensagem parada", "mensagens paradas");
    return { nome, nivel: "problema", texto: espera >= MINUTO ? `${quantas} ${minutosAtras(espera)}` : quantas, titulo: `Tem ${quantas} na fila`, acao: SUPORTE };
  }
  const semCerteza = m.ambiguous + m.unresolved;
  if (semCerteza > 0) {
    const quantas = plural(semCerteza, "mensagem sem confirmação", "mensagens sem confirmação");
    return { nome, nivel: "atencao", texto: `${quantas}. O sistema não manda de novo sozinho, para o cliente não receber repetido.`, titulo: `Tem ${quantas} de envio`, acao: SUPORTE };
  }
  if (m.pending > 0 && !s.diagnostics.historyRead) {
    return { nome, nivel: "atencao", texto: `${plural(m.pending, "mensagem esperando", "mensagens esperando")}. Não deu para ver há quanto tempo.`, titulo: "Não consegui conferir a fila toda", acao: "Espere alguns minutos. Se continuar assim, avise o suporte." };
  }
  const saindo = m.pending + m.inFlight;
  return { nome, nivel: "ok", texto: saindo > 0 ? `${plural(saindo, "mensagem saindo", "mensagens saindo")} agora` : "Nenhuma mensagem parada" };
}

function linhaFalhas(s: SnapshotMonitor, agora: number): Linha {
  const nome = "Falhas";
  if (!s.metrics || !s.diagnostics.historyRead) {
    return { nome, nivel: "atencao", texto: "Não deu para conferir", titulo: "Não consegui conferir as falhas", acao: "Espere alguns minutos. Se continuar assim, avise o suporte." };
  }
  // O histórico guarda 7 dias; o total vem do contador, que nunca zera.
  const semana = s.incidents.filter((i) => i.state === "failed" && agora - i.at <= 7 * DIA);
  const hoje = semana.filter((i) => agora - i.at <= DIA).length;
  const total = s.metrics.failed ?? 0;
  const antigas = total > semana.length && s.since
    ? ` Desde ${data(s.since)}: ${total} no total.`
    : "";
  if (hoje > 0) {
    const quantas = plural(hoje, "mensagem não saiu", "mensagens não saíram");
    return { nome, nivel: "atencao", texto: `${quantas} nas últimas 24 horas.${antigas}`, titulo: `${quantas} nas últimas 24 horas`, acao: SUPORTE };
  }
  const recentes = semana.length
    ? `Nenhuma nas últimas 24 horas. Nos últimos 7 dias: ${semana.length}.`
    : "Nenhuma nos últimos 7 dias.";
  return { nome, nivel: "ok", texto: recentes + antigas };
}

function linhaConferencia(s: SnapshotMonitor, agora: number): Linha {
  const nome = "Conferência automática";
  const ultima = s.health.lastSignedWorkerSuccessAt;
  const aviso = { titulo: "A conferência automática da fila parou", acao: `Os envios na hora continuam. ${SUPORTE}` };
  if (s.health.qstash === "missing_configuration") return { nome, nivel: "atencao", texto: "Falta configurar", ...aviso, titulo: "Falta configurar a conferência automática da fila" };
  if (ultima === null) return { nome, nivel: "atencao", texto: "Sem registro de que rodou", ...aviso, titulo: "Não consegui confirmar a conferência automática da fila" };
  const rodou = `Rodou ${minutosAtras(Math.max(0, agora - ultima))}`;
  return agora - ultima > CONFERENCIA_PARADA_MS
    ? { nome, nivel: "atencao", texto: `${rodou}. O normal é a cada 5 minutos.`, ...aviso }
    : { nome, nivel: "ok", texto: `${rodou}. Procura mensagem parada a cada 5 minutos.` };
}

export function resumirCentral(s: SnapshotMonitor, sinal: SinalGeral | null, agora = Date.now()): ResumoCentral {
  // Avaliado na hora da leitura: a tela não acusa parada só por estar aberta há tempo.
  const linhas = [linhaConexao(s, sinal), linhaFila(s, s.checkedAt), linhaFalhas(s, s.checkedAt), linhaConferencia(s, s.checkedAt)];
  const itens = linhas.map(({ nome, nivel, texto }) => ({ nome, nivel, texto }));
  const pior = linhas.find((l) => l.nivel === "problema") ?? linhas.find((l) => l.nivel === "atencao");
  const velha = agora - s.checkedAt > LEITURA_VELHA_MS;
  if (velha && pior?.nivel !== "problema") {
    return { nivel: "atencao", titulo: "Estes dados estão velhos", acao: "Toque em Atualizar.", itens };
  }
  if (pior) return { nivel: pior.nivel, titulo: pior.titulo ?? pior.texto, acao: pior.acao ?? null, itens };
  if (s.mode === "all" && s.stage < 4) {
    return { nivel: "atencao", titulo: "A fila foi ligada para todos os clientes antes da hora", acao: SUPORTE, itens };
  }
  return { nivel: "ok", titulo: "Está tudo bem com o WhatsApp", acao: null, itens };
}

export type DetalhesCentral = {
  desde: string | null;
  contagem: Array<{ nome: string; valor: number; texto: string; perda?: boolean }>;
  servicos: Array<ItemSinal & { tecnico: string; estado: string }>;
  uso: string;
  falhas: Array<{ quando: number; texto: string; codigo: string }>;
};

/** O "ver mais" da tela, também em palavras comuns. Nome técnico só ao lado, para o suporte. */
export function detalharCentral(s: SnapshotMonitor): DetalhesCentral {
  const m = s.metrics;
  const contagem: DetalhesCentral["contagem"] = [];
  if (m && m.queued !== null && m.accepted !== null) {
    const falhas = m.failed ?? 0;
    const incertas = m.ambiguous + m.unresolved;
    const esperando = m.pending + m.inFlight;
    const canceladas = m.queued - m.accepted - falhas - incertas - esperando;
    contagem.push({ nome: "Enviadas", valor: m.accepted, texto: "Saíram da loja para o WhatsApp." });
    contagem.push({ nome: "Não saíram", valor: falhas, texto: "Deram erro. O cliente não recebeu." });
    if (canceladas > 0) contagem.push({ nome: "Canceladas", valor: canceladas, texto: "Testes ou avisos que o sistema desistiu de mandar.", perda: true });
    if (incertas > 0) contagem.push({ nome: "Sem confirmação", valor: incertas, texto: "Não dá para saber se saíram." });
    if (esperando > 0) contagem.push({ nome: "Esperando", valor: esperando, texto: "Ainda não saíram." });
  }

  const conferencia = linhaConferencia(s, s.checkedAt);
  const evolution = s.health.evolution;
  const servicos: DetalhesCentral["servicos"] = [
    {
      nome: "Conexão com o WhatsApp", tecnico: "Evolution", texto: "Envia e recebe as mensagens.",
      nivel: evolution === "connected" ? "ok" : evolution === "disconnected" ? "problema" : "atencao",
      estado: evolution === "connected" ? "Funcionando" : evolution === "disconnected" ? "Desconectada" : "Não deu para conferir",
    },
    {
      nome: "Memória do sistema", tecnico: "Redis", texto: "Guarda a fila e as conversas.",
      nivel: s.health.redis === "ok" ? "ok" : "problema", estado: s.health.redis === "ok" ? "Funcionando" : "Fora do ar",
    },
    {
      nome: "Despertador da fila", tecnico: "QStash", texto: "Acorda a fila para ver se ficou mensagem para trás.",
      nivel: conferencia.nivel, estado: conferencia.nivel === "ok" ? "Funcionando" : conferencia.texto,
    },
  ];

  return {
    desde: s.since ? data(s.since) : null,
    contagem,
    servicos,
    uso: s.mode === "all"
      ? "Todas as mensagens do robô passam pela fila."
      : "Só os avisos de saída para entrega, os de prêmio do ranking e os do número de teste. As outras mensagens saem direto, na hora.",
    falhas: s.incidents.map((i) => ({
      quando: i.at,
      texto: i.state === "ambiguous" ? "Não deu para saber se a mensagem saiu" : "A mensagem não saiu",
      codigo: i.reason + (i.statusHttp ? ` ${i.statusHttp}` : ""),
    })),
  };
}
