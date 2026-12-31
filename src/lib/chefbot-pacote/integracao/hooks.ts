// Ganchos da integração do pacote ChefBot (área 12) nos pontos reais:
// atendente respondeu, pedido nasceu/mudou de status, abertura do
// cardápio com ?c=, pedido com código e varredura de silêncio 10/30.
//
// Todos best-effort: falha aqui nunca derruba pedido/webhook (quem
// chama usa .catch). Nada envia mensagem sozinho, exceto a varredura
// quando um `enviar` é injetado E o texto estiver aprovado — o resgate
// de 10 min ainda NÃO está aprovado pelo Lucas, então ele não sai.

import {
  atendenteRespondeu as sessaoAtendenteRespondeu,
  cancelarRajadaPorAtendente,
  pedidoEntregue as sessaoPedidoEntregue,
  registrarPedidoComCodigo,
  resolverAberturaLink,
  verificarSilencio30min,
  type EstadoRajada,
} from "../mensagens-link";
import {
  aplicarAtendenteRespondeu,
  pedidoNasceu as avisosPedidoNasceu,
  type FormatoRespostaAtendente,
} from "../avisos-atendente";
import {
  detectarTipoMensagemAtendente,
  efeitosAtendenteRespondeu,
} from "../audio";
import {
  avaliarSilencio,
  registrarEventoSilencio,
} from "../desistencia-silencio";
import { RESGATE_10MIN_APROVADO } from "./orquestrador";
import {
  CHAVES,
  donoDoCodigo,
  gravarSessao,
  gravarSilencio,
  lerSessao,
  lerSilencio,
  mutarAvisos,
  telefonesComSilencio,
  zerarContadorDemora,
  type RedisPacote,
} from "./persistencia";

const FORMATO_POR_TIPO: Record<string, FormatoRespostaAtendente> = {
  texto: "texto",
  audio: "audio",
  foto: "foto",
  video: "video",
  figurinha: "figurinha",
  documento: "documento",
  localizacao: "localizacao",
  contato: "texto",
  outro: "texto",
};

/**
 * Atendente respondeu pelo celular (fromMe humano, qualquer formato —
 * inclusive áudio, que era o furo) ou pelo painel: pausa o robô
 * (manual:), zera sequência/códigos, cancela rajada e resgate, limpa
 * avisos do cliente (protegidos ficam) e zera contador de demora.
 * Eco do robô/painel e reação sozinha NÃO chamam isto (rota filtra).
 */
export async function aplicarAtendenteRespondeuPacote(
  redis: RedisPacote,
  phone: string,
  message: unknown,
  remoteJid?: string | null,
  canal: "celular" | "painel" = "celular",
): Promise<void> {
  const tipo = detectarTipoMensagemAtendente(
    message && typeof message === "object" ? (message as Record<string, unknown>) : null,
  );
  const efeitos = efeitosAtendenteRespondeu(tipo, { remoteJid });
  if (!efeitos.pausarRobo) return;

  const sessao = await lerSessao(redis, phone);
  await gravarSessao(redis, sessaoAtendenteRespondeu(sessao));
  await redis.set(`manual:${phone}`, true, { ex: 7200 });
  await redis.set(`manual_origem:${phone}`, "atendente", { ex: 7200 }).catch(() => null);
  await mutarAvisos(redis, (estado) =>
    aplicarAtendenteRespondeu(estado, {
      tipo: "atendente-respondeu",
      telefone: phone,
      canal,
      formato: FORMATO_POR_TIPO[tipo] ?? "texto",
      em: Date.now(),
    }).estado,
  );
  // Cancela rajada pendente (picadas não respondem por cima dela).
  const rajadaBruta = await redis.get<string>(CHAVES.rajada(phone)).catch(() => null);
  void rajadaBruta;
  await redis.del(CHAVES.rajada(phone)).catch(() => {});
  const silencio = await lerSilencio(redis, phone);
  await gravarSilencio(
    redis,
    phone,
    registrarEventoSilencio(silencio, { tipo: "conversa-encerrada" }, Date.now()),
  );
  await zerarContadorDemora(redis, phone);
}

/** Pedido nasceu: avisos do cliente migram pro card; sessão vira cozinha. */
export async function pedidoNasceuPacote(
  redis: RedisPacote,
  phone: string,
  pedidoId: string,
  codigo?: string | null,
): Promise<void> {
  if (!phone) return;
  await mutarAvisos(redis, (estado) => avisosPedidoNasceu(estado, phone, pedidoId));
  const sessao = await lerSessao(redis, phone);
  if (codigo) {
    const resultado = registrarPedidoComCodigo(sessao, codigo, phone, Date.now());
    await gravarSessao(redis, resultado.sessao);
  } else {
    await gravarSessao(redis, { ...sessao, statusPedido: "cozinha", etapaEnviada: 0 });
  }
  const silencio = await lerSilencio(redis, phone);
  await gravarSilencio(
    redis,
    phone,
    registrarEventoSilencio(silencio, { tipo: "pedido-na-cozinha" }, Date.now()),
  );
}

/** Status do pedido mudou no painel/cozinha/entrega. */
export async function statusPedidoPacote(
  redis: RedisPacote,
  phone: string,
  status: string,
): Promise<void> {
  if (!phone) return;
  const sessao = await lerSessao(redis, phone);
  const silencio = await lerSilencio(redis, phone);
  if (status === "saiu_entrega") {
    await gravarSessao(redis, { ...sessao, statusPedido: "saiu" });
    await gravarSilencio(
      redis, phone,
      registrarEventoSilencio(silencio, { tipo: "pedido-saiu-entrega" }, Date.now()),
    );
    await zerarContadorDemora(redis, phone);
  } else if (status === "entregue") {
    await gravarSessao(redis, sessaoPedidoEntregue(sessao));
    await gravarSilencio(
      redis, phone,
      registrarEventoSilencio(silencio, { tipo: "pedido-entregue" }, Date.now()),
    );
    await zerarContadorDemora(redis, phone);
    // Entregue volta ao automático (regra da área 1).
    await redis.del(`manual:${phone}`).catch(() => {});
  } else if (status === "em_preparo" || status === "novo") {
    await gravarSessao(redis, { ...sessao, statusPedido: "cozinha" });
    await gravarSilencio(
      redis, phone,
      registrarEventoSilencio(silencio, { tipo: "pedido-na-cozinha" }, Date.now()),
    );
  } else if (status === "cancelado") {
    await gravarSessao(redis, { ...sessao, statusPedido: "sem_pedido" });
    await zerarContadorDemora(redis, phone);
  }
}

/**
 * Abertura do cardápio com ?c=codigo: NÃO prova clique do dono e NÃO
 * zera relógio de silêncio/30min. Código morto = cardápio normal.
 */
export async function aberturaLinkPacote(
  redis: RedisPacote,
  codigo: string | null,
): Promise<{ valido: boolean; destino: string }> {
  if (!codigo) return { valido: false, destino: "cardapio_normal" };
  const dono = await donoDoCodigo(redis, codigo);
  if (!dono) return { valido: false, destino: "cardapio_normal" };
  const sessao = await lerSessao(redis, dono);
  const resultado = resolverAberturaLink(sessao, codigo);
  return { valido: resultado.valido, destino: resultado.destino };
}

/**
 * Varredura de silêncio (cron): resgate de 10 min só sai com texto
 * aprovado pelo Lucas (hoje NÃO aprovado → não envia); aos 30 min
 * zera sequência/códigos em silêncio, sem mandar nada.
 */
export async function varreduraSilencioPacote(
  redis: RedisPacote,
  enviar?: (phone: string, texto: string) => Promise<boolean>,
  agoraMs: number = Date.now(),
): Promise<{ avaliados: number; resgates: number; desistencias: number }> {
  const telefones = await telefonesComSilencio(redis);
  let resgates = 0;
  let desistencias = 0;
  for (const phone of telefones) {
    const silencio = await lerSilencio(redis, phone);
    const decisao = avaliarSilencio(silencio, agoraMs);
    if (decisao.acao === "resgate" && RESGATE_10MIN_APROVADO && enviar && decisao.mensagem) {
      const sessao = await lerSessao(redis, phone);
      const codigoVivo = sessao.codigos.find((c) => c.vivo)?.codigo;
      const mensagem = codigoVivo
        ? decisao.mensagem.replace(
            /chefedapizza\.com\.br\/cardapio(\?c=[a-z0-9]+)?/i,
            `chefedapizza.com.br/cardapio?c=${codigoVivo}`,
          )
        : decisao.mensagem;
      if (await enviar(phone, mensagem).catch(() => false)) {
        resgates++;
        await gravarSilencio(
          redis, phone,
          registrarEventoSilencio(silencio, { tipo: "resgate-enviado" }, agoraMs),
        );
      }
    } else if (decisao.acao === "desistencia-silencio") {
      desistencias++;
      const sessao = await lerSessao(redis, phone);
      const verificacao = verificarSilencio30min(sessao, agoraMs);
      await gravarSessao(redis, verificacao.sessao);
      await gravarSilencio(
        redis, phone,
        registrarEventoSilencio(silencio, { tipo: "conversa-encerrada" }, agoraMs),
      );
    }
  }
  return { avaliados: telefones.length, resgates, desistencias };
}

export type { EstadoRajada };
export { cancelarRajadaPorAtendente };
