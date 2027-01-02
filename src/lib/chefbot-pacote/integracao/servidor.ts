// Execução da integração do pacote ChefBot (área 12) no servidor.
//
// A rota do WhatsApp chama `processarEntradaPacote` DEPOIS do claim de
// idempotência (msg_processed:) e da config carregada, ANTES dos ramos
// legados de imagem/PDF/áudio/texto. Se devolver `tratado: true`, a rota
// responde ok e NÃO roda o legado (sem envio duplicado). Se devolver
// `tratado: false` (sessão do bot no meio do pedido, avaliação sem
// gate, texto comum com bot pausado, tipo desconhecido), o legado segue.
//
// Correção integração final (2026-12-31): bloqueado/atendente assumiu
// silenciam ANTES de qualquer pass-through legado (avaliação, sessão,
// Pix, chave); foto/PDF e comprovante em texto NUNCA caem no legado que
// aprovava sozinho (`pixConfirmado: true`) — pacote deixa
// `pronto_para_atendente` e Mercado Pago/atendente decidem; bot
// pausado silencia foto/PDF/comprovante/chave sem aprovar nem enviar.
//
// Nada aqui publica/deploya: só usa as portas que a rota injeta
// (enviar/registrar/baixar/transcrever/IA/mapa) e o Redis já existente.

import type { Ensino } from "../../treinoRobo";
import { createHash } from "crypto";
import {
  decidirPacote,
  type ContextoPacote,
  type EntradaPacote,
  type ResultadoPacote,
} from "./orquestrador";
import {
  CHAVES,
  armazenamentoVocabularioRedis,
  comprovanteRedis,
  contarPerguntaDemora,
  gravarEstadoAudio,
  gravarSessao,
  gravarSilencio,
  lerContadorDemora,
  lerControlesLoja,
  lerEstadoAudio,
  lerSessao,
  lerSilencio,
  lerVagas,
  mutarAvisos,
  type RedisPacote,
} from "./persistencia";
import {
  adicionarAvisos,
  decidirFluxo,
  decidirReclamacao,
  type Aviso,
} from "../avisos-atendente";
import { estaBloqueado } from "../loja-fechada";
import { ehComprovantePixTexto, ehPedidoChavePixTexto } from "./pixTexto";
import { frasesAprendidasCerteza } from "../desistencia-silencio";
import { vagasAbertas } from "../emprego/modelo";
import {
  iniciarRajada,
  adicionarNaRajada,
  tickRajada,
  type EstadoRajada,
} from "../mensagens-link";
import {
  processarComprovante as processarComprovantePacote,
  type EntradaMidia,
  type LeituraPaga,
  type PedidoPixEsperado,
} from "../comprovante";
import {
  FilaTranscricao,
  chavesCacheAudio,
  hashAudioBase64,
  hashConteudoAudio,
  revalidarAntesDeTranscrever,
  resolverEstadoAudio,
  type TranscricaoBruta,
} from "../audio";
import { responderMapaEntrega, type FonteMapaEntrega } from "../mapa-entrega";
import { telefonesCorrespondem } from "../../telefone";
import { ehApenasPedidoDeAtendimento } from "../../escalonamento";
import { ehSaudacaoAutomaticaLoja } from "../../mensagemAutomaticaLoja";

export interface ConfigPacoteServidor {
  nomePizzaria: string;
  endereco?: string;
  horaAbertura: number;
  minutoAbertura?: number;
  horaFechamento: number;
  minutoFechamento?: number;
  chavePix: string;
  nomeTitularPix: string;
  tempoEntregaDelivery?: string;
  tempoEntregaRetirada?: string;
}

export interface PedidoServidor {
  id: string;
  numero?: number;
  telefone: string;
  telefoneContato?: string;
  status: string;
  tipoEntrega?: string;
  endereco?: string;
  total?: number;
  itens?: string[];
  escalonado?: boolean;
  isArchived?: boolean;
  pagamento?: string;
  pixConfirmado?: boolean;
  pix?: unknown;
  horario?: string;
  horarioInicio?: string;
  criadoEm?: string;
  agendadoPara?: string;
  [chave: string]: unknown;
}

export interface DependenciasPacote {
  redis: RedisPacote;
  config: ConfigPacoteServidor;
  enviar(phone: string, texto: string): Promise<boolean>;
  registrarCliente(phone: string, marcador: string): Promise<void>;
  reagir?(phone: string, emoji: string, mensagemId: string): Promise<void>;
  /** Baixa mídia da Evolution (base64). Null = falhou. */
  baixarMidia(data: unknown): Promise<{ base64: string; mimetype: string } | null>;
  /** Transcrição existente (faster-whisper local entra aqui quando medido/aprovado). */
  transcrever(base64: string, mimetype: string): Promise<string | null>;
  /** IA paga do comprovante adaptada p/ campos+uso, sem aprovar sozinha. */
  iaPagaComprovante(
    bytes: Uint8Array,
    mimetype: string,
    pedido: PedidoPixEsperado,
  ): Promise<LeituraPaga>;
  fonteMapa: FonteMapaEntrega;
  /** Frases que a loja ensinou pela tela. Falhou = robô segue sem elas. */
  lerEnsinos?(): Promise<Record<string, Ensino>>;
  /**
   * Nascimento do pedido em `aguardando_pix` sem pedido salvo ainda
   * (sessão do bot legado). Só é chamada sem nenhum gate
   * (bloqueado/atendente/bot pausado) e o pedido nasce Pix PENDENTE —
   * nunca confirma pagamento. Sem esta porta, foto/PDF/comprovante em
   * texto continuam tratados pelo pacote (sem aprovar), só o pedido
   * não nasce aqui.
   */
  salvarPedidoAguardandoPix?(phone: string): Promise<void>;
  agora?: () => number;
  dormir?: (ms: number) => Promise<void>;
}

// Fila de transcrição um-por-vez (área 3), em processo. Restart perde
// pendentes — o áudio continua no WhatsApp da atendente e o dedupe por
// hash/id protege o reenvio (registrado no relatório da área 3).
interface CargaAudio {
  base64: string;
  mimetype: string;
  transcrever: (base64: string, mimetype: string) => Promise<string | null>;
}
const filaAudio = new FilaTranscricao<CargaAudio, string | null>(
  (job) => job.carga.transcrever(job.carga.base64, job.carga.mimetype),
  { maxFila: 20, prazoPorJobMs: 60_000 },
);

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** Desembrulha ephemeral/viewOnce/documento-com-legenda da Evolution. */
function desembrulhar(message: Obj): { msg: Obj; visualizacaoUnica: boolean } {
  let msg = message;
  let visualizacaoUnica = false;
  for (let i = 0; i < 4; i++) {
    const wrapper =
      obj(msg.ephemeralMessage).message ??
      obj(msg.viewOnceMessage).message ??
      obj(msg.viewOnceMessageV2).message ??
      obj(msg.documentWithCaptionMessage).message;
    if (!wrapper) break;
    if (msg.viewOnceMessage || msg.viewOnceMessageV2) visualizacaoUnica = true;
    msg = obj(wrapper);
  }
  return { msg, visualizacaoUnica };
}

/** Normaliza o payload Evolution p/ a entrada do orquestrador. */
export function normalizarEntradaEvolution(dataBruto: unknown): EntradaPacote {
  const data = obj(dataBruto);
  const { msg, visualizacaoUnica } = desembrulhar(obj(data.message));
  const messageType = str(obj(data.data).messageType || data.messageType);

  const protocol = obj(msg.protocolMessage);
  if (protocol.type === "REVOKE" || protocol.type === 0) return { tipo: "apagada" };
  const editada = obj(obj(protocol.editedMessage).extendedTextMessage).text ??
    obj(protocol.editedMessage).conversation;
  if (typeof editada === "string" && editada) return { tipo: "editada", textoNovo: editada };

  const location = obj(msg.locationMessage);
  const live = obj(msg.liveLocationMessage);
  const loc = Object.keys(location).length ? location : live;
  if (Object.keys(loc).length) {
    return {
      tipo: "localizacao",
      latitude: num(loc.degreesLatitude) ?? NaN,
      longitude: num(loc.degreesLongitude) ?? NaN,
      precisaoMetros: num(loc.accuracyInMeters),
      aoVivo: Object.keys(live).length > 0,
    };
  }

  const audio = obj(msg.audioMessage ?? msg.pttMessage);
  if ("audioMessage" in msg || "pttMessage" in msg || messageType === "audioMessage") {
    return { tipo: "audio", duracaoSeg: num(audio.seconds), messageId: str(obj(data.key).id) || null };
  }

  const image = obj(msg.imageMessage);
  if ("imageMessage" in msg || messageType === "imageMessage" || messageType === "image") {
    return {
      tipo: "midia",
      legenda: str(image.caption),
      midia: {
        tipoMidia: "image",
        mimetype: str(image.mimetype) || null,
        legenda: str(image.caption) || null,
        visualizacaoUnica: visualizacaoUnica || image.viewOnce === true,
        tamanhoBytes: num(image.fileLength),
        larguraPx: num(image.width),
        alturaPx: num(image.height),
      },
    };
  }

  const document = obj(msg.documentMessage);
  if ("documentMessage" in msg || messageType === "documentMessage" || messageType === "document") {
    return {
      tipo: "midia",
      legenda: str(document.caption),
      midia: {
        tipoMidia: "document",
        mimetype: str(document.mimetype) || null,
        nomeArquivo: str(document.fileName) || null,
        legenda: str(document.caption) || null,
        visualizacaoUnica,
        tamanhoBytes: num(document.fileLength),
      },
    };
  }

  const video = obj(msg.videoMessage);
  if ("videoMessage" in msg) {
    if (video.gifPlayback === true) return { tipo: "gif" };
    return { tipo: "video", legenda: str(video.caption) };
  }
  if ("stickerMessage" in msg) return { tipo: "figurinha" };

  const reaction = obj(msg.reactionMessage);
  if ("reactionMessage" in msg) return { tipo: "reacao", emoji: str(reaction.text) };

  const contact = obj(msg.contactMessage);
  if ("contactMessage" in msg || "contactsArrayMessage" in msg) {
    return { tipo: "contato", nomeContato: str(contact.displayName) };
  }
  if (msg.pollCreationMessage || msg.pollCreationMessageV3) return { tipo: "enquete" };
  if (msg.orderMessage || msg.productMessage) {
    return { tipo: "produto_catalogo", produtoId: str(obj(msg.orderMessage).orderId) || undefined };
  }
  if (msg.callLogMessage || messageType === "callLogMessage") {
    return { tipo: "chamada_nao_atendida" };
  }

  const extended = obj(msg.extendedTextMessage);
  const texto = str(msg.conversation) || str(extended.text);
  if (texto) {
    const contextInfo = obj(extended.contextInfo);
    const encaminhada =
      contextInfo.isForwarded === true || (num(contextInfo.forwardingScore) ?? 0) > 0;
    const url = texto.match(/https?:\/\/[^\s]+|(?:www\.)?[a-z0-9-]+\.[a-z]{2,}(?:\/[^\s]*)?/i)?.[0];
    if (url) {
      const junto = texto.replace(url, "").trim();
      // Link é a mensagem (com no máximo um comentário curto): área 1
      // classifica sem abrir. Texto de verdade junto segue como texto.
      if (junto.split(/\s+/).filter(Boolean).length <= 3) {
        return { tipo: "link", url, textoJunto: junto || undefined };
      }
    }
    return { tipo: "texto", texto, ...(encaminhada ? { encaminhada: true } : {}) };
  }

  return { tipo: "outro" };
}

function marcadorHistorico(
  entrada: EntradaPacote,
  opcoes: { manual?: boolean; transcricao?: string | null } = {},
): string {
  switch (entrada.tipo) {
    case "texto": return entrada.texto;
    case "audio":
      if (opcoes.manual) return "[Áudio recebido — ouvir no WhatsApp]";
      if (opcoes.transcricao) return `[Áudio transcrito] ${opcoes.transcricao}`;
      return "[Áudio recebido — transcrição indisponível]";
    case "midia": {
      const legenda = (entrada.legenda ?? "").trim();
      if (entrada.midia.tipoMidia === "image") {
        return legenda ? `[Imagem recebida] ${legenda}` : "[Imagem recebida]";
      }
      const nome = (entrada.midia.nomeArquivo ?? "").replace(/[\x00-\x1F\x7F]/g, "").trim();
      const base = nome ? `[Documento recebido: ${nome}]` : "[Documento PDF recebido]";
      return legenda ? `${base} ${legenda}` : base;
    }
    case "localizacao": return "[Localização recebida]";
    case "video": return "[Vídeo recebido]";
    case "figurinha": return "[Figurinha]";
    case "gif": return "[GIF]";
    case "reacao": return `[Reação ${entrada.emoji}]`;
    case "contato": return "[Contato compartilhado]";
    case "enquete": return "[Enquete]";
    case "editada": return `[Mensagem editada] ${entrada.textoNovo}`;
    case "apagada": return "[Mensagem apagada]";
    case "link": return entrada.textoJunto ? `${entrada.textoJunto} ${entrada.url}` : entrada.url;
    default: return "[Mensagem recebida]";
  }
}

/**
 * Entrada sensível de Pix: foto/PDF/arquivo, comprovante em texto ou
 * pedido de chave. Com bot pausado, silencia; bloqueado/atendente
 * silenciam qualquer entrada (gate aplicado antes de tudo).
 */
function ehSensivelPix(entrada: EntradaPacote): boolean {
  if (entrada.tipo === "midia") return true;
  if (entrada.tipo !== "texto") return false;
  return ehComprovantePixTexto(entrada.texto) || ehPedidoChavePixTexto(entrada.texto);
}

/** Pedido Pix pendente do cliente (mesmo critério da área 4). */
function pedidoPixPendenteDe(
  pedidos: PedidoServidor[],
  phone: string,
): PedidoServidor | undefined {
  return pedidos
    .filter(
      (p) =>
        telefonesCorrespondem(p.telefone, phone) &&
        !p.pixConfirmado &&
        ["novo", "em_preparo"].includes(p.status) &&
        (/pix/i.test(String(p.pagamento ?? "")) || Boolean(p.pix)),
    )
    .at(-1);
}

/**
 * Urgente/reclamação passa na frente até do comprovante/chave: quem
 * pede atendente/cancelar junto não recebe só "conferindo"/chave.
 */
function ehUrgenteOuReclamacao(texto: string): boolean {
  if (decidirReclamacao(texto, {}).acao === "parar-link-avisar-urgente") return true;
  return decidirFluxo(texto, {}).acao === "parar-robo-avisar";
}

interface ItemRajada { id: string; texto: string; emMs: number }

/**
 * Picadas (área 1): junta textos curtos por 2/4/5s (trava ~20s após a
 * resposta) e libera UMA decisão com o texto junto. Cada request grava
 * a sua parte na lista, espera o prazo e só quem reivindicar o claim
 * processa — as outras voltam em silêncio (sem duplicar resposta).
 */
async function juntarPicadas(
  deps: DependenciasPacote,
  phone: string,
  mensagemId: string,
  texto: string,
  travaAteMs: number | null,
): Promise<{ processar: boolean; textoJunto: string }> {
  const redis = deps.redis;
  const agora = deps.agora ?? Date.now;
  const dormir = deps.dormir ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const chave = CHAVES.rajada(phone);
  if (!redis.rpush || !redis.lrange) return { processar: true, textoJunto: texto };

  const item: ItemRajada = { id: mensagemId, texto, emMs: agora() };
  await redis.rpush(chave, JSON.stringify(item));
  await redis.expire?.(chave, 120);

  const lerItens = async (): Promise<ItemRajada[]> => {
    const brutos = (await redis.lrange!(chave, 0, -1)) ?? [];
    return brutos
      .map((b) => {
        try { return typeof b === "string" ? (JSON.parse(b) as ItemRajada) : (b as ItemRajada); }
        catch { return null; }
      })
      .filter((i): i is ItemRajada => Boolean(i?.texto));
  };
  const reconstruir = (itens: ItemRajada[]): EstadoRajada => {
    let estado = iniciarRajada(itens[0].texto, itens[0].emMs, { travaAteMs }).estado;
    for (const it of itens.slice(1)) {
      estado = adicionarNaRajada(estado, it.texto, it.emMs, { travaAteMs }).estado;
    }
    return estado;
  };

  let itens = await lerItens();
  if (!itens.length) return { processar: true, textoJunto: texto };
  // Item velho não reivindicado (>8s) é resíduo: reconstruir com ele
  // prendia a rajada no claim antigo e calava as mensagens novas.
  const frescos = itens.filter((i) => i.id === mensagemId || agora() - i.emMs <= 8000);
  if (frescos.length && frescos.length < itens.length) {
    itens = frescos;
    await redis.del(chave).catch(() => null);
    for (const i of itens) await redis.rpush(chave, JSON.stringify(i)).catch(() => null);
    await redis.expire?.(chave, 120).catch(() => null);
  }
  let estado = reconstruir(itens);
  if (estado.encerrada && estado.motivoFim === "desistencia") {
    // Desistência no meio da rajada: processa já (orquestrador despede).
    const claim = await redis.set(CHAVES.rajadaClaim(phone, estado.inicioMs), mensagemId, { ex: 120, nx: true });
    if (!claim) return { processar: false, textoJunto: "" };
    await redis.del(chave);
    return { processar: true, textoJunto: itens.map((i) => i.texto).join("\n") };
  }
  const espera = estado.prazoMs - agora();
  if (espera > 0) await dormir(Math.min(espera, 21_000));

  itens = await lerItens();
  if (!itens.length) return { processar: false, textoJunto: "" };
  estado = reconstruir(itens);
  // Se uma picada nova estendeu o prazo além da espera, quem chegou
  // depois espera o resto; esta request sai em silêncio.
  if (agora() < estado.prazoMs - 250) return { processar: false, textoJunto: "" };
  const claim = await redis.set(CHAVES.rajadaClaim(phone, estado.inicioMs), mensagemId, { ex: 120, nx: true });
  if (!claim) return { processar: false, textoJunto: "" };
  const tick = tickRajada(estado, Math.max(agora(), estado.prazoMs));
  await redis.del(chave);
  if (tick.estado.travaAteMs) {
    await redis.set(`pacote:rajada-trava:${phone}`, tick.estado.travaAteMs, { ex: 60 });
  }
  return { processar: true, textoJunto: tick.textoJunto ?? itens.map((i) => i.texto).join("\n") };
}

export async function processarEntradaPacote(
  deps: DependenciasPacote,
  phone: string,
  mensagemId: string,
  dataBruto: unknown,
): Promise<{ tratado: boolean; motivo: string; fraseNova?: string }> {
  const redis = deps.redis;
  const agoraMs = (deps.agora ?? Date.now)();
  let entrada = normalizarEntradaEvolution(dataBruto);

  // ---- Gates ANTES de qualquer pass-through legado -------------------
  // Bloqueado e atendente assumiu silenciam qualquer entrada (Pix em
  // texto, chave, foto/PDF, avaliação, sessão do bot, ranking/pesquisa
  // na rota). Bot pausado silencia o sensível de Pix. Sem isto, o
  // pass-through caía no legado que aprovava Pix sozinho e enviava
  // confirmação p/ bloqueado/atendente/bot pausado (auditoria final).
  interface Gates { manual: boolean; botPausado: boolean; bloqueado: boolean }
  const ehSaudacaoSimples = (atual: EntradaPacote) =>
    atual.tipo === "texto" &&
    /^(?:(?:oi+e?|ol[aá]|opa|eai|e a[ií]|bom dia|boa tarde|boa noite|tudo (?:bem|bom))[!?.,\s]*)+$/i.test(atual.texto.trim());
  // Mensagens fromMe da janela (2h = duração do manual): teve gente de verdade ou só a
  // saudação automática do WhatsApp Business?
  const quemRespondeuPelaLoja = async (janelaMs = 7_200_000): Promise<{ humano: boolean; automatica: boolean }> => {
    const historico = await redis
      .get<{ autor?: string; texto?: string; ts?: number }[]>(`conversa_full:${phone}`)
      .catch(() => null);
    const daLoja = (Array.isArray(historico) ? historico : []).filter(
      (m) => m.autor === "atendente" && agoraMs - (m.ts ?? 0) < janelaMs,
    );
    return {
      humano: daLoja.some((m) => !ehSaudacaoAutomaticaLoja(m.texto)),
      automatica: daLoja.some((m) => ehSaudacaoAutomaticaLoja(m.texto)),
    };
  };
  const soltarConversa = async () => {
    await redis.del(`manual:${phone}`).catch(() => null);
    await redis.del(`manual_origem:${phone}`).catch(() => null);
    await redis.del(`nova_msg_manual:${phone}`).catch(() => null);
    const sessaoPacote = await lerSessao(redis, phone).catch(() => null);
    if (sessaoPacote?.atendenteAssumiu) {
      await gravarSessao(redis, { ...sessaoPacote, atendenteAssumiu: false }).catch(() => {});
    }
  };
  const carregarGates = async (): Promise<Gates> => {
    const [manualBruto, botAtivo, controlesGate, origemManual, pedidosGate] = await Promise.all([
      redis.get<boolean>(`manual:${phone}`).catch(() => null),
      redis.get<boolean>("bot_ativo").catch(() => null),
      lerControlesLoja(redis).catch(() => null),
      redis.get<string>(`manual_origem:${phone}`).catch(() => null),
      redis.get<PedidoServidor[]>("pedidos").catch(() => null),
    ]);
    let manual = manualBruto === true;
    // Manual preso criado pelo escalonamento legado (card falso R$0) NÃO é
    // atendente assumindo: saudação simples volta ao robô novo (link).
    // Atendente real grava origem "atendente" e continua silenciando.
    if (ehSaudacaoSimples(entrada)) {
      const lista = pedidosGate ?? [];
      const temFake = lista.some((p) => ehApenasPedidoDeAtendimento(p) && p.status === "novo" && !p.isArchived && telefonesCorrespondem(p.telefone, phone));
      const temReal = lista.some((p) => ["novo","em_preparo","saiu_entrega"].includes(p.status) && !p.isArchived && !ehApenasPedidoDeAtendimento(p) && telefonesCorrespondem(p.telefone, phone));
      // Card falso presente: mesmo se alguém clicou "Assumir" nele, não é
      // atendimento real — saudação destrava, a menos que uma pessoa já
      // tenha escrito ao cliente. Sessão do pacote presa com manual já
      // solto também é resíduo: limpa p/ não calar p/ sempre.
      const cardFalsoSemHumano = temFake && !(manual && (await quemRespondeuPelaLoja()).humano);
      if (!temReal && (cardFalsoSemHumano || origemManual === "escalonamento" || origemManual === "urgente" || !manual)) {
        await soltarConversa();
        manual = false;
      }
    }
    // Conversas que a saudação automática já tinha prendido como "atendente"
    // antes da correção: sem nenhuma pessoa na conversa, soltam sozinhas.
    // "Assumir" no painel grava origem "assumiu" e nunca cai aqui.
    if (manual && origemManual === "atendente" && entrada.tipo === "texto") {
      const loja = await quemRespondeuPelaLoja();
      if (loja.automatica && !loja.humano) {
        await soltarConversa();
        await redis.del(`link_auto_pausado:${phone}`).catch(() => null);
        manual = false;
        console.log("[pacote-chefbot] destravou: saudacao-automatica-nao-e-atendente");
      }
    }
    return {
      manual,
      botPausado: botAtivo === false,
      bloqueado: controlesGate ? estaBloqueado(phone, controlesGate.bloqueados) : false,
    };
  };
  // Devolve o resultado de silêncio se algum gate barra esta entrada.
  const aplicarGates = async (
    atual: EntradaPacote,
    gates: Gates,
  ): Promise<{ tratado: boolean; motivo: string } | null> => {
    if (gates.bloqueado) {
      // Silêncio total: sem enviar, sem aviso, sem registrar, sem aprovar.
      return { tratado: true, motivo: "numero-bloqueado" };
    }
    if (gates.manual) {
      // Atendente assumiu: registra p/ o painel e sinaliza, robô quieto.
      await deps
        .registrarCliente(phone, marcadorHistorico(atual, { manual: true }))
        .catch(() => {});
      await redis.set(`nova_msg_manual:${phone}`, true, { ex: 7200 }).catch(() => null);
      return { tratado: true, motivo: "atendente-assumiu" };
    }
    if (gates.botPausado && ehSensivelPix(atual)) {
      // Bot pausado ("Você no comando"): registra e avisa no painel p/
      // conferência manual, mas NÃO aprova nem envia nada ao cliente.
      await deps.registrarCliente(phone, marcadorHistorico(atual)).catch(() => {});
      if (atual.tipo === "midia" || (atual.tipo === "texto" && ehComprovantePixTexto(atual.texto))) {
        const avisoBotPausado: Aviso = {
          id: `${mensagemId}:comprovante-conferencia`,
          telefone: phone,
          tipo: "comprovante-conferencia",
          criadoEm: agoraMs,
          motivo: "Comprovante recebido com o bot pausado — conferir no banco (robô não aprovou nem respondeu).",
        };
        await mutarAvisos(redis, (estado) => adicionarAvisos(estado, [avisoBotPausado])).catch(() => {});
      }
      return { tratado: true, motivo: "bot-pausado-silencio" };
    }
    return null;
  };

  let gates = await carregarGates();
  const silencioInicial = await aplicarGates(entrada, gates);
  if (silencioInicial) return silencioInicial;

  // Estado p/ contexto Pix (sessão aguardando_pix / pedido pendente).
  const [sessaoBotInicial, pedidosBrutosIniciais] = await Promise.all([
    redis.get<{ step?: string; cart?: unknown[] }>(`session:${phone}`).catch(() => null),
    redis.get<PedidoServidor[]>("pedidos").catch(() => null),
  ]);
  const sessaoBot = sessaoBotInicial;
  let pedidos = pedidosBrutosIniciais ?? [];

  // Nascimento do pedido aguardando Pix, sem aprovar: só sem gates
  // (revalidados na hora) e só quando ainda não há pedido Pix pendente.
  const garantirPedidoAguardandoPix = async (): Promise<boolean> => {
    if (sessaoBot?.step !== "aguardando_pix") return false;
    if (pedidoPixPendenteDe(pedidos, phone)) return false;
    if (!deps.salvarPedidoAguardandoPix) return false;
    const frescos = await carregarGates();
    if (frescos.bloqueado || frescos.manual || frescos.botPausado) return false;
    await deps.salvarPedidoAguardandoPix(phone).catch(() => {});
    pedidos = (await redis.get<PedidoServidor[]>("pedidos").catch(() => null)) ?? pedidos;
    return true;
  };

  // Comprovante em texto: tratado pelo pacote, nunca pelo legado que
  // aprovava sozinho — com contexto vira pronto_para_atendente do
  // pedido; sem vínculo, aviso p/ conferência manual (como o legado
  // encaminhava, mas sem aprovar nem criar escalonamento). Chave Pix
  // só com contexto de pagamento; sem contexto segue o fluxo normal.
  const tratarPixTexto = async (
    atual: EntradaPacote,
  ): Promise<{ tratado: boolean; motivo: string } | null> => {
    if (atual.tipo !== "texto") return null;
    const comprovante = ehComprovantePixTexto(atual.texto);
    const chave = !comprovante && ehPedidoChavePixTexto(atual.texto);
    if (!comprovante && !chave) return null;
    if (ehUrgenteOuReclamacao(atual.texto)) return null;
    const aguardandoPix = sessaoBot?.step === "aguardando_pix";
    if (chave && !aguardandoPix && !pedidoPixPendenteDe(pedidos, phone)) return null;
    if (chave && !deps.config.chavePix) return null;
    // Gate pode ter virado entre a leitura inicial e agora.
    const silencio = await aplicarGates(atual, await carregarGates());
    if (silencio) return silencio;
    await deps.registrarCliente(phone, atual.texto).catch(() => {});
    if (comprovante) {
      await garantirPedidoAguardandoPix();
      const pedidoPix = pedidoPixPendenteDe(pedidos, phone);
      // Nunca aprova sozinho: pronto p/ atendente conferir no banco,
      // ou Mercado Pago confirma. Nenhum pixConfirmado é gravado aqui.
      const avisoComprovante: Aviso = {
        id: `${mensagemId}:comprovante-conferencia`,
        telefone: phone,
        tipo: "comprovante-conferencia",
        criadoEm: agoraMs,
        motivo: pedidoPix
          ? `Comprovante em texto recebido (pronto_para_atendente) no pedido ${pedidoPix.id} — confirmar no banco ou aguardar Mercado Pago.`
          : "Comprovante em texto recebido (pronto_para_atendente) sem pedido Pix vinculado — conferir manualmente.",
        ...(pedidoPix ? { pedidoId: pedidoPix.id } : {}),
      };
      await mutarAvisos(redis, (estado) => adicionarAvisos(estado, [avisoComprovante])).catch(() => {});
      await deps
        .enviar(
          phone,
          pedidoPix
            ? "Comprovante recebido! ✅ Estamos conferindo seu pagamento."
            : "Comprovante recebido! Nossa equipe vai conferir seu pagamento. ✅",
        )
        .catch(() => false);
      return { tratado: true, motivo: "comprovante-texto-pronto_para_atendente" };
    }
    // Chave Pix manual só com contexto permitido e sem gate (acima).
    const titular = deps.config.nomeTitularPix || deps.config.nomePizzaria;
    if (titular) await deps.enviar(phone, `Nome: ${titular}`).catch(() => false);
    await deps.enviar(phone, `Chave Pix: ${deps.config.chavePix}`).catch(() => false);
    await deps
      .enviar(phone, "Envie o comprovante aqui na conversa para confirmar seu pedido.")
      .catch(() => false);
    return { tratado: true, motivo: "chave-pix-manual" };
  };

  const pixTextoInicial = await tratarPixTexto(entrada);
  if (pixTextoInicial) return pixTextoInicial;

  // Avaliação/resolvendo são do legado (nota 1–5, pós-atendimento) —
  // pass-through legítimo só sem gate: bloqueado/atendente já saíram
  // acima; com bot pausado, o legado nem consome avaliação (branch
  // bot_ativo vem antes), então também não passa por aqui.
  if (entrada.tipo === "texto" && !gates.botPausado) {
    const [avaliacao, resolvendo] = await Promise.all([
      redis.get<boolean>(`avaliacao:${phone}`).catch(() => null),
      redis.get<boolean>(`resolvendo:${phone}`).catch(() => null),
    ]);
    if (avaliacao === true || resolvendo === true) {
      return { tratado: false, motivo: "avaliacao-ou-resolvendo-legado" };
    }
  }

  // Picadas só pra texto comum: sensível de Pix e urgente não esperam
  // a janela de rajada.
  const textoEsperaPicada =
    entrada.tipo === "texto" &&
    !entrada.encaminhada &&
    !ehSensivelPix(entrada) &&
    !ehUrgenteOuReclamacao(entrada.texto);
  if (entrada.tipo === "texto" && textoEsperaPicada) {
    // Trava pós-resposta (~20s) NÃO segura o webhook: a sequência já
    // avança de etapa e o quieto de correntes protege de spam. Segurar
    // a request 20s travaria a Evolution; picadas juntam em 2/4/5s.
    const rajada = await juntarPicadas(deps, phone, mensagemId, entrada.texto, null);
    if (!rajada.processar) {
      await deps.registrarCliente(phone, entrada.texto).catch(() => {});
      return { tratado: true, motivo: "picada-juntada" };
    }
    entrada = { ...entrada, texto: rajada.textoJunto };
    // Picadas juntas podem FORMAR um comprovante/chave: reavalia com
    // contexto antes do orquestrador/legado.
    const pixTextoJunto = await tratarPixTexto(entrada);
    if (pixTextoJunto) return pixTextoJunto;
  }

  // Revalida gates depois da espera das picadas (atendente pode ter
  // assumido / número bloqueado / bot pausado no meio).
  gates = await carregarGates();
  const silencioRevalidado = await aplicarGates(entrada, gates);
  if (silencioRevalidado) return silencioRevalidado;
  const manual = gates.manual;
  const botAtivo = gates.botPausado ? false : true;

  const [controles, sessaoSalva, silencio, candidato, demoraAnteriores, estadoAudio, vagas] =
    await Promise.all([
      lerControlesLoja(redis),
      lerSessao(redis, phone),
      lerSilencio(redis, phone),
      redis.get<string>(CHAVES.candidatoMapa(phone)).catch(() => null),
      lerContadorDemora(redis, phone),
      lerEstadoAudio(redis, phone),
      lerVagas(redis).catch(() => []),
    ]);
  // Foto/PDF em aguardando_pix: pedido nasce Pix pendente e o pacote
  // confere (pronto_para_atendente) — nunca mais o legado aprovando.
  if (entrada.tipo === "midia") await garantirPedidoAguardandoPix();
  const pedidoAtivo = pedidos
    .filter((p) => ["novo", "em_preparo", "saiu_entrega"].includes(p.status) && !p.isArchived && !ehApenasPedidoDeAtendimento(p) && telefonesCorrespondem(p.telefone, phone))
    .at(-1);
  // A sessão do pacote dura 7 dias: se quem a marcou como "atendente" foi só
  // a saudação automática, a marca não vale mais.
  let sessaoComAtendente = sessaoSalva.atendenteAssumiu;
  if (sessaoComAtendente && !manual) {
    const loja = await quemRespondeuPelaLoja(7 * 86_400_000);
    if (loja.automatica && !loja.humano) sessaoComAtendente = false;
  }
  const sessao = {
    ...sessaoSalva,
    atendenteAssumiu: manual || sessaoComAtendente,
    statusPedido: pedidoAtivo
      ? pedidoAtivo.status === "saiu_entrega"
        ? ("saiu" as const)
        : ("cozinha" as const)
      : sessaoSalva.statusPedido === "entregue"
        ? ("entregue" as const)
        : ("sem_pedido" as const),
  };
  const stepBot = sessaoBot?.step ?? "";
  const sessaoBotNoMeioDoPedido = Boolean(
    sessaoBot && !["", "done", "escalado", "category", "welcome", "returning"].includes(stepBot),
  ) || Boolean(sessaoBot?.cart?.length && stepBot !== "done");

  const ctx: ContextoPacote = {
    telefone: phone,
    agoraMs,
    mensagemId,
    configLoja: {
      horario: deps.config,
      nomeLoja: deps.config.nomePizzaria,
      enderecoLoja: deps.config.endereco,
      linkCardapio: "chefedapizza.com.br/cardapio",
    },
    controles,
    atendenteAssumiu: manual === true,
    botPausadoGlobal: botAtivo === false,
    sessao,
    silencio,
    pedidos,
    configTempos: {
      tempoEntregaDelivery: deps.config.tempoEntregaDelivery,
      tempoEntregaRetirada: deps.config.tempoEntregaRetirada,
    },
    sessaoBotNoMeioDoPedido,
    temItensSacola: Boolean(sessaoBot?.cart?.length),
    chaveAvisoFechadoGuardada: await redis.get<string>(CHAVES.fechadoAvisado(phone)).catch(() => null),
    frasesAprendidasCerteza: await frasesAprendidasCerteza(
      armazenamentoVocabularioRedis(redis),
    ).catch(() => []),
    ensinos: await deps.lerEnsinos?.().catch(() => ({})),
    candidatoMapaPendente: candidato,
    perguntasDemoraAnteriores: demoraAnteriores,
    vagasAbertas: vagasAbertas(vagas).length,
    audio: {
      naoEntendeuSeguidos: estadoAudio.naoEntendeuSeguidos,
      ultimoStatusEmMs: estadoAudio.ultimoStatusEmMs,
      ultimoAvisoPainelEmMs: estadoAudio.ultimoAvisoPainelEmMs,
      transcricaoEmCache: entrada.tipo === "audio" && entrada.messageId
        ? await redis.get<string>(CHAVES.audioCache(`id:${phone}:${entrada.messageId}`)).catch(() => null)
        : null,
      reentregaMesmoId: false,
    },
  };
  if (ctx.audio?.transcricaoEmCache) ctx.audio.reentregaMesmoId = true;

  let ultimaTranscricao: string | null = null;
  const resultado: ResultadoPacote = await decidirPacote(entrada, ctx, {
    responderMapa: (e, c) => responderMapaEntrega(e, deps.fonteMapa, c),
    processarMidia: (midia) => processarMidiaPacote(deps, phone, midia, pedidos, manual === true, dataBruto),
    transcrever: async (modelo) => {
      const transcricao = await transcreverComFila(deps, phone, mensagemId, dataBruto, modelo, ctx);
      ultimaTranscricao = transcricao?.texto ?? null;
      return transcricao;
    },
  });

  if (!resultado.tratado) return { tratado: false, motivo: resultado.motivo };

  // Registra a entrada uma vez (marcador seguro, nunca base64).
  await deps.registrarCliente(phone, marcadorHistorico(entrada, { manual: manual === true, transcricao: ultimaTranscricao })).catch(() => {});

  // Aviso de fechado: só envia quem gravar a chave (duas mensagens
  // juntas não geram dois avisos).
  let mensagens = resultado.mensagens;
  if (resultado.chaveFechadoParaGuardar) {
    const { chave, ttlSegundos } = resultado.chaveFechadoParaGuardar;
    if (resultado.motivo === "loja-loja-fechada") {
      const gravou = await redis.set(CHAVES.fechadoAvisado(phone), chave, {
        ex: ttlSegundos ?? 86400,
        nx: true,
      }).catch(() => null);
      // Já havia chave deste fechamento: o orquestrador não teria
      // mandado de novo; se gravou=false por corrida, segura a mensagem.
      if (!gravou) {
        const guardada = await redis.get<string>(CHAVES.fechadoAvisado(phone)).catch(() => null);
        if (guardada === chave) mensagens = [];
        else await redis.set(CHAVES.fechadoAvisado(phone), chave, { ex: ttlSegundos ?? 86400 });
      }
    } else {
      await redis.set(CHAVES.fechadoAvisado(phone), chave, { ex: ttlSegundos ?? 86400 }).catch(() => {});
    }
  }

  await gravarSessao(redis, resultado.sessao).catch(() => {});
  await gravarSilencio(redis, phone, resultado.silencio).catch(() => {});
  if (resultado.avisos.length) {
    await mutarAvisos(redis, (estado) => adicionarAvisos(estado, resultado.avisos)).catch(() => {});
  }
  if (manual === true) {
    await redis.set(`nova_msg_manual:${phone}`, true, { ex: 7200 }).catch(() => null);
  }
  if (resultado.assumirManual) {
    await redis.set(`manual:${phone}`, true, { ex: 7200 }).catch(() => {});
    await redis.set(`manual_origem:${phone}`, "urgente", { ex: 7200 }).catch(() => {});
    await redis.set(`nova_msg_manual:${phone}`, true, { ex: 3600 }).catch(() => {});
  }
  if (resultado.contouPerguntaDemora) await contarPerguntaDemora(redis, phone).catch(() => {});
  if (resultado.candidatoMapaPendente) {
    await redis.set(CHAVES.candidatoMapa(phone), resultado.candidatoMapaPendente, { ex: 1800 }).catch(() => {});
  } else if (candidato) {
    await redis.del(CHAVES.candidatoMapa(phone)).catch(() => {});
  }
  if (
    resultado.audioNaoEntendeuSeguidos !== null ||
    resultado.audioUltimoStatusEmMs !== null ||
    resultado.audioUltimoAvisoPainelEmMs !== null
  ) {
    await gravarEstadoAudio(redis, phone, {
      naoEntendeuSeguidos: resultado.audioNaoEntendeuSeguidos ?? estadoAudio.naoEntendeuSeguidos,
      ultimoStatusEmMs: resultado.audioUltimoStatusEmMs ?? estadoAudio.ultimoStatusEmMs,
      ultimoAvisoPainelEmMs: resultado.audioUltimoAvisoPainelEmMs ?? estadoAudio.ultimoAvisoPainelEmMs,
    }).catch(() => {});
  }
  if (entrada.tipo === "audio" && ultimaTranscricao && entrada.messageId) {
    await redis.set(CHAVES.audioCache(`id:${phone}:${entrada.messageId}`), ultimaTranscricao, { ex: 86400 }).catch(() => {});
  }
  if (resultado.reagirEmoji && deps.reagir) {
    await deps.reagir(phone, resultado.reagirEmoji, mensagemId).catch(() => {});
  }
  let enviados = 0;
  for (const mensagem of mensagens) {
    // Link sempre oficial com ?c= (nunca encurtado): o envio legado
    // anexa ?t= de vínculo quando vê o domínio oficial — mantém os dois.
    const comHttps = mensagem.replace(
      /(?<!https:\/\/)chefedapizza\.com\.br\/cardapio/g,
      "https://chefedapizza.com.br/cardapio",
    );
    if (await deps.enviar(phone, comHttps).catch(() => false)) enviados++;
  }
  // Diagnóstico sem número/texto: motivo da decisão e quantas saíram.
  console.log("[pacote-chefbot] motivo:", resultado.motivo, "mensagens:", mensagens.length, "enviados:", enviados, "silencio:", resultado.motivoSilencio ?? "-");
  // Aviso de fechado que não saiu não pode ficar marcado como avisado,
  // senão o cliente fica quieto p/ sempre neste fechamento.
  if (resultado.chaveFechadoParaGuardar && mensagens.length && enviados === 0) {
    await redis.del(CHAVES.fechadoAvisado(phone)).catch(() => null);
  }
  return { tratado: true, motivo: resultado.motivo, ...(resultado.fraseNova ? { fraseNova: resultado.fraseNova } : {}) };
}

async function processarMidiaPacote(
  deps: DependenciasPacote,
  phone: string,
  midia: EntradaMidia,
  pedidos: PedidoServidor[],
  atendenteAssumiu: boolean,
  dataBruto: unknown,
) {
  const redis = deps.redis;
  const pedidoPix = pedidoPixPendenteDe(pedidos, phone);
  const pedidoEsperado: PedidoPixEsperado | null = pedidoPix
    ? {
        pedidoId: pedidoPix.id,
        clienteId: phone,
        valorEsperado: Number(pedidoPix.total ?? 0),
        chavePixEsperada: deps.config.chavePix,
        recebedorEsperado: deps.config.nomeTitularPix || deps.config.nomePizzaria,
        criadoEmIso: pedidoPix.criadoEm ?? pedidoPix.horarioInicio ?? pedidoPix.horario ?? new Date().toISOString(),
      }
    : null;
  let bytesBaixados: Uint8Array | null = null;
  return processarComprovantePacote(
    {
      entrada: midia,
      contexto: {
        pixPendente: Boolean(pedidoPix),
        atendenteAssumiu,
        lojaFechada: false,
        pedidoJaConfirmado: Boolean(pedidoPix?.pixConfirmado),
      },
      pedido: pedidoEsperado,
      tentativasAnteriores: 0,
    },
    {
      conferirPix: async (pedidoId) => {
        const frescos = (await redis.get<PedidoServidor[]>("pedidos").catch(() => null)) ?? pedidos;
        const p = frescos.find((x) => x.id === pedidoId);
        if (!p) return "sem_pedido";
        if (p.pixConfirmado) return "confirmado";
        if (p.status === "cancelado") return "cancelado";
        return "pendente";
      },
      baixarArquivo: async () => {
        const baixado = await deps.baixarMidia(dataBruto).catch(() => null);
        if (!baixado?.base64) return null;
        bytesBaixados = new Uint8Array(Buffer.from(baixado.base64, "base64"));
        return bytesBaixados;
      },
      hashArquivo: (bytes) => createHash("sha256").update(bytes).digest("hex"),
      cacheLer: (hash) => comprovanteRedis.cacheLer(redis, hash),
      cacheGravar: (hash, campos) => comprovanteRedis.cacheGravar(redis, hash, campos),
      gravarCodigoUsado: (codigo, pedidoId) =>
        comprovanteRedis.gravarCodigoUsado(redis, codigo, pedidoId),
      registrarTentativa: (pedidoId) => comprovanteRedis.registrarTentativa(redis, pedidoId),
      // Gate pode virar durante download/leitura: manual, bloqueado ou
      // bot pausado calam o fluxo antes da IA paga e depois da leitura.
      conferirAtendente: async () => {
        const [manualAgora, botAtivoAgora, controlesAgora] = await Promise.all([
          redis.get<boolean>(`manual:${phone}`).catch(() => null),
          redis.get<boolean>("bot_ativo").catch(() => null),
          lerControlesLoja(redis).catch(() => null),
        ]);
        return (
          manualAgora === true ||
          botAtivoAgora === false ||
          (controlesAgora ? estaBloqueado(phone, controlesAgora.bloqueados) : false)
        );
      },
      iaPaga: (bytes, mimetype) =>
        pedidoEsperado
          ? deps.iaPagaComprovante(bytes, mimetype, pedidoEsperado)
          : Promise.resolve({ campos: {}, tokensEntrada: 0, tokensSaida: 0 }),
      agora: () => new Date((deps.agora ?? Date.now)()),
      registrarEvento: (evento) => {
        void comprovanteRedis.registrarEvento(redis, evento).catch(() => {});
      },
    },
  );
}

async function transcreverComFila(
  deps: DependenciasPacote,
  phone: string,
  mensagemId: string,
  dataBruto: unknown,
  modelo: string,
  ctx: ContextoPacote,
): Promise<TranscricaoBruta | null> {
  const baixado = await deps.baixarMidia(dataBruto).catch(() => null);
  if (!baixado?.base64) return null;
  let hash: string;
  try {
    hash = hashAudioBase64(baixado.base64);
  } catch {
    // Base64 fora do padrão não derruba o áudio: hash da string.
    hash = hashConteudoAudio(baixado.base64.slice(0, 1_000_000));
  }
  const chaves = chavesCacheAudio(phone, mensagemId, hash);
  for (const chave of chaves) {
    const cache = await deps.redis.get<string>(CHAVES.audioCache(chave)).catch(() => null);
    if (cache) return { texto: cache, confianca: 1, modelo: modelo === "small" ? "small" : "base" };
  }
  const enfileirado = filaAudio.enfileirar(
    {
      chave: hash,
      conversaId: phone,
      carga: { ...baixado, transcrever: deps.transcrever },
      revalidar: async () => {
        const manual = await deps.redis.get<boolean>(`manual:${phone}`).catch(() => null);
        const estado = resolverEstadoAudio({ atendenteAssumiu: manual === true });
        return revalidarAntesDeTranscrever(
          { messageId: mensagemId, duracaoSeg: null },
          { estado, agoraMs: Date.now() },
        );
      },
    },
    Date.now(),
  );
  if (!enfileirado.entrada.aceito || !enfileirado.desfecho) return null;
  const desfecho = await enfileirado.desfecho;
  if (desfecho.tipo !== "concluido" || !desfecho.resultado) return null;
  const texto = desfecho.resultado;
  for (const chave of chaves) {
    await deps.redis.set(CHAVES.audioCache(chave), texto, { ex: 86400 }).catch(() => {});
  }
  void ctx;
  // O serviço atual não devolve confiança: texto entendido segue como
  // texto (modelo maior só quando o faster-whisper local entrar).
  return { texto, confianca: 1, modelo: modelo === "small" ? "small" : "base" };
}
