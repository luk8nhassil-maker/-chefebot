import { useEffect, useState } from "react";
import type { MenuType } from "./page";
import type { SimpleCatalogProduct } from "@/lib/catalog/simpleProducts";

// Polling leve do cardápio público: rebusca /api/cardapio a cada 3s enquanto a
// aba estiver visível, sempre sem cache. Mantém o cardápio atual entre buscas
// (sem piscar) e só sinaliza erro se a carga inicial falhar.
export function useLiveMenu() {
  const [menu, setMenu] = useState<MenuType | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let alive = true;

    async function load(initial: boolean) {
      try {
        const r = await fetch("/api/cardapio", { cache: "no-store" });
        if (!r.ok) throw new Error("api error");
        const data = await r.json();
        if (!alive) return;
        if (data && typeof data === "object") {
          setMenu(data);
          setErro(false);
        } else if (initial) {
          setErro(true);
        }
      } catch {
        // Erros durante o polling não interrompem o cliente: mantém o cardápio
        // atual. Só mostramos erro se a primeira carga falhar.
        if (initial && alive) setErro(true);
      }
    }

    load(true);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load(false);
    }, 3000);

    // Ao voltar a ficar visível, busca imediatamente (não espera o próximo tick).
    const onVisible = () => {
      if (document.visibilityState === "visible") load(false);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  function retry() {
    setErro(false);
    fetch("/api/cardapio", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setMenu(d))
      .catch(() => setErro(true));
  }

  return { menu, erro, retry };
}

// Um item do carrinho está esgotado se qualquer um dos seus "keys" (sabores
// e/ou borda da pizza, ou o nome do item simples) estiver na lista atual de
// esgotados.
export function cartItemEsgotado(keys: string[] | undefined, esgotados: string[]): boolean {
  return (keys ?? []).some((k) => esgotados.includes(k));
}


// IDs precisos são a autoridade no mesmo catálogo usado pelo checkout.
// A união antiga por nome continua sendo usada só quando o item ou a
// resposta não tiver a seleção estruturada correspondente.
export function cartItemEsgotadoAtual(
  item: {
    keys?: string[];
    pizzaSelection?: { flavorIds: string[]; borderId?: string; addOnIds?: string[] };
    simpleSelection?: { productId: string; flavorId?: string; addOnId?: string };
  },
  menu: Pick<MenuType, "pizzaCatalog" | "catalog" | "esgotados">,
): boolean {
  if (item.pizzaSelection && menu.pizzaCatalog) {
    const { flavorIds, borderId, addOnIds } = item.pizzaSelection;
    const { flavors, borders, addOns } = menu.pizzaCatalog;
    return (flavorIds ?? []).some(id => !flavors.some(f => f.id === id && f.available))
      || (!!borderId && !borders.some(b => b.id === borderId && b.available))
      || (addOnIds ?? []).some(id => !addOns.some(a => a.id === id && a.available));
  }
  if (item.simpleSelection && menu.catalog) {
    const { productId, flavorId, addOnId } = item.simpleSelection;
    const categorias: SimpleCatalogProduct[][] = Object.values(menu.catalog);
    const produto = categorias.flat().find(p => p.id === productId);
    return !produto?.available
      || (!!flavorId && !produto.flavors?.some(f => f.id === flavorId && f.available))
      || (!!addOnId && !produto.addOnGroup?.options.some(a => a.id === addOnId && a.available));
  }
  return cartItemEsgotado(item.keys, menu.esgotados ?? []);
}

export function itemEsgotadoAtual(item: { name: string; available?: boolean }, esgotados: string[]): boolean {
  return typeof item.available === "boolean" ? !item.available : esgotados.includes(item.name);
}
