import { useEffect, useRef, useState } from "react";
import type { MenuType } from "./page";
import type { SimpleCatalogProduct } from "@/lib/catalog/simpleProducts";

// Polling leve do cardápio público: rebusca /api/cardapio a cada 3s enquanto a
// aba estiver visível, sempre sem cache. Mantém o cardápio atual entre buscas
// (sem piscar) e só sinaliza erro se a carga inicial falhar.
export function useLiveMenu() {
  const [menu, setMenu] = useState<MenuType | null>(null);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const ultimoCardapio = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    let emAndamento: AbortController | null = null;

    async function load(initial: boolean) {
      // Intervalo, retorno à aba e carga inicial não concorrem pelo mesmo GET.
      if (emAndamento) return;
      const consulta = new AbortController();
      emAndamento = consulta;
      const prazo = setTimeout(() => consulta.abort(), 10000);
      try {
        const r = await fetch("/api/cardapio", { cache: "no-store", signal: consulta.signal });
        if (!r.ok) throw new Error("api error");
        const texto = await r.text();
        if (!alive || consulta.signal.aborted) return;
        // Estoque, preço e horário continuam atualizando. Só o corpo idêntico
        // deixa de remontar o cardápio ou ocupar a thread com parse redundante.
        if (texto !== ultimoCardapio.current) {
          const data: unknown = JSON.parse(texto);
          if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("menu inválido");
          ultimoCardapio.current = texto;
          setMenu(data as MenuType);
          setErro(false);
        }
      } catch {
        if (initial && alive && ultimoCardapio.current === null) setErro(true);
      } finally {
        clearTimeout(prazo);
        emAndamento = null;
      }
    }

    void load(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load(false);
    };
    const id = setInterval(onVisible, 3000);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      alive = false;
      emAndamento?.abort();
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [tentativa]);

  function retry() {
    setErro(false);
    setTentativa(n => n + 1);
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
