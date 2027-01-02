import Image from "next/image";
import { ChevronLeft, ChevronRight, Minus, Plus, Search } from "lucide-react";
import { useRef, useState } from "react";
import { ArteBebidaSemCadastro } from "./ArteBebidaSemCadastro";
import { BEBIDAS_ART_ROOT as ROOT, imagemBebida } from "./bebidasAssets";
import "./bebidasAprovadas.css";

import { drinkGrid, drinkParts, idBebidaControleInterno, type Option } from "@/lib/catalog/variantesBebidas";
export { drinkGrid, drinkParts, opcoesBebidasSemCadastro, type Option } from "@/lib/catalog/variantesBebidas";

const clean = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
type SKU = { id?: string; name: string; price: number; available?: boolean };
const LOGOS: Readonly<Record<string, string>> = {
  "Coca-Cola": "coca-cola", "Fanta Laranja": "fanta-laranja", "Fanta Uva": "fanta-uva",
  Jesus: "jesus", Kuat: "kuat", Pepsi: "pepsi", "Guaraná Antarctica": "guarana-antarctica",
};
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
    const brandLogo = brandName ? logo(brandName) : "";
    return <span className={brandLogo ? "pilot-drink-logo" : "pilot-choice-art"} aria-hidden="true"><Image src={brandLogo ? ROOT + brandLogo + ".webp" : imagemBebida(item?.id)} alt="" width={44} height={44} loading="lazy" decoding="async" unoptimized /></span>;
  };
  const row = (option: Option<T>, label: string, detail = "") => {
    const item = option.item;
    const available = Boolean(item && option.available);
    const count = item && available ? quantity(item) : 0;
    const content = <>
      {item ? art(item) : (
        <ArteBebidaSemCadastro varianteId={idBebidaControleInterno([option.brand, option.line, option.label].filter(Boolean).join(" "))} />
      )}
      <span className="opt-body"><span className="opt-title">{label}</span><span className="opt-desc">{!item ? "Sem cadastro" : !available ? "Esgotado" : detail}</span></span>
    </>;
    return <div key={item?.id ?? item?.name ?? `${option.line}:${option.ml}`} className={`opt pilot-drink-row ${available ? "pilot-drink-purchasable" : "pilot-drink-unavailable"}`} aria-disabled={!available || undefined}>
      {item && available ? <>
        <button className="pilot-drink-add-area" type="button" aria-label={`Adicionar ${item.name} à sacola, ${price(item)}`} onClick={() => onAdd(item)}>
          {content}
          <span className="pilot-drink-price">{price(item)}</span>
        </button>
        {count > 0 && <div className="qty-pill qty-pill-sm" role="group" aria-label={`Quantidade de ${item.name}`}>
          <button type="button" aria-label={`Diminuir quantidade de ${item.name}`} onClick={() => onRemove(item)}><Minus size={13} aria-hidden="true" /></button>
          <span>{count}</span>
          <button type="button" aria-label={`Aumentar quantidade de ${item.name}`} onClick={() => onAdd(item)}><Plus size={13} aria-hidden="true" /></button>
        </div>}
      </> : content}
    </div>;
  };
  const shown = [...byBrand.entries()].filter(([name, choices]) => !scopedQuery || [name, ...choices.map((option) => option.item?.name ?? "")].some((value) => clean(value).toLowerCase().replace(/(\d)\s+(ml|l)\b/g, "$1$2").includes(scopedQuery)));
  return (
    <section className={`screen active list-screen pilot-category-screen pilot-drink-screen ${brand ? "pilot-drink-detail" : ""}`}>
      <div className="top-back">
        <button type="button" aria-label="Voltar" onClick={() => { if (exact) onReset(); else if (selected) setSelected(null); else onBack(); }}><ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></button>
        <span className="top-back-title">{brand || "Bebidas"}</span>
      </div>
      <div className={`screen-head pilot-category-intro ${brand && logo(brand) ? "pilot-drink-intro-with-logo" : ""}`}>
        {(brand && logo(brand) || !brand) && <Image className="pilot-section-art pilot-brand-heading-logo" src={ROOT+(brand ? logo(brand)+".webp" : "bebida.webp")} width={52} height={48} alt="" unoptimized />}
        <h2>{exact ? "Bebida encontrada" : options?.some((option) => option.line) ? "Escolha a versão e o tamanho" : brand ? "Escolha o tamanho" : "Escolha sua bebida"}</h2>
        {!brand && <p>Escolha a marca para ver os tamanhos.</p>}
      </div>
      {!options && <div className="pilot-menu-search-field pilot-drink-search">
        <Search size={16} aria-hidden="true" />
        <input ref={input} type="search" inputMode="search" aria-label="Buscar bebida" placeholder="Buscar bebida" value={query} onChange={(event) => setQuery(event.target.value)} />
        {query && <button type="button" aria-label="Limpar busca de bebidas" onClick={() => { setQuery(""); input.current?.focus(); }}>×</button>}
      </div>}
      {options ? options.map((option) => row(option, [option.label || option.item?.name, option.line].filter(Boolean).join(" · "))) :
        shown.length ? shown.map(([name, choices]) => drinkGrid(name, choices).length === 1 ? row(choices[0], name, choices[0].label) :
          <button type="button" className="opt pilot-drink-row pilot-drink-brand" key={name} onClick={() => { setSelected(name); window.scrollTo(0, 0); }}>
            {art(choices.find((option) => option.available)?.item ?? choices[0].item, name)}
            <div className="opt-body"><div className="opt-title">{name}</div>{!choices.some((option) => option.available) && <div className="opt-desc">Indisponível</div>}</div>
            <ChevronRight size={19} className="pilot-drink-next" aria-hidden="true" />
          </button>) : <p className="flavor-search-empty">Nenhuma bebida encontrada.</p>}
    </section>
  );
}
