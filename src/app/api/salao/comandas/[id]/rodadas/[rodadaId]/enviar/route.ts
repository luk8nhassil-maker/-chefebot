import { NextRequest, NextResponse } from "next/server";
import { lerSessaoSalao } from "@/lib/salaoAuth";
import {
  buscarComanda,
  confirmarEnvioRodada,
  falharEnvioRodada,
  identificacaoClienteComanda,
  PAGAMENTO_COMANDA_EM_ABERTO,
  reivindicarEnvioRodada,
  totalParcialComanda,
  validarItensComanda,
} from "@/lib/comandas";
import { sanitizeClientRequestId } from "@/survival/clientRequestId";
import { processarPedidoApp } from "@/app/api/pedido-app/route";
import { chaveEnvioPedidoSalao } from "@/lib/salaoEnvioPedidoId";
import { executarMutacaoComEdicaoSalao, lerTokenEdicaoSalao } from "@/lib/salaoEdicao.server";
import { ERRO_ESCRITA_SALAO_PREVIEW, escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";

export const dynamic = "force-dynamic";

// Envia uma rodada (Rodada 2+) da comanda para a cozinha: cada rodada
// enviada vira um pedido oficial independente, contendo somente os itens
// daquela rodada — nunca os itens acumulados da comanda inteira. O direito
// de iniciar o envio é serializado com "Pedir conta" e, dentro dele, a
// própria rodada passa atomicamente para "enviando" antes da chamada ao
// motor oficial. O lock da conta não fica preso durante I/O externo.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; rodadaId: string }> }
) {
  const sessaoSalao = await lerSessaoSalao(req);
  if (!sessaoSalao) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }
  if (escritaSalaoBloqueadaNoPreview()) {
    return NextResponse.json({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, { status: 403 });
  }

  const { id, rodadaId } = await params;
  let body: { tokenEdicao?: unknown; clientRequestId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  }

  const clientRequestId = sanitizeClientRequestId(body.clientRequestId);
  if (!clientRequestId) {
    return NextResponse.json({ ok: false, error: "Identificador de tentativa (clientRequestId) é obrigatório." }, { status: 400 });
  }

  let mutacao;
  try {
    mutacao = await executarMutacaoComEdicaoSalao(id, { token: lerTokenEdicaoSalao(body.tokenEdicao), rodadaId, envio: true }, () =>
      reivindicarEnvioRodada(id, rodadaId, clientRequestId)
    );
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível enviar agora. Tente de novo." }, { status: 503 });
  }
  if (!mutacao.ok) {
    return NextResponse.json({ ok: false, error: mutacao.error }, { status: mutacao.status });
  }
  const reivindicacao = mutacao.valor;

  if (!reivindicacao.ok) {
    if (reivindicacao.motivo === "nao_encontrada") {
      return NextResponse.json({ ok: false, error: "Comanda não encontrada" }, { status: 404 });
    }
    if (reivindicacao.motivo === "comanda_fechada") {
      return NextResponse.json({ ok: false, error: "Esta comanda já está fechada" }, { status: 409 });
    }
    if (reivindicacao.motivo === "rodada_nao_encontrada") {
      return NextResponse.json({ ok: false, error: "Rodada não encontrada" }, { status: 404 });
    }
    if (reivindicacao.motivo === "rodada_vazia") {
      return NextResponse.json({ ok: false, error: "Adicione pelo menos um item antes de enviar" }, { status: 422 });
    }
    const erroConflito = reivindicacao.statusAtual === "enviando"
      ? "Esta rodada já está sendo enviada agora"
      : "Esta rodada já foi enviada por outra tentativa";
    return NextResponse.json({ ok: false, error: erroConflito }, { status: 409 });
  }

  // Retry com o mesmo clientRequestId de uma tentativa já concluída — devolve
  // o pedido já criado, sem criar (nem reivindicar) de novo.
  if (reivindicacao.retomada) {
    const comanda = await buscarComanda(id);
    return NextResponse.json({
      ok: true,
      rodada: reivindicacao.rodada,
      pedidoId: reivindicacao.rodada.pedidoId,
      pedidoNumero: reivindicacao.rodada.pedidoNumero,
      comanda: comanda ?? reivindicacao.comanda,
      totalParcial: totalParcialComanda(comanda ?? reivindicacao.comanda),
    });
  }

  const rodada = reivindicacao.rodada;
  const comandaBase = reivindicacao.comanda;

  // Reprecificação no servidor, em profundidade: os itens já foram validados
  // ao serem salvos na rodada (PATCH), mas o preço/disponibilidade oficial
  // é sempre recalculado de novo aqui, nunca confiado do que está salvo.
  const validacao = await validarItensComanda(rodada.itens);
  if (!validacao.ok) {
    await falharEnvioRodada(id, rodadaId, clientRequestId, validacao.error);
    return NextResponse.json({ ok: false, error: validacao.error }, { status: 422 });
  }

  const identificacaoCliente = identificacaoClienteComanda(comandaBase);
  const observacaoRodada = [
    `Comanda #${comandaBase.numero}`,
    comandaBase.mesa ? `Mesa ${comandaBase.mesa}${comandaBase.complemento ? ` (${comandaBase.complemento})` : ""}` : "Sem mesa",
    `Rodada ${rodada.numero}`,
    rodada.observacao?.trim() || null,
  ]
    .filter(Boolean)
    .join(" — ");

  const payloadPedidoApp = {
    cliente: identificacaoCliente,
    usarOutroWhatsapp: true,
    itens: validacao.itens.map((i) => ({
      kind: i.kind,
      name: i.name,
      detail: i.detail,
      price: i.price,
      qty: i.qty,
      ...(i.pizzaSelection ? { pizzaSelection: i.pizzaSelection } : {}),
      ...(i.simpleSelection ? { simpleSelection: i.simpleSelection } : {}),
    })),
    tipoEntrega: "dine_in" as const,
    pagamento: PAGAMENTO_COMANDA_EM_ABERTO,
    observacao: observacaoRodada,
    clientRequestId: chaveEnvioPedidoSalao(id, rodadaId),
  };

  const requisicaoInterna = {
    json: async () => payloadPedidoApp,
    cookies: req.cookies,
  } as unknown as NextRequest;

  let respostaPedido;
  let dadosPedido;
  try {
    respostaPedido = await processarPedidoApp(requisicaoInterna, { sessaoAdministrativaPermitida: false, envioInternoSalao: true });
    dadosPedido = await respostaPedido.json().catch(() => null);
  } catch {
    await falharEnvioRodada(id, rodadaId, clientRequestId, "Falha ao criar o pedido");
    return NextResponse.json({ ok: false, error: "Não foi possível criar o pedido agora. Tente de novo." }, { status: 503 });
  }

  if (!respostaPedido.ok || !dadosPedido?.ok) {
    const erro = dadosPedido?.error || "Não foi possível criar o pedido agora.";
    await falharEnvioRodada(id, rodadaId, clientRequestId, erro);
    return NextResponse.json({ ok: false, error: erro }, { status: respostaPedido.status || 500 });
  }

  const pedidoId = String(dadosPedido.pedidoId ?? "");
  const pedidoNumero = typeof dadosPedido.numero === "number" ? dadosPedido.numero : undefined;
  const resultado = await confirmarEnvioRodada(id, rodadaId, pedidoId, pedidoNumero);
  const comandaFinal = resultado === "nao_encontrada" || resultado === "rodada_nao_encontrada" ? null : resultado;

  return NextResponse.json({
    ok: true,
    rodada: { ...rodada, status: "enviada", pedidoId, pedidoNumero, enviadaEm: new Date().toISOString() },
    pedidoId,
    pedidoNumero,
    ...(comandaFinal ? { comanda: comandaFinal, totalParcial: totalParcialComanda(comandaFinal) } : {}),
  });
}
