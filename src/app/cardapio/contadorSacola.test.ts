import { describe, expect, it } from "vitest";
import { linhaAceitaContador, mesmaLinhaContavel, produtoAceitaContador } from "./contadorSacola";

const bebida = { kind: "simple", name: "Jesus 2L", detail: "", qty: 1, simpleSelection: { productId: "bebida-jesus-2l" } };

describe("contador de produtos sem componentes", () => {
  it("permite uma bebida ou lanche fixo, sem misturar dois tamanhos", () => {
    expect(linhaAceitaContador(bebida, { strategy: "fixed" })).toBe(true);
    expect(mesmaLinhaContavel(bebida, { id: "bebida-jesus-1l", name: "Jesus 1L" })).toBe(false);
    expect(mesmaLinhaContavel(bebida, { id: "bebida-jesus-2l", name: "Jesus 2L" })).toBe(true);
    expect(mesmaLinhaContavel({ ...bebida, simpleSelection: undefined }, { name: "Jesus 2L" })).toBe(true);
  });
  it("não permite contador em variantes, até quando as escolhas estão indisponíveis", () => {
    expect(produtoAceitaContador({ strategy: "single_flavor", flavors: [] })).toBe(false);
    expect(produtoAceitaContador({ strategy: "milk" })).toBe(false);
    expect(produtoAceitaContador({ strategy: "size", sizes: [1] })).toBe(false);
    expect(produtoAceitaContador({ strategy: "fixed", addOnGroup: { options: [] } })).toBe(false);
  });
  it("mantém sem contador configurações já montadas, prêmio e versão legada com detalhe", () => {
    expect(linhaAceitaContador({ ...bebida, kind: "pizza" })).toBe(false);
    expect(linhaAceitaContador({ ...bebida, recompensaJornadaId: "x" })).toBe(false);
    expect(linhaAceitaContador({ ...bebida, premioRanking: {} })).toBe(false);
    expect(linhaAceitaContador({ ...bebida, simpleSelection: { productId: "suco", milk: "com" } })).toBe(false);
    expect(linhaAceitaContador({ ...bebida, simpleSelection: undefined, detail: "Com leite" })).toBe(false);
  });
});
