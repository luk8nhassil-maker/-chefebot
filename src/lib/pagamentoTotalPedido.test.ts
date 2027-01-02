import { describe, expect, test } from "vitest";

import { avaliarPagamentoTotalPedido } from "./pagamentoTotalPedido";

// Trava da regra do Lucas (2027-01-01): Ver pedido = entregue, ou
// dinheiro/cartão recebidos, ou misto com o total pago. Pix pago sozinho
// não muda o título; entregue sem marca não inventa recebimento.
describe("pagamento total real do pedido", () => {
  test("Pix puro pago: pago_total sim, Ver pedido ainda não (acompanha)", () => {
    const r = avaliarPagamentoTotalPedido({
      status: "em_preparo", pagamento: "Pix", pixConfirmado: true,
    });
    expect(r).toMatchObject({ pix_pago: true, pago_total: true, ver_pedido: false, misto: false });
  });

  test("Pix puro pendente ou em revisão: nada pago, nada confirmado", () => {
    for (const pix of [{ status: "pendente" }, { status: "em_revisao" }, { status: "suspeito" }]) {
      const r = avaliarPagamentoTotalPedido({ status: "novo", pagamento: "Pix", pix });
      expect(r).toMatchObject({ pix_pago: false, pago_total: false, ver_pedido: false });
    }
  });

  test("dinheiro ao receber: sem marca não é recebido; com marca vira Ver pedido", () => {
    const antes = avaliarPagamentoTotalPedido({ status: "saiu_entrega", pagamento: "Dinheiro" });
    expect(antes).toMatchObject({ dinheiro_recebido: false, pago_total: false, ver_pedido: false });
    const depois = avaliarPagamentoTotalPedido({
      status: "saiu_entrega", pagamento: "Dinheiro",
      dinheiroRecebidoEm: "2027-01-01T22:00:00.000Z",
    });
    expect(depois).toMatchObject({ dinheiro_recebido: true, pago_total: true, ver_pedido: true });
  });

  test("cartão ao receber: idem, com acento e crédito/débito", () => {
    for (const pagamento of ["Cartão", "Cartão de crédito na entrega", "Débito"]) {
      const r = avaliarPagamentoTotalPedido({
        status: "em_preparo", pagamento,
        cartaoRecebidoEm: "2027-01-01T22:00:00.000Z",
      });
      expect(r).toMatchObject({ cartao_recebido: true, pago_total: true, ver_pedido: true });
    }
  });

  test("misto faltando Pix: dinheiro recebido não confirma o total", () => {
    const r = avaliarPagamentoTotalPedido({
      status: "em_preparo", pagamento: "Pix (R$ 30,00) + Dinheiro (R$ 20,00)",
      pix: { status: "pendente" }, dinheiroRecebidoEm: "2027-01-01T22:00:00.000Z",
    });
    expect(r).toMatchObject({ misto: true, pix_pago: false, dinheiro_recebido: true, pago_total: false });
  });

  test("misto com Pix pago e dinheiro recebido: total pago e Ver pedido", () => {
    const r = avaliarPagamentoTotalPedido({
      status: "em_preparo", pagamento: "Pix (R$ 30,00) + Dinheiro (R$ 20,00)",
      pix: { status: "confirmado" }, dinheiroRecebidoEm: "2027-01-01T22:00:00.000Z",
    });
    expect(r).toMatchObject({ misto: true, pix_pago: true, pago_total: true, ver_pedido: true });
  });

  test("misto com Pix pago mas dinheiro ao receber: ainda não é total", () => {
    const r = avaliarPagamentoTotalPedido({
      status: "saiu_entrega", pagamento: "Pix (R$ 30,00) + Dinheiro (R$ 20,00)",
      pixConfirmado: true,
    });
    expect(r).toMatchObject({ pago_total: false, ver_pedido: false });
  });

  test("entregue vira Ver pedido, mas sem marca o dinheiro continua ao receber", () => {
    const r = avaliarPagamentoTotalPedido({ status: "entregue", pagamento: "Dinheiro" });
    expect(r).toMatchObject({ ver_pedido: true, dinheiro_recebido: false, pago_total: false });
  });

  test("cancelado nunca confirma, mesmo com Pix pago e dinheiro marcado", () => {
    const r = avaliarPagamentoTotalPedido({
      status: "cancelado", pagamento: "Pix (R$ 30,00) + Dinheiro (R$ 20,00)",
      pixConfirmado: true, dinheiroRecebidoEm: "2027-01-01T22:00:00.000Z",
    });
    expect(r).toMatchObject({ pago_total: false, ver_pedido: false });
  });

  test("método desconhecido ou ausente nunca vira pago por chute", () => {
    for (const pagamento of [undefined, "", "A combinar"]) {
      const r = avaliarPagamentoTotalPedido({ status: "em_preparo", pagamento });
      expect(r).toMatchObject({ pago_total: false, ver_pedido: false });
    }
  });

  test("recebido de método que saiu do pagamento é ignorado", () => {
    const r = avaliarPagamentoTotalPedido({
      status: "em_preparo", pagamento: "Cartão",
      dinheiroRecebidoEm: "2027-01-01T22:00:00.000Z",
    });
    expect(r).toMatchObject({ dinheiro_recebido: false, cartao_recebido: false, pago_total: false, ver_pedido: false });
  });

  test("salão pago na mesa conta como total recebido", () => {
    const r = avaliarPagamentoTotalPedido({
      status: "em_preparo", tipoEntrega: "dine_in", pagamento: "Comanda",
      salaoPagamentoConfirmadoEm: "2027-01-01T22:00:00.000Z",
    });
    expect(r).toMatchObject({ pago_total: true, ver_pedido: true });
  });
});
