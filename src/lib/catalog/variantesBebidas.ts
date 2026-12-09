type Parts = { brand: string; line: string; label: string; ml: number };
export type Option<T> = Parts & { item: T | null; available: boolean };
const clean = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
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

// As opções da vitrine continuam sem SKU, preço e botão de compra.
export const idBebidaControleInterno = (nome: string) => clean(nome).toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function bebidasControleInterno(items: { name: string }[]) {
  return opcoesBebidasSemCadastro(items).map(nome => ({ nome, id: idBebidaControleInterno(nome) }));
}
