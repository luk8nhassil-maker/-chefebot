import { describe, expect, it } from "vitest";
import { searchMenu, type SearchItem } from "./HomeMenuSearch";

const menu: SearchItem<never>[] = [
  {kind:"tradicional",name:"Frango com Requeijão", id:"frango", label:"Pizza tradicional",available:true},
  {kind:"suco",name:"Cajá",id:"caja",label:"Suco",available:true},
  {kind:"doce",name:"Chocolate",id:"chocolate",label:"Pizza doce",available:false},
];

describe("busca do cardápio", () => {
  it("busca nomes com ou sem acento e preserva estado esgotado", () => {
    expect(searchMenu(menu,"caja").map(({ id }) => id)).toEqual(["caja"]);
    expect(searchMenu(menu,"CHOCOLATE")[0]?.available).toBe(false);
    expect(searchMenu(menu,"")).toEqual([]);
    expect(searchMenu(menu,"xyz")).toEqual([]);
  });
  it("considera os termos da categoria", () => {
    expect(searchMenu(menu,"pizza frango").map(({ id }) => id)).toEqual(["frango"]);
  });
});
