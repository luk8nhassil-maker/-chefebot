// Verdade do pagamento total do pedido (Lucas, 2027-01-01) — módulo puro,
// sem I/O. Uma regra só, usada pelo status do cliente e pelo painel:
//
// - Pix pago: pixConfirmado ou pix.status "confirmado" (webhook, conciliador
//   ou confirmação manual — quem gravou não importa aqui).
// - Dinheiro/cartão recebidos: só quando a atendente marca no painel
//   (dinheiroRecebidoEm/cartaoRecebidoEm, via /api/orders/receber-pagamento).
//   Entregue sozinho NÃO inventa recebimento: sem marca, continua
//   "ao receber" e pago_total fica falso.
// - pago_total: todo método do pedido pago/recebido. Método desconhecido
//   ("a combinar", comanda em aberto) nunca vira pago por chute.
// - ver_pedido (título "Ver pedido" no lugar de acompanhar): entregue, ou
//   dinheiro/cartão já recebidos, ou misto com o total pago. Pix puro pago
//   sozinho não muda o título — o acompanhamento ainda faz sentido.
// - Cancelado nunca confirma: pago_total e ver_pedido falsos.
//
// Recebido de método que não está mais no pagamento (forma editada depois)
// é ignorado: a verdade segue a forma atual do pedido.

export type PedidoPagamentoTotalFonte = {
  status?: string;
  pagamento?: string;
  tipoEntrega?: string;
  pixConfirmado?: boolean;
  pix?: { status?: string };
  dinheiroRecebidoEm?: string;
  cartaoRecebidoEm?: string;
  salaoPagamentoConfirmadoEm?: string;
};

export type ResumoPagamentoTotal = {
  metodos: { pix: boolean; dinheiro: boolean; cartao: boolean };
  misto: boolean;
  pix_pago: boolean;
  dinheiro_recebido: boolean;
  cartao_recebido: boolean;
  pago_total: boolean;
  ver_pedido: boolean;
};

function normalizar(texto: string | undefined): string {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function carimboValido(valor: string | undefined): boolean {
  return typeof valor === "string" && valor.trim().length > 0;
}

export function avaliarPagamentoTotalPedido(
  pedido: PedidoPagamentoTotalFonte,
): ResumoPagamentoTotal {
  const pagamento = normalizar(pedido.pagamento);
  const pix = pagamento.includes("pix") || (!pagamento && !!pedido.pix);
  const dinheiro = pagamento.includes("dinheiro");
  const cartao =
    pagamento.includes("cartao") ||
    pagamento.includes("credito") ||
    pagamento.includes("debito");
  const metodos = { pix, dinheiro, cartao };
  const misto = [pix, dinheiro, cartao].filter(Boolean).length > 1;

  const pix_pago =
    pix && (pedido.pixConfirmado === true || pedido.pix?.status === "confirmado");
  const dinheiro_recebido = dinheiro && carimboValido(pedido.dinheiroRecebidoEm);
  const cartao_recebido = cartao && carimboValido(pedido.cartaoRecebidoEm);

  const cancelado = pedido.status === "cancelado";
  const salaoPago =
    pedido.tipoEntrega === "dine_in" && carimboValido(pedido.salaoPagamentoConfirmadoEm);
  const temMetodo = pix || dinheiro || cartao;
  const pago_total =
    !cancelado &&
    (salaoPago ||
      (temMetodo &&
        (!pix || pix_pago) &&
        (!dinheiro || dinheiro_recebido) &&
        (!cartao || cartao_recebido)));

  const ver_pedido =
    !cancelado &&
    (pedido.status === "entregue" ||
      dinheiro_recebido ||
      cartao_recebido ||
      (misto && pago_total) ||
      salaoPago);

  return {
    metodos,
    misto,
    pix_pago,
    dinheiro_recebido,
    cartao_recebido,
    pago_total,
    ver_pedido,
  };
}
