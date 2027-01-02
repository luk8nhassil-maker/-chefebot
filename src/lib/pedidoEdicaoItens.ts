// Edição de pedido pelo cliente: liga cada linha devolvida pela tela à linha
// que o servidor já tinha validado e gravado no pedido.
//
// A tela de edição recebe `itensDetalhados`, que guarda só nome/detalhe (os
// IDs do cardápio oficial ficam em `snapshotOficial`). Sem esta ligação, um
// item comprado pelo cardápio oficial voltava ao salvar como texto solto e era
// conferido no cardápio ANTIGO (`officialUnitPrice`): sabores novos eram
// recusados e os demais podiam mudar de preço sem o cliente mexer neles.
import type { ItemApp } from "@/lib/pedidoAppItens";
import { temSelecaoEstruturada, temSelecaoSimplesEstruturada } from "@/lib/pedidoAppSelecaoEstruturada";
import type { PedidoSnapshotOficial, SelecaoSnapshot } from "@/lib/pedidoSnapshot";

export type LinhaEdicao =
  /** Já estava no pedido e a quantidade não aumentou: vale o que foi cobrado. */
  | { tipo: "preservada"; item: ItemApp; precoUnitario: number; selecao?: SelecaoSnapshot }
  /** Presente não pode ser multiplicado pela edição. */
  | { tipo: "presente_aumentado"; item: ItemApp }
  /** Item novo ou quantidade maior: preço e estoque conferidos agora. */
  | { tipo: "conferir"; item: ItemApp };

type PedidoGravado = { itensDetalhados?: ItemApp[]; snapshotOficial?: PedidoSnapshotOficial };

function comSelecao(item: ItemApp, selecao: SelecaoSnapshot | undefined): ItemApp {
  if (!selecao) return item;
  return "productId" in selecao ? { ...item, simpleSelection: selecao } : { ...item, pizzaSelection: selecao };
}

export function ligarItensAoPedido(pedido: PedidoGravado, itens: ItemApp[]): LinhaEdicao[] {
  const detalhados = pedido.itensDetalhados ?? [];
  const oficiais = pedido.snapshotOficial?.itens ?? [];
  // Só linhas em que as duas gravações do servidor concordam. O preço vem
  // sempre do snapshot: em item legado, `itensDetalhados.price` é o que o
  // navegador mandou na criação.
  const gravadas = detalhados.length !== oficiais.length ? [] : detalhados.flatMap((item, i) => {
    const oficial = oficiais[i];
    return oficial.kind === item.kind && oficial.nome === item.name &&
      (oficial.detalhe ?? "") === (item.detail ?? "") && oficial.quantidade === item.qty
      ? [{ item, oficial, usada: false }]
      : [];
  });

  const achar = (item: ItemApp, mesmaQuantidade: boolean) => gravadas.find((g) =>
    !g.usada && g.item.kind === item.kind && g.item.name === item.name &&
    (g.item.detail ?? "") === (item.detail ?? "") && g.item.promoId === item.promoId &&
    g.item.recompensaJornadaId === item.recompensaJornadaId &&
    (!mesmaQuantidade || g.item.qty === item.qty));

  // Cada linha gravada vale uma vez só, senão repetir a linha no envio
  // repetiria também o preço antigo (ou o presente grátis). As quantidades
  // idênticas escolhem primeiro.
  const ligacoes = itens.map((item) => {
    if (temSelecaoEstruturada(item) || temSelecaoSimplesEstruturada(item)) return undefined;
    const g = achar(item, true);
    if (g) g.usada = true;
    return g;
  });

  return itens.map((item, i): LinhaEdicao => {
    if (temSelecaoEstruturada(item) || temSelecaoSimplesEstruturada(item)) return { tipo: "conferir", item };
    const g = ligacoes[i] ?? achar(item, false);
    if (!g) return { tipo: "conferir", item };
    g.usada = true;
    if (!Number.isInteger(item.qty) || item.qty < 1) return { tipo: "conferir", item };
    if (item.qty > g.item.qty) {
      return g.item.recompensaJornadaId
        ? { tipo: "presente_aumentado", item }
        : { tipo: "conferir", item: comSelecao({ ...g.item, qty: item.qty }, g.oficial.selecao) };
    }
    const precoUnitario = g.oficial.precoUnitarioCents / 100;
    return {
      tipo: "preservada",
      item: { ...g.item, qty: item.qty, price: precoUnitario },
      precoUnitario,
      ...(g.oficial.selecao ? { selecao: g.oficial.selecao } : {}),
    };
  });
}
