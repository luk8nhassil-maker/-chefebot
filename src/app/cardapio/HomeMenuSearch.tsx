import { Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";

type Category = "lanche" | "macarronada" | "bebida" | "suco" | "hamburguer" | "pastelForno" | "vitamina";
type PizzaCategory = "tradicional" | "especial" | "doce";
type Item = { id?: string; name: string; available?: boolean };
type Pizza = Item & { category: PizzaCategory; aliases?: readonly string[] };
type Promotion = { id: string; title: string };
type Group = [Category, string, Item[]];
export type SearchItem<P> = { kind: Category | PizzaCategory | "promo"; name: string; label: string; id: string; available: boolean; aliases?: readonly string[]; promo?: P };
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z\d]+/g, " ").trim();

export function searchMenu<P>(items: SearchItem<P>[], value: string): SearchItem<P>[] {
  const query = normalize(value);
  if (!query) return [];
  const exact = items.filter(({ name }) => normalize(name) === query);
  if (exact.length) return exact;
  const tokens = query.split(" ");
  return items.map((item, index) => {
    const name = normalize(item.name);
    const haystack = normalize([item.name, item.label, ...(item.aliases ?? [])].join(" "));
    const score = name.startsWith(query) ? 1 : haystack.split(" ").some((word) => word.startsWith(query)) ? 2 :
      haystack.includes(query) ? 3 : tokens.every((word) => haystack.includes(word)) ? 4 : Infinity;
    return { item, index, score };
  }).filter((entry) => Number.isFinite(entry.score)).sort((a, b) =>
    a.score - b.score || Number(b.item.available) - Number(a.item.available) || a.index - b.index
  ).map(({ item }) => item);
}

export function HomeMenuSearch<P extends Promotion>({ groups, pizzas, promos, soldOut, onPick }: {
  groups: Group[]; pizzas: Pizza[]; promos: P[]; soldOut: string[]; onPick: (item: SearchItem<P>) => void;
}) {
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const normalized = normalize(query);
  const results = useMemo(() => {
    const unavailable = new Set(soldOut.map(normalize));
    const choices: SearchItem<P>[] = [];
    const entry = (product: Item) => ({ name: product.name, id: product.id ?? product.name, available: product.available !== false && !unavailable.has(normalize(product.name)) });
    for (const [kind, label, products] of groups) for (const product of products) choices.push({ ...entry(product), kind, label });
    const pizzaLabels = { tradicional: "Pizza tradicional", especial: "Pizza especial", doce: "Pizza doce" };
    for (const pizza of pizzas) choices.push({ ...entry(pizza), kind: pizza.category, label: pizzaLabels[pizza.category], aliases: pizza.aliases });
    for (const promo of promos) choices.push({ name: promo.title, id: promo.id, label: "Promoção", kind: "promo", available: true, promo });
    return searchMenu(choices, query);
  }, [groups, pizzas, promos, soldOut, query]);
  function clear() { setQuery(""); field.current?.focus(); }
  function pick(item: SearchItem<P>) { if (!item.available) return; setQuery(""); onPick(item); }
  return (
    <section className="pilot-menu-search" aria-label="Pesquisa do cardápio">
      <div className="pilot-menu-search-field">
        <Search size={18} aria-hidden="true" />
        <input ref={field} type="search" inputMode="search" placeholder="Buscar no cardápio" aria-label="Buscar no cardápio"
          value={query} maxLength={80} autoComplete="off" onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && query) { event.preventDefault(); clear(); }
            if (event.key === "Enter") { event.preventDefault(); if (results.length === 1) pick(results[0]); }
          }} />
        {query && <button type="button" aria-label="Limpar busca" onClick={clear}>×</button>}
      </div>
      {normalized && <div className="pilot-menu-search-results">
        <p className="pilot-menu-search-feedback" role="status">{results.length === 0 ? "Nenhum produto encontrado." : results.length > 6 ? "Refine a busca ou role para ver os produtos." : results.length === 1 ? "1 produto encontrado" : `${results.length} produtos encontrados`}</p>
        {results.length > 0 && <ul aria-label="Produtos encontrados">{results.map((item) => (
          <li key={`${item.kind}-${item.id}`}>
            <button type="button" disabled={!item.available} onClick={() => pick(item)}>
              <span><strong>{item.name}</strong><small>{item.label}</small></span>
              <span className="pilot-menu-search-arrow" aria-hidden={item.available || undefined}>{item.available ? "›" : "Esgotado"}</span>
            </button>
          </li>
        ))}</ul>}
      </div>}
    </section>
  );
}
