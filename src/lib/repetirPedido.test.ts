import { describe, expect, it } from "vitest";
import { MENU } from "./menu";
import { buildPizzaCatalog } from "./catalog/pizzas";
import type { ItemApp } from "./pedidoAppItens";
import { atualizarItensRepetidos } from "./repetirPedido";

const catalogo = buildPizzaCatalog(MENU, [], []);
const menu = { ...MENU, pizzaCatalog: catalogo } as Parameters<typeof atualizarItensRepetidos>[1];
const nunca = () => false;

describe("Repetir pedido usa o preço de hoje", () => {
  it("troca o preço antigo de bebida e de pizza pelo atual", () => {
    const bebida = MENU.bebidas[0];
    const itens: ItemApp[] = [
      { kind: "simple", name: bebida.name, detail: "", price: 1, qty: 2 },
      { kind: "pizza", name: "Pizza", price: 1, qty: 1, pizzaSelection: { sizeId: "size-g", flavorIds: ["flavor-calabresa"] } },
    ];
    const r = atualizarItensRepetidos(itens, menu, nunca);
    expect(r.removidos).toBe(0);
    expect(r.cart[0]).toMatchObject({ price: bebida.price, qty: 2 });
    expect(r.cart[1].price).toBeGreaterThan(20);
  });
  it("tira o que saiu do cardápio, mas deixa o esgotado para a tela avisar", () => {
    const fora: ItemApp = { kind: "simple", name: "Produto que não existe", detail: "", price: 9, qty: 1 };
    expect(atualizarItensRepetidos([fora], menu, nunca)).toEqual({ cart: [], removidos: 1 });
    expect(atualizarItensRepetidos([fora], menu, () => true)).toEqual({ cart: [fora], removidos: 0 });
  });
});
