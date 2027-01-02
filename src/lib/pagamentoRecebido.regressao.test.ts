import { describe, expect, it } from "vitest";
import { pagamentoJaConfirmado } from "./pedidoEdicao";
import { montarStatusPublicoPedido } from "./pedidoStatusPublico";

const em = "2027-01-02T12:00:00Z";
const misto = "Pix (R$ 30,00) + Dinheiro (R$ 20,00)";
const p = (x: object) => ({ id: "1", status: "em_preparo" as const, total: 50, ...x });

describe("dinheiro e cartão recebidos contam como pagamento", () => {
  it("trava a troca de forma depois de recebido, e só depois", () => {
    expect(pagamentoJaConfirmado(p({ pagamento: "Dinheiro" }))).toBe(false);
    expect(pagamentoJaConfirmado(p({ pagamento: "Dinheiro", dinheiroRecebidoEm: em }))).toBe(true);
    expect(pagamentoJaConfirmado(p({ pagamento: "Cartao", cartaoRecebidoEm: em }))).toBe(true);
    expect(pagamentoJaConfirmado(p({ pagamento: misto, dinheiroRecebidoEm: em }))).toBe(true);
    // Carimbo de uma forma que o pedido não usa mais não vale.
    expect(pagamentoJaConfirmado(p({ pagamento: "Pix", dinheiroRecebidoEm: em }))).toBe(false);
  });
  it("a tela final recebe pago_total só com tudo pago", () => {
    const st = (x: object) => montarStatusPublicoPedido(p(x)).pagamentoStatus;
    expect(st({ pagamento: misto, pixConfirmado: true })).toBe("pago");
    expect(st({ pagamento: misto, dinheiroRecebidoEm: em })).toBe("aguardando_pix");
    expect(st({ pagamento: misto, pixConfirmado: true, dinheiroRecebidoEm: em })).toBe("pago_total");
    expect(st({ pagamento: "Cartao", cartaoRecebidoEm: em })).toBe("pago_total");
    expect(st({ pagamento: "Dinheiro" })).toBe("nao_pix");
    expect(st({ pagamento: "Pix", pixConfirmado: true })).toBe("pago");
  });
});
