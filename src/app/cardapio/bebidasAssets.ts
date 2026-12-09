export const BEBIDAS_ILLUSTRATED_IDS = new Set(["bebida-coca-cola-15l","bebida-coca-cola-lata","bebida-guarana-1l","bebida-guarana-1-5l","bebida-guarana-2l","bebida-guarana-lata","bebida-guarana-zero-lata","bebida-guarana-zero-1l","bebida-guarana-zero-2l","bebida-pepsi-lata","bebida-coca-cola-1l","bebida-jesus-1l","bebida-fanta-laranja-1l","bebida-kuat-1l","bebida-coca-cola-2l","bebida-jesus-2l","bebida-fanta-laranja-2l","bebida-fanta-uva-2l","bebida-kuat-2l","bebida-refrigerante-1-5l","bebida-refrigerante-lata","bebida-refrigerante-retornavel","bebida-agua-sem-gas","bebida-agua-com-gas","bebida-cerveja-long-neck"]);

export const BEBIDAS_ART_ROOT = "/cardapio/ilustracoes/bebidas/";

export function imagemBebida(id?: string): string {
  return BEBIDAS_ART_ROOT + (id && BEBIDAS_ILLUSTRATED_IDS.has(id) ? id + ".svg" : "bebida.webp");
}
