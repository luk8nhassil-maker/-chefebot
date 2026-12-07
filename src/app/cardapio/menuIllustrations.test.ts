import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PIZZA_ADDONS, PIZZA_BORDERS, PIZZA_FLAVORS } from "@/lib/catalog/officialMenu2026";
import { buildSimpleCatalog, todosOsProdutos } from "@/lib/catalog/simpleProducts";
import { MENU } from "@/lib/menu";
import { MENU_ILLUSTRATIONS, PRODUCT_ILLUSTRATIONS, menuIllustration } from "./menuIllustrations";

describe("ilustrações aprovadas do cardápio", () => {
  it("usa somente IDs reais, com uma WebP local e leve por opção", () => {
    const ids = new Set([...PIZZA_FLAVORS, ...PIZZA_ADDONS, ...PIZZA_BORDERS].map(({ id }) => id));
    let total = 0;
    for (const [id, path] of Object.entries(MENU_ILLUSTRATIONS)) {
      expect(ids.has(id), id).toBe(true);
      expect(path).toBe(`/cardapio/ilustracoes/${id.split("-")[0]}/${id}.webp`);
      const file = readFileSync(`public${path}`);
      expect(file.toString("ascii", 0, 4)).toBe("RIFF");
      expect(file.toString("ascii", 8, 12)).toBe("WEBP");
      expect(file.length).toBeLessThan(20 * 1024);
      total += file.length;
    }
    expect(total).toBeLessThan(1024 * 1024);
    expect(Object.keys(MENU_ILLUSTRATIONS)).toHaveLength(57);
    expect(menuIllustration("__proto__")).toBeUndefined();
    expect(menuIllustration("flavor-sem-imagem")).toBeUndefined();
  });
  it("associa 25 artes de outros produtos pelos IDs públicos oficiais", () => {
    const ids = new Set(todosOsProdutos(buildSimpleCatalog(MENU)).map(({ id }) => id));
    expect(Object.keys(PRODUCT_ILLUSTRATIONS)).toHaveLength(25);
    for (const [id, path] of Object.entries(PRODUCT_ILLUSTRATIONS)) {
      expect(ids.has(id), id).toBe(true);
      expect(menuIllustration(id)).toBe(path);
      const file = readFileSync(`public${path}`);
      expect(file.toString("ascii", 8, 12)).toBe("WEBP");
      expect(file.length).toBeLessThan(11 * 1024);
    }
  });

});
