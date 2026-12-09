type ProdutoContavel = {
  strategy?: string;
  flavors?: readonly unknown[];
  sizes?: readonly unknown[];
  addOnGroup?: unknown;
};

type LinhaContavel = {
  kind: string;
  name: string;
  detail: string;
  qty: number;
  recompensaJornadaId?: string;
  premioRanking?: unknown;
  simpleSelection?: { productId: string; sizeId?: string; flavorId?: string; milk?: string; addOnId?: string };
};

export function produtoAceitaContador(produto: ProdutoContavel) {
  return (!produto.strategy || produto.strategy === "fixed") &&
    !produto.flavors?.length && !produto.sizes?.length && !produto.addOnGroup;
}

export function linhaAceitaContador(linha: LinhaContavel, produto?: ProdutoContavel) {
  const escolha = linha.simpleSelection;
  return linha.kind === "simple" && !linha.recompensaJornadaId && !linha.premioRanking &&
    !linha.detail.trim() && !escolha?.sizeId && !escolha?.flavorId && !escolha?.milk && !escolha?.addOnId &&
    (!produto || produtoAceitaContador(produto));
}

export function mesmaLinhaContavel(linha: LinhaContavel, produto: { id?: string; name: string }) {
  return produto.id && linha.simpleSelection?.productId
    ? produto.id === linha.simpleSelection.productId : linha.name === produto.name;
}
