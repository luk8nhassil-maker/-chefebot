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
  it("associa as 26 artes de outros produtos pelos IDs públicos oficiais", () => {
    const ids = new Set(todosOsProdutos(buildSimpleCatalog(MENU)).map(({ id }) => id));
    expect(Object.keys(PRODUCT_ILLUSTRATIONS)).toHaveLength(26);
    for (const [id, path] of Object.entries(PRODUCT_ILLUSTRATIONS)) {
      expect(ids.has(id), id).toBe(true);
      expect(menuIllustration(id)).toBe(path);
      const file = readFileSync(`public${path}`);
      if (id === "lanche-pastel-de-carne-seca") {
        expect(path).toBe("/cardapio/ilustracoes/produtos/lanche-pastel-de-carne-seca.svg");
        expect(file.toString("utf8")).toMatch(/^<svg[\s>]/);
      } else {
        expect(file.toString("ascii", 8, 12)).toBe("WEBP");
      }
      expect(file.length).toBeLessThan(11 * 1024);
    }
  });

  it("cobre os 51 produtos da vitrine com arquivos dedicados, incluindo as duas Coca-Colas", () => {
    const cardapio = { ...MENU, bebidas: [...MENU.bebidas, { name: "coca lata ", price: 6 }, { name: "coca 1,5L", price: 13 }] };
    const produtos = todosOsProdutos(buildSimpleCatalog(cardapio));
    expect(produtos).toHaveLength(51);
    for (const produto of produtos) {
      const caminho = menuIllustration(produto.id);
      expect(caminho, produto.id).toBeDefined();
      expect(readFileSync(`public${caminho}`).length, produto.id).toBeGreaterThan(0);
    }
    expect(readFileSync(`public${menuIllustration("bebida-coca-cola-15l")}`, "utf8")).toContain('data-packaging="1.5l"');
    expect(readFileSync(`public${menuIllustration("bebida-coca-cola-lata")}`, "utf8")).toContain('data-packaging="can-350ml"');
  });
});
