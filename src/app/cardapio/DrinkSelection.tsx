import Image from "next/image";
import { ChevronLeft, ChevronRight, Minus, Plus, Search } from "lucide-react";
import { useRef, useState } from "react";
import { BEBIDAS_ILLUSTRATED_IDS } from "./bebidasAssets";
import "./bebidasAprovadas.css";

type SKU = { id?: string; name: string; price: number; available?: boolean };
type Parts = { brand: string; line: string; label: string; ml: number };
export type Option<T> = Parts & { item: T | null; available: boolean };
const clean = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
const ROOT = "/cardapio/ilustracoes/bebidas/";
const LOGOS: Readonly<Record<string, string>> = {
  "Coca-Cola": "coca-cola", "Fanta Laranja": "fanta-laranja", "Fanta Uva": "fanta-uva",
  Jesus: "jesus", Kuat: "kuat", Pepsi: "pepsi", "Guaraná Antarctica": "guarana-antarctica",
};
const VOLUMES = [[2000, "2 L"], [1500, "1,5 L"], [1000, "1 L"], [600, "600 ml"], [350, "350 ml · lata"]] as const;

export function drinkParts(name: string): Parts {
  const finish = (brand: string, label: string, ml: number): Parts => {
    const g = clean(brand).match(/^guarana(?: antarctica)?(?: (zero))?$/i);
    return g ? { brand: "Guaraná Antarctica", line: g[1] ? "Zero" : "Original", label, ml } : { brand, line: "", label, ml };
  };
  const base = name.trim();
  const size = clean(base).match(/\s+(\d+(?:[,.]\d+)?)\s*(ml|l|litros?)\s*$/i);
  if (size) {
    const n = Number(size[1].replace(",", ".")), inML = /^ml$/i.test(size[2]);
    const brand = base.slice(0, size.index).trim(), can = /\s+lata$/i.test(brand);
    return finish(brand.replace(/\s+lata$/i, ""), String(n).replace(".", ",") + (inML ? " ml" : " L") + (can ? " · lata" : ""), inML ? n : n * 1000);
  }
  const pack = clean(base).match(/\s+(lata|retornavel)\s*$/i);
  return pack ? finish(base.slice(0, pack.index).trim(), /lata/i.test(pack[1]) ? "Lata" : "Retornável", 0) : finish(base, "", 0);
}

export function drinkGrid<T>(brand: string, options: Option<T>[]): Option<T>[] {
  const order = (rows: Option<T>[]) => [...rows].sort((a,b) => Number(b.available) - Number(a.available) || b.ml - a.ml);
  if (!/^(coca[- ]cola|fanta|guarana|jesus|pepsi|kuat|refrigerante)\b/i.test(clean(brand))) return order(options);
  return order([...new Set(options.map(({ line }) => line))].flatMap((line) => {
    const group = options.filter((option) => option.line === line);
    const matched = new Set<Option<T>>();
    const rows = VOLUMES.flatMap(([ml, label]) => {
      const found = group.filter((option) => option.ml === ml || ml === 350 && /\blata\b/i.test(option.label) && !option.ml);
      found.forEach((option) => matched.add(option));
      return found.length ? found.map((option) => ({ ...option, ml, label: ml !== 350 || /lata/i.test(option.label) ? label : option.label })) : [{ brand, item: null, line, ml, label, available: false }];
    });
    return [...rows, ...group.filter((option) => !matched.has(option))];
  }));
}

export function opcoesBebidasSemCadastro(items: { name: string }[]): string[] {
  const porMarca = new Map<string, Option<{ name: string }>[]>()
  for (const item of items) {
    const partes = drinkParts(item.name)
    if (!porMarca.has(partes.brand)) porMarca.set(partes.brand, [])
    porMarca.get(partes.brand)?.push({ ...partes, item, available: true })
  }
  return [...porMarca].flatMap(([marca, opcoes]) => drinkGrid(marca, opcoes)
    .filter(opcao => !opcao.item)
    .map(opcao => [marca, opcao.line, opcao.label].filter(Boolean).join(" ")))
}

export function DrinkSelection<T extends SKU>({ items, soldOut, exactName, onReset, onBack, price, quantity, onAdd, onRemove }: {
  items: T[]; soldOut: string[]; exactName: string; onReset: () => void; onBack: () => void;
  price: (item: T) => string; quantity: (item: T) => number; onAdd: (item: T) => void; onRemove: (item: T) => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const byBrand = new Map<string, Option<T>[]>();
  for (const item of items) {
    const info = drinkParts(item.name);
    const option = { ...info, item, available: item.available ?? !soldOut.includes(item.name) };
    if (!byBrand.has(info.brand)) byBrand.set(info.brand, []);
    byBrand.get(info.brand)?.push(option);
  }
  const exact = exactName ? [...byBrand.values()].flat().find((option) => option.item?.name === exactName) : undefined;
  const brand = exact?.brand ?? selected;
  const options = exact ? [exact] : brand ? drinkGrid(brand, byBrand.get(brand) ?? []) : undefined;
  const scopedQuery = clean(query).toLowerCase().replace(/(\d)\s+(ml|l)\b/g, "$1$2").trim();
  const logo = (name: string) => Object.hasOwn(LOGOS, name) ? LOGOS[name] : "";
  const art = (item: T | null, brandName?: string) => {
    const file = brandName && logo(brandName) ? logo(brandName) + ".webp" :
      item?.id && BEBIDAS_ILLUSTRATED_IDS.has(item.id) ? item.id + ".svg" : "bebida.webp";
    return <span className={brandName && logo(brandName) ? "pilot-drink-logo" : "pilot-choice-art"} aria-hidden="true"><Image src={ROOT+file} alt="" width={44} height={44} loading="lazy" decoding="async" unoptimized /></span>;
  };
  const row = (option: Option<T>, label: string, detail = "", brandName?: string) => {
    const item = option.item;
    return <div key={item?.id ?? item?.name ?? `${option.line}:${option.ml}`} className={`opt pilot-drink-row ${option.available ? "" : "pilot-drink-unavailable"}`} aria-disabled={!option.available || undefined}>
      {item && art(item, brandName)}
      <div className="opt-body"><div className="opt-title">{label}</div><div className="opt-desc">{!item ? "Sem cadastro" : !option.available ? "Esgotado" : detail}</div></div>
      {item && option.available && (
        <div className="qty-pill qty-pill-sm" aria-label={label}>
          {quantity(item) > 0 && <><button type="button" aria-label={`Diminuir quantidade de ${item.name}`} onClick={() => onRemove(item)}><Minus size={13} aria-hidden="true" /></button><span>{quantity(item)}</span></>}
          <button type="button" aria-label={`Adicionar ${item.name}`} onClick={() => onAdd(item)}><Plus size={13} aria-hidden="true" /></button>
          <span>{price(item)}</span>
        </div>
      )}
    </div>;
  };
  const shown = [...byBrand.entries()].filter(([name, choices]) => !scopedQuery || [name, ...choices.map((option) => option.item?.name ?? "")].some((value) => clean(value).toLowerCase().replace(/(\d)\s+(ml|l)\b/g, "$1$2").includes(scopedQuery)));
  return (
    <section className={`screen active list-screen pilot-category-screen pilot-drink-screen ${brand ? "pilot-drink-detail" : ""}`}>
      <div className="top-back">
        <button type="button" aria-label="Voltar" onClick={() => { if (exact) onReset(); else if (selected) setSelected(null); else onBack(); }}><ChevronLeft size={22} aria-hidden="true" /></button>
        <span className="top-back-title">{brand || "Bebidas"}</span>
      </div>
      <div className={`screen-head pilot-category-intro ${brand && logo(brand) ? "pilot-drink-intro-with-logo" : ""}`}>
        {(brand && logo(brand) || !brand) && <Image className="pilot-section-art pilot-brand-heading-logo" src={ROOT+(brand ? logo(brand)+".webp" : "bebida.webp")} width={52} height={48} alt="" unoptimized />}
        <h2>{exact ? "Bebida encontrada" : options?.some((option) => option.line) ? "Escolha a versão e o tamanho" : brand ? "Escolha o tamanho" : "Bebidas geladas"}</h2>
        {!brand && <p>Escolha a marca para ver os tamanhos.</p>}
      </div>
      {!options && <div className="pilot-menu-search-field pilot-drink-search">
        <Search size={16} aria-hidden="true" />
        <input ref={input} type="search" inputMode="search" aria-label="Buscar bebida" placeholder="Buscar bebida" value={query} onChange={(event) => setQuery(event.target.value)} />
        {query && <button type="button" aria-label="Limpar busca de bebidas" onClick={() => { setQuery(""); input.current?.focus(); }}>×</button>}
      </div>}
      {options ? options.map((option) => row(option, [option.label || option.item?.name, option.line].filter(Boolean).join(" · "))) :
        shown.length ? shown.map(([name, choices]) => drinkGrid(name, choices).length === 1 ? row(choices[0], name, choices[0].label, name) :
          <button type="button" className="opt pilot-drink-row pilot-drink-brand" key={name} onClick={() => { setSelected(name); window.scrollTo(0, 0); }}>
            {art(choices.find((option) => option.available)?.item ?? choices[0].item, name)}
            <div className="opt-body"><div className="opt-title">{name}</div>{!choices.some((option) => option.available) && <div className="opt-desc">Indisponível</div>}</div>
            <ChevronRight size={19} className="pilot-drink-next" aria-hidden="true" />
          </button>) : <p className="flavor-search-empty">Nenhuma bebida encontrada.</p>}
    </section>
  );
}
