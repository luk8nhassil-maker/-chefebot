// Integração do pacote ChefBot (área 12) — orquestrador de decisão.
//
// Liga os 11 módulos aprovados na ordem de prioridade combinada com o
// Lucas (2026-12-30/31), SEM publicar nada: quem executa (Redis, envio
// Evolution, download de mídia, transcrição, IA paga do comprovante) é
// `servidor.ts` + a rota do WhatsApp, por portas injetadas aqui.
//
// Ordem (texto/mídia/áudio/localização/entradas especiais):
//   1. número bloqueado        → silêncio total
//   2. atendente assumiu       → silêncio do robô (registra fora daqui)
//   3. urgente (atendente/dono/mudar/cancelar) e reclamação
//                              → passa na frente de fechado/cozinha/link
//   4. loja fechada            → avisa 1x sem link (cozinha/entrega e
//                                urgente já passaram; sacola com itens
//                                continua no fluxo legado)
//   5. desistência certeza/dúvida (sem pedido em andamento)
//   6. demora do pedido        → só se perguntar; texto "agendado" NÃO
//                                sai (aguardando aprovação do Lucas)
//   7. emprego (Trabalhe conosco)
//   8. mapa de entrega (bairro/CEP/localização/tempo) com taxa
//   9. preços                  → DESLIGADO (flag false; nunca ativa aqui)
//  10. foto/PDF/Pix, áudio (transcreve antes de responder), entradas
//      especiais (vídeo/contato/reação/enquete/editada/citada/link…)
//  11. sequência de 9 + loop 6–9 com código irmão (?c=) — só link
//      oficial chefedapizza.com.br/cardapio, nunca encurtado.
//
// Fora do pacote (não entra aqui): botão/lista interativa, número
// errado, fornecedor, alergia, troco/cartão, repetir último pedido.

import { PERGUNTA_PRONTA, limparFraseTreino, type Ensino } from "../../treinoRobo";
import {
  decidirResposta,
  emitirCodigo,
  type Acao as AcaoLink,
  type Entrada as EntradaLink,
  type SessaoConversa,
} from "../mensagens-link";
import {
  avaliarMensagem,
  avaliarMensagemApagada,
  avaliarMensagemEditada,
  registrarEventoSilencio,
  type EstadoSilencio,
} from "../desistencia-silencio";
import {
  decidirEntrada as decidirLoja,
  detectarPerguntaEnderecoHorario,
  estaBloqueado,
  type ConfigLoja,
  type ControlesLoja,
} from "../loja-fechada";
import {
  classificarEntrada,
  decidirFluxo,
  decidirReclamacao,
  type Aviso,
  type EntradaCliente,
  type TipoAviso,
} from "../avisos-atendente";
import {
  decidirDemoraPedido,
  detectarPerguntaDemora,
  type PedidoDemoraFonte,
} from "../demora-pedido/demoraPedido";
import { detectarIntencaoVaga, respostaWhatsappVaga } from "../emprego/intencaoVaga";
import { responderPrecoWhatsApp } from "../precos-desligados/precosDesligados";
import type {
  ContextoAtendimento,
  DecisaoMapaEntrega,
  EntradaMapaEntrega,
} from "../mapa-entrega";
import type { EntradaMidia, ResultadoFluxo } from "../comprovante";
import { telefonesCorrespondem } from "../../telefone";
import { ehApenasPedidoDeAtendimento } from "../../escalonamento";
import {
  decidirTranscricao,
  interpretarResultado,
  mensagemPedirTexto,
  resolverEstadoAudio,
  type TranscricaoBruta,
} from "../audio";
import { ehComprovantePixTexto, ehPedidoChavePixTexto } from "./pixTexto";

// Textos ainda NÃO aprovados pelo Lucas: nunca enviar sem o OK dele.
// - Resgate de 10 min (área 2): proposta, sem OK.
// - Demora de pedido agendado (área 11): proposta, sem OK.
export const RESGATE_10MIN_APROVADO = false;
export const TEXTO_DEMORA_AGENDADO_APROVADO = false;

export type EntradaPacote =
  | { tipo: "texto"; texto: string; encaminhada?: boolean; textoProprio?: string; citadaTexto?: string }
  | { tipo: "midia"; midia: EntradaMidia; legenda?: string }
  | { tipo: "audio"; duracaoSeg: number | null; messageId?: string | null }
  | { tipo: "localizacao"; latitude: number; longitude: number; precisaoMetros?: number | null; aoVivo?: boolean }
  | { tipo: "figurinha" }
  | { tipo: "gif" }
  | { tipo: "emoji"; emoji: string }
  | { tipo: "reacao"; emoji: string }
  | { tipo: "video"; legenda?: string }
  | { tipo: "contato"; nomeContato?: string; telefoneContato?: string }
  | { tipo: "enquete" }
  | { tipo: "editada"; textoNovo: string }
  | { tipo: "apagada" }
  | { tipo: "chamada_nao_atendida" }
  | { tipo: "produto_catalogo"; produtoId?: string }
  | { tipo: "grupo" }
  | { tipo: "resposta_status"; intencao: "quer_pedir" | "elogio" | "reclamacao" }
  | { tipo: "link"; url: string; textoJunto?: string }
  | { tipo: "outro" };

export interface ContextoPacote {
  telefone: string;
  nomeCliente?: string;
  agoraMs: number;
  /** Id da mensagem do WhatsApp (base dos ids de aviso/dedupe). */
  mensagemId: string;
  configLoja: ConfigLoja;
  controles: ControlesLoja;
  atendenteAssumiu: boolean;
  botPausadoGlobal: boolean;
  sessao: SessaoConversa;
  silencio: EstadoSilencio;
  pedidos: readonly PedidoDemoraFonte[];
  configTempos?: { tempoEntregaDelivery?: string | null; tempoEntregaRetirada?: string | null };
  /** Sessão do bot legado no meio de um pedido (sacola/fluxo): não atropelar. */
  sessaoBotNoMeioDoPedido: boolean;
  temItensSacola: boolean;
  chaveAvisoFechadoGuardada: string | null;
  frasesAprendidasCerteza?: readonly string[];
  /** O que a loja ensinou pela tela: frase limpa → o que a pessoa queria. */
  ensinos?: Readonly<Record<string, Ensino>>;
  candidatoMapaPendente?: string | null;
  perguntasDemoraAnteriores?: number;
  vagasAbertas?: number;
  /** Áudio: cache/insistência já resolvidos pela persistência. */
  audio?: {
    transcricaoEmCache?: string | null;
    reentregaMesmoId?: boolean;
    naoEntendeuSeguidos?: number;
    ultimoStatusEmMs?: number | null;
    ultimoAvisoPainelEmMs?: number | null;
  };
}

export interface PortasPacote {
  responderMapa(entrada: EntradaMapaEntrega, ctx: ContextoAtendimento): Promise<DecisaoMapaEntrega>;
  /** Fluxo foto/PDF/Pix da área 4 já com as portas reais ligadas. */
  processarMidia(midia: EntradaMidia): Promise<ResultadoFluxo>;
  /** Transcrição real (faster-whisper local quando ligado; hoje o serviço existente). */
  transcrever(modelo: string): Promise<TranscricaoBruta | null>;
}

export interface ResultadoPacote {
  /** false = segue o fluxo legado da rota (sem duplicar envio). */
  tratado: boolean;
  motivo: string;
  mensagens: string[];
  avisos: Aviso[];
  sessao: SessaoConversa;
  silencio: EstadoSilencio;
  /** Urgente/reclamação: robô para e a conversa fica com a atendente. */
  assumirManual: boolean;
  reagirEmoji: string | null;
  guardarLocalizacaoUrl: string | null;
  chaveFechadoParaGuardar: { chave: string; ttlSegundos: number | null } | null;
  candidatoMapaPendente: string | null;
  /** Esta mensagem foi pergunta de demora (alimenta o contador de insistência). */
  contouPerguntaDemora: boolean;
  /** Áudio não entendido: novo total de seguidos (persistir). */
  audioNaoEntendeuSeguidos: number | null;
  /** Carimbos p/ throttle de status/aviso do áudio. */
  audioUltimoStatusEmMs: number | null;
  audioUltimoAvisoPainelEmMs: number | null;
  contouInsistencia: boolean;
  /** Por que a sequência do link ficou quieta (só para log, sem dado do cliente). */
  motivoSilencio?: string;
  /** Frase limpa que nenhuma regra reconheceu: vai para a tela de ensinar. */
  fraseNova?: string;
}

function base(ctx: ContextoPacote): ResultadoPacote {
  return {
    tratado: true,
    motivo: "",
    mensagens: [],
    avisos: [],
    sessao: ctx.sessao,
    silencio: ctx.silencio,
    assumirManual: false,
    reagirEmoji: null,
    guardarLocalizacaoUrl: null,
    chaveFechadoParaGuardar: null,
    candidatoMapaPendente: ctx.candidatoMapaPendente ?? null,
    contouPerguntaDemora: false,
    audioNaoEntendeuSeguidos: null,
    audioUltimoStatusEmMs: null,
    audioUltimoAvisoPainelEmMs: null,
    contouInsistencia: false,
  };
}

function aviso(
  ctx: ContextoPacote,
  tipo: TipoAviso,
  motivo: string,
  pedidoId?: string,
  detalhe?: string,
): Aviso {
  return {
    id: `${ctx.mensagemId}:${tipo}`,
    telefone: ctx.telefone,
    ...(ctx.nomeCliente ? { nome: ctx.nomeCliente } : {}),
    tipo,
    criadoEm: ctx.agoraMs,
    motivo,
    ...(detalhe ? { detalhe } : {}),
    ...(pedidoId ? { pedidoId } : {}),
  };
}

function pedidoEmAndamento(ctx: ContextoPacote): PedidoDemoraFonte | null {
  const ativos = ctx.pedidos.filter(
    (p) =>
      ["novo", "em_preparo", "saiu_entrega"].includes(p.status) &&
      !p.isArchived &&
      !ehApenasPedidoDeAtendimento(p) &&
      ((p.telefone && telefonesCorrespondem(p.telefone, ctx.telefone)) ||
        (p.telefoneContato && telefonesCorrespondem(p.telefoneContato, ctx.telefone)) ||
        (p.telefoneManual && telefonesCorrespondem(p.telefoneManual, ctx.telefone))),
  );
  return ativos[ativos.length - 1] ?? null;
}

function statusCozinhaEntrega(ctx: ContextoPacote): boolean {
  return (
    ctx.sessao.statusPedido === "cozinha" ||
    ctx.sessao.statusPedido === "saiu" ||
    pedidoEmAndamento(ctx) !== null
  );
}

/** Aplica as ações da área 1 (sequência/link) no resultado. */
function aplicarAcoesLink(
  r: ResultadoPacote,
  ctx: ContextoPacote,
  acoes: AcaoLink[],
): ResultadoPacote {
  for (const acao of acoes) {
    if (acao.tipo === "enviar") r.mensagens.push(acao.texto);
    else if (acao.tipo === "enviar_so_link") r.mensagens.push(acao.link);
    else if (acao.tipo === "reagir") r.reagirEmoji = acao.emoji;
    else if (acao.tipo === "guardar_localizacao") r.guardarLocalizacaoUrl = acao.url;
    else if (acao.tipo === "avisar_atendente") {
      r.avisos.push(
        aviso(ctx, acao.urgente ? "pedir-atendente" : "foto", `Sequência do link: ${acao.motivo}`),
      );
    }
    else if (acao.tipo === "silencio") r.motivoSilencio = acao.motivo;
    // "digitando": sem mensagem (presença é da rota/Evolution).
  }
  return r;
}

function viaSequenciaLink(
  ctx: ContextoPacote,
  entrada: EntradaLink,
  motivo: string,
): ResultadoPacote {
  const r = base(ctx);
  r.motivo = motivo;
  const resultado = decidirResposta(ctx.sessao, entrada, ctx.agoraMs, {
    intencaoUrgente: (e) => {
      const texto = e.tipo === "texto" ? e.texto : e.tipo === "link" ? (e.textoJunto ?? "") : "";
      if (!texto) return null;
      const fluxo = decidirFluxo(texto, {
        statusPedido: pedidoEmAndamento(ctx)?.status as never,
        pedidoId: pedidoEmAndamento(ctx)?.id,
      });
      return fluxo.acao === "parar-robo-avisar" ? fluxo.motivoAviso : null;
    },
  });
  r.sessao = resultado.sessao;
  r.contouInsistencia = resultado.contouInsistencia;
  return aplicarAcoesLink(r, ctx, resultado.acoes);
}

/** Áudio de quem já tem pedido: a equipe ouve, e o aviso já foi para o painel. */
const MENSAGEM_AUDIO_COM_PEDIDO = "Recebi seu áudio 🙏 Nossa equipe vai ouvir e te responde por aqui.";

const RE_MAPA =
  /\b(entrega|entregam|entregar|bairro|cep|taxa|frete|endereco|endereço|localizacao|localização|quanto tempo|tempo de entrega|demora pra entregar)\b/i;
const RE_TEMPO_ENTREGA = /\b(quanto tempo|tempo de entrega|demora pra entregar|prazo de entrega)\b/i;
const RE_CEP = /\b\d{5}-?\d{3}\b/;

export async function decidirPacote(
  entrada: EntradaPacote,
  ctx: ContextoPacote,
  portas: PortasPacote,
): Promise<ResultadoPacote> {
  const r0 = base(ctx);

  // 1) Bloqueado: silêncio total, qualquer tipo, sem aviso/contagem.
  if (estaBloqueado(ctx.telefone, ctx.controles.bloqueados)) {
    return { ...r0, motivo: "numero-bloqueado" };
  }
  // 2) Atendente assumiu: robô quieto (a rota registra p/ o painel).
  if (ctx.atendenteAssumiu || ctx.sessao.atendenteAssumiu) {
    return { ...r0, motivo: "atendente-assumiu" };
  }
  // Bot pausado global ("Você no comando"): texto comum segue o legado
  // (saudação única etc.), MAS foto/PDF, comprovante em texto e pedido
  // de chave Pix silenciam aqui — o legado de comprovante aprovava
  // sozinho (`pixConfirmado: true`) e enviava confirmação com o bot
  // pausado (auditoria final 2026-12-31, furo 3). Defesa em
  // profundidade: `servidor.ts` já barra antes; quem chamar o
  // orquestrador direto também não reabre a porta.
  if (ctx.botPausadoGlobal) {
    const sensivelPix =
      entrada.tipo === "midia" ||
      (entrada.tipo === "texto" &&
        (ehComprovantePixTexto(entrada.texto) || ehPedidoChavePixTexto(entrada.texto)));
    if (sensivelPix) return { ...r0, motivo: "bot-pausado-silencio" };
    return { ...r0, tratado: false, motivo: "bot-pausado-legado" };
  }

  const texto =
    entrada.tipo === "texto"
      ? entrada.texto
      : entrada.tipo === "editada"
        ? entrada.textoNovo
        : entrada.tipo === "link"
          ? (entrada.textoJunto ?? "")
          : entrada.tipo === "midia"
            ? (entrada.legenda ?? "")
            : entrada.tipo === "video"
              ? (entrada.legenda ?? "")
              : "";
  const pedido = pedidoEmAndamento(ctx);
  const emAndamento = statusCozinhaEntrega(ctx);

  // 3) Urgente + reclamação na frente de tudo (fechado/cozinha/link).
  //    Cancelar SEM pedido e sem falar "pedido" é desistência (área 2),
  //    não aviso urgente — senão toda despedida chamava a atendente.
  if (texto) {
    // Pergunta de demora com pedido é da área 11, não reclamação —
    // "cadê meu pedido? tá demorando" responde o tempo, não acolhe.
    const ehPerguntaDemora = Boolean(pedido) && detectarPerguntaDemora(texto);
    const reclamacao = ehPerguntaDemora
      ? { acao: "nao-e-reclamacao" as const }
      : decidirReclamacao(texto, { pedidoId: pedido?.id });
    if (reclamacao.acao === "parar-link-avisar-urgente") {
      const r = base(ctx);
      r.motivo = "reclamacao";
      r.mensagens = [reclamacao.responder];
      r.avisos = [aviso(ctx, "reclamacao", reclamacao.motivoAviso, pedido?.id)];
      r.assumirManual = true;
      r.sessao = { ...ctx.sessao, atendenteAssumiu: true };
      return r;
    }
    const fluxo = decidirFluxo(texto, {
      statusPedido: (pedido?.status as never) ?? null,
      pedidoId: pedido?.id,
    });
    if (fluxo.acao === "parar-robo-avisar") {
      const soCancelarSemPedido =
        !pedido &&
        fluxo.todas.every((i) => i.tipo === "cancelar-pedido") &&
        !/\b(pedido|compra|conta)\b/i.test(texto);
      if (!soCancelarSemPedido) {
        const r = base(ctx);
        r.motivo = `urgente-${fluxo.intencao.tipo}`;
        r.mensagens = [fluxo.responder];
        r.avisos = fluxo.avisos.map((a) => aviso(ctx, a.tipoAviso, a.motivoAviso, pedido?.id));
        r.assumirManual = true;
        r.sessao = { ...ctx.sessao, atendenteAssumiu: true };
        return r;
      }
    }
  }

  // 4) Loja fechada (todos os tipos). Cozinha/entrega segue normal;
  //    sacola com itens continua no legado; endereço/horário aberta
  //    responde curto com link de código irmão.
  const loja = decidirLoja({
    agoraMs: ctx.agoraMs,
    config: {
      ...ctx.configLoja,
      fecharAgora: ctx.controles.fecharAgora,
      excecoes: ctx.controles.excecoes,
    },
    tipoEntrada: entrada.tipo === "midia" ? entrada.midia.tipoMidia : entrada.tipo,
    telefone: ctx.telefone,
    bloqueados: ctx.controles.bloqueados,
    atendenteAssumiu: false,
    statusCozinhaEntrega: emAndamento,
    intencaoUrgente: false,
    temItensSacola: ctx.temItensSacola,
    perguntaEnderecoHorario: texto ? detectarPerguntaEnderecoHorario(texto) : false,
    chaveAvisoFechadoGuardada: ctx.chaveAvisoFechadoGuardada,
  });
  if (loja.chaveAvisoParaGuardar) {
    r0.chaveFechadoParaGuardar = {
      chave: loja.chaveAvisoParaGuardar,
      ttlSegundos: loja.ttlAvisoSegundos,
    };
  }
  if (loja.acao === "avisar-fechado-uma-vez" || loja.acao === "quieto") {
    return {
      ...r0,
      motivo: `loja-${loja.motivo}`,
      mensagens: loja.mensagem ? [loja.mensagem] : [],
    };
  }
  if (loja.acao === "responder-endereco-horario" && loja.mensagem) {
    // Link com código irmão, nunca link seco/encurtado.
    const emitido = emitirCodigo(ctx.sessao, ctx.agoraMs);
    const mensagem = loja.mensagem.includes("chefedapizza.com.br/cardapio")
      ? loja.mensagem.replace(
          /chefedapizza\.com\.br\/cardapio(\?c=[a-z0-9]+)?/i,
          emitido.link,
        )
      : `${loja.mensagem}\n${emitido.link}`;
    return { ...r0, motivo: "endereco-horario", mensagens: [mensagem], sessao: emitido.sessao };
  }
  if (loja.motivo === "ja-tinha-itens" && ctx.sessaoBotNoMeioDoPedido) {
    return { ...r0, tratado: false, motivo: "sacola-legado" };
  }

  // Silêncio: mensagem do cliente reinicia o relógio (resgate 10 /
  // desistência 30 são avaliados no cron, sem texto não aprovado).
  const silencio = registrarEventoSilencio(ctx.silencio, { tipo: "mensagem-cliente" }, ctx.agoraMs);

  // 5–9) Texto: desistência, demora, emprego, mapa, preços (off).
  if (entrada.tipo === "texto" || entrada.tipo === "editada") {
    const t = entrada.tipo === "texto" ? entrada.texto : entrada.textoNovo;

    // Editada/apagada têm regra própria (área 2 + avisos da área 5).
    if (entrada.tipo === "editada") {
      const decisao = avaliarMensagemEditada(t, ctx.frasesAprendidasCerteza ?? []);
      const entradaAviso = classificarEntrada(
        { kind: "editada", textoNovo: t },
        { telefone: ctx.telefone, nome: ctx.nomeCliente, pedidoId: pedido?.id, agora: ctx.agoraMs, id: ctx.mensagemId },
      );
      const r = base(ctx);
      r.motivo = "editada";
      r.silencio = silencio;
      r.avisos = entradaAviso.avisos;
      if (decisao.mensagem) r.mensagens = [decisao.mensagem];
      else if (entradaAviso.responder) r.mensagens = [entradaAviso.responder];
      if (decisao.encerrarConversa) {
        r.sessao = { ...ctx.sessao, etapaEnviada: 0, codigos: ctx.sessao.codigos.map((c) => ({ ...c, vivo: false })) };
      }
      return r;
    }

    // Desistência: certeza para o ciclo; dúvida acolhe e continua 6–9.
    // Com pedido em andamento, quem resolve é a atendente (urgente já
    // tratou "cancelar pedido"; aqui é o resto).
    const desistencia = avaliarMensagem(t, ctx.frasesAprendidasCerteza ?? []);
    if (desistencia.acao === "parar-ciclo" && !emAndamento) {
      const r = base(ctx);
      r.motivo = "desistencia-certeza";
      r.mensagens = desistencia.mensagem ? [desistencia.mensagem] : [];
      r.sessao = {
        ...ctx.sessao,
        etapaEnviada: 0,
        codigos: ctx.sessao.codigos.map((c) => ({ ...c, vivo: false })),
        ultimaAtividadeMs: null,
      };
      r.silencio = registrarEventoSilencio(silencio, { tipo: "conversa-encerrada" }, ctx.agoraMs);
      return r;
    }
    if (desistencia.acao === "acolher-e-continuar" && !emAndamento) {
      const r = base(ctx);
      r.motivo = "desistencia-duvida";
      r.silencio = silencio;
      // Mensagem da dúvida já traz o link; anexa código irmão.
      const emitido = emitirCodigo(ctx.sessao, ctx.agoraMs);
      r.sessao = emitido.sessao;
      r.mensagens = desistencia.mensagem
        ? [desistencia.mensagem.replace(/chefedapizza\.com\.br\/cardapio(\?c=[a-z0-9]+)?/i, emitido.link)]
        : [];
      return r;
    }

    // Demora: só se perguntar. Sem pedido → segue fluxo normal.
    if (detectarPerguntaDemora(t)) {
      const decisao = decidirDemoraPedido({
        mensagem: t,
        telefoneCliente: ctx.telefone,
        // Checkout grava status "novo" + agendadoPara; a área 11 lê
        // status "agendado" — traduz aqui, sem mexer no pedido real.
        pedidos: ctx.pedidos.filter((p) => !ehApenasPedidoDeAtendimento(p)).map((p) =>
          p.status === "novo" && p.agendadoPara && Date.parse(p.agendadoPara) > ctx.agoraMs
            ? { ...p, status: "agendado" }
            : p,
        ),
        configTempos: ctx.configTempos,
        atendenteAssumiu: false,
        perguntasDemoraAnteriores: ctx.perguntasDemoraAnteriores ?? 0,
        agoraMs: ctx.agoraMs,
      });
      if (decisao.faixa !== "sem_pedido" && decisao.faixa !== "nao_e_pergunta") {
        const r = base(ctx);
        r.motivo = `demora-${decisao.faixa}`;
        r.silencio = silencio;
        r.contouPerguntaDemora = true;
        if (decisao.faixa === "agendado" && !TEXTO_DEMORA_AGENDADO_APROVADO) {
          // Texto proposto ainda sem OK do Lucas: não inventar envio.
          // Silêncio pro cliente + aviso pra atendente responder.
          r.avisos = [aviso(ctx, "pedir-atendente", "Cliente perguntou da demora de pedido agendado (texto aguardando aprovação)", decisao.pedidoId ?? undefined)];
          return r;
        }
        if (decisao.acao === "responder" && decisao.texto) r.mensagens = [decisao.texto];
        if (decisao.avisarAtendente) {
          r.avisos = [aviso(ctx, "pedir-atendente", `Demora do pedido: ${decisao.motivoAviso ?? decisao.faixa}`, decisao.pedidoId ?? undefined)];
        }
        return r;
      }
    }

    // Emprego: sem link de pedido, sem contar insistência.
    const vaga = detectarIntencaoVaga(t);
    if (vaga.ehVaga) {
      const r = base(ctx);
      r.motivo = "emprego";
      r.silencio = silencio;
      r.mensagens = [respostaWhatsappVaga({ vagasAbertas: ctx.vagasAbertas })];
      return r;
    }

    // Mapa: candidato pendente, pergunta de entrega/bairro/CEP/tempo.
    if (ctx.candidatoMapaPendente || RE_MAPA.test(t) || RE_CEP.test(t)) {
      const emitido = emitirCodigo(ctx.sessao, ctx.agoraMs);
      const entradaMapa: EntradaMapaEntrega = ctx.candidatoMapaPendente
        ? { tipo: "confirmacao_candidato", texto: t, candidato: ctx.candidatoMapaPendente }
        : RE_TEMPO_ENTREGA.test(t) && !/bairro|cep/i.test(t)
          ? { tipo: "pergunta_tempo", texto: t }
          : RE_CEP.test(t)
            ? { tipo: "endereco_ou_cep", texto: t }
            : { tipo: "bairro_texto", texto: t };
      const decisao = await portas.responderMapa(entradaMapa, {
        numeroBloqueado: false,
        atendenteAssumiu: false,
        pedidoEmCozinhaOuEntrega: emAndamento,
        lojaFechada: false,
        tempoEntregaGeral: ctx.configTempos?.tempoEntregaDelivery ?? null,
        linkCardapioComCodigo: emitido.link,
      });
      // Bairro não identificado sem pergunta clara de entrega: não
      // hijackar a conversa — segue pra sequência/legado.
      const naoIdentificado =
        decisao.resultadoBairro?.tipo === "nao_identificado" && !ctx.candidatoMapaPendente;
      if (!naoIdentificado && decisao.acao !== "silencio") {
        const r = base(ctx);
        r.motivo = `mapa-${decisao.acao}`;
        r.silencio = silencio;
        r.sessao = decisao.linkIncluido ? emitido.sessao : ctx.sessao;
        r.mensagens = decisao.mensagem ? [decisao.mensagem] : [];
        r.candidatoMapaPendente = decisao.candidatoPendente ?? null;
        if (decisao.avisarAtendente) {
          r.avisos = [aviso(ctx, "pedir-atendente", decisao.avisarAtendente, pedido?.id)];
        }
        return r;
      }
    }

    // Preços: função DESLIGADA. Chamada sem `habilitado` vale a flag
    // false do módulo e devolve null — nunca ativar na integração.
    const preco = responderPrecoWhatsApp(t, {});
    if (preco) {
      const r = base(ctx);
      r.motivo = "precos";
      r.silencio = silencio;
      r.mensagens = [preco.mensagem];
      return r;
    }

    // Sessão do bot legado no meio do pedido: não atropelar (urgente,
    // desistência, demora, emprego e mapa já passaram na frente).
    if (ctx.sessaoBotNoMeioDoPedido) {
      return { ...r0, tratado: false, motivo: "sessao-bot-legado", silencio };
    }

    // Nenhuma regra reconheceu. Se a loja já ensinou esta frase, responde
    // como se a pessoa tivesse feito a pergunta pronta do assunto (sem
    // ensinos na volta, para nunca girar em círculo).
    const fraseNova = entrada.tipo === "texto" ? limparFraseTreino(t) : null;
    const pergunta = fraseNova && ctx.ensinos && Object.hasOwn(ctx.ensinos, fraseNova)
      ? PERGUNTA_PRONTA[ctx.ensinos[fraseNova]]
      : null;
    if (fraseNova && pergunta) {
      const ensinado = await decidirPacote({ tipo: "texto", texto: pergunta }, { ...ctx, ensinos: undefined }, portas);
      return { ...ensinado, motivo: `ensinado:${ensinado.motivo}`, fraseNova };
    }

    // Sequência de 9 + loop 6–9 (picadas já juntadas pela rota).
    const r = viaSequenciaLink(
      ctx,
      {
        tipo: "texto",
        texto: t,
        ...(entrada.tipo === "texto" && entrada.encaminhada ? { encaminhada: true } : {}),
        ...(entrada.tipo === "texto" && entrada.textoProprio ? { textoProprio: entrada.textoProprio } : {}),
      },
      "sequencia-link",
    );
    r.silencio = silencio;
    r.chaveFechadoParaGuardar = r0.chaveFechadoParaGuardar;
    if (fraseNova) r.fraseNova = fraseNova;
    return r;
  }

  // 10) Mídia foto/PDF/arquivo/visualização única (área 4 + avisos 5).
  if (entrada.tipo === "midia") {
    const fluxo = await portas.processarMidia(entrada.midia);
    const r = base(ctx);
    r.motivo = `comprovante-${fluxo.decisao}`;
    r.silencio = silencio;
    r.mensagens = fluxo.mensagemCliente ? [fluxo.mensagemCliente] : [];
    if (fluxo.avisoAtendente) {
      r.avisos = [aviso(ctx, "comprovante-conferencia", fluxo.avisoAtendente, pedido?.id)];
    }
    return r;
  }

  // Áudio: transcreve ANTES de responder; texto transcrito volta pro
  // mesmo orquestrador (urgente/desistência/demora/link valem igual).
  if (entrada.tipo === "audio") {
    const estado = resolverEstadoAudio({
      bloqueado: false,
      atendenteAssumiu: false,
      botPausadoGlobal: false,
      pedidoNaCozinha: ctx.sessao.statusPedido === "cozinha",
      pedidoNaEntrega: ctx.sessao.statusPedido === "saiu",
      lojaFechada: false,
    });
    const decisao = decidirTranscricao(
      { messageId: entrada.messageId, duracaoSeg: entrada.duracaoSeg },
      {
        estado,
        transcricaoEmCache: ctx.audio?.transcricaoEmCache ?? null,
        reentregaMesmoId: ctx.audio?.reentregaMesmoId,
        agoraMs: ctx.agoraMs,
        ultimoStatusEmMs: ctx.audio?.ultimoStatusEmMs ?? null,
        ultimoAvisoPainelEmMs: ctx.audio?.ultimoAvisoPainelEmMs ?? null,
      },
    );
    const r = base(ctx);
    r.silencio = silencio;
    r.motivo = `audio-${decisao.acao}`;
    if (decisao.avisarPainel) {
      r.avisos = [aviso(ctx, "audio", `Áudio do cliente: ${decisao.motivo}`, pedido?.id)];
      r.audioUltimoAvisoPainelEmMs = ctx.agoraMs;
    }
    if (decisao.acao === "ignorar_silencioso" || decisao.acao === "registrar_para_atendente") {
      return r;
    }
    if (decisao.acao === "responder_status" || decisao.acao === "quieto_status") {
      r.audioUltimoStatusEmMs = ctx.agoraMs;
      if (decisao.acao === "responder_status") {
        // Mesma resposta de quem escreve "cadê meu pedido?". Quando não há
        // tempo a informar (já saiu, agendado), só confirma que chegou.
        const status = await decidirPacote({ tipo: "texto", texto: "cadê meu pedido?" }, ctx, portas);
        const daDemora = status.motivo.startsWith("demora-");
        r.mensagens = daDemora && status.mensagens.length ? status.mensagens : [MENSAGEM_AUDIO_COM_PEDIDO];
        if (daDemora) r.avisos = [...r.avisos, ...status.avisos];
      }
      return r;
    }
    if (decisao.acao === "avisar_fechado" || decisao.acao === "quieto_fechado") {
      // Fechado já foi tratado no passo 4; aqui é só segurança.
      return r;
    }
    if (decisao.acao === "pedir_texto" || decisao.acao === "curto_demais") {
      const emitido = emitirCodigo(ctx.sessao, ctx.agoraMs);
      r.sessao = emitido.sessao;
      r.mensagens = [mensagemPedirTexto(emitido.link)];
      r.contouInsistencia = decisao.contaInsistencia;
      return r;
    }
    // transcrever ou reusar_cache
    let transcricao: TranscricaoBruta | null =
      decisao.acao === "reusar_cache" && decisao.textoCache
        ? { texto: decisao.textoCache, confianca: 1, modelo: "base" }
        : await portas.transcrever(decisao.modelo ?? "base");
    let tentativas = 1;
    let resultado = interpretarResultado(transcricao, {
      tentativasFeitas: tentativas,
      naoEntendeuSeguidos: ctx.audio?.naoEntendeuSeguidos ?? 0,
      link: undefined,
    });
    if (resultado.acao === "tentar_modelo_maior" && resultado.proximoModelo) {
      transcricao = await portas.transcrever(resultado.proximoModelo);
      tentativas = 2;
      resultado = interpretarResultado(transcricao, {
        tentativasFeitas: tentativas,
        naoEntendeuSeguidos: ctx.audio?.naoEntendeuSeguidos ?? 0,
      });
    }
    if (resultado.acao === "tratar_como_texto" && resultado.texto) {
      const interno = await decidirPacote(
        { tipo: "texto", texto: resultado.texto },
        { ...ctx, audio: { ...ctx.audio, naoEntendeuSeguidos: 0 } },
        portas,
      );
      interno.audioNaoEntendeuSeguidos = 0;
      interno.motivo = `audio-transcrito:${interno.motivo}`;
      return interno;
    }
    const emitido = emitirCodigo(ctx.sessao, ctx.agoraMs);
    r.sessao = emitido.sessao;
    r.audioNaoEntendeuSeguidos = (ctx.audio?.naoEntendeuSeguidos ?? 0) + 1;
    r.mensagens = [
      (resultado.mensagemCliente ?? mensagemPedirTexto(emitido.link)).replace(
        /chefedapizza\.com\.br\/cardapio(\?c=[a-z0-9]+)?/i,
        emitido.link,
      ),
    ];
    if (resultado.acao === "chamar_atendente_com_link") {
      r.avisos = [...r.avisos, aviso(ctx, "audio", "Áudio não entendido após insistência", pedido?.id)];
      r.assumirManual = true;
    }
    r.contouInsistencia = resultado.contaInsistencia;
    return r;
  }

  // Localização: mapa (taxa) + aviso agrupado com botão de mapa.
  if (entrada.tipo === "localizacao") {
    const emitido = emitirCodigo(ctx.sessao, ctx.agoraMs);
    const decisao = await portas.responderMapa(
      {
        tipo: "localizacao",
        ponto: {
          lat: entrada.latitude,
          lon: entrada.longitude,
          ...(entrada.precisaoMetros != null ? { precisao: entrada.precisaoMetros } : {}),
          origem: entrada.aoVivo ? "gps" : "mapa",
        },
      },
      {
        pedidoEmCozinhaOuEntrega: emAndamento,
        tempoEntregaGeral: ctx.configTempos?.tempoEntregaDelivery ?? null,
        linkCardapioComCodigo: emitido.link,
      },
    );
    const entradaAviso = classificarEntrada(
      { kind: "localizacao", latitude: entrada.latitude, longitude: entrada.longitude, paraEntrega: true },
      { telefone: ctx.telefone, nome: ctx.nomeCliente, pedidoId: pedido?.id, agora: ctx.agoraMs, id: ctx.mensagemId },
    );
    const r = base(ctx);
    r.motivo = `localizacao-${decisao.acao}`;
    r.silencio = silencio;
    r.sessao = decisao.linkIncluido ? emitido.sessao : ctx.sessao;
    r.mensagens = decisao.mensagem ? [decisao.mensagem] : entradaAviso.responder ? [entradaAviso.responder] : [];
    r.avisos = entradaAviso.avisos;
    if (decisao.avisarAtendente) {
      r.avisos = [...r.avisos, aviso(ctx, "localizacao-entrega", decisao.avisarAtendente, pedido?.id)];
    }
    return r;
  }

  // Entradas especiais com aviso (vídeo/contato/reação/enquete/link…).
  const entradaCliente: EntradaCliente | null =
    entrada.tipo === "video"
      ? { kind: "video", legenda: entrada.legenda }
      : entrada.tipo === "contato"
        ? { kind: "contato", nomeContato: entrada.nomeContato, telefoneContato: entrada.telefoneContato }
        : entrada.tipo === "reacao"
          ? { kind: "reacao", emoji: entrada.emoji }
          : entrada.tipo === "enquete"
            ? { kind: "enquete" }
            : null;
  if (entradaCliente) {
    const resultado = classificarEntrada(entradaCliente, {
      telefone: ctx.telefone,
      nome: ctx.nomeCliente,
      pedidoId: pedido?.id,
      agora: ctx.agoraMs,
      id: ctx.mensagemId,
    });
    const r = base(ctx);
    r.motivo = `entrada-${entrada.tipo}`;
    r.silencio = silencio;
    r.avisos = resultado.avisos;
    r.mensagens = resultado.responder ? [resultado.responder] : [];
    return r;
  }

  if (entrada.tipo === "apagada") {
    const decisao = avaliarMensagemApagada();
    return { ...r0, motivo: "apagada", mensagens: decisao.mensagem ? [decisao.mensagem] : [], silencio };
  }

  // Figurinha/GIF/emoji/chamada/catálogo/grupo/link: área 1 decide
  // (sequência, reação 1x, chamada agrupa, link classifica sem abrir).
  const entradaLink: EntradaLink | null =
    entrada.tipo === "figurinha"
      ? { tipo: "figurinha" }
      : entrada.tipo === "gif"
        ? { tipo: "gif" }
        : entrada.tipo === "emoji"
          ? { tipo: "emoji", emoji: entrada.emoji }
          : entrada.tipo === "chamada_nao_atendida"
            ? { tipo: "chamada_nao_atendida" }
            : entrada.tipo === "produto_catalogo"
              ? { tipo: "produto_catalogo", produtoId: entrada.produtoId }
              : entrada.tipo === "grupo"
                ? { tipo: "grupo" }
                : entrada.tipo === "link"
                  ? { tipo: "link", url: entrada.url, textoJunto: entrada.textoJunto }
                  : entrada.tipo === "resposta_status"
                    ? { tipo: "resposta_status", intencao: entrada.intencao }
                    : null;
  if (entradaLink) {
    const r = viaSequenciaLink(ctx, entradaLink, `sequencia-${entrada.tipo}`);
    r.silencio = silencio;
    r.chaveFechadoParaGuardar = r0.chaveFechadoParaGuardar;
    return r;
  }

  // Tipo desconhecido: não inventar resposta; legado decide.
  return { ...r0, tratado: false, motivo: "tipo-desconhecido-legado", silencio };
}
