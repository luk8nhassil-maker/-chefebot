import { expect, it } from "vitest";
import { blocosSateliteVisiveis } from "./sateliteDetalhes";

it("não carrega blocos sem zoom de detalhe ou fora da área urbana", () => {
  expect(blocosSateliteVisiveis(3, { x:197, y:385 }, 50, 50)).toEqual([]);
  expect(blocosSateliteVisiveis(8, { x:-900, y:385 }, 25, 36)).toEqual([]);
});

it("seleciona só o bloco visível sobre o centro no zoom máximo", () => {
  const blocos = blocosSateliteVisiveis(8, { x:197, y:385 }, 25, 36);
  expect(blocos).toHaveLength(1);
  expect(blocos[0].arquivo).toMatch(/2-2\.webp$/);
  expect(blocos[0].x).toBeLessThan(197);
  expect(blocos[0].x + blocos[0].largura).toBeGreaterThan(197);
  expect(blocos[0].y).toBeLessThan(385);
  expect(blocos[0].y + blocos[0].altura).toBeGreaterThan(385);
});

it("usa no máximo quatro blocos quando a vista cruza bordas", () => {
  const blocos = blocosSateliteVisiveis(4.5, { x:37.66, y:256.5 }, 46.7, 64.5);
  expect(blocos.map(b=>b.arquivo.split("/").at(-1))).toEqual([
    "1-1.webp", "1-2.webp", "2-1.webp", "2-2.webp",
  ]);
});
