"use client";

import { DrinkSelection } from "@/app/cardapio/DrinkSelection";
import type { ProdutoManual } from "@/lib/montagemManual";
import type { ItemApp } from "@/lib/pedidoAppItens";
import { itemFixoDoProdutoSalao, quantidadeProdutoFixoSalao } from "./montagemSalao";
import "./SalaoBebidas.css";

type Props = {
  produtos: ProdutoManual[];
  itens: ItemApp[];
  onAdd: (produto: ProdutoManual) => void;
  onRemove: (produto: ProdutoManual) => void;
  onBack: () => void;
};

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** IDs oficiais não se misturam nem quando dois SKUs têm o mesmo rótulo. */
export function itemEhBebidaSalao(item: ItemApp, produto: ProdutoManual): boolean {
  return produto.categoria === "bebidas" && itemFixoDoProdutoSalao(item, produto);
}

export default function SalaoBebidas({ produtos, itens, onAdd, onRemove, onBack }: Props) {
  const bebidas = produtos.flatMap(produto => {
    const preco = produto.precoBase;
    return produto.categoria === "bebidas" && !produto.requerMontagem && preco !== null && Number.isFinite(preco)
      ? [{ id: produto.catalogProductId ?? produto.id, name: produto.nome, price: preco, available: !produto.esgotado, produto }]
      : [];
  });

  return (
    <div className="wrap sal-bebidas-cliente">
      <DrinkSelection
        items={bebidas}
        soldOut={[]}
        exactName=""
        onReset={onBack}
        onBack={onBack}
        price={item => moeda.format(item.price)}
        quantity={item => quantidadeProdutoFixoSalao(itens, item.produto)}
        onAdd={item => onAdd(item.produto)}
        onRemove={item => onRemove(item.produto)}
      />
    </div>
  );
}
