import type { PizzaCatalog } from "./catalog/pizzas";
import type { SimpleCatalog } from "./catalog/simpleProducts";
import { officialUnitPrice, type ItemApp, type MenuPedidoApp } from "./pedidoAppItens";
import {
  resolverItemComSelecaoEstruturada,
  resolverItemComSelecaoSimplesEstruturada,
} from "./pedidoAppSelecaoEstruturada";

type MenuAtual = MenuPedidoApp & { pizzaCatalog?: PizzaCatalog; catalog?: SimpleCatalog };

/** Preço de hoje do item pelas mesmas regras do fechamento; null = não dá mais para pedir. */
function precoHoje(item: ItemApp, menu: MenuAtual): number | null {
  if (item.pizzaSelection && menu.pizzaCatalog) {
    const r = resolverItemComSelecaoEstruturada(item, menu.pizzaCatalog);
    return r.ok ? r.item.price : null;
  }
  if (item.simpleSelection && menu.catalog) {
    const r = resolverItemComSelecaoSimplesEstruturada(item, menu.catalog);
    return r.ok ? r.item.price : null;
  }
  return officialUnitPrice(item, menu);
}

/**
 * "Repetir pedido" traz o preço do dia do pedido antigo. A sacola precisa
 * mostrar o de hoje: é o que o servidor cobra, e o misto (Pix + dinheiro) só
 * fecha com ele. Esgotado fica na sacola (a tela já avisa); item que saiu do
 * cardápio sai da sacola. Promoção segue a regra própria no fechamento.
 */
export function atualizarItensRepetidos<T extends ItemApp>(
  cart: T[], menu: MenuAtual, esgotado: (item: T) => boolean,
): { cart: T[]; removidos: number } {
  const atual = cart.flatMap((item) => {
    if (item.kind === "promo" || esgotado(item)) return [item];
    const price = precoHoje(item, menu);
    return price === null ? [] : [{ ...item, price }];
  });
  return { cart: atual, removidos: cart.length - atual.length };
}
