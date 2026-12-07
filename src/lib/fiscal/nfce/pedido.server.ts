import "server-only";
import { createHash } from "node:crypto";
import type { PedidoSnapshotOficial, PedidoSnapshotItem } from "@/lib/pedidoSnapshot";
import { extrairPagamentoComposto } from "@/lib/pagamentoComposto";
import { ErroNfce, enderecoCompleto, regraCompleta } from "./config.server";
import type { ConfiguracaoNfce, EnderecoNfce, PedidoNfceResumo, RegraNfce } from "./modelo";

export type PedidoFiscalFonte = {
  id: string; numero?: number; total: number; status: string; endereco?: string; pagamento?: string;
  pixConfirmado?: boolean; snapshotOficial?: PedidoSnapshotOficial;
};

export function codigoFiscal(item: PedidoSnapshotItem): string {
  // O nome diferencia mercadorias dos registros anteriores à estrutura por IDs.
  const identidade = item.selecao && "productId" in item.selecao
    ? [item.kind, item.selecao.productId, item.selecao.sizeId, item.selecao.flavorId, item.selecao.milk, item.selecao.addOnId]
    : item.selecao
      ? [item.kind, item.selecao.sizeId, [...item.selecao.flavorIds].sort(), item.selecao.borderIds ? [...item.selecao.borderIds].sort() : item.selecao.borderId, [...(item.selecao.addOnIds ?? [])].sort()]
      : [item.kind, item.nome.trim().toLowerCase(), item.detalhe?.trim().toLowerCase()];
  return createHash("sha256").update(JSON.stringify(identidade)).digest("hex").slice(0, 24);
}

export function pedidoResumo(p: PedidoFiscalFonte, config: ConfiguracaoNfce): PedidoNfceResumo {
  const s = p.snapshotOficial!;
  return {
    id: p.id, numero: p.numero, totalCents: s.totalCents, modalidade: s.entrega.tipo,
    ...(s.entrega.tipo === "delivery" ? { endereco: p.endereco } : {}),
    produtos: [...new Map(s.itens.map(i => {
      const codigo = codigoFiscal(i);
      const nome = i.detalhe ? i.nome + " — " + i.detalhe : i.nome;
      return [codigo, { codigo, nome, precisaRegra: !regraCompleta(config.regras[codigo]) }];
    })).values()],
  };
}

export const nomePagamento: Record<string, string> = {
  "01": "Dinheiro", "03": "Cartão de crédito", "04": "Cartão de débito", "17": "Pix",
};

export function prepararPedido(pedido: PedidoFiscalFonte, config: ConfiguracaoNfce, entrega?: { endereco: EnderecoNfce; cpf: string }, retiradaPresencial = false) {
  const s = pedido.snapshotOficial;
  if (!s || pedido.status === "cancelado") throw new ErroNfce("Pedido cancelado ou sem valores oficiais para emitir.");
  if (!["delivery", "retirada", "dine_in"].includes(s.entrega.tipo)) throw new ErroNfce("Modalidade de pedido incompatível.");
  if (s.entrega.tipo === "retirada" && !retiradaPresencial)
    throw new ErroNfce("Confirme que a venda com retirada ocorreu presencialmente. Esta emissão não cobre retirada de uma venda não presencial.");
  const centavos = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 99999999999999;
  if (!s.itens.length || s.itens.length > 60 || s.totalCents <= 0 ||
      ![s.subtotalCents, s.descontoFidelidadeCents, s.taxaEntregaCents, s.totalCents].every(centavos) ||
      s.subtotalCents - s.descontoFidelidadeCents + s.taxaEntregaCents !== s.totalCents ||
      Math.round(pedido.total * 100) !== s.totalCents || s.descontoFidelidadeCents > s.subtotalCents ||
      s.itens.reduce((total, i) => total + i.totalCents, 0) !== s.subtotalCents)
    throw new ErroNfce("Os valores do pedido não conferem para a emissão fiscal.");

  const itens = s.itens.map(i => {
    if (!centavos(i.precoUnitarioCents) || !centavos(i.totalCents) ||
        !Number.isSafeInteger(i.quantidade) || i.quantidade <= 0 || i.quantidade > 99999 ||
        i.precoUnitarioCents * i.quantidade !== i.totalCents || i.nome.trim().length < 2)
      throw new ErroNfce("Item com valores incompatíveis no pedido.");
    const codigo = codigoFiscal(i);
    const regra = config.regras[codigo];
    if (!regraCompleta(regra)) throw new ErroNfce("Falta uma regra fiscal compatível para " + i.nome + ".");
    return { ...i, codigo, regra };
  });
  if (s.entrega.tipo === "delivery" && (!entrega || !cpfValido(entrega.cpf) || !enderecoCompleto(entrega.endereco)))
    throw new ErroNfce("Para entrega, confira o CPF e o endereço completo do destinatário no Maranhão.");
  if (s.entrega.tipo !== "delivery" && entrega) throw new ErroNfce("O endereço informado pertence a um pedido de outra modalidade.");

  const forma = (pedido.pagamento ?? s.pagamento).trim().toLowerCase();
  const composto = extrairPagamentoComposto(forma);
  let pagamentos: Array<{ tipo: string; valor: number }>;
  if (composto) {
    if (pedido.pixConfirmado !== true) throw new ErroNfce("A parcela Pix precisa estar confirmada.");
    pagamentos = [{ tipo: "17", valor: Math.round(composto.pix * 100) }, { tipo: "01", valor: Math.round(composto.dinheiro * 100) }];
  } else {
    const tipo = {
      "pix": "17", "dinheiro": "01", "cartão de crédito": "03", "cartão de débito": "04",
      "cartão crédito": "03", "cartão débito": "04",
    }[forma];
    if (!tipo) throw new ErroNfce("A forma de pagamento do pedido precisa identificar dinheiro, Pix, crédito ou débito.");
    if (tipo === "17" && pedido.pixConfirmado !== true) throw new ErroNfce("O Pix precisa estar confirmado.");
    pagamentos = [{ tipo, valor: s.totalCents }];
  }
  if (pagamentos.some(p => !centavos(p.valor) || p.valor === 0) ||
      pagamentos.reduce((soma, p) => soma + p.valor, 0) !== s.totalCents)
    throw new ErroNfce("Os pagamentos não fecham com o valor do pedido.");

  return { snapshot: s, itens, pagamentos, entrega };
}

function cpfValido(cpf: string): boolean {
  return /^\d{11}$/.test(cpf) && !/^(\d)\1+$/.test(cpf) && [9, 10].every(tamanho => {
    const soma = [...cpf.slice(0, tamanho)].reduce((s, n, i) => s + Number(n) * (tamanho + 1 - i), 0);
    return (soma * 10 % 11) % 10 === Number(cpf[tamanho]);
  });
}

const itemFicticio: PedidoSnapshotItem = {
  kind: "pizza", nome: "Produto fictício", quantidade: 1, precoUnitarioCents: 2500, totalCents: 2500,
};
export const regraFicticia: RegraNfce = {
  ncm: "19059090", cfop: "5101", csosn: "102", origem: "0",
  pis: "07", cofins: "07", unidade: "UN", gtin: "SEM GTIN", cest: "",
};
export const enderecoFicticio: EnderecoNfce = {
  logradouro: "Rua Exemplo", numero: "10", bairro: "Bairro Teste",
  codigoMunicipio: "2111300", municipio: "São Luís", cep: "65000000",
};
export const pedidoFicticio: PedidoFiscalFonte = {
  id: "pedido-fiscal-ficticio", numero: 65, total: 25, status: "entregue", pagamento: "Dinheiro",
  snapshotOficial: {
    itens: [itemFicticio], subtotalCents: 2500, descontoFidelidadeCents: 0, taxaEntregaCents: 0,
    totalCents: 2500, entrega: { tipo: "dine_in" }, pagamento: "Dinheiro", criadoEm: "2026-08-01T15:00:00Z",
  },
};
export const codigoFicticio = codigoFiscal(itemFicticio);
