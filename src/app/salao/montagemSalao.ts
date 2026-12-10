import type { PizzaCategoryId } from "@/lib/catalog/pizzas";
import { montarEtapas, type MenuManual, type ProdutoManual } from "@/lib/montagemManual";
import { norm, type ItemApp } from "@/lib/pedidoAppItens";

export const ABAS_SABOR_SALAO: ReadonlyArray<readonly [PizzaCategoryId, string]> = [
  ["tradicional", "Tradicionais"], ["especial", "Especiais"], ["doce", "Doces"],
];

export function etapasDoProdutoSalao(produto: ProdutoManual, menu: MenuManual) {
  const etapas = montarEtapas(produto, menu);
  return etapas
    .filter((e) => e.tipo !== "adicionais" && e.tipo !== "adicional_opcional"
      || e.opcoes.some((o) => !!o.valor && !o.esgotado))
    .map((e) => {
      if (produto.categoria !== "macarronada" || e.tipo !== "tamanho_item") return e;
      const tamanhos = menu.catalog?.macarronadas.find((p) => p.id === produto.catalogProductId)?.sizes;
      if (!tamanhos) return e;
      return { ...e, opcoes: e.opcoes.map((o) => {
        const cents = tamanhos.find((s) => s.code === o.valor)?.priceCents;
        return typeof cents === "number" && Number.isFinite(cents) ? { ...o, extra: cents / 100 } : o;
      }) };
    });
}

/** Não mistura escolhas de componentes, nem dois tamanhos de uma bebida. */
export function itemFixoDoProdutoSalao(item: ItemApp, produto: ProdutoManual): boolean {
  if (produto.requerMontagem || item.kind !== "simple") return false;
  const selecao = item.simpleSelection;
  if (!selecao) return norm(item.name) === norm(produto.nome) && !item.detail;
  return !!produto.catalogProductId && selecao.productId === produto.catalogProductId
    && !selecao.sizeId && !selecao.flavorId && !selecao.addOnId && selecao.milk === undefined;
}

export function quantidadeProdutoFixoSalao(itens: readonly ItemApp[], produto: ProdutoManual): number {
  return itens.reduce((soma, item) => soma + (itemFixoDoProdutoSalao(item, produto) ? item.qty : 0), 0);
}

export function indiceUnidadeRemovivelSalao(itens: readonly ItemApp[], produto: ProdutoManual): number {
  for (let i = itens.length - 1; i >= 0; i--) if (itemFixoDoProdutoSalao(itens[i], produto)) return i;
  return -1;
}
