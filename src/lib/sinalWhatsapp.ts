import { lerStatusConexao } from "./conexaoWhatsapp";
import { APARELHOS, lerEntregaDesde, type EntregaRecente } from "./entregaWhatsapp";
import { obterConfigEvolution } from "./evolutionApi";
import { redis } from "./redis";

// Sinal único do WhatsApp no painel: está ok ou não está, e o que fazer.
//
// Junta quatro provas: conexão, mensagens entrando, mensagens chegando no
// cliente e versão da Evolution. Em 30/12/2026 a Evolution trocou de versão
// (imagem `latest`) e as mensagens com link pararam de chegar em Android por
// dois dias sem ninguém saber.
//
// Regras: sem conferência recente nunca fica verde; loja fechada ou sem
// movimento não é problema. Só faz GET na Evolution: nunca mexe na conexão.

const CHAVE_CONFERENCIA = "wa:sinal:conferencia";
const CHAVE_VERSAO = "wa:evolution:versao-aprovada";
const CHAVE_TROCA = "wa:evolution:troca";
const CHAVE_INBOUND = "whatsapp:diag:inboundLastSeenAt";
const TIMEOUT_MS = 4000;
/** O cron roda a cada 5 min: duas rodadas perdidas já não provam nada. */
export const CONFERENCIA_VELHA_MS = 12 * 60 * 1000;
const JANELA_ENTREGA_MS = 2 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

type Conferencia = {
  em: number;
  falhasSeguidas: number;
  estado: string | null;
  entradaOk: boolean | null;
  versao: string | null;
};
type Troca = { anterior: string; atual: string; mudouEm: number };

export type Nivel = "ok" | "atencao" | "problema";
export type ItemSinal = { nome: string; nivel: Nivel; texto: string };
export type SinalWhatsapp = {
  nivel: Nivel;
  titulo: string;
  acao: string | null;
  itens: ItemSinal[];
  conferidoEm: number | null;
  /** Preenchido só quando a versão nova já provou que entrega. */
  versaoParaAprovar: string | null;
  precisaConectar: boolean;
};

async function lerEvolution(caminho: string): Promise<unknown> {
  const config = obterConfigEvolution();
  if (!config) return null;
  try {
    const res = await fetch(`${config.baseUrl}${caminho}`, {
      headers: { apikey: config.apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Chamada pelo cron de 5 min. */
export async function conferirWhatsapp(agora = Date.now()): Promise<void> {
  const config = obterConfigEvolution();
  if (!config) return;
  const [conexao, webhook, raiz, anterior] = await Promise.all([
    lerEvolution(`/instance/connectionState/${config.instanceName}`),
    lerEvolution(`/webhook/find/${config.instanceName}`),
    lerEvolution("/"),
    redis.get<Conferencia>(CHAVE_CONFERENCIA),
  ]);
  const estado = (conexao as { instance?: { state?: unknown } } | null)?.instance?.state;
  const w = webhook as { enabled?: unknown; url?: unknown; events?: unknown } | null;
  const v = (raiz as { version?: unknown } | null)?.version;
  const conferencia: Conferencia = {
    em: agora,
    estado: typeof estado === "string" ? estado : null,
    falhasSeguidas: typeof estado === "string" ? 0 : (anterior?.falhasSeguidas ?? 0) + 1,
    entradaOk: w
      ? w.enabled === true && w.url === config.webhookUrl && Array.isArray(w.events) && w.events.includes("MESSAGES_UPSERT")
      : null,
    versao: typeof v === "string" && /^v?\d[\w.-]{0,30}$/.test(v) ? v.replace(/^v/, "") : null,
  };
  await redis.set(CHAVE_CONFERENCIA, conferencia);
  if (conferencia.versao) await vigiarVersao(conferencia.versao, agora);
}

async function vigiarVersao(rodando: string, agora: number): Promise<void> {
  const [aprovada, troca] = await Promise.all([redis.get<string>(CHAVE_VERSAO), redis.get<Troca>(CHAVE_TROCA)]);
  if (!aprovada) {
    await redis.set(CHAVE_VERSAO, rodando);
  } else if (String(aprovada) === rodando) {
    if (troca) await redis.del(CHAVE_TROCA);
  } else if (troca?.atual !== rodando) {
    await redis.set(CHAVE_TROCA, { anterior: String(aprovada), atual: rodando, mudouEm: agora } satisfies Troca);
    console.warn("[sinal-whatsapp] Evolution mudou de versão:", aprovada, "->", rodando);
  }
}

/** Admin/dev conferiu a versão nova: ela passa a ser a certa. */
export async function aprovarVersaoEvolution(versao: string): Promise<boolean> {
  const troca = await redis.get<Troca>(CHAVE_TROCA);
  if (!troca || troca.atual !== versao) return false;
  await redis.set(CHAVE_VERSAO, versao);
  await redis.del(CHAVE_TROCA);
  return true;
}

function hora(ms: number, agora: number): string {
  const fuso = { timeZone: "America/Fortaleza" } as const;
  const dia = (n: number) => new Date(n).toLocaleDateString("pt-BR", { ...fuso, day: "2-digit", month: "2-digit" });
  const h = new Date(ms).toLocaleTimeString("pt-BR", { ...fuso, hour: "2-digit", minute: "2-digit" }).replace(":", "h");
  return dia(ms) === dia(agora) ? `hoje às ${h}` : `${dia(ms)} às ${h}`;
}

const ruim = ({ total, chegaram }: EntregaRecente) => {
  const falhas = total ? (total - chegaram) / total : 0;
  // Celular desligado é normal; muitas falhas juntas, não.
  return (total >= 3 && falhas >= 0.5) || (total >= 5 && falhas > 0.15);
};

/** Somente leitura, só totais: sem telefone, nome ou texto. */
export async function lerSinalWhatsapp(agora = Date.now()): Promise<SinalWhatsapp> {
  const [conf, status, troca, inbound] = await Promise.all([
    redis.get<Conferencia>(CHAVE_CONFERENCIA),
    lerStatusConexao(),
    redis.get<Troca>(CHAVE_TROCA),
    redis.get<number>(CHAVE_INBOUND),
  ]);
  // Trocou de versão: mede só o que saiu depois da troca.
  const desde = troca ? Math.max(troca.mudouEm, agora - DIA_MS) : agora - JANELA_ENTREGA_MS;
  const entrega = await lerEntregaDesde(desde, agora);
  const geral = APARELHOS.reduce(
    (s, a) => ({ total: s.total + entrega[a].total, chegaram: s.chegaram + entrega[a].chegaram }),
    { total: 0, chegaram: 0 },
  );
  const parou = ruim(entrega.android) || ruim(geral);
  const provouAndroid = !parou && geral.total >= 3 && entrega.android.chegaram > 0;
  const velha = !conf || agora - conf.em > CONFERENCIA_VELHA_MS;

  // O webhook avisa queda na hora; o cron confirma a cada 5 min. Vale o mais novo.
  const avisoNovo = conf && Date.parse(status.atualizadoEm) > conf.em ? status.status : null;
  let conexao: ItemSinal = { nome: "WhatsApp", nivel: "ok", texto: "Conectado" };
  if (avisoNovo === "disconnected" || (!avisoNovo && !velha && conf.estado !== null && conf.estado !== "open")) {
    conexao = { ...conexao, nivel: "problema", texto: "Desconectado" };
  } else if (avisoNovo === "connecting") {
    conexao = { ...conexao, nivel: "atencao", texto: "Reconectando" };
  } else if (!velha && conf.estado === null) {
    conexao = { ...conexao, nivel: conf.falhasSeguidas >= 2 ? "problema" : "atencao", texto: "O servidor não respondeu" };
  } else if (velha) {
    conexao = { ...conexao, nivel: "atencao", texto: "Sem conferência recente" };
  }

  const ultima = Number(inbound) > 0 ? `Última ${hora(Number(inbound), agora)}` : "Nenhuma ainda";
  const entrada: ItemSinal = { nome: "Mensagens entrando", nivel: "ok", texto: ultima };
  if (conf?.entradaOk === false) Object.assign(entrada, { nivel: "problema", texto: "O sistema não está recebendo" });
  else if (velha || conf.entradaOk === null) Object.assign(entrada, { nivel: "atencao", texto: `Não deu para conferir. ${ultima}` });

  const contagem = (["android", "iphone"] as const)
    .filter((a) => entrega[a].total > 0)
    .map((a) => `${a === "android" ? "Android" : "iPhone"} ${entrega[a].chegaram} de ${entrega[a].total}`)
    .join(", ");
  const chegando: ItemSinal = {
    nome: "Mensagens chegando no cliente",
    nivel: parou ? "problema" : "ok",
    texto: geral.total ? contagem || `${geral.chegaram} de ${geral.total}` : "Sem envios nas últimas 2 horas",
  };
  if (troca && !geral.total) chegando.texto = "Nenhum envio depois da troca de versão";

  const versao: ItemSinal = { nome: "Versão da Evolution", nivel: "ok", texto: conf?.versao ?? "Não deu para ler" };
  if (troca) Object.assign(versao, { nivel: "atencao", texto: `Era ${troca.anterior}, agora é ${troca.atual}. Percebido ${hora(troca.mudouEm, agora)}` });
  else if (velha || !conf.versao) versao.nivel = "atencao";

  const itens = [conexao, entrada, chegando, versao];
  const nivel: Nivel = itens.some((i) => i.nivel === "problema") ? "problema" : itens.some((i) => i.nivel === "atencao") ? "atencao" : "ok";

  let titulo = "WhatsApp funcionando";
  let acao: string | null = null;
  const peloCelular = "Responda os clientes pelo celular da loja e avise o suporte.";
  if (conexao.nivel === "problema" && conexao.texto === "Desconectado") {
    titulo = "WhatsApp desconectado: o robô parou";
    acao = "Pegue o celular da loja e leia o QR Code no painel. Até lá, responda pelo celular.";
  } else if (conexao.nivel === "problema") {
    titulo = "O servidor do WhatsApp não responde: o robô parou";
    acao = peloCelular;
  } else if (entrada.nivel === "problema") {
    titulo = "As mensagens dos clientes não estão entrando no sistema";
    acao = peloCelular;
  } else if (parou) {
    titulo = troca ? "O WhatsApp mudou de versão e as mensagens pararam de chegar" : "As mensagens não estão chegando nos clientes";
    acao = peloCelular;
  } else if (velha || conexao.nivel === "atencao") {
    titulo = conexao.texto === "Reconectando" ? "WhatsApp reconectando" : "Não consegui conferir o WhatsApp";
    acao = "Espere alguns minutos. Se continuar assim, avise o suporte.";
  } else if (troca) {
    titulo = provouAndroid
      ? "O WhatsApp mudou de versão, mas as mensagens estão chegando"
      : "O WhatsApp mudou de versão. Conferindo se as mensagens chegam";
    acao = provouAndroid ? "Pode trabalhar normal. Avise o suporte para conferir." : "Pode trabalhar normal. Este aviso muda sozinho.";
  } else if (nivel === "atencao") {
    titulo = "Não consegui conferir tudo no WhatsApp";
    acao = "Pode trabalhar normal. Se continuar assim, avise o suporte.";
  }

  return {
    nivel,
    titulo,
    acao,
    itens,
    conferidoEm: conf?.em ?? null,
    versaoParaAprovar: troca && provouAndroid && nivel !== "problema" ? troca.atual : null,
    precisaConectar: conexao.texto === "Desconectado",
  };
}
