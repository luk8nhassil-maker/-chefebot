// Pacote ChefBot — área 8/12: Preços (FUNÇÃO NASCE DESLIGADA).
//
// Regra dura do Lucas: a função de responder preço novo no WhatsApp fica
// DESLIGADA até ele mandar ligar. Por isso `PRECOS_WHATSAPP_HABILITADO`
// nasce `false` e `responderPrecoWhatsApp` devolve `null` com a flag
// desligada — `null` = "não mexe em nada, segue o comportamento atual do
// robô". Nenhum arquivo compartilhado importa este módulo ainda; a
// integração (área 12/coordenador) só deve chamar passando a flag, e a
// flag só vira `true` por decisão do Lucas.
//
// Correções dos furos da auditoria 2026-12-30, por construção:
// - UMA fonte oficial por ID (`FontePrecos`), montada do catálogo oficial
//   2026 (src/lib/catalog/officialMenu2026.ts + pasteisAtualizados.ts).
//   Cardápio, WhatsApp e checkout devem ler preço SÓ daqui
//   (`precoOficialPorId`); atualizar um preço nesta fonte vale para os três.
// - Promoção só por ID oficial + preço oficial recalculado da fonte
//   (nunca o productId legado "pizza:G"/"lanche:<nome>" de promocoes.ts,
//   nunca preço gravado solto). Promoção inválida/expirada/esgotada não
//   aparece; sem promoção vigente o robô diz que não tem, nunca inventa.
// - Cupom não existe no sistema: responde que não há cupom ativo.
// - Esgotado por ID: avisa indisponível + alternativa disponível + link.
// - Responde SÓ o item perguntado (nada de despejar o cardápio inteiro),
//   sempre com o link oficial carregando o código do item (?item=<id>).
// - Ambiguidade confirma ANTES do preço (nunca escolhe tamanho/sabor/
//   produto em silêncio — ex.: "guaraná" sem tamanho, "macarronada" sem
//   tipo, "coca" sem tamanho, "hambúrguer" genérico).
// - Metade/meio a meio com a MESMA conta do checkout: categorias
//   diferentes = média dos dois preços do tamanho; mesma categoria =
//   maior preço. (Hoje bot.ts:getPizzaBasePrice usa sempre o maior —
//   divergência documentada no relatório da área.)
// - Mini: preço por sabor, sem borda e sem adicional (nunca preço zero
//   de borda, nunca preço fixo de mini). Especial não tem Mini.
// - Macarronada: tipo (carne/frango) + tamanho G/M/P/PP, adicional
//   bacon OU ovo, no máximo 1 (nunca soma os dois, nunca preço zero).
//
// Módulo puro: sem Redis, sem rede, sem relógio escondido (o "agora" das
// promoções entra por parâmetro). Preços sempre em centavos inteiros.
import {
  ACRESCIMO_LEITE_CENTS,
  BEBIDAS,
  CALZONE_FLAVORS,
  HAMBURGUERES,
  LANCHES_FIXOS,
  MACARRONADAS,
  MACARRONADA_ADICIONAL_GRUPO,
  PASTEL_FORNO_FLAVORS,
  PIZZA_ADDONS,
  PIZZA_BORDERS,
  PIZZA_FLAVORS,
  SUCOS,
  VITAMINAS,
  type MacarronadaSizeCode,
  type PizzaCategoryId,
  type PizzaSizeCode,
} from "../../catalog/officialMenu2026";
import { PASTEL_FEIRA_ATUAL } from "../../catalog/pasteisAtualizados";

/** Flag da função. NASCE DESLIGADA — só o Lucas manda ligar. */
export const PRECOS_WHATSAPP_HABILITADO = false;

export const LINK_OFICIAL_CARDAPIO = "https://chefedapizza.com.br/cardapio";

/** Link oficial com o código do item perguntado. */
export function linkOficialComCodigo(itemId?: string, base: string = LINK_OFICIAL_CARDAPIO): string {
  return itemId ? `${base}?item=${encodeURIComponent(itemId)}` : base;
}

// ---------------------------------------------------------------------------
// Fonte oficial única por ID
// ---------------------------------------------------------------------------

export type TipoItemPreco =
  | "pizza_sabor"
  | "calzone"
  | "pastel_forno"
  | "pastel_feira"
  | "hamburguer"
  | "lanche"
  | "macarronada"
  | "suco"
  | "vitamina"
  | "bebida"
  | "borda"
  | "adicional_pizza"
  | "adicional_macarronada";

export interface ItemPrecoOficial {
  /** ID estável do catálogo oficial (flavor-*, calzone-*, bebida-*...). */
  id: string;
  nome: string;
  tipo: TipoItemPreco;
  /** Só pizza_sabor: categoria que decide a conta da metade. */
  categoriaPizza?: PizzaCategoryId;
  /** Preço fixo (produto simples) em centavos. */
  precoCents?: number;
  /** Preço por tamanho em centavos (pizza P/M/G/F/MINI, macarronada
   *  G/M/P/PP, borda/adicional P/M/G/F). Ausência de um tamanho = esse
   *  tamanho NÃO existe para o item (ex.: Especial sem MINI) — nunca
   *  inventar nem cair para outro tamanho. */
  precosPorTamanhoCents?: Partial<Record<string, number>>;
  /** Grafias/apelidos do MESMO item (erro de escrita comum, apelido atual
   *  do bot). Apelido que serve para mais de um item vira confirmação,
   *  nunca escolha silenciosa. */
  aliases?: string[];
}

export interface FontePrecos {
  versao: number;
  itens: ItemPrecoOficial[];
  /** Acréscimo "com leite" do suco, em centavos (vitamina não herda). */
  acrescimoLeiteCents: number;
}

// Apelidos atuais do bot (bot.ts APELIDOS_SABOR) re-mapeados para IDs
// oficiais, corrigindo os que escolhiam em silêncio: "coca" NÃO vira lata,
// "macarronada" NÃO vira carne, "hambúrguer" NÃO vira X-Burguer — esses
// entram como alias de TODOS os candidatos e geram confirmação.
const ALIASES_POR_ID: Record<string, string[]> = {
  "flavor-4-queijos": ["quatro queijos", "4 queijo", "quatro queijo"],
  "flavor-3-queijos": ["tres queijos", "3 queijo", "tres queijo"],
  "flavor-mussarela": ["mucarela", "muzarela", "muzzarela", "mozarela", "mucarella", "mussarella", "mozzarela", "musarela"],
  "flavor-romeu-e-julieta": ["romeu julieta"],
  "flavor-calabresa": ["calabreza"],
  "flavor-portuguesa": ["portugesa"],
  "flavor-frango-com-chedder": ["frango com cheddar", "frango cheddar"],
  "flavor-frango-catupiry-original": ["frango catupiry", "frango com catupiry", "frango catupiri"],
  "hamburguer-x-bacon": ["xbacon", "x bacon", "burguer bacon"],
  "hamburguer-x-tudo": ["xtudo", "x tudo", "burguer tudo", "burguer completo"],
  "hamburguer-x-burguer": ["x burguer", "burguer simples"],
  "hamburguer-x-salada": ["x salada"],
  "hamburguer-x-calabresa": ["x calabresa"],
  "lanche-porcao-de-batatas": ["batata frita", "batatas fritas", "porcao batata", "porcao de batata"],
  "lanche-coxinha-de-frango": ["coxinha"],
  "bebida-pepsi-lata": ["pepsi"],
  "bebida-cerveja-long-neck": ["cerveja", "long neck", "longneck"],
  "bebida-agua-sem-gas": ["agua", "agua mineral", "aguinha"],
  "bebida-agua-com-gas": ["agua gasosa", "agua com gas"],
  "suco-abacaxi-com-hortela": ["abacaxi com hortela", "abacaxi hortela"],
  "vitamina-de-banana": ["vitamina banana"],
};

/** Monta a fonte oficial a partir do catálogo 2026 (única leitura dele). */
export function montarFontePrecosOficial(): FontePrecos {
  const itens: ItemPrecoOficial[] = [];
  const add = (item: ItemPrecoOficial) => {
    const aliases = ALIASES_POR_ID[item.id];
    itens.push(aliases ? { ...item, aliases: [...(item.aliases ?? []), ...aliases] } : item);
  };

  for (const f of PIZZA_FLAVORS) {
    add({ id: f.id, nome: f.name, tipo: "pizza_sabor", categoriaPizza: f.category, precosPorTamanhoCents: { ...f.pricesBySizeCode }, aliases: f.aliases });
  }
  for (const f of CALZONE_FLAVORS) add({ id: f.id, nome: f.name, tipo: "calzone", precoCents: f.priceCents });
  for (const f of PASTEL_FORNO_FLAVORS) add({ id: f.id, nome: f.name, tipo: "pastel_forno", precoCents: f.priceCents });
  // Pastel de feira vigente é o de pasteisAtualizados.ts (recheios novos),
  // não o PASTEL_FEIRA_RECHEIOS antigo do officialMenu2026.
  for (const r of PASTEL_FEIRA_ATUAL.recheios) {
    add({ id: r.id, nome: r.name, tipo: "pastel_feira", precoCents: PASTEL_FEIRA_ATUAL.priceCents });
  }
  for (const p of HAMBURGUERES) add({ id: p.id, nome: p.name, tipo: "hamburguer", precoCents: p.priceCents });
  for (const p of LANCHES_FIXOS) add({ id: p.id, nome: p.name, tipo: "lanche", precoCents: p.priceCents });
  for (const m of MACARRONADAS) add({ id: m.id, nome: m.name, tipo: "macarronada", precosPorTamanhoCents: { ...m.pricesBySizeCode } });
  for (const s of SUCOS) add({ id: s.id, nome: s.name, tipo: "suco", precoCents: s.priceCents });
  for (const v of VITAMINAS) add({ id: v.id, nome: v.name, tipo: "vitamina", precoCents: v.priceCents });
  for (const b of BEBIDAS) add({ id: b.id, nome: b.name, tipo: "bebida", precoCents: b.priceCents });
  for (const b of PIZZA_BORDERS) add({ id: b.id, nome: b.label, tipo: "borda", precosPorTamanhoCents: { ...b.pricesBySizeCode } });
  for (const a of PIZZA_ADDONS) add({ id: a.id, nome: a.label, tipo: "adicional_pizza", precosPorTamanhoCents: { ...a.pricesBySizeCode } });
  for (const a of MACARRONADA_ADICIONAL_GRUPO.options) {
    add({ id: a.id, nome: a.label, tipo: "adicional_macarronada", precoCents: a.priceCents });
  }
  return { versao: 1, itens, acrescimoLeiteCents: ACRESCIMO_LEITE_CENTS };
}

export const FONTE_PRECOS_OFICIAL: FontePrecos = montarFontePrecosOficial();

export function itemPorId(fonte: FontePrecos, id: string): ItemPrecoOficial | null {
  return fonte.itens.find((i) => i.id === id) ?? null;
}

export interface OpcoesPrecoOficial {
  /** Tamanho (pizza/macarronda/borda/adicional). Obrigatório quando o
   *  item é por tamanho — sem tamanho devolve null, nunca chuta. */
  tamanho?: string;
  /** Só suco: soma o acréscimo do leite da própria fonte. */
  comLeite?: boolean;
}

/**
 * Preço oficial por ID — a MESMA função que cardápio, WhatsApp e checkout
 * devem usar. `null` = combinação não existe (item desconhecido, tamanho
 * inexistente p/ o item, item por tamanho sem tamanho informado).
 * Nunca devolve 0 como preço de item pago.
 */
export function precoOficialPorId(fonte: FontePrecos, id: string, opcoes: OpcoesPrecoOficial = {}): number | null {
  const item = itemPorId(fonte, id);
  if (!item) return null;
  if (item.precosPorTamanhoCents) {
    if (!opcoes.tamanho) return null;
    const preco = item.precosPorTamanhoCents[opcoes.tamanho.toUpperCase()];
    // Centavos têm que ser inteiro finito: NaN/Infinity/quebrado = sem preço.
    return preco !== undefined && Number.isInteger(preco) && preco > 0 ? preco : null;
  }
  if (!Number.isInteger(item.precoCents) || item.precoCents! <= 0) return null;
  const leite = item.tipo === "suco" && opcoes.comLeite ? fonte.acrescimoLeiteCents : 0;
  if (!Number.isInteger(leite) || leite < 0) return null;
  return item.precoCents! + leite;
}

/**
 * Conta da metade/meio a meio — mesma do checkout: categorias diferentes
 * = média dos preços do tamanho; mesma categoria = maior preço.
 * `null` se algum sabor não existe nesse tamanho (ex.: Especial no Mini,
 * que nem meio a meio aceita).
 */
export function precoMetadeCents(
  fonte: FontePrecos,
  saborIdA: string,
  saborIdB: string,
  tamanho: PizzaSizeCode,
): number | null {
  if (tamanho === "MINI") return null;
  const a = itemPorId(fonte, saborIdA);
  const b = itemPorId(fonte, saborIdB);
  if (!a || !b || a.tipo !== "pizza_sabor" || b.tipo !== "pizza_sabor") return null;
  const pa = precoOficialPorId(fonte, saborIdA, { tamanho });
  const pb = precoOficialPorId(fonte, saborIdB, { tamanho });
  if (pa === null || pb === null) return null;
  return a.categoriaPizza !== b.categoriaPizza ? Math.round((pa + pb) / 2) : Math.max(pa, pb);
}

// ---------------------------------------------------------------------------
// Promoções públicas corrigidas — por ID oficial, preço oficial recalculado
// ---------------------------------------------------------------------------

export type TipoPromocaoOficial = "combo_fixed_price" | "buy_get_free" | "product_discount" | "custom_bundle";

export interface ItemPromocaoOficial {
  /** ID oficial da fonte (flavor-*, bebida-*, macarronada-*...). ID legado
   *  ("pizza:G", "lanche:<nome>") é inválido aqui de propósito. */
  itemId: string;
  quantidade: number;
  /** Obrigatório p/ item por tamanho (pizza/macarronda): promoção de
   *  pizza sem sabor+tamanho não tem preço oficial, logo é inválida. */
  tamanho?: string;
}

export interface PromocaoOficial {
  id: string;
  ativa: boolean;
  destaque?: boolean;
  titulo: string;
  descricao?: string;
  tipo: TipoPromocaoOficial;
  itens: ItemPromocaoOficial[];
  /** Brindes (preço zero p/ cliente), também por ID oficial. */
  gratis?: ItemPromocaoOficial[];
  /** combo/custom/product_discount: preço final em centavos. */
  precoPromocionalCents?: number;
  /** product_discount alternativo: desconto em centavos sobre o oficial. */
  descontoCents?: number;
  comecaEm?: string; // ISO
  terminaEm?: string; // ISO
}

function somaOficial(fonte: FontePrecos, itens: ItemPromocaoOficial[]): number | null {
  if (!Array.isArray(itens)) return null;
  let total = 0;
  for (const item of itens) {
    if (!item || typeof item !== "object") return null;
    if (!Number.isInteger(item.quantidade) || item.quantidade < 1) return null;
    if (typeof item.itemId !== "string") return null;
    const preco = precoOficialPorId(fonte, item.itemId, { tamanho: item.tamanho });
    if (preco === null) return null;
    total += preco * item.quantidade;
  }
  return Number.isInteger(total) && total > 0 ? total : null;
}

/** Preço original oficial da promoção (soma dos itens na fonte). */
export function precoOriginalPromocaoCents(fonte: FontePrecos, promo: PromocaoOficial): number | null {
  if (!promo || typeof promo !== "object") return null;
  return somaOficial(fonte, promo.itens ?? []);
}

/** Preço final da promoção, sempre derivado do preço oficial da fonte.
 *  Preço/desconto malformado (NaN, Infinity, centavo quebrado, <= 0)
 *  devolve `null` — nunca vira "R$ NaN" para o cliente. */
export function precoFinalPromocaoCents(fonte: FontePrecos, promo: PromocaoOficial): number | null {
  if (!promo || typeof promo !== "object") return null;
  const original = precoOriginalPromocaoCents(fonte, promo);
  if (original === null) return null;
  if (promo.tipo === "buy_get_free") return original;
  if (promo.tipo === "product_discount" && promo.descontoCents !== undefined) {
    if (!Number.isInteger(promo.descontoCents) || promo.descontoCents <= 0) return null;
    const final = original - promo.descontoCents;
    return Number.isInteger(final) && final > 0 ? final : null;
  }
  if (!Number.isInteger(promo.precoPromocionalCents) || promo.precoPromocionalCents! <= 0) return null;
  return promo.precoPromocionalCents!;
}

/** Erros que impedem a promoção de ser pública. Vazio = válida. */
export function validarPromocaoOficial(fonte: FontePrecos, promo: PromocaoOficial): string[] {
  const erros: string[] = [];
  // Dado legado torto (null, não-objeto) é inválido, nunca lança.
  if (!promo || typeof promo !== "object") return ["Promoção inválida."];
  if (typeof promo.titulo !== "string" || !promo.titulo.trim()) erros.push("Título é obrigatório.");
  if (!["combo_fixed_price", "buy_get_free", "product_discount", "custom_bundle"].includes(promo.tipo)) {
    erros.push("Tipo de promoção inválido.");
  }
  // Centavos têm que ser inteiro finito > 0 (NaN/Infinity/1000.5 rejeitados),
  // mesmo em campo que o tipo da promoção não usa no cálculo.
  if (promo.precoPromocionalCents !== undefined && (!Number.isInteger(promo.precoPromocionalCents) || promo.precoPromocionalCents <= 0)) {
    erros.push("Preço promocional precisa ser inteiro maior que zero (em centavos).");
  }
  if (promo.descontoCents !== undefined && (!Number.isInteger(promo.descontoCents) || promo.descontoCents <= 0)) {
    erros.push("Desconto precisa ser inteiro maior que zero (em centavos).");
  }
  if (!Array.isArray(promo.itens) || promo.itens.length < 1) erros.push("Promoção sem item principal.");
  if (promo.gratis !== undefined && !Array.isArray(promo.gratis)) erros.push("Itens grátis inválidos.");
  const itensValidos = Array.isArray(promo.itens) ? promo.itens : [];
  const gratisValidos = Array.isArray(promo.gratis) ? promo.gratis : [];
  for (const item of [...itensValidos, ...gratisValidos]) {
    if (!item || typeof item !== "object" || typeof item.itemId !== "string") {
      erros.push("Item de promoção inválido.");
      continue;
    }
    const oficial = itemPorId(fonte, item.itemId);
    if (!oficial) {
      erros.push(`Item não existe na fonte oficial: ${item.itemId}.`);
      continue;
    }
    if (oficial.precosPorTamanhoCents && !item.tamanho) {
      erros.push(`Item por tamanho sem tamanho na promoção: ${oficial.nome}.`);
    } else if (precoOficialPorId(fonte, item.itemId, { tamanho: item.tamanho }) === null) {
      erros.push(`Combinação item/tamanho não existe: ${oficial.nome} ${item.tamanho ?? ""}.`.trim());
    }
    if (!Number.isInteger(item.quantidade) || item.quantidade < 1) erros.push(`Quantidade inválida: ${oficial.nome}.`);
  }
  if (promo.tipo === "buy_get_free" && (!promo.gratis || promo.gratis.length < 1)) {
    erros.push("buy_get_free sem item grátis.");
  }
  const original = precoOriginalPromocaoCents(fonte, promo);
  const final = precoFinalPromocaoCents(fonte, promo);
  if (original === null || final === null) erros.push("Preço da promoção não calculável pela fonte oficial.");
  else {
    if (final <= 0) erros.push("Preço promocional precisa ser maior que zero.");
    if (promo.tipo !== "buy_get_free" && final >= original) {
      erros.push("Preço promocional precisa ser menor que o preço oficial.");
    }
  }
  for (const data of [promo.comecaEm, promo.terminaEm]) {
    if (data !== undefined && (typeof data !== "string" || Number.isNaN(Date.parse(data)))) erros.push(`Data inválida: ${data}.`);
  }
  if (promo.comecaEm && promo.terminaEm && Date.parse(promo.comecaEm) > Date.parse(promo.terminaEm)) {
    erros.push("Janela da promoção invertida.");
  }
  return erros;
}

export interface PromocaoPublica extends PromocaoOficial {
  precoOriginalCents: number;
  precoFinalCents: number;
}

/**
 * Promoções que podem ser mostradas: ativa + dentro da janela + válida na
 * fonte oficial + nenhum item (principal ou grátis) esgotado por ID.
 */
export function promocoesPublicasOficiais(
  fonte: FontePrecos,
  promocoes: PromocaoOficial[],
  esgotadosIds: ReadonlySet<string> | string[],
  agora: Date,
): PromocaoPublica[] {
  const esgotados = new Set(esgotadosIds ?? []);
  if (!agora || Number.isNaN(agora.getTime())) return [];
  // Fail-closed: item malformado/null na lista é ignorado, nunca lança
  // nem derruba a resposta das promoções boas.
  return (Array.isArray(promocoes) ? promocoes : [])
    .filter((p) => !!p && typeof p === "object" && p.ativa === true)
    .filter((p) => !p.comecaEm || Date.parse(p.comecaEm) <= agora.getTime())
    .filter((p) => !p.terminaEm || Date.parse(p.terminaEm) >= agora.getTime())
    .filter((p) => validarPromocaoOficial(fonte, p).length === 0)
    .filter((p) => [...p.itens, ...(p.gratis ?? [])].every((i) => !esgotados.has(i.itemId)))
    .map((p) => ({
      ...p,
      precoOriginalCents: precoOriginalPromocaoCents(fonte, p)!,
      precoFinalCents: precoFinalPromocaoCents(fonte, p)!,
    }))
    .sort((a, b) => Number(b.destaque ?? false) - Number(a.destaque ?? false));
}

// ---------------------------------------------------------------------------
// Resposta de preço no WhatsApp (só com a flag ligada pelo Lucas)
// ---------------------------------------------------------------------------

export interface ContextoPrecoWhatsApp {
  /** Flag da função. Sem passar, vale PRECOS_WHATSAPP_HABILITADO (false). */
  habilitado?: boolean;
  fonte?: FontePrecos;
  /** IDs oficiais esgotados agora (estoque por ID). */
  esgotadosIds?: ReadonlySet<string> | string[];
  promocoes?: PromocaoOficial[];
  agora?: Date;
  linkBase?: string;
}

export type TipoRespostaPreco =
  | "preco"
  | "confirmacao"
  | "indisponivel"
  | "promocao"
  | "sem_promocao"
  | "cupom"
  | "nao_reconhecido";

export interface RespostaPreco {
  tipo: TipoRespostaPreco;
  mensagem: string;
  itemIds: string[];
  /** Preço total respondido em centavos, quando há um preço único. */
  precoCents?: number;
  link: string;
}

function norm(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\d),(\d)/g, "$1.$2")
    // "+" de WhatsApp é "mais" (reauditoria 5): "+ 2 iguais" tem que
    // somar igual a "mais 2 iguais", nunca sumir na normalização e
    // virar só a base. Sinal de soma sem dono ("+ 2", "+ igual") cai
    // no resíduo e confirma a quantidade.
    .replace(/\+/g, " mais ")
    .replace(/[-/]/g, " ")
    .replace(/[^a-z0-9. ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reais(cents: number): string {
  return `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;
}

const ROTULO_TAMANHO_PIZZA: Record<PizzaSizeCode, string> = {
  F: "Família (F)",
  G: "Grande (G)",
  M: "Média (M)",
  P: "Pequena (P)",
  MINI: "Mini",
};
const ORDEM_TAMANHOS_PIZZA: PizzaSizeCode[] = ["MINI", "P", "M", "G", "F"];
const ROTULO_TAMANHO_MACARRONADA: Record<MacarronadaSizeCode, string> = {
  PP: "PP",
  P: "P",
  M: "M",
  G: "G",
};

interface Mencionado {
  item: ItemPrecoOficial;
  /** Trecho normalizado que casou (nome ou alias), p/ preferir o mais longo. */
  trecho: string;
  /** Posição no texto normalizado (com espaços nas pontas). */
  inicio: number;
}

/** Itens mencionados no texto (nome/alias como palavra inteira), sem
 *  sobreposição: o trecho mais longo vence ("calabresa suprema" nunca
 *  vira só "calabresa"; "frango com requeijão" nunca vira só "frango"). */
function itensMencionados(fonte: FontePrecos, n: string): Mencionado[] {
  const candidatos: { item: ItemPrecoOficial; trecho: string; inicio: number }[] = [];
  const texto = ` ${n} `;
  // Plural do nome do item é o mesmo item (reauditoria 17):
  // "cinco vitaminas de banana" precifica 5x o singular, igual a
  // "cinco sucos de cajá" — a cabeça do nome no plural ("vitaminas
  // de banana", "vitaminas banana") casa o mesmo ID, nunca confirma
  // o sabor à toa. Sem quantidade, plural vale o preço unitário,
  // como nos outros produtos.
  const pluralCabeca = (trecho: string): string => {
    const [cabeca, ...resto] = trecho.split(" ");
    let plural = cabeca;
    if (/el$/.test(cabeca)) plural = `${cabeca.slice(0, -2)}eis`;
    else if (/m$/.test(cabeca)) plural = `${cabeca.slice(0, -1)}ns`;
    else if (/[rz]$/.test(cabeca)) plural = `${cabeca}es`;
    else if (/[aeiou]$/.test(cabeca)) plural = `${cabeca}s`;
    return [plural, ...resto].join(" ");
  };
  for (const item of fonte.itens) {
    for (const nome of [item.nome, ...(item.aliases ?? [])]) {
      const singular = norm(nome);
      if (!singular) continue;
      for (const trecho of new Set([singular, pluralCabeca(singular)])) {
        // TODAS as ocorrências: "pizza de calabresa com adicional de
        // calabresa" cita o mesmo nome duas vezes, com papéis diferentes.
        let idx = texto.indexOf(` ${trecho} `);
        while (idx >= 0) {
          candidatos.push({ item, trecho, inicio: idx });
          idx = texto.indexOf(` ${trecho} `, idx + 1);
        }
      }
    }
  }
  candidatos.sort((a, b) => b.trecho.length - a.trecho.length || a.inicio - b.inicio);
  const escolhidos: typeof candidatos = [];
  for (const c of candidatos) {
    const fim = c.inicio + c.trecho.length;
    const sobrepoe = escolhidos.some((e) => c.inicio < e.inicio + e.trecho.length && fim > e.inicio);
    // Mesmo trecho casando itens diferentes (ex.: "frango" pizza/calzone)
    // NÃO é sobreposição a descartar: é ambiguidade a confirmar depois.
    const mesmoTrecho = escolhidos.some((e) => e.inicio === c.inicio && e.trecho === c.trecho);
    // Nome e alias idênticos do mesmo item na mesma posição = uma menção só.
    const duplicado = escolhidos.some((e) => e.item.id === c.item.id && e.inicio === c.inicio && e.trecho === c.trecho);
    if (!duplicado && (!sobrepoe || mesmoTrecho)) escolhidos.push(c);
  }
  return escolhidos
    .sort((a, b) => a.inicio - b.inicio)
    .map(({ item, trecho, inicio }) => ({ item, trecho, inicio }));
}

function levenshtein(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

/** Erro de escrita sem alias conhecido: só aceita vencedor claro; empate
 *  ou proximidade vira confirmação antes do preço. */
function fuzzyItens(fonte: FontePrecos, n: string): ItemPrecoOficial[] {
  // Palavra de contexto/produto/extra citada certinha não é erro de
  // escrita de sabor ("borda de cheddar" não vira "frango com chedder").
  const ignorar = new Set([
    "quanto", "custa", "pizza", "pizzas", "grande", "grandes", "media", "medias",
    "pequena", "pequenas", "familia", "borda", "bordas", "adicional", "adicionais",
    "metade", "macarronada", "calzone", "pastel", "hamburguer", "vitamina",
    ...fonte.itens
      .filter((i) => i.tipo === "borda" || i.tipo === "adicional_pizza" || i.tipo === "adicional_macarronada")
      .flatMap((i) => norm(i.nome).split(" ")),
  ]);
  const palavras = n.split(" ").filter((p) => p.length >= 5 && !ignorar.has(p));
  if (palavras.length === 0) return [];
  const placar = new Map<string, { item: ItemPrecoOficial; dist: number }>();
  for (const item of fonte.itens) {
    for (const nome of [item.nome, ...(item.aliases ?? [])]) {
      for (const alvo of norm(nome).split(" ")) {
        if (alvo.length < 5) continue;
        for (const palavra of palavras) {
          const dist = levenshtein(palavra, alvo);
          const tol = alvo.length <= 6 ? 1 : 2;
          if (dist > 0 && dist <= tol) {
            const atual = placar.get(item.id);
            if (!atual || dist < atual.dist) placar.set(item.id, { item, dist });
          }
        }
      }
    }
  }
  const ordenado = [...placar.values()].sort((a, b) => a.dist - b.dist);
  if (ordenado.length === 0) return [];
  const melhor = ordenado[0].dist;
  return ordenado.filter((o) => o.dist === melhor).map((o) => o.item);
}

function tamanhoPizzaMencionado(n: string): PizzaSizeCode | null {
  // Plural é frase normal de WhatsApp: "pizzas grandes/médias/pequenas".
  if (/\bminis?\b|\bmines?\b/.test(n)) return "MINI";
  if (/\bfamilias?\b|\bfamiliar(?:es)?\b/.test(n) || /\b(tamanho|pizzas?) f\b/.test(n)) return "F";
  if (/\bgrandes?\b/.test(n) || /\b(tamanho|pizzas?) g\b/.test(n)) return "G";
  if (/\bmedias?\b|\bmedios?\b/.test(n) || /\b(tamanho|pizzas?) m\b/.test(n)) return "M";
  if (/\bpequenas?\b|\bpequenos?\b/.test(n) || /\b(tamanho|pizzas?) p\b/.test(n)) return "P";
  const codigoFinal = n.match(/\b(f|g|m|p)$/);
  if (codigoFinal) return codigoFinal[1].toUpperCase() as PizzaSizeCode;
  return null;
}

function tamanhoMacarronadaMencionado(n: string): MacarronadaSizeCode | "AMBIGUO_P_PP" | null {
  if (/\bpp\b/.test(n)) return "PP";
  if (/\bgrandes?\b/.test(n) || /\b(tamanho|macarronadas?) g\b/.test(n) || /\bg\b/.test(n)) return "G";
  if (/\bmedias?\b|\bmedios?\b/.test(n) || /\b(tamanho|macarronadas?) m\b/.test(n) || /\bm\b/.test(n)) return "M";
  if (/\b(tamanho|macarronadas?) p\b/.test(n) || /\bp\b/.test(n)) return "P";
  // "pequena" na macarronada pode ser P ou PP: confirma, nunca chuta.
  if (/\bpequenas?\b|\bpequenos?\b/.test(n)) return "AMBIGUO_P_PP";
  return null;
}

const QTD_PALAVRA: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
  seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  // Acima de dez também é frase comum ("vinte pizzas" p/ festa):
  // nunca pode virar 1 em silêncio (reauditoria 2).
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15,
  dezesseis: 16, dezasseis: 16, dezessete: 17, dezassete: 17,
  dezoito: 18, dezenove: 19, dezanove: 19,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60,
  setenta: 70, oitenta: 80, noventa: 90, cem: 100,
  // Centena composta/parcial também não pode virar pedaço nem 1
  // (reauditoria 3): "cento e vinte" = 120 (não 20), "duzentas" = 200,
  // "mil" = 1000 (acima de 999 confirma, nunca 1).
  cento: 100,
  duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300,
  quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500,
  seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700,
  oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900,
};
const QTD_DEZENA = "vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa";
const QTD_UNIDADE = "um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove";
const QTD_TEEN =
  "dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezasseis|dezessete|dezassete|dezoito|dezenove|dezanove";
const QTD_CENTENA =
  "cem|cento|duzentos|duzentas|trezentos|trezentas|quatrocentos|quatrocentas|quinhentos|quinhentas|seiscentos|seiscentas|setecentos|setecentas|oitocentos|oitocentas|novecentos|novecentas";
/** Até 99: "vinte e duas", "quinze", "sete". */
const QTD_ATE_99 = `(?:(?:${QTD_DEZENA})(?:\\s+e\\s+(?:${QTD_UNIDADE}))?|${QTD_TEEN}|${QTD_UNIDADE})`;
/** Até 999: "cento e vinte", "trezentas e vinte e cinco", "duzentas". */
const QTD_ATE_999 = `(?:(?:${QTD_CENTENA})(?:\\s+e\\s+${QTD_ATE_99})?|${QTD_ATE_99})`;
/**
 * Quantidade por extenso inteira, inclusive milhar composto
 * ("mil e duzentas", "dois mil e quinhentas"): o trecho TODO casa
 * antes do produto, nunca só o pedaço final ("vinte" de
 * "cento e vinte") nem nada (virando 1).
 */
const QTD_EXTENSO = `(?:(?:${QTD_ATE_999}\\s+)?mil(?:\\s+(?:e\\s+)?${QTD_ATE_999})?|${QTD_ATE_999})`;

function valorQuantidade(trecho: string): number {
  if (/^\d+$/.test(trecho)) return parseInt(trecho, 10);
  const somaPartes = (parte: string) =>
    parte
      .split(/\s+/)
      .filter((palavra) => palavra && palavra !== "e")
      .reduce((soma, palavra) => soma + (QTD_PALAVRA[palavra] ?? 0), 0);
  const [antesMil, ...depoisMil] = trecho.split(/\bmil\b/);
  if (depoisMil.length === 0) return somaPartes(trecho);
  const multiplicador = somaPartes(antesMil) || 1;
  return multiplicador * 1000 + somaPartes(depoisMil.join(" "));
}

const PRODUTO_QTD =
  "pizzas?|macarronadas?|calzones?|pasteis|pastel|hamburguer(?:es)?|sucos?|vitaminas?|coxinhas?|lanches?|bebidas?|refrigerantes?|refris?|latas?|garrafas?|cervejas?";

/** Quantidade do item perguntado, em qualquer posição comum da frase:
 *  "2 x-tudo...", "quanto custa 2 pizzas grandes...", "duas pizzas...",
 *  "vinte pizzas...", "uma dúzia de pizzas...", "20x pizzas...".
 *  Só conta número colado num produto (não confunde "4 queijos"/"2l"). */
/** Quantidade negada/cancelada não conta: "não quero 3 pizzas, quanto
 *  custa 2 pizzas..." é 2, nunca 3 nem conflito. */
function semQuantidadeNegada(n: string): string {
  return n.replace(
    new RegExp(
      `\\b(?:nao quero|nao queria|nao precisa|sem|esquece|ignora|desconsidera|exceto|menos|fora|cancela)\\s+(?:quantidade\\s+)?(?:\\d+|${QTD_EXTENSO})\\s+(?:${PRODUTO_QTD})\\b`,
      "g",
    ),
    " ",
  );
}

function quantidadeMencionada(nBruto: string): number {
  const n = semQuantidadeNegada(nBruto);
  // Formas comuns de WhatsApp nunca viram 1 em silêncio (reauditoria 4):
  // "quantidade: 3", "3 vezes a pizza", "pizza vezes 3", "um trio de
  // pizzas", "uma pizza e mais duas iguais" / "e outra igual".
  const baseAntesDoAditivo = (prefixo: string): number => {
    const explicita = prefixo.match(
      new RegExp(`\\b(?:quantidade|qtd|qtde|quant)\\s*(?:de\\s*)?(\\d+|${QTD_EXTENSO})\\b`),
    );
    if (explicita) return valorQuantidade(explicita[1]);
    const juntoBase = prefixo.match(
      new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s*(?:x\\s+|unidades?\\s+(?:de\\s+)?)?(?:${PRODUTO_QTD})\\b`),
    );
    return juntoBase ? Math.max(1, valorQuantidade(juntoBase[1])) : 1;
  };
  const aditivoIgual = n.match(
    new RegExp(
      `\\b(?:e\\s+)?(?:mais|acrescenta|acrescentar|adiciona|adicionar|inclui|incluir)\\s+(\\d+|${QTD_EXTENSO})\\s+(?:iguais|igual|dessas|dessa|desses|desse|mesmas|mesma|mesmos|mesmo)\\b`,
    ),
  );
  if (aditivoIgual && aditivoIgual.index !== undefined) {
    return baseAntesDoAditivo(n.slice(0, aditivoIgual.index)) + valorQuantidade(aditivoIgual[1]);
  }
  const outraIgual = n.match(
    new RegExp(`\\b(?:e\\s+)?(?:mais\\s+)?(outras|outra|outros|outro)(?:\\s+(\\d+|${QTD_EXTENSO}))?\\s+(?:iguais|igual)\\b`),
  );
  if (outraIgual && outraIgual.index !== undefined) {
    const extra = outraIgual[2] ? valorQuantidade(outraIgual[2]) : 1;
    return baseAntesDoAditivo(n.slice(0, outraIgual.index)) + extra;
  }
  const quantidadeExplicita = n.match(
    new RegExp(`\\b(?:quantidade|qtd|qtde|quant)\\s*(?:de\\s*)?(\\d+|${QTD_EXTENSO})\\b`),
  );
  if (quantidadeExplicita) return valorQuantidade(quantidadeExplicita[1]);
  const vezesProduto = n.match(
    new RegExp(
      `\\b(\\d+|${QTD_EXTENSO})\\s+vezes\\s+(?:a\\s+|o\\s+|as\\s+|os\\s+|uma?\\s+|uns\\s+|umas\\s+)?(?:${PRODUTO_QTD})\\b`,
    ),
  );
  if (vezesProduto) return valorQuantidade(vezesProduto[1]);
  const vezesDepois = n.match(new RegExp(`\\bvezes\\s+(\\d+|${QTD_EXTENSO})\\b`));
  if (vezesDepois && new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n)) {
    return valorQuantidade(vezesDepois[1]);
  }
  // "a pizza grande de calabresa duas vezes" (reauditoria 6): o
  // "N vezes" depois do produto multiplica igual a "N vezes a pizza",
  // nunca cobra 1 só. Extra dobrado ("com borda... duas vezes") já
  // confirmou antes em quantidadeExtraDobrada.
  const vezesAposProduto = n.match(new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s+vezes\\b`));
  if (
    vezesAposProduto &&
    vezesAposProduto.index !== undefined &&
    new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n.slice(0, vezesAposProduto.index))
  ) {
    return valorQuantidade(vezesAposProduto[1]);
  }
  const trio = n.match(
    new RegExp(
      `\\b(?:(\\d+|${QTD_EXTENSO})\\s+)?(trios|trio|duplas|dupla|quartetos|quarteto|quintetos|quinteto|trincas|trinca)\\s+de\\s+(?:${PRODUTO_QTD})\\b`,
    ),
  );
  if (trio) {
    const tamanhoGrupo = trio[2].startsWith("dupla")
      ? 2
      : trio[2].startsWith("quarteto")
        ? 4
        : trio[2].startsWith("quinteto")
          ? 5
          : 3;
    return (trio[1] ? valorQuantidade(trio[1]) : 1) * tamanhoGrupo;
  }
  // Dúzia: "uma dúzia de pizzas" = 12, "duas dúzias" = 24,
  // "meia dúzia de pizzas" = 6, "dúzia de pizzas" = 12.
  const meiaDuzia = n.match(new RegExp(`\\bmeia\\s+duzia\\s+de\\s+(?:${PRODUTO_QTD})\\b`));
  if (meiaDuzia) return 6;
  const duzia = n.match(
    new RegExp(`\\b(?:(\\d+|${QTD_EXTENSO})\\s+)?duzias?\\s+de\\s+(?:${PRODUTO_QTD})\\b`),
  );
  if (duzia) return (duzia[1] ? valorQuantidade(duzia[1]) : 1) * 12;
  // Par/cento/centena/dezena (reauditoria 3): "um par de pizzas" = 2,
  // "dois pares" = 4, "um cento de pizzas"/"uma centena" = 100,
  // "meio cento"/"meia centena" = 50, "uma dezena" = 10 — nunca 1.
  if (new RegExp(`\\b(?:meio\\s+cento|meia\\s+centena)\\s+de\\s+(?:${PRODUTO_QTD})\\b`).test(n)) return 50;
  if (new RegExp(`\\bmeia\\s+dezena\\s+de\\s+(?:${PRODUTO_QTD})\\b`).test(n)) return 5;
  const grupo = n.match(
    new RegExp(
      `\\b(?:(\\d+|${QTD_EXTENSO})\\s+)?(pares|par|centos?|centenas?|dezenas?)\\s+de\\s+(?:${PRODUTO_QTD})\\b`,
    ),
  );
  if (grupo) {
    const vezes = grupo[2].startsWith("par") ? 2 : grupo[2].startsWith("dezena") ? 10 : 100;
    return (grupo[1] ? valorQuantidade(grupo[1]) : 1) * vezes;
  }
  const junto = n.match(
    new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s*(?:x\\s+|unidades?\\s+(?:de\\s+)?)?(?:${PRODUTO_QTD})\\b`),
  );
  if (junto) return Math.max(1, valorQuantidade(junto[1]));
  const xAntes = n.match(new RegExp(`\\bx\\s*(\\d+)\\s+(?:${PRODUTO_QTD})\\b`));
  if (xAntes) return Math.max(1, parseInt(xAntes[1], 10));
  // "...pizzas grandes de calabresa, 20 unidades quanto custa?"
  // (também por extenso: "cento e vinte unidades").
  const unidades = n.match(new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s+unidades?\\b`));
  if (unidades && new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n)) {
    return Math.max(1, valorQuantidade(unidades[1]));
  }
  // "pizza grande de calabresa, quero 3" / "são 3" / "3 no total":
  // quantidade solta governada pelo pedido, nunca some virando 1.
  // ("quero 3 queijos" é sabor, não quantidade.)
  const queroQty = n.match(
    new RegExp(
      `\\b(?:quero|queria|preciso|manda|coloca|poe|bota|sao|total de)\\s+(\\d+|${QTD_EXTENSO})\\b(?!\\s+queijos?\\b)`,
    ),
  );
  if (queroQty && new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n)) {
    return valorQuantidade(queroQty[1]);
  }
  const noTotal = n.match(new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s+(?:no total|ao todo)\\b`));
  if (noTotal && new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n)) {
    return valorQuantidade(noTotal[1]);
  }
  const inicio = n.match(/^(\d+)\s+(?=[a-z])/);
  if (inicio) return Math.max(1, parseInt(inicio[1], 10));
  return 1;
}

/**
 * Palavra de quantidade que NÃO dá número fechado confirma, nunca vira
 * 1 em silêncio (reauditoria 3, regra geral): "algumas/várias/muitas
 * pizzas", "dezenas/centenas/milhares de pizzas", "um monte de pizzas",
 * "um milhão de pizzas". Só colada num produto/extra, p/ não apanhar
 * "muito obrigado"/"várias opções de sabor" fora de quantidade.
 */
function quantidadeDesconhecida(n: string): boolean {
  const alvo = `(?:${PRODUTO_QTD}|bordas?|adiciona(?:l|is)|extras?)`;
  if (
    new RegExp(
      `\\b(?:algumas|alguns|varias|varios|muitas|muitos|poucas|poucos|diversas|diversos|inumeras|inumeros|incontaveis|tantas|tantos|milhares|milhoes|bilhoes)\\s+(?:de\\s+)?${alvo}\\b`,
    ).test(n)
  ) {
    return true;
  }
  // Grupo no plural sem número ("dezenas/centenas/pares de pizzas") é
  // indefinido e confirma; com número ("três centenas", "dois pares")
  // multiplica certo em quantidadeMencionada.
  for (const m of n.matchAll(new RegExp(`\\b(?:dezenas|centenas|centos|pares)\\s+de\\s+${alvo}\\b`, "g"))) {
    const anterior = n.slice(0, m.index).trim().split(" ").pop() ?? "";
    if (!/^\d+$/.test(anterior) && !(anterior in QTD_PALAVRA) && anterior !== "meia" && anterior !== "meio") {
      return true;
    }
  }
  if (new RegExp(`\\b(?:um|uma)\\s+(?:milhao|bilhao|monte|montao|bocado|porrada|punhado)\\s+de\\s+${alvo}\\b`).test(n)) {
    return true;
  }
  if (new RegExp(`\\b(?:monte|montao|bocado)\\s+de\\s+${alvo}\\b`).test(n)) return true;
  // Grupo sem tamanho fechado ("um conjunto/kit/pacote de pizzas",
  // "trios de pizzas" no plural sem número) confirma, nunca vira 1
  // nem um grupo só (reauditoria 4).
  if (
    new RegExp(
      `\\b(?:um|uma|uns|umas)?\\s*(?:conjunto|conjuntos|kit|kits|pacote|pacotes|lote|lotes|caixa|caixas|agrupamento|agrupamentos)\\s+de\\s+${alvo}\\b`,
    ).test(n)
  ) {
    return true;
  }
  for (const m of n.matchAll(
    new RegExp(`\\b(?:trios|duplas|quartetos|quintetos|trincas)\\s+de\\s+${alvo}\\b`, "g"),
  )) {
    const anterior = n.slice(0, m.index).trim().split(" ").pop() ?? "";
    if (!/^\d+$/.test(anterior) && !(anterior in QTD_PALAVRA)) return true;
  }
  return false;
}

/**
 * Quantidade quebrada/negativa NUNCA vira outro número (reauditoria 2):
 * "1,5 pizza" não é 5 pizzas, "-2 pizzas" não é 2. Confirma antes do
 * preço. Decimal de tamanho ("guaraná 1,5l") e de dinheiro ("R$ 45,00")
 * não é quantidade.
 */
function quantidadeQuebrada(n: string, textoOriginal: string): boolean {
  if (/(?:^|[\s(])[-−–]\s*\d/.test(textoOriginal ?? "")) return true;
  // Hora colada no produto ("18:30 pizzas", "18 30 pizzas") não é
  // quantidade de 30: confirma, nunca cobra o segundo número calado
  // (reauditoria 12 — produto depois da hora decide, e aqui decide
  // confirmar).
  if (
    /\b(?:[01]?\d|2[0-3])[. ](?:[0-5]\d)h?\s+(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\b/.test(
      n,
    )
  ) {
    return true;
  }
  // Data/hora falada colada no produto ("03/03/27 pizzas",
  // "meio-dia e quinze pizzas") também confirma (reauditoria 13):
  // sem isto o contexto sai em pedaços e o último número vira
  // quantidade cobrada calada (27x/15x).
  if (
    /\b\d{1,2}\s*[/.]\s*\d{1,2}\s*[/.]\s*\d{2,4}\s+(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\b/i.test(
      textoOriginal ?? "",
    ) ||
    /\b(?:meio[- ]dia|meia[- ]noite)\s+e\s+(?:cinco|dez|quinze|vinte|trinta|quarenta|cinquenta|\d{1,2})(?:\s+e\s+cinco)?\s+(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\b/i.test(
      textoOriginal ?? "",
    )
  ) {
    return true;
  }
  // Hora falada colada no produto ("depois das oito pizzas",
  // "às dezenove pizzas", "até às oito pizzas") também confirma
  // (reauditoria 14): sem isto o marcador de hora sai como
  // vocabulário e o número da hora vira quantidade cobrada
  // calada (8x/19x). Sem marcador ("oito pizzas", "duas
  // pizzas") continua quantidade real multiplicando.
  // Hora falada COMPOSTA colada também confirma (reauditoria 15):
  // "às vinte e duas/três/uma pizzas" cobrava 2x/3x/1x calado porque
  // o contexto comia "às vinte" (backtracking) e sobrava a unidade
  // como quantidade. Por construção: marcador de hora + número
  // inteiro qualquer (composto inclusive, com e meia/minutos) +
  // produto é ambíguo e confirma; sem marcador "vinte e duas
  // pizzas" continua 22x e "às vinte e duas horas" precifica 1x.
  // O marcador fraco "a" sem acento com um/uma solto ("a uma
  // pizza") é artigo, não hora, e continua precificando.
  if (
    new RegExp(
      `\\b(?:(?:antes|depois) (?:das|da|do|de)|das|da|do|ate(?: (?:as|a))?|as) (?:\\d+|${QTD_EXTENSO})(?: horas?)?(?: e (?:meia|cinco|dez|quinze|vinte(?: e cinco)?|trinta(?: e cinco)?|quarenta(?: e cinco)?|cinquenta(?: e cinco)?|\\d{1,2}))?\\s+(?:${PRODUTO_QTD})\\b`,
    ).test(n) ||
    new RegExp(
      `\\ba (?:\\d+|(?:${QTD_DEZENA})(?: e (?:${QTD_UNIDADE}))?|${QTD_TEEN}|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)(?: horas?)?(?: e (?:meia|cinco|dez|quinze|vinte|trinta|quarenta|cinquenta|\\d{1,2}))?\\s+(?:${PRODUTO_QTD})\\b`,
    ).test(n)
  ) {
    return true;
  }
  // "1/2 pizza" é fração; data é contexto de tempo (reauditorias 10
  // e 11), não quantidade quebrada: "dia 25/12", "25/12",
  // "25/12/2026" (com ano), "01/01"/"12/10" (dd/mm preenchido) e
  // com preposição ("no 5/12"). Fração sem ano/preenchimento e sem
  // preposição continua confirmando. Marcador de tempo qualquer
  // antes da data também é data, não fração (reauditoria 20:
  // "todo 7/9", "a cada 7/9", "na véspera de 7/9", "depois de
  // 7/9" confirmavam citando quantidade quebrada), e data na
  // moldura antes do "vezes" idem ("7/9 duas vezes"); fração
  // colada no produto ("1/2 pizza", "duas vezes 1/2 pizza")
  // continua confirmando.
  for (const m of (textoOriginal ?? "").matchAll(/\b(\d+)\s*\/\s*(\d+)(?:\s*\/\s*(\d+))?\b/g)) {
    const antes = (textoOriginal ?? "").slice(Math.max(0, (m.index ?? 0) - 24), m.index ?? 0);
    const depois = (textoOriginal ?? "").slice(
      (m.index ?? 0) + m[0].length,
      (m.index ?? 0) + m[0].length + 24,
    );
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    // Data curta dos dois lados do intervalo é data, não fração
    // (reauditoria 25: "de 3/3 a 7/3" e "de 10/4 a 15/4"
    // confirmavam como quantidade quebrada, enquanto "de 25/12
    // a 27/12" precificava). Produto colado depois do segundo
    // lado continua confirmando, e fração sozinha ("1/2 pizza",
    // "3/4") idem: sem o outro lado do intervalo não é data.
    const antesLongo = (textoOriginal ?? "").slice(Math.max(0, (m.index ?? 0) - 40), m.index ?? 0);
    const produtoDepois =
      /^\s*(?:pizzas?|macarronadas?|calzones?|pastel|past[eé]is|sucos?|vitaminas?|hamb[uú]rgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\b/i;
    const ladoIntervalo =
      new RegExp(
        `^\\s*(?:a|ao|at[eé]|e)\\s+(?:dia\\s+)?\\d{1,2}\\s*\\/\\s*\\d{1,2}(?!\\s*(?:pizzas?|macarronadas?|calzones?|pastel|past[eé]is|sucos?|vitaminas?|hamb[uú]rgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\\b)`,
        "i",
      ).test(depois) ||
      (/\b\d{1,2}\s*\/\s*\d{1,2}\s+(?:a|ao|at[eé]|e)\s+(?:dia\s+)?$/i.test(antesLongo) &&
        !produtoDepois.test(depois));
    const data =
      dia >= 1 &&
      dia <= 31 &&
      mes >= 1 &&
      mes <= 12 &&
      (ladoIntervalo ||
        m[3] !== undefined ||
        /\b(?:dia|no|na|em|pra|para|pro|pras|pros|cada|todo|toda|todos|todas|durante|at[eé]|pelo|pela|pelos|pelas|v[eé]spera de|semana de|feriado de|antes de|depois de|dentro de)\s*$/i.test(
          antes,
        ) ||
        /^\s*(?:(?:duas|dois|tr[eê]s|quatro|cinco|\d+)\s+)?(?:vezes|vez|x)\b/i.test(depois) ||
        (/\b(?:vezes|vez)\s*$/i.test(antes) &&
          !/^\s*(?:pizzas?|macarronadas?|calzones?|pastel|past[eé]is|sucos?|vitaminas?|hamb[uú]rgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\b/i.test(
            depois,
          )) ||
        dia >= 13 ||
        (m[1].length === 2 && m[2].length === 2));
    if (!data) return true;
  }
  if (/\bmenos\s+(?:\d|um|uma|dois|duas|tres|quatro|cinco)\b/.test(n.replace(/\bpelo menos\b/g, ""))) {
    return true;
  }
  for (const m of n.matchAll(/\d+\.\d+/g)) {
    const antes = n.slice(Math.max(0, (m.index ?? 0) - 3), m.index ?? 0);
    const depois = n.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 8);
    if (/\br\s*$/.test(antes)) continue; // "r$ 45,00" citado
    if (/^\s*(?:l|ml|litros?)\b/.test(depois)) continue; // tamanho "1,5l"
    return true;
  }
  return false;
}

/**
 * Quantidade de EXTRA maior que 1 ("2 adicionais de bacon", "adicional
 * de bacon 2x", "adicional duplo de bacon", "duas bordas de cheddar")
 * nunca é cobrada como 1 em silêncio (reauditoria 2): confirma antes do
 * preço, porque não está provado que o checkout soma extra dobrado.
 * Quantidade do produto ("2 pizzas com borda", "2x pizza com borda")
 * NÃO cai aqui.
 */
function quantidadeExtraDobrada(fonte: FontePrecos, n: string): boolean {
  const maiorQueUm = `(?:[2-9]|\\d{2,}|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|duzentas|trezentos|trezentas|quatrocentos|quatrocentas|quinhentos|quinhentas|seiscentos|seiscentas|setecentos|setecentas|oitocentos|oitocentas|novecentos|novecentas|mil)`;
  const comando = "(?:bordas?|adiciona(?:l|is)|extras?)";
  // Composta também: "vinte e duas bordas", "cento e vinte adicionais".
  if (new RegExp(`\\b${maiorQueUm}(?:\\s+e\\s+\\w+){0,3}\\s*(?:x\\s*)?${comando}\\b`).test(n)) return true;
  if (new RegExp(`\\b(?:um\\s+par|dois\\s+pares|par)\\s+de\\s+${comando}\\b`).test(n)) return true;
  if (new RegExp(`\\bx\\s*(?:[2-9]|\\d{2,})\\s+${comando}\\b`).test(n)) return true;
  if (new RegExp(`\\b${comando}\\s+(?:duplo|dupla|triplo|tripla|dobrado|dobrada|em dobro)\\b`).test(n)) return true;
  if (new RegExp(`\\b(?:duplo|dupla|triplo|tripla)\\s+${comando}\\b`).test(n)) return true;
  // Nome do extra (inteiro ou 1ª palavra: "catupiry duplo") + dobro.
  const nomesExtra = [
    ...new Set(
      fonte.itens
        .filter((i) => i.tipo === "borda" || i.tipo === "adicional_pizza" || i.tipo === "adicional_macarronada")
        .flatMap((i) => {
          const nome = norm(i.nome);
          return [nome, nome.split(" ")[0]];
        })
        .filter((nome) => nome.length >= 4),
    ),
  ].sort((a, b) => b.length - a.length);
  const nomeExtra = `(?:${[...nomesExtra, "leite"].join("|")})`;
  if (new RegExp(`\\b${nomeExtra}\\s+(?:duplo|dupla|triplo|tripla|dobrado|dobrada|em dobro|dobro)\\b`).test(n)) return true;
  if (new RegExp(`\\b(?:o\\s+)?dobro\\s+de\\s+(?:${comando}|${nomeExtra})\\b`).test(n)) return true;
  if (new RegExp(`\\b${maiorQueUm}\\s+(?:bacons?|ovos?|leites?)\\b`).test(n)) return true;
  // "N vezes" do PRODUTO ("3 vezes a pizza com borda", "pizza vezes 3
  // com borda") multiplica o produto inteiro, não é extra dobrado;
  // "vezes" depois do extra ("adicional de bacon duas vezes") confirma.
  const vezesMatch = n.match(/\b(?:duas|dois|2|tres|3|quatro|4|cinco|5)\s+vezes\b|\bvezes\s+(?:duas|dois|2|tres|3|quatro|4|cinco|5)\b/);
  if (vezesMatch && vezesMatch.index !== undefined && new RegExp(`\\b${comando}\\b`).test(n)) {
    const vezesDoProduto =
      new RegExp(
        `\\b(?:\\d+|${QTD_EXTENSO})\\s+vezes\\s+(?:a\\s+|o\\s+|as\\s+|os\\s+|uma?\\s+)?(?:${PRODUTO_QTD})\\b`,
      ).test(n) ||
      (/\bvezes\s+(?:\d+|duas|dois|tres|quatro|cinco)\b/.test(n) &&
        (n.search(new RegExp(`\\b${comando}\\b`)) > vezesMatch.index ||
          !new RegExp(`\\b${comando}\\b`).test(n.slice(0, vezesMatch.index))));
    if (!vezesDoProduto) return true;
  }
  // "adicional de bacon 2x" / "borda de cheddar x2": o Nx não está
  // colado no produto, então é do extra — nunca some.
  const temComando = new RegExp(`\\b${comando}\\b`).test(n);
  const temNomeExtra = new RegExp(`\\b${nomeExtra}\\b`).test(n);
  if (temComando || temNomeExtra) {
    for (const m of n.matchAll(/\b(\d+)\s*x\b|\bx\s*(\d+)\b/g)) {
      const q = parseInt(m[1] ?? m[2], 10);
      if (q <= 1) continue;
      const depois = n.slice((m.index ?? 0) + m[0].length).trimStart();
      if (new RegExp(`^(?:${PRODUTO_QTD})\\b`).test(depois)) continue; // "2x pizza com borda"
      return true;
    }
  }
  return false;
}

/**
 * Autocorreção de QUANTIDADE confirma qual vale, em algarismo igual
 * por extenso (reauditoria 4): "2 pizzas grandes de calabresa, não,
 * 3?" nunca cobra as 2 recusadas nem perde o sabor. Vale p/ marcador
 * de correção (não/ops/digo/na verdade/quer dizer/melhor/troca pra/
 * muda pra) seguido de quantidade solta ou colada no produto.
 */
function correcaoQuantidade(nOriginal: string): { antes: number; depois: number } | null {
  const emVezDe = nOriginal.match(
    new RegExp(
      `\\bem vez de\\s+(\\d+|${QTD_EXTENSO})\\b.*?(\\d+|${QTD_EXTENSO})\\s+(?:${PRODUTO_QTD})\\b`,
    ),
  );
  if (emVezDe) {
    const antes = valorQuantidade(emVezDe[1]);
    const depois = valorQuantidade(emVezDe[2]);
    if (antes !== depois) return { antes, depois };
  }
  const trocaDe = nOriginal.match(
    new RegExp(
      `\\b(?:troca|muda)(?:r)?\\s+de\\s+(\\d+|${QTD_EXTENSO})\\s+(?:pra|para)\\s+(\\d+|${QTD_EXTENSO})\\b`,
    ),
  );
  if (trocaDe) {
    const antes = valorQuantidade(trocaDe[1]);
    const depois = valorQuantidade(trocaDe[2]);
    if (antes !== depois) return { antes, depois };
  }
  const marcador =
    /\b(?:nao|na verdade|digo|ops|perdao|quer dizer|melhor|troca pra|troca para|muda pra|muda para|corrigindo|retificando|alias)\b/g;
  for (const m of nOriginal.matchAll(marcador)) {
    const resto = nOriginal.slice((m.index ?? 0) + m[0].length).trimStart();
    const qtd = resto.match(new RegExp(`^(\\d+|${QTD_EXTENSO})\\b`));
    if (!qtd) continue;
    const depoisQtd = resto.slice(qtd[0].length).trimStart();
    // "não, 3 queijos" / "não, 2 litros" é sabor/tamanho, não quantidade.
    if (/^(?:queijos?|litros?|l|ml)\b/.test(depoisQtd)) continue;
    const depois = valorQuantidade(qtd[1]);
    const antesTexto = nOriginal.slice(0, m.index ?? 0);
    const sinaisAntes = sinaisQuantidade(antesTexto);
    const antes =
      sinaisAntes.length > 0
        ? sinaisAntes[sinaisAntes.length - 1]
        : new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(antesTexto)
          ? 1
          : null;
    if (antes === null) continue;
    if (antes !== depois) return { antes, depois };
  }
  return null;
}

/** Sinais de quantidade fechados na frase (p/ conflito: dois sinais
 *  diferentes confirmam, nunca o primeiro ganha em silêncio). */
function sinaisQuantidade(nBruto: string): number[] {
  const n = semQuantidadeNegada(nBruto);
  const sinais: number[] = [];
  const add = (valor: number) => {
    if (Number.isFinite(valor)) sinais.push(valor);
  };
  for (const m of n.matchAll(
    new RegExp(`\\b(?:quantidade|qtd|qtde|quant)\\s*(?:de\\s*)?(\\d+|${QTD_EXTENSO})\\b`, "g"),
  )) {
    add(valorQuantidade(m[1]));
  }
  for (const m of n.matchAll(
    new RegExp(
      `\\b(\\d+|${QTD_EXTENSO})\\s+vezes\\s+(?:a\\s+|o\\s+|as\\s+|os\\s+|uma?\\s+)?(?:${PRODUTO_QTD})\\b`,
      "g",
    ),
  )) {
    add(valorQuantidade(m[1]));
  }
  if (new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n)) {
    for (const m of n.matchAll(new RegExp(`\\bvezes\\s+(\\d+|${QTD_EXTENSO})\\b`, "g"))) {
      add(valorQuantidade(m[1]));
    }
    // "pizza... duas vezes": sinal igual ao "duas vezes a pizza"
    // (reauditoria 6) — conflita com outra quantidade citada.
    for (const m of n.matchAll(new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s+vezes\\b`, "g"))) {
      if (new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n.slice(0, m.index))) {
        add(valorQuantidade(m[1]));
      }
    }
  }
  for (const m of n.matchAll(
    new RegExp(
      `\\b(?:(\\d+|${QTD_EXTENSO})\\s+)?(trios|trio|duplas|dupla|quartetos|quarteto|quintetos|quinteto|trincas|trinca)\\s+de\\s+(?:${PRODUTO_QTD})\\b`,
      "g",
    ),
  )) {
    const tamanhoGrupo = m[2].startsWith("dupla") ? 2 : m[2].startsWith("quarteto") ? 4 : m[2].startsWith("quinteto") ? 5 : 3;
    add((m[1] ? valorQuantidade(m[1]) : 1) * tamanhoGrupo);
  }
  for (const m of n.matchAll(
    new RegExp(`\\b(?:(\\d+|${QTD_EXTENSO})\\s+)?duzias?\\s+de\\s+(?:${PRODUTO_QTD})\\b`, "g"),
  )) {
    const anterior = n.slice(0, m.index).trim().split(" ").pop() ?? "";
    if (anterior === "meia" || anterior === "meio") add(6);
    else add((m[1] ? valorQuantidade(m[1]) : 1) * 12);
  }
  for (const m of n.matchAll(
    new RegExp(
      `\\b(?:(\\d+|${QTD_EXTENSO})\\s+)?(pares|par|centos?|centenas?|dezenas?)\\s+de\\s+(?:${PRODUTO_QTD})\\b`,
      "g",
    ),
  )) {
    const vezes = m[2].startsWith("par") ? 2 : m[2].startsWith("dezena") ? 10 : 100;
    const anterior = n.slice(0, m.index).trim().split(" ").pop() ?? "";
    if (anterior === "meia" || anterior === "meio") add(vezes / 2);
    else add((m[1] ? valorQuantidade(m[1]) : 1) * vezes);
  }
  for (const m of n.matchAll(
    new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s*(?:x\\s+|unidades?\\s+(?:de\\s+)?)?(?:${PRODUTO_QTD})\\b`, "g"),
  )) {
    add(Math.max(1, valorQuantidade(m[1])));
  }
  if (new RegExp(`\\b(?:${PRODUTO_QTD})\\b`).test(n)) {
    for (const m of n.matchAll(new RegExp(`\\b(\\d+|${QTD_EXTENSO})\\s+unidades?\\b`, "g"))) {
      add(Math.max(1, valorQuantidade(m[1])));
    }
    for (const m of n.matchAll(
      new RegExp(
        `\\b(?:quero|queria|preciso|manda|coloca|poe|bota|sao|total de)\\s+(\\d+|${QTD_EXTENSO})\\b(?!\\s+queijos?\\b)`,
        "g",
      ),
    )) {
      add(valorQuantidade(m[1]));
    }
  }
  return sinais;
}

/**
 * Resíduo de texto NÃO explicado depois do parse (reauditoria 4,
 * correção estrutural): segundo item citado e não resolvido confirma
 * em qualquer posição — "e uma sobremesa/doce/latinha/sorvete/
 * acompanhamento", "e algo pra beber", "sobremesa e uma pizza...",
 * "pizza... com sobremesa" — sem lista de sinônimos de item: o que
 * sobra fora de item reconhecido, produto/tamanho/extra, quantidade
 * resolvida, intenção e contexto comum é resíduo e confirma, nunca
 * some da conta cobrando só o primeiro item. Quantidade solta não
 * resolvida ("pizza..., 3", "e mais uma", "e outra") também é
 * resíduo: sinal de quantidade sem dono confirma, nunca vira 1.
 */
function residuoNaoExplicado(n: string, mencionados: Mencionado[]): string[] {
  const tokens = n.split(" ").filter(Boolean);
  if (tokens.length === 0) return [];
  const explicado = tokens.map(() => false);
  const offsets: number[] = [];
  let pos = 0;
  for (const token of tokens) {
    offsets.push(n.indexOf(token, pos));
    pos = offsets[offsets.length - 1] + token.length;
  }
  const explicarTrecho = (inicio: number, fim: number) => {
    tokens.forEach((token, i) => {
      if (offsets[i] < fim && offsets[i] + token.length > inicio) explicado[i] = true;
    });
  };
  for (const m of mencionados) explicarTrecho(m.inicio, m.inicio + m.trecho.length);
  const tokenMencionado = [...explicado];
  const tiposMencionadosPorToken: string[][] = tokens.map(() => []);
  for (const m of mencionados) {
    tokens.forEach((token, i) => {
      if (offsets[i] < m.inicio + m.trecho.length && offsets[i] + token.length > m.inicio) {
        tiposMencionadosPorToken[i].push(m.item.tipo);
      }
    });
  }

  const VOCABULARIO = new Set(
    (
      "quanto quantos quanta quantas custa custando custar custava custou custam valor preco precos qual quais sai sair fica ficar cobra cobram vale valendo ta esta estao tem tinha " +
      "oi ola opa eai boa bom noite dia tarde manha obrigado obrigada valeu favor por me te se eu voce voces vcs ai ne ja ainda hoje agora amanha cedo " +
      "quero queria gostaria preciso precisava manda mandar coloca colocar poe bota botar peco pede pedem pedimos pedir pedindo compra comprar leva levar traz trazer pode poderia consegue ajuda ajudar fala falar diz dizer sabe saber informa informar passa passar mostra mostrar confirma confirmar acrescenta acrescentar adiciona adicionar inclui incluir junto junta acompanhada acompanhado acompanhando acompanhar " +
      "a o as os um uma uns umas de do da dos das na no nas nos em pra para pro com sem e ou que ao aos pelo pela pelos pelas esse essa esses essas este estes estas isso aquilo aqui ali la ca meu minha seu sua " +
      "pizza pizzas macarronada macarronadas macarrao macarroes calzone calzones pastel pasteis hamburguer hamburgueres hamburgues burguer burguers suco sucos vitamina vitaminas bebida bebidas refrigerante refrigerantes refri refris lanche lanches borda bordas adicional adicionais extra extras sabor sabores recheio recheios tamanho tamanhos forno feira leite metade metades meio meia meias " +
      "grande grandes media medias medio medios pequena pequenas pequeno pequenos familia familias familiar familiares mini minis mine mines g m p f pp " +
      "recheada recheado caprichada caprichado gelada gelado quente bem tradicional tradicionais especial especiais mal passada passado " +
      "entrega entregar entregam entregue retirada retirar balcao viagem domicilio casa cardapio menu link site aplicativo app " +
      "esquece esquecer desconsidera desconsiderar ignora ignorar cancela cancelar remove remover exclui excluir descarta descartar anula anular elimina eliminar dispensa dispensar tira tirar retira retirar " +
      "mesmo mesma mesmos mesmas so apenas tambem tudo todo toda todos todas nada nenhum nenhuma qualquer algum alguma alguns algumas ser eh sao era foi vai vem vou vamos quer querem " +
      "reais real centavos dinheiro pagamento pagar pago pix cartao horario horas hora minutos minuto opcao opcoes tipo tipos"
    ).split(" "),
  );
  tokens.forEach((token, i) => {
    if (VOCABULARIO.has(token)) explicado[i] = true;
  });

  // Expressões de quantidade resolvidas explicam os tokens delas.
  const padroesQuantidade = [
    new RegExp(
      `\\b(?:mais|acrescenta|acrescentar|adiciona|adicionar|inclui|incluir)\\s+(?:\\d+|${QTD_EXTENSO})\\s+(?:iguais|igual|dessas|dessa|desses|desse|mesmas|mesma|mesmos|mesmo)\\b`,
      "g",
    ),
    new RegExp(
      `\\b(?:mais\\s+)?(?:outras|outra|outros|outro)(?:\\s+(?:\\d+|${QTD_EXTENSO}))?\\s+(?:iguais|igual)\\b`,
      "g",
    ),
    new RegExp(`\\b(?:quantidade|qtd|qtde|quant)\\s*(?:de\\s*)?(?:\\d+|${QTD_EXTENSO})\\b`, "g"),
    new RegExp(
      `\\b(?:\\d+|${QTD_EXTENSO})\\s+vezes\\s+(?:a\\s+|o\\s+|as\\s+|os\\s+|uma?\\s+)?(?:${PRODUTO_QTD})\\b`,
      "g",
    ),
    new RegExp(`\\bvezes\\s+(?:\\d+|${QTD_EXTENSO})\\b`, "g"),
    new RegExp(
      `\\b(?:(?:\\d+|${QTD_EXTENSO})\\s+)?(?:trios|trio|duplas|dupla|quartetos|quarteto|quintetos|quinteto|trincas|trinca|duzias|duzia|pares|par|centos|cento|centenas|centena|dezenas|dezena)\\s+de\\s+(?:${PRODUTO_QTD})\\b`,
      "g",
    ),
    new RegExp(`\\b(?:\\d+|${QTD_EXTENSO})\\s+unidades?\\b`, "g"),
    new RegExp(
      `\\b(?:quero|queria|preciso|manda|coloca|poe|bota|sao|total de)\\s+(?:\\d+|${QTD_EXTENSO})\\b(?!\\s+queijos?\\b)`,
      "g",
    ),
    new RegExp(`\\b(?:\\d+|${QTD_EXTENSO})\\s+(?:no total|ao todo)\\b`, "g"),
    // Composta inteira colada no produto: "cento e vinte pizzas".
    // Recipiente sozinho ("uma lata/garrafa") é segundo item, não
    // quantidade do principal: fica como resíduo e confirma.
    // "N iguais" SEM sinal de soma ("pizza... 2 iguais") NÃO entra
    // aqui (reauditoria 5): quem soma é "mais/+ N iguais" acima;
    // sem o sinal, "iguais" sobra como resíduo e confirma a
    // quantidade, nunca cobra só a base em silêncio.
    new RegExp(
      `\\b(?:\\d+|${QTD_EXTENSO})\\s*(?:x\\s+)?(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|hamburguer(?:es)?|sucos?|vitaminas?|coxinhas?|lanches?|bebidas?|refrigerantes?|refris?|cervejas?|unidades?|vezes)\\b`,
      "g",
    ),
  ];
  for (const padrao of padroesQuantidade) {
    for (const m of n.matchAll(padrao)) {
      explicarTrecho(m.index ?? 0, (m.index ?? 0) + m[0].length);
    }
  }

  // Número só é explicado colado no que ele quantifica; solto, é
  // resíduo e confirma ("pizza grande de calabresa, 3").
  const ehQtd = (token: string) =>
    /^\d+$/.test(token) || token in QTD_PALAVRA || token === "mil" || /^\d+x$/.test(token) || /^x\d+$/.test(token);
  const alvoQtd =
    /^(pizzas?|macarronadas?|macarrao|calzones?|pasteis|pastel|hamburguer(?:es)?|sucos?|vitaminas?|coxinhas?|lanches?|bebidas?|refrigerantes?|refris?|cervejas?|bordas?|adiciona(?:l|is)|extras?|duzias?|trios?|duplas?|quartetos?|quintetos?|trincas?|pares|par|centos?|centenas?|dezenas?|unidades?|iguais|igual|vezes|queijos?|litros?|l|ml)$/;
  tokens.forEach((token, i) => {
    if (!ehQtd(token) || explicado[i]) return;
    const anterior = tokens[i - 1] ?? "";
    const seguinte = tokens[i + 1] ?? "";
    if (
      alvoQtd.test(seguinte) ||
      tokenMencionado[i + 1] === true ||
      /^(quantidade|qtd|qtde|quant|vezes|x|quero|queria|preciso|manda|coloca|poe|bota|sao|total)$/.test(anterior) ||
      (seguinte === "x" && (alvoQtd.test(tokens[i + 2] ?? "") || tokenMencionado[i + 2] === true))
    ) {
      explicado[i] = true;
    }
  });
  // Propaga pela composta: "cento e vinte pizzas" (vinte é semente).
  let mudou = true;
  while (mudou) {
    mudou = false;
    tokens.forEach((token, i) => {
      if (explicado[i]) return;
      if ((ehQtd(token) || token === "e") && (explicado[i - 1] && ehQtd(tokens[i - 1] ?? "") || explicado[i + 1] && ehQtd(tokens[i + 1] ?? ""))) {
        // "e" só entra entre dois números da composta, nunca apaga o
        // "e" de segundo item ("pizza e sobremesa": sobremesa sobra).
        if (token === "e" && !(ehQtd(tokens[i - 1] ?? "") && ehQtd(tokens[i + 1] ?? ""))) return;
        explicado[i] = true;
        mudou = true;
      }
    });
  }

  tokens.forEach((token, i) => {
    if (explicado[i]) return;
    const anterior = tokens[i - 1] ?? "";
    const seguinte = tokens[i + 1] ?? "";
    if (token === "x" && (/^\d+$/.test(anterior) || alvoQtd.test(seguinte) || tokenMencionado[i + 1])) {
      explicado[i] = true;
    } else if (
      token === "mais" &&
      (/^(bordas?|adiciona(?:l|is)|extras?)$/.test(seguinte) ||
        // "macarronada G + bacon": o adicional dela por nome solto já
        // soma no ramo da macarronada; o "+" (= mais) não é resíduo.
        // Na pizza nome solto de extra NÃO soma sem comando, então
        // "pizza + bacon/cheddar" continua confirmando pelo resíduo.
        (tokens.some((t) => /^macarronadas?$/.test(t)) &&
          tiposMencionadosPorToken[i + 1]?.includes("adicional_macarronada")))
    ) {
      explicado[i] = true;
    } else if (
      /^(outra|outro|outras|outros)$/.test(token) &&
      (alvoQtd.test(seguinte) ||
        /^(sabor|sabores|grande|grandes|media|medias|pequena|pequenas|familia|familias|mini|minis)$/.test(seguinte) ||
        (seguinte === "de" && tokenMencionado[i + 2] === true) ||
        tokenMencionado[i + 1] === true)
    ) {
      explicado[i] = true;
    } else if (token === "vezes" && (ehQtd(anterior) || ehQtd(seguinte))) {
      explicado[i] = true;
    } else if ((token === "muito" || token === "muita") && /^(obrigado|obrigada)$/.test(seguinte)) {
      explicado[i] = true;
    } else if (
      /^(doce|salgada|salgado)$/.test(token) &&
      (/^(pizza|pizzas|grande|grandes|media|medias|pequena|pequenas|familia|familias|mini|minis)$/.test(anterior) ||
        (seguinte === "de" && tokenMencionado[i + 2] === true))
    ) {
      explicado[i] = true;
    }
  });

  // Alvo desconhecido de negação/cancelamento não é segundo item:
  // "sem cebola", "não quero sobremesa", "esquece a sobremesa",
  // "tira uma dúvida" — o negado sai, o resto precifica. Só UM token
  // de alvo: "sem cebola e uma sobremesa" a sobremesa continua resíduo.
  const pistasNegacao: string[][] = [
    ["sem"], ["nada", "de"], ["nao", "quero"], ["nao", "queria"],
    ["nao", "precisa"], ["nao", "preciso"], ["nao", "coloca"], ["nao", "poe"],
    ["nao", "bota"], ["nao", "vai"], ["nao", "vem"], ["nao", "tem"],
    ["esquece"], ["ignora"], ["desconsidera"], ["exceto"], ["menos"],
    ["fora"], ["salvo"], ["cancela"], ["remove"], ["exclui"], ["descarta"],
    ["tira"], ["dispensa"], ["retira"],
  ];
  for (let i = 0; i < tokens.length; i++) {
    const pista = pistasNegacao.find((c) => c.every((palavra, k) => tokens[i + k] === palavra));
    if (!pista) continue;
    let j = i + pista.length;
    while (/^(a|o|as|os|um|uma)$/.test(tokens[j] ?? "")) j++;
    // Demonstrativo entre o verbo e o alvo ("esquece isso do pudim",
    // "não quero essa sobremesa"): o alvo negado continua sendo o
    // próximo substantivo, nunca vira segundo item (reauditoria 5).
    if (/^(isso|essa|esse|essas|esses|esta|este|estas|estes|aquela|aquele|aquelas|aqueles|aquilo|dessa|desse|dessas|desses|nesta|neste|nestas|nestes|naquela|naquele|naquelas|naqueles)$/.test(tokens[j] ?? "")) {
      j++;
      if (tokens[j] === "ai") j++;
      while (/^(de|da|do|das|dos|a|o|as|os|um|uma)$/.test(tokens[j] ?? "")) j++;
    }
    if (j < tokens.length) {
      for (let k = i; k <= j; k++) explicado[k] = true;
    }
  }

  // Segmento de segundo item com papel genérico/recipiente também não
  // some atrás do vocabulário: "e um queijo/sabor/tamanho/lata/
  // garrafa", "e uma grande" (mesmo tamanho já citado = outra pizza).
  // Tamanho diferente fica explicado p/ a confirmação de dois tamanhos.
  for (let i = 0; i + 2 < tokens.length; i++) {
    if (!/^(e|com|mais)$/.test(tokens[i])) continue;
    if (!/^(um|uma|dois|duas|outro|outra)$/.test(tokens[i + 1])) continue;
    const cabeca = tokens[i + 2];
    if (/^(queijo|sabor|sabores|tamanho|tamanhos|lata|latas|garrafa|garrafas)$/.test(cabeca)) {
      explicado[i + 2] = false;
    } else if (
      /^(grande|grandes|media|medias|pequena|pequenas|familia|familias|mini|minis)$/.test(cabeca) &&
      tokens.slice(0, i).includes(cabeca)
    ) {
      explicado[i + 2] = false;
    }
  }

  const residuo: string[] = [];
  tokens.forEach((token, i) => {
    if (!explicado[i] && (token.length >= 2 || /^\d+$/.test(token)) && !residuo.includes(token)) {
      residuo.push(token);
    }
  });
  return residuo;
}

const TEM_INTENCAO_PRECO = (n: string) =>
  /\bquanto\b|\bvalor\b|\bpreco\b|\bcusta\b|\bcustando\b|\bcustava\b|\bcustou\b|\bsai por\b|\bta quanto\b|\bqual o preco\b/.test(n);

/**
 * Negação NUNCA vira pedido (reauditoria 2026-12-31): "sem borda de
 * cheddar", "sem adicional de bacon", "não quero borda", "pizza grande
 * sem calabresa", "macarronada sem bacon" — o trecho negado sai do texto
 * antes de qualquer leitura, e o resto da frase precifica normal
 * ("com borda de cheddar, sem adicional de bacon" soma só a borda;
 * "sem borda"/"sem adicional" sem nome = pizza pura, preço direto, sem
 * confirmar qual). Só sai trecho com alvo reconhecido (comando
 * borda/adicional, nome/alias de item da fonte, produto, tamanho):
 * "sem dúvida"/"tira uma dúvida" ficam intactos. "sem leite" do suco
 * fica, porque o ramo do suco já lê essa negação certo.
 */
interface AlvoNegado {
  /** Papel do alvo negado; null = nome solto ("sem cheddar", "sem bacon"). */
  tipo: "borda" | "adicional" | "produto" | "tamanho" | null;
  /** Nome negado normalizado; null = genérico ("sem borda"). */
  nome: string | null;
  /**
   * "Não" solto colado no alvo ("pizza grande, não, média"): pode ser
   * autocorreção — o alvo é o que o cliente quer no lugar do anterior,
   * não o recusado. Quem chama confirma qual vale (reauditoria 3);
   * "sem média"/"não quero média" não é correção, é recusa mesmo.
   */
  correcao?: boolean;
}

function removerNegacoes(
  fonte: FontePrecos,
  n: string,
): { texto: string; negados: AlvoNegado[] } {
  // Clítico colado no verbo de cancelamento (reauditoria 7):
  // "tiralo"/"removelo"/"cancelalo"/"esquecelo" é "tira lo" sem
  // hífen/espaço — separa p/ o clítico resolver igual a "tira ele".
  // Só verbo de cancelamento conhecido + lo/la/los/las, ancorado:
  // palavra comum terminada em lo/la ("cancela", "fala") não separa.
  const palavras = n
    .split(" ")
    .filter(Boolean)
    .flatMap((palavra) => {
      const colado = palavra.match(
        /^(tira|retira|remove|cancela|esquece|dispensa|exclui|ignora|desconsidera|descarta|anula|elimina|desconta|tirar|retirar|remover|cancelar|esquecer|dispensar|excluir|ignorar|desconsiderar|descartar|anular|eliminar|descontar)(lo|la|los|las)$/,
      );
      return colado ? [colado[1], colado[2]] : [palavra];
    });
  const negados: AlvoNegado[] = [];
  if (palavras.length === 0) return { texto: n, negados };
  const nomes = [
    ...new Set(
      fonte.itens.flatMap((i) => [i.nome, ...(i.aliases ?? [])].map((x) => norm(x)).filter(Boolean)),
    ),
  ]
    .map((nome) => nome.split(" "))
    .sort((a, b) => b.length - a.length || b.join(" ").length - a.join(" ").length);
  const removido = palavras.map(() => false);

  const casaNome = (pos: number): number => {
    for (const nome of nomes) {
      if (pos + nome.length > palavras.length) continue;
      const casa = nome.every((palavra, k) => {
        const atual = palavras[pos + k];
        // Plural simples no fim do nome ("sem ovos", "sem calabresas").
        return atual === palavra || (k === nome.length - 1 && atual === `${palavra}s`);
      });
      if (casa) return nome.length;
    }
    // Nome parcial pela 1ª palavra ("sem catupiry", "sem requeijao"):
    // também é alvo negado, nunca fica na frase p/ ser lido como pedido.
    const palavra = palavras[pos] ?? "";
    if (palavra.length >= 4 && nomes.some((nome) => nome.length > 1 && nome[0] === palavra)) return 1;
    return 0;
  };
  const COMANDO_EXTRA = /^(bordas?|adiciona(?:l|is)|extras?)$/;
  const PRODUTO = /^(pizzas?|macarronadas?|macarrao|calzones?|pasteis|pastel|hamburguer(?:es)?|sucos?|vitaminas?)$/;
  const TAMANHO = /^(grandes?|medias?|medios?|pequenas?|pequenos?|familias?|familiar(?:es)?|minis?|mines?)$/;
  const ENCHIMENTO = /^(a|o|as|os|um|uma|nenhum|nenhuma|qualquer|mais)$/;

  // Alvo da negação a partir de `pos`: fim (exclusivo) do trecho negado
  // + papel/nome do alvo (p/ detectar contradição positivo+negado do
  // mesmo item). `null` = sem alvo reconhecido; `leiteSolto` = "leite"
  // sem "com" (quem chama decide: "sem leite" colado fica p/ o ramo
  // do suco, o resto sai). `soExtraOuNome` é a continuação com "e/ou"
  // ("sem bacon e ovo" nega os dois; "sem borda e com adicional" não,
  // o "com" encerra).
  type ParseAlvo = {
    fim: number;
    tipo: AlvoNegado["tipo"];
    nome: string | null;
    leiteSolto?: boolean;
    /** Alvo resolvido por pronome ("tira ele"): nunca é autocorreção. */
    pronome?: boolean;
    /**
     * Demais alvos do pronome plural/"tudo" ("tira os dois", "tira
     * tudo"): todos entram como negados, não só o primeiro.
     */
    extrasNegados?: { tipo: AlvoNegado["tipo"]; nome: string | null }[];
    /** Sufixo de cancelamento já consumido ("borda de lado"). */
    sufixoCancelamento?: boolean;
  };
  const DEMONSTRATIVO =
    /^(isso|essa|esse|essas|esses|esta|este|estas|estes|aquela|aquele|aquelas|aqueles|aquilo|dessa|desse|dessas|desses|nesta|neste|nestas|nestes|naquela|naquele|naquelas|naqueles)$/;
  // Clítico lo/la/los/las depois do verbo de cancelamento é pronome
  // igual a ele/ela (reauditoria 7): "com leite, tira-lo/remove-lo/
  // cancela-lo/esquece-lo" e "tira lo" (o hífen vira espaço no norm)
  // resolvem p/ o extra citado, nunca cobram o leite cancelado.
  const PRONOME = /^(ele|ela|eles|elas|isso|isto|aquilo|esse|essa|esses|essas|este|esta|estes|estas|aquele|aquela|aqueles|aquelas|desse|dessa|desses|dessas|lo|la|los|las)$/;
  const CLITICO = /^(lo|la|los|las)$/;
  /** Palavra de estrutura que pode vir depois do pronome solto. */
  const DEPOIS_PRONOME =
    /^(e|ou|ai|ne|mesmo|mesma|agora|ja|tambem|por|favor|daqui|dai|la|fora|conta|pedido|hoje|entao|viu|obrigado|obrigada)$/;
  const nomesExtra = [
    ...new Set(
      fonte.itens
        .filter((i) => i.tipo === "borda" || i.tipo === "adicional_pizza" || i.tipo === "adicional_macarronada")
        .flatMap((i) => [i.nome, ...(i.aliases ?? [])].map((x) => norm(x)).filter(Boolean)),
    ),
  ]
    .map((nome) => nome.split(" "))
    .sort((a, b) => b.length - a.length || b.join(" ").length - a.join(" ").length);
  const casaNomeExtra = (pos: number): number => {
    for (const nome of nomesExtra) {
      if (pos + nome.length > palavras.length) continue;
      const casa = nome.every((palavra, k) => {
        const atual = palavras[pos + k];
        return atual === palavra || (k === nome.length - 1 && atual === `${palavra}s`);
      });
      if (casa) return nome.length;
    }
    const palavra = palavras[pos] ?? "";
    if (palavra.length >= 4 && nomesExtra.some((nome) => nome.length > 1 && nome[0] === palavra)) return 1;
    return 0;
  };
  /**
   * Pronome cancelando extra reconhecido vale igual ao nome dele
   * (reauditoria 6): "suco de cajá com leite, tira ele" / "esquece/
   * sem/cancela/dispensa ele" não cobra o leite — resolve p/ o extra
   * citado antes do verbo (leite, borda, adicional, nome solto do
   * extra) e a contradição positivo+negado confirma qual vale, igual
   * a "tira o leite" e ao pronome com borda/adicional. Sem extra
   * antes, o pronome é o item principal citado ("suco..., tira ele")
   * e também confirma, nunca precifica o cancelado calado. Gênero
   * ajuda a escolher (ela/la = borda; ele/lo = leite/adicional), mas
   * qualquer resolução confirma — nunca cobra o recusado. O clítico
   * (reauditoria 7) entra pelo mesmo caminho: "com leite, tira-lo"
   * resolve p/ o leite igual a "tira ele".
   */
  interface CandidatoAntecedente {
    inicio: number;
    tipo: AlvoNegado["tipo"];
    nome: string | null;
    genero: "f" | "m" | null;
  }
  const candidatosAntecedente = (
    limite: number,
  ): {
    extras: CandidatoAntecedente[];
    extrasGovernados: CandidatoAntecedente[];
    principal: CandidatoAntecedente | null;
  } => {
    const extras: CandidatoAntecedente[] = [];
    // Extra governado é o citado como extra mesmo (leite, comando
    // borda/adicional, nome solto depois de "com"/"mais" — o bacon da
    // macarronada). Nome solto sem comando pode ser o sabor ("pizza
    // de calabresa": calabresa também é adicional) e não entra na
    // resolução coletiva do pronome plural/"tudo".
    const extrasGovernados: CandidatoAntecedente[] = [];
    let principal: CandidatoAntecedente | null = null;
    for (let i = 0; i < limite; i++) {
      const palavra = palavras[i];
      if (palavra === "leite") {
        const candidato = { inicio: i, tipo: null, nome: "leite", genero: "m" as const };
        extras.push(candidato);
        extrasGovernados.push(candidato);
        continue;
      }
      if (COMANDO_EXTRA.test(palavra)) {
        const tipo = palavra.startsWith("borda") ? "borda" : "adicional";
        let q = i + 1;
        if (palavras[q] === "de") q++;
        const nome = casaNome(q);
        const candidato: CandidatoAntecedente = {
          inicio: i,
          tipo,
          nome: nome > 0 ? palavras.slice(q, q + nome).join(" ") : null,
          genero: tipo === "borda" ? "f" : "m",
        };
        extras.push(candidato);
        extrasGovernados.push(candidato);
        continue;
      }
      const nomeExtra = casaNomeExtra(i);
      if (nomeExtra > 0) {
        const candidato: CandidatoAntecedente = {
          inicio: i,
          tipo: null,
          nome: palavras.slice(i, i + nomeExtra).join(" "),
          genero: null,
        };
        extras.push(candidato);
        if (/^(com|mais)$/.test(palavras[i - 1] ?? "")) extrasGovernados.push(candidato);
        continue;
      }
      if (PRODUTO.test(palavra)) {
        principal = { inicio: i, tipo: null, nome: palavra, genero: null };
        continue;
      }
      const nome = casaNome(i);
      if (nome > 0) {
        principal = { inicio: i, tipo: null, nome: palavras.slice(i, i + nome).join(" "), genero: null };
      }
    }
    return { extras, extrasGovernados, principal };
  };
  const antecedentePronome = (
    limite: number,
    pronome: string,
  ): { tipo: AlvoNegado["tipo"]; nome: string | null } | null => {
    const { extras, principal } = candidatosAntecedente(limite);
    if (extras.length > 0) {
      const genero = /^(ela|elas|essa|essas|esta|estas|aquela|aquelas|la|las|a|as)$/.test(pronome)
        ? "f"
        : /^(ele|eles|esse|esses|este|estes|aquele|aqueles|lo|los|o|os)$/.test(pronome)
          ? "m"
          : null;
      const doGenero = genero ? extras.filter((c) => c.genero === genero) : [];
      const escolhido = (doGenero.length > 0 ? doGenero : extras).reduce((a, b) =>
        b.inicio > a.inicio ? b : a,
      );
      return { tipo: escolhido.tipo, nome: escolhido.nome };
    }
    return principal ? { tipo: principal.tipo, nome: principal.nome } : null;
  };
  /**
   * Pronome plural e "tudo" cancelando resolvem p/ os extras citados
   * antes do verbo (reauditoria 8): "com borda de cheddar e adicional
   * de bacon, tira/esquece/remove/não quero/dispensa/sem os dois"
   * (ambos/os 2/eles/tira-los) nega os DOIS extras, e "suco com
   * leite, tira/cancela/esquece/remove tudo" nega o leite — nunca
   * cobra o cancelado calado; a contradição positivo+negado confirma
   * qual vale, igual ao pronome singular. Extra já recusado antes
   * ("sem borda e sem adicional, tira os dois") não tem positivo p/
   * contradizer e precifica a pizza pura. Sem extra governado, o
   * alvo é o item principal citado ("pizza..., tira tudo/os dois"
   * confirma). Com um extra só citado ("com borda, tira os dois")
   * ele entra negado e a contradição confirma igual.
   */
  const antecedentesColetivos = (
    limite: number,
    somenteExtras = false,
  ): { tipo: AlvoNegado["tipo"]; nome: string | null }[] | null => {
    const { extrasGovernados, principal } = candidatosAntecedente(limite);
    const vistos = new Set<string>();
    const alvos = extrasGovernados.filter((c) => {
      const chave = `${c.tipo ?? ""}:${c.nome ?? ""}`;
      if (vistos.has(chave)) return false;
      // Nome solto que já entrou com comando ("adicional de bacon" +
      // "bacon" solto) é o mesmo extra, não um segundo.
      if (!c.tipo && c.nome && extrasGovernados.some((o) => o.tipo && o.nome === c.nome)) return false;
      vistos.add(chave);
      return true;
    });
    if (alvos.length === 0 && principal && !somenteExtras) alvos.push(principal);
    if (alvos.length === 0) return null;
    return alvos.map((c) => ({ tipo: c.tipo, nome: c.nome }));
  };
  /** Sufixo que pode vir depois do pronome coletivo/"tudo". */
  const fimColetivo = (inicio: number): number => {
    let fim = inicio;
    if (/^(isso|ai)$/.test(palavras[fim] ?? "")) fim++;
    if (/^(da|do|de|na|no)$/.test(palavras[fim] ?? "") && /^(conta|pedido|preco|valor|total)$/.test(palavras[fim + 1] ?? "")) {
      fim += 2;
    } else if (palavras[fim] === "por" && palavras[fim + 1] === "favor") {
      fim += 2;
    }
    return fim;
  };
  const alvoColetivo = (limite: number, fim: number, somenteExtras = false): ParseAlvo | null => {
    const alvos = antecedentesColetivos(limite, somenteExtras);
    if (!alvos) return null;
    return {
      fim,
      tipo: alvos[0].tipo,
      nome: alvos[0].nome,
      pronome: true,
      extrasNegados: alvos.slice(1),
    };
  };
  const parseAlvo = (pos: number, soExtraOuNome = false, pistaInicio?: number): ParseAlvo | null => {
    let p = pos;
    let artigoClitico: string | null = null;
    while (p < palavras.length && ENCHIMENTO.test(palavras[p])) {
      if (/^(o|a|os|as)$/.test(palavras[p])) artigoClitico = palavras[p];
      p++;
    }
    // Pronome plural "os dois/as duas/os 2" depois do verbo de
    // cancelamento resolve p/ os extras citados (reauditoria 8):
    // "com borda e adicional, tira/sem os dois" nega os dois extras,
    // nunca cobra os dois calado. "Os dois extras/coisas" idem.
    if (
      (artigoClitico === "os" || artigoClitico === "as") &&
      /^(dois|duas|2)$/.test(palavras[p] ?? "")
    ) {
      let fim = p + 1;
      if (/^(extras?|bordas?|adiciona(?:l|is)|coisas?|itens?)$/.test(palavras[fim] ?? "")) fim++;
      if (/^(eles|elas)$/.test(palavras[fim] ?? "")) fim++;
      return alvoColetivo(pistaInicio ?? pos, fimColetivo(fim));
    }
    // Artigo solto depois do verbo é clítico o/a/os/as (reauditoria
    // 7): "com leite, tira-o" / "com borda, remove-a" resolve p/ o
    // extra citado igual a "tira ele". Com alvo depois ("tira o
    // leite", "tira a borda", "tira o de cheddar") segue o parse
    // normal do alvo nomeado, sem mudar nada. Plural solto
    // ("tira-os") resolve p/ os extras citados, igual a "os dois".
    if (
      artigoClitico &&
      (p >= palavras.length ||
        DEPOIS_PRONOME.test(palavras[p]) ||
        (/^(da|do|de|na|no)$/.test(palavras[p]) &&
          /^(conta|pedido|preco|valor|total)$/.test(palavras[p + 1] ?? "")))
    ) {
      if (artigoClitico === "os" || artigoClitico === "as") {
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(p));
      }
      const antecedente = antecedentePronome(pistaInicio ?? pos, artigoClitico);
      if (!antecedente) return null;
      return { fim: fimColetivo(p), tipo: antecedente.tipo, nome: antecedente.nome, pronome: true };
    }
    if (p >= palavras.length) return null;
    const palavra = palavras[p];
    // "Ambos/ambas" e "tudo" cancelando resolvem p/ os extras
    // citados antes do verbo (reauditoria 8): "com borda e adicional,
    // tira ambos" nega os dois; "suco com leite, tira/cancela/
    // esquece/remove tudo" nega o leite, igual macarronada/pizza já
    // confirmavam — nunca cobra o extra cancelado calado. "Todos/
    // todas" só solto ("tira todos"); com alvo depois ("sem todos
    // os adicionais") segue o parse normal do alvo nomeado.
    if (/^(ambos|ambas)$/.test(palavra)) {
      let fim = p + 1;
      if (/^(os|as)$/.test(palavras[fim] ?? "")) fim++;
      if (/^(dois|duas|2|eles|elas)$/.test(palavras[fim] ?? "")) fim++;
      if (/^(extras?|bordas?|adiciona(?:l|is)|coisas?|itens?)$/.test(palavras[fim] ?? "")) fim++;
      return alvoColetivo(pistaInicio ?? pos, fimColetivo(fim));
    }
    if (palavra === "tudo") {
      return alvoColetivo(pistaInicio ?? pos, fimColetivo(p + 1));
    }
    // "Todos os dois"/"todas as duas"/"todos eles" cancelando é o
    // mesmo coletivo (reauditoria 9): resolve p/ os extras citados,
    // nunca confirma listando adicional nem cobra os dois calado.
    // "Todos/todas" só solto ("tira todos"); com alvo nomeado depois
    // ("sem todos os adicionais") segue o parse normal do alvo.
    if (/^(todos|todas)$/.test(palavra)) {
      let fim = p + 1;
      if (/^(os|as)$/.test(palavras[fim] ?? "") && /^(dois|duas|2)$/.test(palavras[fim + 1] ?? "")) {
        fim += 2;
      } else if (/^(dois|duas|2|eles|elas)$/.test(palavras[fim] ?? "")) {
        fim++;
      }
      if (fim > p + 1) {
        if (/^(extras?|bordas?|adiciona(?:l|is)|coisas?|itens?)$/.test(palavras[fim] ?? "")) fim++;
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(fim));
      }
      // "Sem todos os adicionais"/"tira todas as bordas": alvo
      // genérico do comando, igual a "sem adicional"/"sem borda".
      if (/^(os|as)$/.test(palavras[p + 1] ?? "") && COMANDO_EXTRA.test(palavras[p + 2] ?? "")) {
        const tipo = palavras[p + 2].startsWith("borda") ? "borda" : "adicional";
        let fimGenerico = p + 3;
        let nomeGenerico: string | null = null;
        if (palavras[fimGenerico] === "de") {
          const nome = casaNome(fimGenerico + 1);
          if (nome > 0) {
            nomeGenerico = palavras.slice(fimGenerico + 1, fimGenerico + 1 + nome).join(" ");
            fimGenerico += 1 + nome;
          }
        }
        return { fim: fimGenerico, tipo, nome: nomeGenerico };
      }
      if (
        p + 1 >= palavras.length ||
        DEPOIS_PRONOME.test(palavras[p + 1]) ||
        /^(isso|ai)$/.test(palavras[p + 1]) ||
        (/^(da|do|de|na|no)$/.test(palavras[p + 1]) &&
          /^(conta|pedido|preco|valor|total)$/.test(palavras[p + 2] ?? ""))
      ) {
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(p + 1));
      }
    }
    // Pronome + quantificador cancelando os dois (reauditoria 9):
    // "tira/remove eles dois" (elas duas/esses dois/esse par idem)
    // resolve p/ os extras governados citados, igual a "eles"/"os
    // dois" sozinhos — a combinação não cobra os dois calado. O
    // quantificador/"par" solto depois do verbo ("tira dois", "tira
    // o par") é o mesmo coletivo; com produto depois ("não, duas
    // pizzas") é quantidade/autocorreção e segue o parse normal.
    // Pronome/demonstrativo antes chega aqui pela recursão do ramo
    // do pronome ("eles" + "dois", "esse" + "par").
    if (/^(dois|duas|2|par)$/.test(palavra)) {
      let fim = p + 1;
      if (/^(extras?|bordas?|adiciona(?:l|is)|coisas?|itens?)$/.test(palavras[fim] ?? "")) {
        fim++;
      } else if (
        palavra === "par" &&
        palavras[fim] === "de" &&
        /^(extras?|bordas?|adiciona(?:l|is))$/.test(palavras[fim + 1] ?? "")
      ) {
        fim += 2;
      }
      const seguinte = palavras[fim] ?? "";
      if (
        fim >= palavras.length ||
        DEPOIS_PRONOME.test(seguinte) ||
        (/^(da|do|de|na|no)$/.test(seguinte) &&
          /^(conta|pedido|preco|valor|total)$/.test(palavras[fim + 1] ?? ""))
      ) {
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(fim));
      }
      return null;
    }
    // "Deles/delas (dois)" cancelando é o mesmo pronome plural.
    if (/^(deles|delas)$/.test(palavra)) {
      let fim = p + 1;
      if (/^(dois|duas|2|ambos|ambas)$/.test(palavras[fim] ?? "")) fim++;
      const seguinte = palavras[fim] ?? "";
      if (
        fim >= palavras.length ||
        DEPOIS_PRONOME.test(seguinte) ||
        (/^(da|do|de|na|no)$/.test(seguinte) &&
          /^(conta|pedido|preco|valor|total)$/.test(palavras[fim + 1] ?? ""))
      ) {
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(fim));
      }
      return null;
    }
    // "Sem nada (disso)"/"não quero nada disso" com extra citado
    // cancela o extra governado (reauditoria 9, menor): "suco com
    // leite, sem nada disso" confirma citando o leite, nunca cobra
    // o leite calado nem confirma citando "disso". Sem extra citado
    // não resolve ("pizza sem nada" precifica a pizza pura) e "nada
    // de <alvo>" segue o parse do alvo nomeado.
    if (palavra === "nada") {
      let fim = p + 1;
      if (/^(disso|disto|daquilo)$/.test(palavras[fim] ?? "")) fim++;
      const seguinte = palavras[fim] ?? "";
      if (
        fim >= palavras.length ||
        DEPOIS_PRONOME.test(seguinte) ||
        (/^(da|do|de|na|no)$/.test(seguinte) &&
          /^(conta|pedido|preco|valor|total)$/.test(palavras[fim + 1] ?? ""))
      ) {
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(fim), true);
      }
      return null;
    }
    // "Larga mão disso"/"tira disso" com extra citado: mesmo coletivo
    // do "nada disso", confirmando citando o extra (menor da
    // reauditoria 10); sem extra citado não resolve.
    if (/^(disso|disto|daquilo)$/.test(palavra)) {
      return alvoColetivo(pistaInicio ?? pos, fimColetivo(p + 1), true);
    }
    // Demonstrativo entre o verbo de cancelamento e o extra NÃO
    // desliga o cancelamento (reauditoria 5): "esquece isso da borda
    // de cheddar", "esquece essa borda", "cancela isso do adicional
    // de bacon", "esquece isso do bacon" (macarronada) valem igual à
    // forma direta. Só pula se houver alvo reconhecido logo depois:
    // "esquece isso" sozinho e "esquece esse negócio da borda" não
    // têm alvo direto e seguem como estavam (confirmam, sem cobrar).
    if (DEMONSTRATIVO.test(palavra) || PRONOME.test(palavra)) {
      if (DEMONSTRATIVO.test(palavra)) {
        let q = p + 1;
        if (palavras[q] === "ai") q++;
        const comAlvo = q < palavras.length ? parseAlvo(q, soExtraOuNome, pistaInicio) : null;
        if (comAlvo) return comAlvo;
        // Alvo especificado e desconhecido ("esquece isso do pudim",
        // "não quero essa sobremesa") continua sem alvo: não vira
        // pronome do extra nem segundo item.
        const especificado =
          q < palavras.length &&
          !DEPOIS_PRONOME.test(palavras[q]) &&
          !(
            /^(da|do|de|na|no)$/.test(palavras[q]) &&
            /^(conta|pedido|preco|valor|total)$/.test(palavras[q + 1] ?? "")
          );
        if (especificado) return null;
      }
      // Pronome/clítico solto ("tira ele", "sem ele", "esquece isso",
      // "tira-lo", "tira lo"): o alvo é o extra/item reconhecido
      // citado antes do verbo.
      const seguinte = palavras[p + 1] ?? "";
      const solto =
        p + 1 >= palavras.length ||
        DEPOIS_PRONOME.test(seguinte) ||
        (/^(da|do|de|na|no)$/.test(seguinte) &&
          /^(conta|pedido|preco|valor|total)$/.test(palavras[p + 2] ?? ""));
      if (!solto) {
        // Clítico/pronome com alvo nomeado logo depois ("tira-lo
        // leite", "tira ele do leite"): vale o alvo nomeado.
        if (CLITICO.test(palavra) || /^(ele|ela|eles|elas)$/.test(palavra)) {
          const comAlvo = parseAlvo(p + 1, soExtraOuNome, pistaInicio);
          if (comAlvo) return comAlvo;
        }
        return null;
      }
      // Pronome/clítico plural solto ("tira eles/elas", "tira-los/
      // las") resolve p/ os extras citados, igual a "os dois".
      if (/^(eles|elas|los|las)$/.test(palavra)) {
        return alvoColetivo(pistaInicio ?? p, fimColetivo(p + 1));
      }
      const antecedente = antecedentePronome(pistaInicio ?? p, palavra);
      if (!antecedente) return null;
      return { fim: fimColetivo(p + 1), tipo: antecedente.tipo, nome: antecedente.nome, pronome: true };
    }
    if (palavra === "leite") {
      return soExtraOuNome ? null : { fim: p + 1, tipo: null, nome: "leite", leiteSolto: true };
    }
    if (palavra === "com" && palavras[p + 1] === "leite") {
      return soExtraOuNome ? null : { fim: p + 2, tipo: null, nome: "leite" };
    }
    if (!soExtraOuNome && palavra === "ser" && TAMANHO.test(palavras[p + 1] ?? "")) {
      return { fim: p + 2, tipo: "tamanho", nome: palavras[p + 1] };
    }
    if (!soExtraOuNome && palavra === "tamanho" && (TAMANHO.test(palavras[p + 1] ?? "") || /^(f|g|m|p|pp)$/.test(palavras[p + 1] ?? ""))) {
      return { fim: p + 2, tipo: "tamanho", nome: palavras[p + 1] };
    }
    if (!soExtraOuNome && TAMANHO.test(palavra)) return { fim: p + 1, tipo: "tamanho", nome: palavra };
    // Código de tamanho solto também é alvo ("grande, não, M";
    // "macarronada G, não, M"): sem isto o "não" apagava o sabor.
    if (!soExtraOuNome && /^(f|g|m|p|pp)$/.test(palavra)) return { fim: p + 1, tipo: "tamanho", nome: palavra };
    if (COMANDO_EXTRA.test(palavra)) {
      const tipo = palavra.startsWith("borda") ? "borda" : "adicional";
      p++;
      if (/^nenhum[ao]$/.test(palavras[p] ?? "")) return { fim: p + 1, tipo, nome: null };
      // "deixa a borda de lado" (menor da reauditoria 12): "de lado"
      // logo depois do comando é o sufixo que cancela, não o nome do
      // extra — o alvo é o comando genérico, citando o extra citado.
      if (
        (palavras[p] === "de" && palavras[p + 1] === "lado") ||
        (/^(pra|para)$/.test(palavras[p] ?? "") && palavras[p + 1] === "la")
      ) {
        return { fim: p + 2, tipo, nome: null, sufixoCancelamento: true };
      }
      if (palavras[p] === "de") {
        const nome = casaNome(p + 1);
        if (nome > 0) return { fim: p + 1 + nome, tipo, nome: palavras.slice(p + 1, p + 1 + nome).join(" ") };
        // "sem borda de sushi/chedar": nome de extra que não existe sai
        // junto; palavra de estrutura da frase nunca é consumida.
        const seguinte = palavras[p + 1] ?? "";
        if (seguinte && !PRODUTO.test(seguinte) && !COMANDO_EXTRA.test(seguinte) && !TAMANHO.test(seguinte) &&
            !/^(quanto|custa|e|ou|com|sem|nao|qual|valor|preco)$/.test(seguinte)) {
          return { fim: p + 2, tipo, nome: seguinte };
        }
        return { fim: p + 1, tipo, nome: null };
      }
      const nome = casaNome(p);
      return nome > 0
        ? { fim: p + nome, tipo, nome: palavras.slice(p, p + nome).join(" ") }
        : { fim: p, tipo, nome: null };
    }
    if (!soExtraOuNome && PRODUTO.test(palavra)) {
      p++;
      if (TAMANHO.test(palavras[p] ?? "")) p++;
      if (palavras[p] === "de") {
        const nome = casaNome(p + 1);
        if (nome > 0) {
          return { fim: p + 1 + nome, tipo: "produto", nome: palavras.slice(p + 1, p + 1 + nome).join(" ") };
        }
      }
      return { fim: p, tipo: "produto", nome: palavra };
    }
    if (/^(de|da|do|das|dos)$/.test(palavra)) {
      // "não precisa de borda de cheddar" / "esquece isso da borda" /
      // "esquece isso do bacon": a preposição vem antes do alvo.
      const seguinte = palavras[p + 1] ?? "";
      // Contração com o pronome plural/"tudo": "não precisa dos
      // dois", "esquece de tudo", "não precisa de os dois" resolvem
      // p/ os extras citados igual à forma direta.
      if (/^(dois|duas|2|tudo|ambos|ambas)$/.test(seguinte)) {
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(p + 2));
      }
      if (/^(os|as)$/.test(seguinte) && /^(dois|duas|2)$/.test(palavras[p + 2] ?? "")) {
        return alvoColetivo(pistaInicio ?? pos, fimColetivo(p + 3));
      }
      if (seguinte === "leite") {
        return soExtraOuNome ? null : { fim: p + 2, tipo: null, nome: "leite", leiteSolto: true };
      }
      if (
        COMANDO_EXTRA.test(seguinte) ||
        DEMONSTRATIVO.test(seguinte) ||
        (!soExtraOuNome && (PRODUTO.test(seguinte) || TAMANHO.test(seguinte)))
      ) {
        return parseAlvo(p + 1, soExtraOuNome, pistaInicio);
      }
      const nome = casaNome(p + 1);
      return nome > 0
        ? { fim: p + 1 + nome, tipo: null, nome: palavras.slice(p + 1, p + 1 + nome).join(" ") }
        : null;
    }
    const nome = casaNome(p);
    return nome > 0 ? { fim: p + nome, tipo: null, nome: palavras.slice(p, p + nome).join(" ") } : null;
  };

  const PISTAS: string[][] = [
    // Cancelamento/exclusão do extra também não cobra (reauditoria 4):
    // "esquece/desconsidera/ignora a borda de cheddar", "exceto/menos/
    // fora a borda", "sem contar a borda" = pizza pura; com positivo
    // contraditório do mesmo item, a contradição confirma qual vale.
    ["sem", "contar"], ["sem", "incluir"], ["nao", "conta"], ["nao", "contar"],
    ["nao", "inclui"], ["nao", "incluir"], ["deixa", "pra", "la"],
    ["deixa", "para", "la"], ["deixa", "de", "fora"], ["tira", "fora"],
    // "Larga mão dos dois/da borda" e "deixa os dois pra lá" (menor
    // da reauditoria 10): mesmo cancelamento coletivo, confirmando
    // qual vale citando o extra. "Deixa" solto só vale com o
    // "pra/para lá" depois do alvo (guardado no laço abaixo), p/
    // "deixa a borda" (manter) não virar cancelamento.
    ["larga", "mao"], ["largar", "mao"], ["largando", "mao"],
    // "Deixa os dois de lado"/"larga os dois" (menor da reauditoria
    // 11) e "abandona os dois" (menor da reauditoria 12): mesmo
    // cancelamento coletivo, citando o extra.
    ["deixa", "de", "lado"], ["larga"], ["largar"], ["largando"], ["deixa"],
    ["abandona"], ["abandonar"], ["abandonando"],
    ["tirar", "fora"], ["joga", "fora"], ["jogar", "fora"],
    ["nao", "quero"], ["nao", "queria"], ["nao", "precisa"], ["nao", "preciso"],
    ["nao", "coloca"], ["nao", "coloque"], ["nao", "colocar"], ["nao", "poe"],
    ["nao", "bota"], ["nao", "botar"], ["nao", "por"], ["nao", "vai"],
    ["nao", "vem"], ["nao", "tem"], ["nada", "de"],
    ["sem"], ["nem"], ["tira"], ["tirar"], ["tirando"], ["retira"], ["retirar"],
    ["retirando"], ["dispensa"], ["dispensar"], ["dispensando"],
    ["esquece"], ["esquecer"], ["esquecendo"], ["desconsidera"],
    ["desconsiderar"], ["desconsiderando"], ["ignora"], ["ignorar"],
    ["ignorando"], ["exceto"], ["excetuando"], ["salvo"], ["menos"], ["fora"],
    ["cancela"], ["cancelar"], ["cancelando"], ["remove"], ["remover"],
    ["removendo"], ["exclui"], ["excluir"], ["excluindo"], ["descarta"],
    ["descartar"], ["descartando"], ["anula"], ["anular"], ["elimina"],
    ["eliminar"], ["desconta"], ["descontar"], ["nao"],
  ];
  for (let i = 0; i < palavras.length; i++) {
    if (removido[i]) continue;
    const pista = PISTAS.find((c) => c.every((palavra, k) => palavras[i + k] === palavra));
    if (!pista) continue;
    const alvo = parseAlvo(i + pista.length, false, i);
    if (!alvo) continue;
    // "Deixa <alvo> pra/para lá": o sufixo é o que cancela; sem ele
    // ("deixa a borda de cheddar") é manter, não cancelar.
    if (pista.length === 1 && pista[0] === "deixa") {
      // "deixa a borda de lado": o sufixo já veio consumido no alvo.
      if (!alvo.sufixoCancelamento) {
        const sufixoPraLa = /^(pra|para)$/.test(palavras[alvo.fim] ?? "") && palavras[alvo.fim + 1] === "la";
        const sufixoDeLado = palavras[alvo.fim] === "de" && palavras[alvo.fim + 1] === "lado";
        if (!sufixoPraLa && !sufixoDeLado) continue;
        alvo.fim += 2;
      }
    }
    const correcao = pista.length === 1 && pista[0] === "nao" && !alvo.pronome;
    negados.push({ tipo: alvo.tipo, nome: alvo.nome, correcao });
    // Pronome plural/"tudo": os demais extras citados também entram
    // negados ("tira os dois" nega borda E adicional).
    for (const extra of alvo.extrasNegados ?? []) {
      negados.push({ tipo: extra.tipo, nome: extra.nome, correcao: false });
    }
    // "sem leite" colado fica p/ o ramo do suco (rótulo "sem leite");
    // qualquer outra forma ("esquece isso do leite", "sem esse
    // leite") sai inteira — o total sem leite é o mesmo e um "com
    // leite" positivo vira contradição que confirma qual vale.
    if (alvo.leiteSolto && pista[0] === "sem" && pista.length === 1 && palavras[i + 1] === "leite") {
      continue;
    }
    for (let k = i; k < alvo.fim; k++) removido[k] = true;
    // Continuação paralela: "sem borda e adicional", "sem bacon e ovo".
    let p = alvo.fim;
    while (palavras[p] === "e" || palavras[p] === "ou") {
      const continuacao = parseAlvo(p + 1, true, i);
      if (!continuacao || continuacao.fim < 0) break;
      negados.push({
        tipo: continuacao.tipo,
        nome: continuacao.nome,
        correcao: correcao && !continuacao.pronome,
      });
      for (const extra of continuacao.extrasNegados ?? []) {
        negados.push({ tipo: extra.tipo, nome: extra.nome, correcao: false });
      }
      for (let k = p; k < continuacao.fim; k++) removido[k] = true;
      p = continuacao.fim;
    }
    i = p - 1;
  }

  // Negação depois do alvo: "borda de cheddar não", "calabresa não quero"
  // (quando o "não" não governa um alvo à frente — esse caso já saiu
  // acima e o "não" está removido).
  for (let j = 0; j < palavras.length; j++) {
    if (palavras[j] !== "nao" || removido[j] || j === 0 || removido[j - 1]) continue;
    // "calabresa, não quero sobremesa": o "não quero" governa o alvo
    // à frente (mesmo desconhecido), nunca apaga o sabor anterior.
    if (
      /^(quero|queria|precisa|preciso|coloca|poe|bota|vai|vem|tem|conta|inclui)$/.test(palavras[j + 1] ?? "") &&
      palavras[j + 2] !== undefined
    ) {
      continue;
    }
    let inicio = -1;
    if (COMANDO_EXTRA.test(palavras[j - 1]) || TAMANHO.test(palavras[j - 1]) || palavras[j - 1] === "leite") {
      inicio = j - 1;
    } else {
      // Nome terminando logo antes do "não", com "comando de" opcional.
      for (const nome of nomes) {
        const comeco = j - nome.length;
        if (comeco < 0) continue;
        const casa = nome.every((palavra, k) => {
          const atual = palavras[comeco + k];
          return atual === palavra || (k === nome.length - 1 && atual === `${palavra}s`);
        });
        if (!casa) continue;
        inicio = comeco;
        if (palavras[comeco - 1] === "de" && COMANDO_EXTRA.test(palavras[comeco - 2] ?? "")) {
          inicio = comeco - 2;
        }
        break;
      }
      // Nome parcial antes do "não" ("catupiry não"), com comando opcional.
      if (inicio < 0 && palavras[j - 1].length >= 4 && nomes.some((nome) => nome.length > 1 && nome[0] === palavras[j - 1])) {
        inicio = j - 1;
        if (palavras[inicio - 1] === "de" && COMANDO_EXTRA.test(palavras[inicio - 2] ?? "")) inicio -= 2;
      }
    }
    if (inicio < 0) continue;
    const trecho = palavras.slice(inicio, j);
    if (COMANDO_EXTRA.test(trecho[0])) {
      const nome = trecho.slice(1).filter((palavra) => palavra !== "de").join(" ");
      negados.push({ tipo: trecho[0].startsWith("borda") ? "borda" : "adicional", nome: nome || null });
    } else if (TAMANHO.test(trecho[0])) {
      negados.push({ tipo: "tamanho", nome: trecho[0] });
    } else {
      negados.push({ tipo: null, nome: trecho.join(" ") });
    }
    for (let k = inicio; k <= j; k++) removido[k] = true;
    if (/^(quero|queria|precisa|preciso)$/.test(palavras[j + 1] ?? "")) removido[j + 1] = true;
  }

  return { texto: palavras.filter((_, k) => !removido[k]).join(" "), negados };
}

/**
 * Tempo é contexto, não item nem repetição (reauditorias 9, 10 e 11):
 * "pizza grande de calabresa pra segunda-feira/na segunda/pra
 * entregar segunda-feira", suco/macarronada idem, terça a sexta (com
 * ou sem "-feira") precificam normal em qualquer produto — o trecho
 * de contexto sai do texto antes de qualquer leitura, igual à
 * negação, p/ não sobrar como resíduo nem poluir o segmento do
 * extra ("com borda de cheddar pra segunda-feira"). Expressão de
 * tempo sem preposição nem "-feira" é o mesmo contexto
 * (reauditoria 10): dia + "que vem" ("sábado/segunda/domingo que
 * vem"), dia + período ("sábado à noite", "sexta a noite", "terça
 * de manhã", com ou sem crase — a normalização apaga a crase),
 * "semana/mês/ano que vem", "semana passada", "fim/final de
 * semana" (com ou sem "no"), "depois de amanhã", ontem/anteontem,
 * feriado, próximo/essa semana/mês, todo sábado/toda sexta,
 * madrugada, "mais tarde/cedo", "depois" solto, mês com preposição
 * e data ("dia 25 de dezembro") — em qualquer posição/produto.
 * Sábado/domingo soltos são sempre dia da semana. Segunda a sexta
 * soltos só saem fora de construção de ordinal: precedidos de
 * um/uma/a/o/outra/e/mais ou seguidos de de/metade/produto/tamanho
 * ficam no texto, então a repetição com ordinal NÃO reabre —
 * "vitamina de banana e uma segunda (de banana)" (e calzone/suco/
 * pizza/macarronada/pastel/coxinha) continua confirmando a
 * quantidade, e "segunda metade" precifica a metade (o ordinal
 * sai, a metade fica).
 */
const cacheRegexTempo = new Map<string, RegExp>();
function regexTempo(source: string, flags = ""): RegExp {
  const chave = `${flags}\n${source}`;
  let regex = cacheRegexTempo.get(chave);
  if (!regex) {
    regex = new RegExp(source, flags);
    cacheRegexTempo.set(chave, regex);
  }
  regex.lastIndex = 0;
  return regex;
}

function semContextoTempo(n: string): string {
  const DIA = "(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)";
  const PERIODO = "(?:noite|tarde|manha|madrugada)";
  const MES =
    "(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)";
  // Construções de tempo por forma, não por frase (reauditoria 11):
  // "daqui a uma semana", "toda semana", "no fim do mês", "meio-dia",
  // "8 da noite", "dia cinco", "em 2027", "25/12/2026", "no carnaval",
  // "logo logo", "no almoço", "semana retrasada" são o mesmo contexto
  // das formas anteriores e saem antes de qualquer leitura, em
  // qualquer posição/produto. A construção exige a palavra de tempo
  // (unidade/período/feriado), então item/sabor/quantidade reais não
  // saem: "2 pizzas", "meia pizza" (metade), "1/2 pizza" e a
  // repetição com ordinal ("uma segunda de banana") ficam no texto.
  // Período nomeado por construção (reauditoria 18): carnaval/natal/
  // páscoa/recesso/feriadão/festa junina/ano novo/semana santa e
  // vizinhos (são joão, dia das mães/pais, réveillon, quaresma,
  // advento...) são o mesmo alvo de tempo de estação/férias/feriado
  // em qualquer construção — inclusive plural ("festas juninas",
  // "feriadões") e recesso (escolar/de fim de ano/de mês).
  // Período nomeado comum também é o mesmo alvo (reauditoria 19:
  // copa (do mundo), black friday, olimpíadas, arraial, micareta,
  // festa de são joão e semana do consumidor confirmavam à toa com
  // e sem "vezes", em qualquer produto). Entrando no FERIADO, toda
  // construção que já valia p/ carnaval/natal vale p/ eles:
  // durante/na/a cada/semana/vespera/fim do período e solto.
  const FERIADO =
    `(?:semanas? do (?:consumidor|cliente)|festas? de (?:sao|santo|santa) [a-z]+|festas? de (?:natal|carnaval|pascoa)|festas? (?:de|da|do|das|dos) (?:aniversarios?|padroeir[oa]s?|casamentos?|formaturas?|batizados?|cidade|bairro)|aniversarios?|padroeir[oa]s?|copas?(?: do mundo| america)?|black ?friday|cyber monday|jogos olimpicos|olimpiadas?|arraia(?:l|is|s)?|micaretas?|dia da consciencia negra|consciencia negra|sabado de aleluia|domingo de pascoa|feriado prolongado|feriadao|feriadoes|sexta feira santa|quarta feira de cinzas|quarta de cinzas|dia do trabalho|dia do trabalhador|dia da independencia|independencia|dia de todos os santos|todos os santos|nossa senhora aparecida|proclamacao da republica|anos? novos?|semanas? santas?|corpus christi|festas? juninas?|festas? julinas?|festa de fim de ano|dia das maes|dia da mae|dia dos pais|dia do pai|dia das criancas|dia da crianca|dia dos namorados|dia do namorado|dia da mulher|dia dos professores|dia do professor|dia das avos|dia do consumidor|dia do cliente|dia das bruxas|halloween|santo antonio|sao joao|sao pedro|carnava(?:l|is)|pascoas?|nata(?:l|is)|finados|tiradentes|reveillons?|quaresmas?|adventos?|recessos?(?: escolar| de fim de ano| de ${MES})?)`;
  const UNIDADE =
    "(?:segundos?|minutinhos?|minutos?|min|horinhas?|horas?|dias?(?: uteis)?|semanas?|quinzenas?|mes|meses|bimestres?|trimestres?|semestres?|anos?|decadas?|instantes?)";
  const QTD_TEMPO =
    "(?:(?:vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)(?: e (?:um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove))?|\\d+|um|uma|uns|umas|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|alguns|algumas|poucos|poucas|varios|varias|muitos|muitas|diversos|diversas|meia|meio)";
  const HORA_NUM = "(?:\\d{1,2}|uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)";
  const PRAZO_PREFIXO = "(?:dentro (?:da|do|de|das|dos) |daqui a )?";
  const MINUTO_EXTENSO =
    "(?:cinco|dez|quinze|vinte(?: e cinco)?|trinta(?: e cinco)?|quarenta(?: e cinco)?|cinquenta(?: e cinco)?|\\d{1,2})";
  const DIA_EXTENSO =
    "(?:(?:vinte|trinta)(?: e (?:um|dois|tres|quatro|cinco|seis|sete|oito|nove))?|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|um|dois|tres|quatro|cinco|seis|sete|oito|nove)";
  // Feriado dito pela data é o mesmo alvo de tempo do período
  // nomeado (reauditoria 19: "duas vezes no sete de setembro/no
  // quinze de novembro/no primeiro de maio/no dois de novembro/no
  // doze de outubro" e com algarismo "em 7 de setembro/no 15 de
  // novembro/no 25 de dezembro" cobravam 2x calado; quantidade
  // real com essa frequência confirmava à toa). Número falado ou
  // algarismo + de + mês, com ano opcional. Só sai como alvo de
  // tempo: quantidade colada no produto ("7 pizzas em setembro",
  // "duas pizzas no sete de setembro") fica no texto.
  // Data com barra/hífen/ponto é a MESMA data (reauditoria 20:
  // "duas vezes em 25/12/no 25/12/em 07/09/em 7/9/em 25-12/em
  // 25.12", suco/calzone idem, moldura antes, todo/véspera idem
  // cobravam 2x calado; "a cada/2x/uma vez em 25/12" confirmavam
  // à toa) — o norm troca "/" e "-" por espaço e mantém o ".",
  // então DD/MM, DD-MM e DD.MM (ano opcional) entram no mesmo
  // alvo. Mês válido (1-12) separa da hora ("18 30" não é data)
  // e o alvo só sai com marcador de tempo (preposição/cada/todo/
  // véspera/vezes), então fração colada no produto ("1/2 pizza")
  // e decimal de quantidade ("2.5 pizzas") ficam no texto e
  // continuam confirmando.
  const DATA_NUM =
    "(?:(?:0?[1-9]|[12]\\d|3[01])(?: |\\.)(?:0?[1-9]|1[0-2])(?:(?: |\\.)(?:19|20)\\d\\d|(?: |\\.)\\d{2})?)";
  const DATA = `(?:(?:primeiro|${DIA_EXTENSO}|\\d{1,2}) de ${MES}(?: de (?:19|20)\\d\\d)?|${DATA_NUM})`;
  // Aproximação de prazo: "daqui a umas duas/três horas", "daqui
  // umas 2 horas" (reauditoria 19 confirmava citando daqui) é o
  // mesmo "daqui a duas horas" — o marcador aproximado entra
  // antes da quantidade, exigindo a unidade depois.
  const APROX = "(?:umas?|uns|mais ou menos|cerca de|em torno de|aproximadamente|quase)";
  // Limite de duração é o mesmo aproximado (reauditoria 25: "daqui
  // a no máximo/no mínimo/pelo menos 20 minutos" confirmava à toa
  // citando daqui maximo/mais menos, com e sem frequência).
  const LIMITE = "(?:no maximo|no minimo|pelo menos|ao menos)";
  const NAO_PRODUTO =
    "(?!\\s+(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburgueres?|coxinhas?|lanches?|bebidas?|bordas?|adicionais|refrigerantes?)\\b)";
  // Hora falada inteira, treze a vinte e quatro inclusive
  // (reauditoria 14): "às dezenove/vinte horas", "depois das
  // dezoito", "antes das vinte e uma" são hora igual a "às nove".
  // Só sai com marcador de hora (às/horas/antes-depois das/até) e
  // produto logo depois continua quantidade (NAO_PRODUTO).
  const HORA_FALADA =
    "(?:vinte e (?:uma|um|duas|dois|tres|quatro)|vinte|dezenove|dezoito|dezessete|dezesseis|quinze|quatorze|catorze|treze|" +
    HORA_NUM +
    ")";
  const PERIODO_PLURAL = "(?:noites?|tardes?|manhas?|madrugadas?)";
  // Cauda de frequência (reauditorias 15 a 17): o que vem depois de
  // "N vezes"/"Nx" quando é contexto de tempo, nunca quantidade.
  // Preposição composta é a mesma cauda: "duas vezes durante a
  // semana/dentro do mês/ao longo da semana/no decorrer da
  // quinzena/em cada sábado" (cobravam 2x calado; "uma vez/2x
  // durante a semana" confirmavam à toa), adjetivo de frequência
  // ("duas vezes semanal/mensal") e advérbio "-mente" ("duas vezes
  // semanalmente/mensalmente/diariamente/quinzenalmente/
  // anualmente" cobravam N vezes calado; "2x/uma vez semanalmente"
  // confirmavam à toa). "Por cada" é o mesmo "a cada/em cada"
  // ("duas vezes por cada semana/mês/dia/sábado" = 2x calado), a
  // estação/férias são unidade de tempo na cauda ("duas vezes
  // durante o verão/inverno/outono/a primavera/as férias", e com
  // qualquer preposição: no verão, dentro/ao longo do verão), a
  // preposição composta aceita "cada" ("durante cada semana",
  // "dentro/ao longo/no decorrer de cada mês") e "mesmo" é o mesmo
  // determinante ("duas vezes no mesmo mês/na mesma semana").
  // Horário/período/época/tempo de refeição/férias/estação também
  // são o alvo ("no horário do almoço", "em tempo de férias" —
  // sem isso o contexto saía sozinho e o "duas vezes" multiplicava
  // ou confirmava). O alvo exige palavra de tempo, então
  // quantidade real e produto ficam no texto: "duas vezes" sem
  // cauda e "duas vezes a pizza" continuam quantidade.
  const ESTACAO = "(?:verao|inverno|primavera|outono)";
  const REFEICAO = "(?:cafe da manha|lanche da tarde|almoco|janta|jantar|ceia|cafe|lanche|merenda)";
  const FREQ_ADV =
    "(?:diariamente|semanalmente|quinzenalmente|mensalmente|bimestralmente|trimestralmente|semestralmente|anualmente)";
  // Período nomeado é alvo da cauda igual a estação/férias/feriado
  // (reauditoria 18: "duas vezes durante o carnaval/o natal/o
  // recesso/a páscoa/o feriadão/a festa junina", "no carnaval/na
  // páscoa" cobravam 2x calado; "durante o ano novo/a semana santa"
  // confirmavam citando novo/santa). Vem ANTES da unidade p/ a
  // forma longa ganhar ("semana santa" não pode sair só "semana",
  // "ano novo" só "ano", "dia das mães" só "dia", "sábado de
  // aleluia" só "sábado"), junto da semana/véspera/dia do período
  // nomeado ("na semana do natal", "na véspera do natal", "no dia
  // de natal") e do começo/meio/fim do período ("no fim do ano").
  const FREQ_ALVO =
    `(?:${FERIADO}|${DATA}` +
    `|(?:semana|quinzena|mes|ano) (?:de|do|da) (?:${FERIADO}|${DATA}|${MES}|feriado|mes|ano|consumidor|cliente)` +
    `|vespera (?:de|do|da) (?:${FERIADO}|${DATA}|feriado)` +
    `|feriados? (?:de|do|da) (?:${DATA}|${FERIADO})` +
    `|dia (?:de|do|da) (?:${FERIADO}|${MES}|mes|ano|semana)` +
    `|dia ${DATA}` +
    `|(?:comeco|inicio|meio|metade|virada|fim|final) (?:do|da|de|ao|a) (?:${FERIADO}|mes|semana|ano|quinzena|trimestre|semestre|feriado|dia|${MES})` +
    `|(?:horario|hora) (?:de|do|da) ${REFEICAO}` +
    `|${UNIDADE}|${DIA}s?(?: feiras?)?|${PERIODO_PLURAL}|${MES}|feriados?|ferias(?: escolares)?|${ESTACAO}` +
    `|(?:fins|fim|finais|final) de semana|${REFEICAO}|festas?` +
    `|(?:periodo|epoca|tempo|temporada) (?:de|do|da|das|dos) (?:ferias(?: escolares)?|${ESTACAO}|${FERIADO}|${MES}|${UNIDADE}|feriado|festas?)` +
    `|(?:tempo|periodo|epoca|temporada))`;
  // Artigo o/os + alvo de tempo sem preposição é a mesma moldura
  // de "a páscoa/a semana" (que a preposição "a" já cobria):
  // "duas vezes o carnaval/o natal/o feriado/o sábado" cobrava
  // 2x calado e "o mês/o ano" confirmava à toa. Fora refeição e
  // festa genérica do alvo: "o lanche" continua item perguntado.
  const ALVO_ARTIGO =
    `(?:${FERIADO}|${DATA}` +
    `|(?:semana|quinzena|mes|ano) (?:de|do|da) (?:${FERIADO}|${DATA}|${MES}|feriado|mes|ano|consumidor|cliente)` +
    `|vespera (?:de|do|da) (?:${FERIADO}|${DATA}|feriado)` +
    `|feriados? (?:de|do|da) (?:${DATA}|${FERIADO})` +
    `|dia (?:de|do|da) (?:${FERIADO}|${MES}|mes|ano|semana)` +
    `|dia ${DATA}` +
    `|(?:comeco|inicio|meio|metade|virada|fim|final) (?:do|da|de|ao|a) (?:${FERIADO}|mes|semana|ano|quinzena|trimestre|semestre|feriado|dia|${MES})` +
    `|${UNIDADE}|${DIA}s?(?: feiras?)?|${PERIODO_PLURAL}|${MES}|feriados?|ferias(?: escolares)?|${ESTACAO}` +
    `|(?:fins|fim|finais|final) de semana` +
    `|(?:periodo|epoca|tempo|temporada)(?: (?:de|do|da|das|dos) (?:ferias(?: escolares)?|${ESTACAO}|${FERIADO}|${MES}|${UNIDADE}|feriado|festas?))?)`;
  // "Pra cada" é o mesmo "para/por/a/em cada" (reauditoria 18:
  // "duas vezes pra cada semana/mês" cobrava 2x calado, suco/
  // vitamina idem; "2x/uma vez pra cada" confirmavam à toa) — o
  // ramo cada aceita pra em qualquer unidade/produto/posição.
  // Determinante do alvo (mesmo/próximo/pleno/último/primeiro) e
  // pelo/pela são a mesma moldura ("no próximo carnaval", "em
  // pleno carnaval", "pelo natal", "pela páscoa").
  // "Por todo/toda o/a + período" é a mesma moldura de "durante
  // todo o carnaval" (reauditoria 19: "duas vezes por todo o
  // carnaval/por todo o natal/por toda a páscoa" cobrava 2x
  // calado, moldura antes idem; "por todo o mês/toda a semana/
  // todo o ano" confirmava à toa) — todo/toda com artigo entra
  // como determinante em qualquer preposição e no ramo todo.
  // Preposição coloquial é a mesma preposição (reauditoria 19,
  // confirmava à toa): p/ (o norm apaga a barra, sobra "p", e
  // "p semana" sem barra é a mesma forma), pros/pras/pro/pra/
  // para e num/numa/nuns/numas antes do alvo de tempo — "duas
  // vezes p/ semana", "2x p/ mês", "p/ cada semana", "pros fins
  // de semana/pros sábados", "pras férias/festas juninas", "numa
  // semana/num mês/num sábado/numa sexta". O alvo exige palavra
  // de tempo, então tamanho P colado no produto ("pizza p") e
  // quantidade real ficam no texto. Ordinal inteiro é
  // determinante ("na primeira/segunda quinzena" confirmava
  // citando quinzena; segunda/terceira/quarta faltavam) e
  // quantidade antes da unidade também ("por duas semanas").
  // Resto colado no alvo sai junto ("pras férias de julho",
  // "numa semana que vem", "na copa de 2026" pelo ano solto
  // depois), p/ não sobrar resíduo.
  // "O/a + período + todo/toda" POSPOSTO, sem preposição, é a
  // mesma moldura de "por todo o carnaval" (reauditoria 20:
  // "duas vezes o carnaval todo/o natal todo/o feriado todo",
  // suco idem, cobravam 2x calado; "o mês/ano todo" e inteiro/
  // inteira — semana/mês/ano/natal — confirmavam à toa, com e
  // sem vezes). Alvo de tempo + todo/toda/todos/todas/inteiro/
  // inteira entra como ramo próprio (com ou sem artigo, em
  // qualquer posição/produto) e como sufixo de qualquer ramo
  // marcado ("pelo/durante o/na semana inteira", "por todo o
  // carnaval inteiro"). O sufixo não come o todo que abre outra
  // construção ("por semana todo sábado", "na copa todo o
  // carnaval") e o ramo posposto não casa dentro de ponto no
  // tempo ("depois do carnaval todo duas vezes" continua 2x).
  // Festa genérica com marcador é o mesmo período (menor da
  // reauditoria 20: "duas vezes pras festas" confirmava à toa;
  // "na festa de santo antônio" idem, pelo FERIADO acima) — só
  // no alvo marcado, festa solta continua resíduo.
  const ORDINAL_TEMPO = "(?:primeir[oa]s?|segund[oa]s?|terceir[oa]s?|quart[oa]s?|ultim[oa]s?)";
  const DET_TEMPO =
    `(?:mesm[oa]s?|proxim[oa]s?|plen[oa]s?|${ORDINAL_TEMPO}|tod[oa]s?(?: (?:o|a|os|as))?|${QTD_TEMPO})`;
  const TODO_POSPOSTO = "(?:tod[oa]s?|inteir[oa]s?)";
  // Cauda única de tempo (reauditoria 21): "até + alvo", hora
  // posposta e intervalo de datas são o MESMO contexto de
  // "em 25/12" — antes cada um saía sozinho nas formas genéricas
  // abaixo e o "duas vezes" sobrava como quantidade ("duas vezes
  // até 25/12/às 21h/21h/de 25/12 a 01/01" cobravam 2x calado;
  // "2x/uma vez" e quantidade real confirmavam à toa). Agora são
  // pedaços da mesma cauda, em qualquer ordem/posição/produto:
  // a frequência casa com um pedaço e os outros da sequência
  // saem na moldura solta ("às 21h em 25/12", "em 25/12 às 21h",
  // "21h do dia 25/12", "até 25/12 às 21h"), antes ou depois do
  // "vezes/Nx". Ponto no
  // tempo continua quantidade: pedaço dentro de antes/depois/ate
  // não casa (NAO_PONTO), então "duas vezes depois do
  // jantar/da páscoa/de 25/12/das 21h" continua 2x. Hora colada
  // no produto continua quantidade e confirma (NAO_PRODUTO:
  // "às vinte e uma pizzas", "duas e meia/sete e quinze/18 30
  // pizzas"); quantidade real antes do produto fica no texto e
  // só ela multiplica.
  const NAO_PONTO =
    "(?<!\\b(?:antes|depois|ate) (?:do|da|de|dos|das) )(?<!\\b(?:antes|depois|ate) )";
  const HORA_CORE =
    `(?:(?<!\\b(?:${MINUTO_EXTENSO}|um|uma|faltam|falta) (?:para|pra|pro|pras) )(?<!\\bdaqui )(?:as|a) (?:\\d{1,2}h(?:\\d{2}(?:min)?)?(?: em ponto)?|(?:[01]?\\d|2[0-3]) [0-5]\\d(?:h|min)?|${HORA_FALADA}(?: horas?)?(?: e (?:meia|${MINUTO_EXTENSO}))?(?: em ponto)?(?: da ${PERIODO})?)` +
    `|(?<!\\bdaqui (?:a )?)(?<!\\bdentro de )(?<!\\b(?:daqui (?:a )?|dentro de |faltam |falta )(?:umas|uns|quase|aproximadamente) )(?<!\\b(?:daqui (?:a )?|dentro de |faltam |falta )(?:cerca de|mais ou menos) )(?:\\d{1,2}h(?:\\d{2}(?:min)?)?(?: em ponto)?|(?:[01]?\\d|2[0-3]) [0-5]\\d(?:h|min)?` +
    `|${HORA_FALADA} horas?(?: em ponto)?|${HORA_NUM} (?:e (?:meia|${MINUTO_EXTENSO})(?: da ${PERIODO})?|em ponto(?: da ${PERIODO})?)` +
    `|meio dia(?: e ${MINUTO_EXTENSO})?|meia noite))${NAO_PRODUTO}` +
    `(?!\\s+(?:${UNIDADE}|${DIA}s?|${MES}|horas?|e\\s+(?:meia|${MINUTO_EXTENSO}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove))\\b)`;
  // "Para as 21h" é a mesma hora de "às 21h"; "faltam dez para
  // as sete" não (o para ali é da contagem regressiva, forma
  // própria abaixo) e "daqui a uma semana/hora" é prazo inteiro
  // (unidade depois da hora falada segura o pedaço).
  const HORA_ALVO =
    `${NAO_PONTO}(?:(?<!\\b(?:${MINUTO_EXTENSO}|um|uma|faltam|falta) )(?:para|pra|pro|pras|em) )?${HORA_CORE}`;
  // "Outro + palavra de tempo" (definição comentada no
  // RELATIVO abaixo) também é alvo do até: "até outro
  // horário/outra data/outra semana" é o mesmo até+tempo.
  // Qualquer/noutro/tempo+diferente são a MESMA palavra de
  // tempo com outro determinante (reauditoria 27: "duas vezes
  // em qualquer horário" cobrava 2x calado e suco idem;
  // "qualquer data", "noutro horário/noutra data/hora/semana/
  // mês/dia/noite" e "horário/data diferente" confirmavam à
  // toa, com e sem frequência, moldura, quantidade real e
  // extra). Por construção, a palavra de tempo é uma só
  // (PALAVRA_TEMPO) e os determinantes entram juntos no
  // RELATIVO, no até e no ponto abaixo: qualquer/quaisquer
  // (+ outro opcional), contração noutro/noutra e o adjetivo
  // posposto diferente/distinto valem p/ horário/data e p/
  // toda palavra de tempo (dia/hora/semana/mês/noite/feriado/
  // fim de semana...), em qualquer posição/produto. Só com
  // palavra de tempo: "outra/noutra/qualquer pizza" e "pizza
  // diferente" continuam repetição/resíduo confirmando, e
  // dentro de ponto ("depois de qualquer horário/de horário
  // diferente", "depois noutro horário") continua 2x.
  // Ocasião é a mesma palavra de tempo de momento/instante
  // (reauditoria 28: "qualquer/em outra/noutra ocasião",
  // "ocasião diferente/distinta", "ocasiões diferentes"
  // confirmavam à toa com e sem frequência, moldura, suco,
  // quantidade real e extra; ponto "depois de ocasião
  // diferente" confirmava em vez de 2x) — entra na mesma
  // PALAVRA_TEMPO, valendo p/ qualquer/outro/noutro e p/ o
  // adjetivo posposto. Menor da mesma reauditoria no mesmo
  // lugar: "vez" com esses determinantes ("noutra vez",
  // "qualquer vez", "outra vez", "vez diferente") é o mesmo
  // alvo; "duas vezes" sozinho, "mais uma vez" e "cada vez"
  // não são esta construção e ficam como estavam.
  // Intensificador entre a palavra de tempo e o adjetivo é o
  // mesmo adjetivo (reauditoria 28: "horário bem/muito/
  // bastante/totalmente/completamente/um pouco diferente",
  // "data bem diferente", "horário bem distinto" confirmavam
  // à toa em qualquer posição/produto/extra, com e sem
  // frequência) — slot único de advérbio (bem/muito/bastante/
  // totalmente/completamente/um pouco e afins, com "mais"
  // opcional) antes de diferente/distinto e dos menores
  // alternativo/diverso ("horário alternativo", "data
  // alternativa", "horário diverso"), que são o mesmo
  // adjetivo posposto. Só depois de palavra de tempo:
  // "pizza diferente/alternativa", "diversas pizzas" e
  // "outra/noutra pizza" continuam confirmando, e dentro de
  // ponto ("depois de horário bem diferente/de horário
  // alternativo/de outra vez") continua 2x.
  const PALAVRA_TEMPO =
    `(?:fim de semana|${FERIADO}|${DIA}s?(?: feiras?)?|dias?|momento|instante|ocasi(?:ao|oes)|vez(?:es)?|horarios?|datas?|horas?|semanas?|quinzenas?|mes|meses|anos?|noites?|tardes?|manhas?|madrugadas?|feriados?|festas?|bimestres?|trimestres?|semestres?|decadas?|periodo|epoca|temporada|${ESTACAO})`;
  const INTENSIFICADOR_TEMPO =
    "(?:(?:um (?:pouco|pouquinho|tanto)|bem|muito|bastante|totalmente|completamente|inteiramente|absolutamente|extremamente|realmente|super|meio|tao|ainda mais|mais)(?: (?:bem|muito|mais))? )";
  const ADJETIVO_TEMPO =
    "(?:diferentes?|distint[oa]s?|alternativ[oa]s?|divers[oa]s?)(?: demais)?";
  const DIFERENTE_SUFIXO = `(?: (?:${INTENSIFICADOR_TEMPO})?${ADJETIVO_TEMPO})?`;
  const OUTRO_TEMPO = `outr[oa]s? ${PALAVRA_TEMPO}${DIFERENTE_SUFIXO}`;
  const QUALQUER_TEMPO =
    `(?:qualquer|quaisquer)(?: outr[oa]s?)? ${PALAVRA_TEMPO}${DIFERENTE_SUFIXO}`;
  const NOUTRO_TEMPO = `noutr[oa]s? ${PALAVRA_TEMPO}${DIFERENTE_SUFIXO}`;
  const DIFERENTE_TEMPO = `${PALAVRA_TEMPO} (?:${INTENSIFICADOR_TEMPO})?${ADJETIVO_TEMPO}`;
  const TEMPO_DETERMINADO =
    `(?:${OUTRO_TEMPO}|${QUALQUER_TEMPO}|${NOUTRO_TEMPO}|${DIFERENTE_TEMPO})`;
  const ATE_ALVO =
    `${NAO_PONTO}ate (?:(?:o|a|os|as|no|na|em|pra|para) )?(?:proxim[oa] )?` +
    `(?:${TEMPO_DETERMINADO}|${HORA_CORE}|dia (?:${DATA}|\\d{1,2}(?: de ${MES})?)|${FREQ_ALVO}|hoje(?: (?:a|de|pela|na|no) ${PERIODO}| cedo)?` +
    `|amanha(?: (?:a|de|pela|na|no) ${PERIODO}| cedo)?|depois de amanha` +
    `|(?:${QTD_TEMPO} )?${UNIDADE}` +
    `|mais (?:tarde|cedo)|logo(?: mais)?|de ${PERIODO}|(?:19|20)\\d\\d` +
    `|(?:0?[1-9]|[12]\\d|3[01])${NAO_PRODUTO}(?!\\s+${UNIDADE}\\b))${NAO_PRODUTO}`;
  const ALVO_INTERVALO =
    `(?:(?:o|a|os|as) )?(?:${DATA}|${FERIADO}|${MES}|${DIA}s?(?: feiras?)?` +
    `|dia (?:${DATA}|\\d{1,2}(?: de ${MES})?)` +
    `|(?:comeco|inicio|meio|final|fim) (?:do|da|de) (?:mes|semana|ano|quinzena|${MES}|${FERIADO})` +
    `|hoje|amanha|${HORA_CORE}|(?:19|20)\\d\\d)`;
  // Intervalo falado com mês compartilhado é o mesmo intervalo
  // (reauditoria 24: "de 25 a 27 de dezembro" e "de 1 a 5 de
  // janeiro", com e sem frequência, confirmavam citando o
  // primeiro dia — a data do segundo saía sozinha e sobrava o
  // primeiro como resíduo; "de 25/12 a 27/12" e "do dia 25 ao
  // dia 27 de dezembro" já precificavam). Dia solto (algarismo
  // ou falado) só entra ancorado no mês/data do outro lado, p/
  // faixa de quantidade ("de 2 a 3 pizzas") continuar
  // confirmando: sem mês compartilhado não há intervalo.
  const DIA_SOLTO =
    `(?:(?:os |as )?dias? )?(?:primeiro|${DIA_EXTENSO}|0?[1-9]|[12]\\d|3[01])`;
  // Mês relativo é o mesmo mês compartilhado (reauditoria 25: "de
  // 3 a 7 do mês que vem/desse/deste/do próximo mês", falado e
  // "entre os dias 3 e 7 de março" confirmavam à toa citando o
  // primeiro dia/entre; menor "durante 3 a 7 de março" idem). Sem
  // mês (nomeado ou relativo) não há intervalo: "de 2 a 3 pizzas"
  // continua confirmando.
  const MES_REL =
    `(?:de ${MES}(?: de (?:19|20)\\d\\d)?|do mes que vem|do proximo mes|do mes seguinte|(?:desse|deste|dessa|desta|nesse|neste|do) mes)`;
  const INTERVALO =
    `${NAO_PONTO}(?:(?:(?:durante|de|do|da|dos|das|desde) )?${DIA_SOLTO} (?:a|ao|as|ate) ${DIA_SOLTO} ${MES_REL}` +
    `|entre ${DIA_SOLTO} e ${DIA_SOLTO} ${MES_REL}` +
    `|(?:durante|de|do|da|dos|das|desde) ${DIA_SOLTO} (?:a|ao|as|ate) ${DATA}` +
    `|(?:durante|de|do|da|dos|das|desde) ${ALVO_INTERVALO} (?:a|ao|as|ate) ${ALVO_INTERVALO}` +
    `|entre (?:(?:os |as )?dias )?${ALVO_INTERVALO} e ${ALVO_INTERVALO}` +
    // Dia solto no fim só depois do intervalo inteiro falhar,
    // senão rouba o mês do segundo lado ("de 25/12 a 27/12"
    // casava "de 25 12 a 27" e sobrava o 12).
    `|(?:de|do|da|dos|das|desde) ${DATA} (?:a|ao|as|ate) ${DIA_SOLTO}(?!\\s+(?:(?:0?[1-9]|1[0-2])(?!\\d)|de ${MES}\\b)))${NAO_PRODUTO}`;
  // "Daqui a/em/dentro de + duração" é pedaço da mesma cauda
  // (reauditoria 24: "duas vezes daqui a 5 minutos/uma hora/
  // meia hora/um minutinho/2 dias/uma semana/um mês/30
  // minutos", moldura antes, 2x/uma vez, quantidade real e
  // extra confirmavam citando daqui — a duração saía nas
  // formas genéricas de prazo e sobrava o "daqui a" como
  // resíduo; "daqui a 1h/45min" com frequência cobrava 2x
  // calado). Duração falada ou algarismo, unidade de tempo
  // qualquer (minuto/hora/dia/semana/mês...), meia hora, hora
  // e meia, aproximado ("umas duas horas") e colado em h/min
  // são a mesma duração. Sem unidade não casa ("daqui a 5"
  // continua confirmando) e produto logo depois segura
  // (NAO_PRODUTO). Ponto no tempo continua quantidade:
  // NAO_PONTO e "depois de 5 minutos" (ambíguo registrado)
  // não é esta construção.
  // Limite antes e aproximado depois são a mesma duração
  // (reauditoria 25: "daqui a no máximo/no mínimo/pelo menos 20
  // minutos", "em/dentro de no máximo uma hora", "daqui a 20
  // minutos/meia hora mais ou menos", "uns 20 minutos mais ou
  // menos" confirmavam à toa em qualquer posição/produto/
  // quantidade/extra; menores "um mês e meio/dois meses e meio",
  // "15 dias corridos" e "em torno de 20 minutos" idem). Unidade
  // continua obrigatória: "daqui a no máximo 5" e "daqui a 20
  // mais ou menos" sem unidade continuam confirmando.
  // Limite POSPOSTO e limite+aproximado JUNTOS são a mesma
  // duração (reauditoria 26: "daqui a/em 20 minutos no máximo",
  // "meia hora no máximo", "15 dias corridos no máximo" e
  // "daqui a no máximo uns 20/vinte minutos", "pelo menos uns
  // 20 minutos", "no máximo cerca de 20 minutos" confirmavam
  // à toa citando maximo, com e sem frequência, em qualquer
  // posição/produto/quantidade, e com borda perdiam até o
  // sabor). Por construção: o sufixo da duração aceita o
  // limite depois da unidade (também sem daqui/em: "20 minutos
  // no máximo" solto é a mesma cauda) e o prefixo aceita até
  // dois marcadores de limite/aproximado em qualquer ordem
  // antes do núcleo. Unidade continua obrigatória dos dois
  // lados: "daqui a 20 no máximo" e "daqui a no máximo 20"
  // sem unidade continuam confirmando, e produto logo depois
  // segura (NAO_PRODUTO).
  const DURACAO_SUFIXO =
    `(?: corridos?)?(?: (?:mais ou menos|aproximadamente|${LIMITE}))?(?: (?:mais ou menos|aproximadamente|${LIMITE}))?`;
  const DURACAO_CORE_BASE =
    `(?:\\d+ ?h(?: ?\\d{2} ?(?:min|minutos?)?)?|\\d+ ?(?:min|minutinhos?|minutos?)|(?:${QTD_TEMPO} )?${UNIDADE}(?: e (?:meia|meio|${MINUTO_EXTENSO})(?: minutos?)?)?)`;
  const DURACAO_CORE_EM_BASE =
    `(?:\\d+ ?h(?: ?\\d{2} ?(?:min|minutos?)?)?|\\d+ ?(?:min|minutinhos?|minutos?)|${QTD_TEMPO} ${UNIDADE}(?: e (?:meia|meio|${MINUTO_EXTENSO})(?: minutos?)?)?)`;
  const DURACAO_CORE = `${DURACAO_CORE_BASE}${DURACAO_SUFIXO}`;
  const DURACAO_CORE_EM = `${DURACAO_CORE_EM_BASE}${DURACAO_SUFIXO}`;
  const DURACAO_PREFIXO = `(?:(?:${LIMITE}|${APROX}) ){0,2}`;
  const DURACAO =
    `${NAO_PONTO}(?:(?:daqui(?: a)?|dentro de) ${DURACAO_PREFIXO}${DURACAO_CORE}` +
    `|em ${DURACAO_PREFIXO}${DURACAO_CORE_EM}` +
    `|(?:${LIMITE}|em torno de|cerca de)(?: (?:${APROX}|${LIMITE}))? ${DURACAO_CORE_EM}` +
    `|${APROX} ${LIMITE} ${DURACAO_CORE_EM}` +
    `|${DURACAO_CORE_EM_BASE}(?: corridos?)?(?: (?:mais ou menos|aproximadamente))? ${LIMITE})` +
    `${NAO_PRODUTO}`;
  // "Do dia 25/12/do natal/da semana/de dezembro" é o mesmo alvo
  // com de/do/da; sabor/tipo depois do de não é alvo ("pizza de
  // calabresa", "macarronada de carne" ficam). Cabeça de
  // construção maior segura o pedaço ("fim de semana", "semana
  // de natal" saem inteiros nas formas próprias).
  const DE_ALVO =
    `${NAO_PONTO}(?<!\\b(?:fim|final|fins|semana|mes|ano|quinzena|vespera|feriado|dia|comeco|inicio|meio|metade|virada|horario|hora|periodo|epoca|tempo|temporada|prazo|maximo|minimo|meados|passagem|festas?|aniversarios?|primeiro|${DIA_EXTENSO}) )(?<!\\d )` +
    `(?:de|do|da|dos|das) (?:(?:${DET_TEMPO}) )?(?:hoje|amanha|${ALVO_ARTIGO})${NAO_PRODUTO}` +
    `(?!\\s+em\\s+(?:semana|mes|ano|dia|quinzena)\\b)`;
  // Dia relativo solto é o mesmo alvo de "até hoje" e de "duas
  // vezes sexta" (reauditoria 22: "duas/três vezes hoje/amanhã",
  // suco/calzone idem, cobravam 2x/3x calado; "2x/uma vez hoje",
  // quantidade real e extra nessa forma confirmavam à toa).
  // Hoje/amanhã/ontem/anteontem/agora/mais tarde/mais cedo, com
  // período/cedo/mesmo colado ("hoje à noite/de manhã", "amanhã
  // cedo/à noite"), com pra/para ("pra hoje", "para amanhã",
  // "pra amanhã cedo") e "dia de hoje" entram como pedaço da
  // mesma cauda, em qualquer ordem/posição/produto — moldura
  // antes ("hoje duas vezes") idem. Ponto no tempo continua
  // quantidade (NAO_PONTO: "duas vezes depois de amanhã/depois
  // do jantar/antes de hoje" continua 2x) e quantidade real
  // antes do produto fica no texto e só ela multiplica.
  // Sinônimo comum de agora/mais tarde é o MESMO pedaço
  // (reauditoria 23: "duas vezes logo mais/daqui a pouco/já já/
  // agorinha/daqui a pouquinho/bem mais cedo/nesse momento/por
  // agora/por hoje/ainda hoje", suco/calzone idem e moldura
  // colada, cobravam 2x calado; "2x logo mais", "uma vez daqui
  // a pouco", quantidade real e extra nessas formas confirmavam
  // à toa; "duas vezes muito mais tarde" confirmava citando
  // muito). Logo mais/logo/logo/daqui a (um) pouco/pouquinho/
  // já já/agorinha/cedinho, bem/muito mais tarde/cedo, nesse/
  // neste momento/instante, por agora/hoje/enquanto, ainda hoje
  // e vizinhos da mesma fala (em breve, de imediato, pra já)
  // entram aqui, não numa lista solta: valem na cauda, na
  // moldura colada e como alvo da regra de posição abaixo.
  // "Outro + palavra de tempo" é o mesmo dia relativo de
  // hoje/amanhã (menor da reauditoria 24: outro dia/hora/
  // momento; reauditoria 25: outra semana/outro mês/outra
  // noite/tarde/outro ano/fim de semana/sábado/outra sexta/
  // domingo/feriado confirmavam à toa com e sem frequência,
  // em qualquer posição/produto/quantidade; reauditoria 26:
  // outro horário/outra data idem, inclusive ponto "depois de
  // outro horário" confirmando em vez de 2x; reauditoria 27:
  // qualquer horário/data, noutro/noutra+tempo e horário/data
  // diferente são o mesmo determinante — TEMPO_DETERMINADO
  // definido acima, junto do até, reusado aqui com as mesmas
  // preposições, incl. "a/em/num/pra qualquer horário" e
  // "em/num horário diferente"). Só determinante+tempo:
  // "outra/noutra pizza/de banana" continua repetição
  // confirmando, e dentro de ponto ("depois de outra semana/
  // outro/qualquer horário/de horário diferente", "depois
  // noutro horário") continua 2x pela forma de ponto abaixo,
  // que reusa esta construção.
  const RELATIVO =
    `(?:(?:para|pra|pro|pras|pros|p) (?:hoje|amanha|ontem)` +
    `|(?:no|na|em|para|pra) dia de (?:hoje|amanha|ontem)` +
    `|dia de (?:hoje|amanha|ontem)` +
    `|daqui (?:a )?(?:um )?(?:pouco|pouquinho)(?: tempo)?|daqui a nada` +
    `|(?:(?:no|na|em|para|pra|pro|pras|pros|num|numa|nuns|numas|a) )?(?:um |uma )?${TEMPO_DETERMINADO}` +
    `|logo (?:mais|logo|cedo)|mais logo|ja ja|(?:para|pra) ja` +
    `|agorinha|cedinho|(?:de )?(?:tardinha|noitinha|manhazinha)` +
    `|(?:nesse|neste|naquele|no|num|de) (?:exato )?(?:momento|instante)` +
    `|por (?:agora|hoje|enquanto|ora)|ainda (?:hoje|agora)` +
    `|em breve|brevemente|de imediato|imediatamente` +
    `|(?:o )?quanto antes` +
    `|assim que (?:possivel|der|puder)|quando (?:der|puder|quiser|possivel)` +
    `|rapidinho|rapidamente|(?:com |de )?urgencia|urgentemente` +
    `|(?:bem |muito )?cedo|(?:bem|muito) tarde` +
    `|hoje|amanha|ontem|anteontem|agora` +
    `|(?:um (?:pouco|pouquinho) |o |bem |muito |bastante )?mais (?:tarde|cedo)(?: um (?:pouco|pouquinho)| possivel)?)` +
    `(?: (?:a|de|pela|na|no) ${PERIODO}| ${PERIODO}| cedo| mesmo| ainda| ja` +
    `| mais (?:tarde|cedo)(?: um (?:pouco|pouquinho)| possivel)?)?${NAO_PRODUTO}`;
  // Festa/período de alguém é o mesmo período nomeado (menor da
  // reauditoria 22: "duas vezes no aniversário da minha filha"
  // confirmava citando filha): possessivo ou parentesco depois
  // do alvo sai junto no sufixo, produto depois do possessivo
  // não sai.
  const SUFIXO_TEMPO =
    `(?: ${TODO_POSPOSTO}(?!\\s+(?:${DIA}s?|${UNIDADE}|o|a|os|as)\\b))?` +
    `(?: (?:de|do|da|dos|das) (?:meu|minha|meus|minhas|seu|sua|seus|suas|dele|dela|deles|delas|nosso|nossa|nossos|nossas) (?!(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburgueres?|coxinhas?|lanches?|bebidas?|bordas?|adicionais|refrigerantes?)\\b)[a-z]+` +
    `| (?:de|do|da|dos|das) (?:filha|filho|mae|pai|irma|irmao|avo|neta|neto|sobrinha|sobrinho|esposa|marido|namorada|namorado|crianca|menina|menino|bebe)\\b` +
    `| (?:de|do|da) ${MES}(?: de (?:19|20)\\d\\d)?| de (?:19|20)\\d\\d` +
    `| que (?:vem|entra|chega|comeca|inicia|passou)| passad[oa]s?| seguinte| entrante| retrasad[oa]s?| uteis| util)?`;
  const FREQ_TAIL_MARCADA =
    `(?:${INTERVALO}|${ATE_ALVO}|${HORA_ALVO}|${DURACAO}` +
    `|${NAO_PONTO}(?<!\\bde )${RELATIVO}` +
    `|${NAO_PONTO}(?:(?:em|no) )?ano de (?:19|20)\\d\\d${NAO_PRODUTO}` +
    `|(?:cada|toda) vez` +
    `|${NAO_PONTO}(?:(?:o|a|os|as) )?${FREQ_ALVO} ${TODO_POSPOSTO}` +
    `|${NAO_PONTO}(?:o|os) ${ALVO_ARTIGO}` +
    `|${NAO_PONTO}(?:(?:a|em|por|para|pra|pro|pros|pras|p|de) )?cada (?:${QTD_TEMPO} )?${FREQ_ALVO}` +
    `|${NAO_PONTO}tod[oa]s?(?: (?:o|a|os|as))?(?: sant[oa]s?)? ${FREQ_ALVO}` +
    `|${NAO_PONTO}(?:durante|dentro|ao longo|no decorrer) (?:(?:a|o|as|os|de|da|do|das|dos) )?(?:(?:cada|esta|este|estas|estes|essa|esse|nessa|nesse|nesta|neste|${DET_TEMPO}) )?${FREQ_ALVO}` +
    `|${NAO_PONTO}(?:por|para|pra|pro|pros|pras|p|ao|a|aos|as|na|no|nas|nos|num|numa|nuns|numas|em|nesse|neste|naquele|nessa|nesta|naquela|pelo|pela|pelos|pelas) (?:(?:${DET_TEMPO}) )?(?:dias alternados|${FREQ_ALVO})` +
    `|${DE_ALVO}` +
    `|${FREQ_ADV}` +
    `|(?:diari[oa]s?|semana(?:l|is)|quinzena(?:l|is)|mensa(?:l|is)|bimestra(?:l|is)|trimestra(?:l|is)|semestra(?:l|is)|anua(?:l|is)))` +
    `${SUFIXO_TEMPO}`;
  const FREQ_TAIL = `(?:${FREQ_TAIL_MARCADA}|${NAO_PONTO}${ALVO_ARTIGO}${SUFIXO_TEMPO})`;
  const TEMPO_SEQ = `(?:${FREQ_TAIL})(?: ${FREQ_TAIL}){0,3}`;
  // Ano solto com frequência confirma, nunca precifica calado
  // (reauditoria 21: "duas vezes em 2027" cobrava 2x; sem vezes
  // "em 2027" é contexto 1x e "2027 pizzas" confirma a
  // quantidade). A frequência + ano solto (em qualquer ordem, com
  // pedaços de tempo no meio) vira sinal de quantidade p/ a
  // confirmação existente citar o ano; data/mês/intervalo/até
  // com ano são alvo de tempo e não caem aqui ("em dezembro de
  // 2027", "de 2026 a 2027", "até 2027" precificam 1x).
  const FREQ_HEAD =
    `(?:(?:${QTD_TEMPO}|cem|mil) )?(?:vez|vezes)|\\d+ ?x|${QTD_TEMPO} x|(?:cada|toda) vez`;
  const nAnoFreq =
    /\b(?:19|20)\d\d\b/.test(n) && /(?:vez|vezes|\dx|\bx\b)/.test(n)
      ? n
          .replace(
      regexTempo(`\\b(?:${FREQ_HEAD})(?: ${TEMPO_SEQ})? (?:em|no) ((?:19|20)\\d\\d)\\b`, "g"),
      " quantidade $1 ",
    )
    .replace(
      regexTempo(`\\b(?:em|no) ((?:19|20)\\d\\d)(?: ${TEMPO_SEQ})? (?:${FREQ_HEAD})\\b`, "g"),
      " quantidade $1 ",
    )
    .replace(regexTempo(`\\b(?:${FREQ_HEAD}) ((?:19|20)\\d\\d)\\b`, "g"), " quantidade $1 ")
          .replace(
            regexTempo(`(?<!\\bde )(?<!\\d )(?<!\\b(?:${MES}) )\\b((?:19|20)\\d\\d) (?:${FREQ_HEAD})\\b`, "g"),
            " quantidade $1 ",
          )
      : n;
  // Tempo em qualquer posição + frequência é a mesma frequência
  // da cauda colada (reauditoria 23: "hoje/amanhã/ontem/amanhã
  // de tarde quanto custa a pizza... duas vezes", intercalado
  // "quanto custa hoje a pizza.../a pizza grande hoje de
  // calabresa duas vezes" e "até amanhã/de hoje até amanhã/
  // 25/12/sexta/no natal/às 21h/em dezembro quanto custa...
  // duas vezes" cobravam 2x calado; "hoje... 2x/uma vez",
  // quantidade real e extra nessas formas confirmavam à toa).
  // Por construção: havendo cabeça de frequência (N vezes/Nx/
  // uma vez/cada vez) E um alvo da MESMA cauda única
  // (FREQ_TAIL) em qualquer lugar da frase, a frequência é
  // temporal e sai — o alvo sai nas formas de sempre abaixo e
  // só a quantidade real (antes do produto) multiplica, extra
  // soma uma vez. Sem alvo, "duas vezes" sozinho continua
  // quantidade (2x). Ponto no tempo não é alvo: antes/depois
  // de + alvo é mascarado só na detecção, então "duas vezes
  // depois do jantar/da páscoa/de 25/12/de amanhã/de logo
  // mais/antes de hoje" e a moldura "depois do jantar quanto
  // custa... duas vezes" continuam 2x, sem o período colado
  // no ponto ("depois de amanhã de tarde") virar alvo. Ano
  // solto também não é alvo: ano sem âncora (não é data/mês de
  // ano/intervalo/até) com frequência em qualquer posição vira
  // sinal de quantidade e confirma citando o ano, igual à
  // forma colada acima; ano ancorado precifica pelo alvo.
  const FREQ_CABECA =
    `(?:(?:${QTD_TEMPO}|cem|mil) (?:vez|vezes)|\\d+ ?x|${QTD_TEMPO} x|(?:cada|toda) vez)`;
  let nFreqTempo = nAnoFreq;
  if (regexTempo(`\\b(?:${FREQ_CABECA})\\b`).test(nAnoFreq)) {
    const anoSolto = [...nAnoFreq.matchAll(/\b(?:19|20)\d\d\b/g)].find((m) => {
      const antes = nAnoFreq.slice(0, m.index).trimEnd();
      return !new RegExp(
        `(?:\\b(?:de|do|da|dos|das|ate|desde|entre|a|e|ano|mes|${MES})|\\d|\\.)$`,
      ).test(antes);
    });
    if (anoSolto) {
      nFreqTempo = nAnoFreq
        .replace(anoSolto[0], ` quantidade ${anoSolto[0]} `)
        .replace(regexTempo(`\\b(?:${FREQ_CABECA})\\b`, "g"), " ");
    } else {
      const semFreq = nAnoFreq.replace(regexTempo(`\\b(?:${FREQ_CABECA})\\b`, "g"), " ");
      const semPonto = semFreq.replace(
        regexTempo(
          `\\b(?:(?:antes|depois) (?:do|da|de|dos|das) (?:${RELATIVO}|${ALVO_INTERVALO}|${FREQ_ALVO}|${REFEICAO}|festas?|jogo|missa|filme|novela|aula|trabalho|escola|igreja|culto|show|banho|treino|academia|almocar|jantar|lanchar|cear|dormir|acordar|tomar cafe|${HORA_FALADA}(?: horas?)?)|(?:antes|depois) ${NOUTRO_TEMPO})` +
            `(?: (?:a|de|pela|na|no) ${PERIODO}| ${PERIODO}| cedo| mesmo)?${SUFIXO_TEMPO}\\b`,
          "g",
        ),
        " ",
      );
      const temTempo = [...semPonto.matchAll(regexTempo(`\\b(?:${FREQ_TAIL})\\b`, "g"))].some((m) => {
        // Alvo de unidade + número curto é data incompleta que
        // confirma ("duas vezes no dia 15"), não o alvo inteiro;
        // quantidade real depois de outro alvo ("hoje 3 pizzas")
        // continua contando.
        const depois = semPonto.slice(m.index + m[0].length);
        return !(
          /^\s+\d{1,2}(?!\d)/.test(depois) &&
          /(?:dia|semana|mes|ano|quinzena)$/.test(m[0].trim())
        );
      });
      if (temTempo) {
        // Sai a frequência e o alvo solto que a cauda colada
        // comia junto ("duas vezes/semana", "7/9 duas vezes",
        // alvo intercalado "pizza grande sexta/dezembro/logo
        // mais de calabresa duas vezes"): sem isso o alvo solto
        // sobrava como resíduo e confirmava à toa. Guardas:
        // produto logo depois segura o alvo (fração "1/2 pizza",
        // "3 dias úteis pizzas", hora colada continuam
        // confirmando), ordinal com artigo/outra/e fica
        // ("uma segunda de banana" continua repetição) e
        // meio/meia + período sai nas formas de hora abaixo.
        nFreqTempo = nAnoFreq
          .replace(regexTempo(`\\b(?:${FREQ_CABECA})\\b`, "g"), " ")
          .replace(
            regexTempo(
              `(?<!\\b(?:um|uma|a|o|outra|outro|outras|outros|mais|e|meio|meia|de|da|do|das|dos|\\d+|${HORA_FALADA}) )\\b(?:${FREQ_TAIL})\\b${NAO_PRODUTO}`,
              "g",
            ),
            " ",
          )
          .replace(
            regexTempo(`\\b(?:${QTD_TEMPO}|\\d+) ${UNIDADE}\\b${NAO_PRODUTO}`, "g"),
            " ",
          );
      } else if (
        regexTempo(
          `\\bdia \\d{1,2}(?!\\d)(?!\\s+(?:(?:de|do|da) (?:${MES})|\\d))\\b`,
        ).test(semPonto)
      ) {
        // Data incompleta na moldura confirma igual à colada
        // ("no dia 15 quanto custa... duas vezes" não vira 2x
        // calado nem precifica 1x): o número vira sinal de
        // quantidade e conflita com a frequência, que fica.
        // Com outro alvo de tempo na frase, o ramo acima já
        // precificou pelo alvo.
        nFreqTempo = nAnoFreq.replace(
          regexTempo(
            `\\bdia (\\d{1,2})(?!\\d)(?!\\s+(?:(?:de|do|da) (?:${MES})|\\d))\\b`,
          ),
          " quantidade $1 ",
        );
      }
    }
  }
  const limpo = nFreqTempo
    // Buscar/entregar/retirar + tempo: o verbo é do contexto de
    // tempo ("buscar sábado que vem"), não um segundo item.
    .replace(
      regexTempo(
        `\\b(?:buscar|entregar|retirar|pegar|levar|reservar|agendar)\\b(?=\\s+(?:${DIA}|semana|mes|ano|amanha|hoje|ontem|daqui|depois|logo|no|na|em|as|cedinho|agorinha|${FERIADO})\\b)`,
        "g",
      ),
      " ",
    )
    // Construções da reauditoria 14, antes de qualquer leitura e
    // das formas que comem só um pedaço: frequência com qualquer
    // preposição NUNCA é quantidade ("duas vezes ao dia" cobrava
    // 2x calado; "uma vez ao dia"/"2x ao dia" confirmavam à toa),
    // e o tempo comum vizinho sai inteiro exigindo a palavra de
    // tempo, em qualquer posição/produto. Quantidade real com o
    // produto depois fica ("2 pizzas… duas vezes ao dia" = 2x
    // pelo 2; "pizza… duas vezes" sem unidade continua 2x).
    // Frequência (reauditoria 15): a cauda é a mesma p/ "N vez/
    // vezes" e "Nx", em qualquer posicao/produto — preposicao +
    // dia da semana no plural ("duas vezes aos sábados/às
    // segundas", que cobravam 2x calado; "uma vez/2x aos sabados"
    // confirmavam a toa), "todo/toda + dia/unidade" ("duas vezes
    // todo sabado/toda sexta"), "a cada/cada + unidade" ("duas
    // vezes a cada semana/dia/mês") e a forma com barra que o norm
    // vira espaco ("duas vezes/dia", "2x/dia"). Sem cauda de tempo
    // ("pizza... duas vezes", "duas vezes a pizza") continua
    // quantidade multiplicando.
    .replace(
      regexTempo(
        `(?<!\\b(?:cada|toda) )\\b(?:(?:${QTD_TEMPO}|cem|mil) )?(?:vez|vezes) (?:${FREQ_TAIL})(?: (?:util|uteis))?\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:\\d+ ?x|${QTD_TEMPO} x) (?:${FREQ_TAIL})(?: (?:util|uteis))?\\b`,
        "g",
      ),
      " ",
    )
    .replace(regexTempo(`\\b(?:${QTD_TEMPO} )?(?:vez|vezes) de ${PERIODO}\\b`, "g"), " ")
    // Advérbio de frequência ANTES do "N vezes/Nx" é a mesma
    // frequência (reauditoria 17: "semanalmente duas vezes" cobrava
    // 2x calado, porque o advérbio solto saía depois e sobrava o
    // "duas vezes"). Depois da cauda acima p/ "semanalmente duas
    // vezes por semana" sair inteiro pela cauda, sem sobrar o
    // "por semana".
    .replace(
      regexTempo(`\\b${FREQ_ADV} (?:(?:${QTD_TEMPO}|cem|mil) )?(?:vez|vezes)\\b`, "g"),
      " ",
    )
    .replace(regexTempo(`\\b${FREQ_ADV} (?:\\d+ ?x|${QTD_TEMPO} x)\\b`, "g"), " ")
    // A moldura marcada ANTES do "N vezes/Nx" é a mesma frequência
    // (reauditoria 18, qualquer posição): "pra cada semana duas
    // vezes", "durante o carnaval duas vezes", "no natal 2x",
    // "toda semana duas vezes" saem inteiros — sem isso o contexto
    // saía solto depois e o "duas vezes" multiplicava. A cauda é
    // a mesma dos dois lados (marcada ou alvo solto); só ponto
    // no tempo ("depois do almoço") continua quantidade. Data
    // solta antes do vezes é a mesma
    // moldura (reauditoria 20: "25/12 duas vezes", "7/9 duas
    // vezes", "sete de setembro duas vezes"), menos dentro de
    // ponto no tempo ("depois de 25/12 duas vezes" continua 2x).
    .replace(
      regexTempo(
        `\\b(?:${FREQ_TAIL}) (?:(?:${QTD_TEMPO}|cem|mil) )?(?:vez|vezes)\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:${FREQ_TAIL}) (?:\\d+ ?x|${QTD_TEMPO} x)\\b`,
        "g",
      ),
      " ",
    )
    // A mesma moldura marcada SEM "vezes" também é só contexto
    // (reauditoria 19, confirmava à toa): "pizza pras férias/pras
    // festas juninas", "numa sexta", "na black friday/durante a
    // black friday", "no arraial", "na micareta", "na semana do
    // consumidor", "na temporada de natal/férias", "na primeira/
    // segunda quinzena", "por todo o carnaval/toda a semana" e
    // "no sete de setembro" precificam 1x, em qualquer produto —
    // sem isso a palavra de tempo sobrava como resíduo ou poluía
    // o segmento do extra (macarronada com bacon na copa). Só a
    // moldura marcada (cada/todo/durante/preposição + alvo de
    // tempo): "depois/antes do natal/do sete de setembro" é ponto
    // no tempo e sai nas formas próprias abaixo, com o "duas
    // vezes" continuando quantidade. Número curto logo depois
    // segura a forma ("no dia 15" sai inteiro na data abaixo,
    // nunca sobra o 15 como quantidade/resíduo). Cabeça de
    // construção maior também segura, p/ a forma própria abaixo
    // comer o trecho inteiro sem sobrar resíduo: "daqui a uma
    // semana/a vários dias/a 45 min", "de mês em mês", "de 15 em
    // 15 dias", "mais à noite", "até a janta". Cauda idem: "às
    // nove horas em ponto" e ordinal de repetição ("vitamina e
    // a segunda de banana" continua confirmando a quantidade,
    // nunca some como dia da semana).
    .replace(
      regexTempo(
        `(?<!\\b(?:daqui|de|mais|ate|antes|depois|falta|faltam|faltando|resta|restam|restando|sobra|sobram|sobrando) )(?<!\\bde (?:semana|mes|ano|dia|quinzena) )(?<!\\d )\\b(?:${FREQ_TAIL_MARCADA})\\b(?!\\s+\\d{1,2}(?!\\d))(?!\\s+em ponto\\b)(?!\\s+(?:de|do|da)\\s+(?!(?:ferias|manha|tarde|noite|madrugada|natal|carnaval|pascoa|ano|mes|semana|quinzena|feriado|festas?|${MES})\\b)\\S+)`,
        "g",
      ),
      " ",
    )
    // As mesmas construções sem "vezes" saem inteiras, antes de as
    // formas genéricas comerem um pedaço e deixarem resíduo
    // (reauditoria 17, confirmavam à toa citando a palavra de
    // tempo): preposição composta + cada ("durante cada semana",
    // "dentro/ao longo/no decorrer de cada mês" — o "cada semana"
    // solto saía e sobrava o "durante"), "no mesmo mês/na mesma
    // semana", "pouco/pouquinho depois/antes do almoço/jantar"
    // (o "pouco depois" genérico saía e sobrava o "do almoço";
    // "logo depois" já precificava), "no horário do almoço" (a
    // "hora do almoço" já saía), "em tempo de férias/verão" e o
    // menor "falta bem pouquinho pra fechar" (só amarrado no
    // falta/resta + pouco, nunca "fechar" solto).
    .replace(
      regexTempo(
        `\\b(?:durante|dentro|ao longo|no decorrer) (?:(?:a|o|as|os|de|da|do|das|dos) )?(?:cada|mesm[oa]s?) ${FREQ_ALVO}\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:no|na|em|nesse|neste|naquele|nessa|nesta|naquela|durante o|durante a) mesm[oa]s? ${FREQ_ALVO}\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:um |bem |muito )?(?:pouco|pouquinho) (?:antes|depois) (?:do|da|de|das|dos) (?:${FREQ_ALVO}|jogo|missa|filme|novela|aula|trabalho|escola|igreja|culto|festa|show|banho|treino|academia|${HORA_FALADA}(?: horas?)?)\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      /\b(?:um |bem |muito )?(?:pouco|pouquinho) (?:antes|depois) de (?:almocar|jantar|lanchar|cear|dormir|acordar|tomar cafe)\b/g,
      " ",
    )
    .replace(
      regexTempo(`\\b(?:no|na|em|ao|durante o|durante a)? ?horario (?:de|do|da) ${REFEICAO}\\b`, "g"),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:em|no|na|durante)? ?tempo (?:de|do|da|das|dos) (?:ferias(?: escolares)?|${ESTACAO}|${FERIADO}|${MES}|${UNIDADE}|feriado|festas?)\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      /\b(?:faltando|falta|faltam|restando|resta|restam|sobrando|sobra) (?:muito |bem )?(?:pouco|pouquinho)(?: tempo)? (?:pra|para) (?:fechar|encerrar|abrir)\b/g,
      " ",
    )
    .replace(/\b(?:antes|perto) de (?:fechar|encerrar|abrir)\b/g, " ")
    // Prazo colado em h/min ("no prazo de 45min/2h", "daqui a
    // 1h30min") e hora HHhMMmin ("18h30min", "às 8h05min", "antes
    // das 18h30min", "18:30min" que o norm vira "18 30min");
    // produto logo depois da hora continua quantidade.
    .replace(
      /\b(?:daqui(?: a)?|dentro de|em ate|ate|em|faltam?|faltando|restam?|restando|(?:dentro do |no |em )?prazo (?:maximo |minimo )?de(?: no maximo| no minimo)?) \d+ ?h(?: ?\d{2} ?(?:min|minutos?)?)?\b/g,
      " ",
    )
    .replace(/\b(?:dentro do |no |em )?prazo (?:maximo |minimo )?de (?:no maximo |no minimo )?\d+ ?(?:min|minutinhos?|minutos?)\b/g, " ")
    .replace(
      regexTempo(
        `\\b(?:(?:antes|depois) (?:das|da|do|de) |ate (?:as |a )?|as |a )?\\d{1,2} ?h ?\\d{2} ?(?:min|minutos?)?\\b${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    .replace(regexTempo(`\\b(?:as |a )?\\d{1,2} \\d{2} ?min\\b${NAO_PRODUTO}`, "g"), " ")
    // Antes/depois das + hora falada/Nh/meio-dia ("depois das
    // seis/sete", "antes das oito/8h", "depois das dezenove
    // horas", "antes do meio-dia"); produto depois confirma.
    .replace(
      regexTempo(
        `\\b(?:ate )?(?:antes|depois) (?:das|da|do|de) (?:${HORA_FALADA}(?: horas?)?(?: e (?:meia|${MINUTO_EXTENSO}))?(?: da ${PERIODO})?|\\d{1,2}h(?:\\d{2}(?:min)?)?|meio dia|meia noite)\\b(?!\\s+(?:horas?\\b|e\\s+(?:meia|${MINUTO_EXTENSO}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\\b|de\\s+${MES}\\b|${UNIDADE}|\\d))${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    // Hora falada treze a vinte e quatro com às/horas ("às
    // dezenove/vinte horas", "vinte horas") sai na construção de
    // hora falada mais abaixo, depois de prazo/HH:MM/"para as N"
    // — cedo ela comia o "a uma" de "daqui a uma semana", o
    // "as 18" de "às 18:30" e o "as sete" de "dez para as sete".
    // Até + tempo ("até amanhã/hoje", "até o fim do mês", "até
    // sexta-feira/dezembro/o natal", "até mais tarde"); com hora
    // o produto depois continua quantidade ("até às oito
    // pizzas" confirma).
    .replace(
      regexTempo(
        `\\bate (?:o |a |os |as )?(?:${DATA}|proxim[oa] (?:${DIA}(?: feira)?|semana|mes|ano|quinzena|feriado|(?:fim|final) de semana)|(?:hoje|amanha)(?: (?:a|de|pela|na|no) ${PERIODO})?|depois de amanha|${DIA}(?: feira)?|dia \\d{1,2}(?: de ${MES})?|\\d{1,2} de ${MES}(?: de (?:19|20)\\d\\d)?|${MES}(?: de (?:19|20)\\d\\d)?|${FERIADO}|feriado|(?:fim|final|comeco|inicio|meio|metade|virada) (?:do|da|de) (?:mes|semana|ano|quinzena|${MES}|${FERIADO}|feriado)|(?:semana|mes|ano|quinzena)(?: que vem)?|de ${PERIODO}|${PERIODO_PLURAL}|meio dia|meia noite|mais (?:tarde|cedo)|logo(?: mais)?|(?:19|20)\\d\\d)\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\bate (?:as |a )?(?:${HORA_FALADA}(?: horas?)?(?: e (?:meia|${MINUTO_EXTENSO}))?|\\d{1,2}h(?:\\d{2}(?:min)?)?)\\b(?!\\s+(?:horas?\\b|e\\s+(?:meia|${MINUTO_EXTENSO}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\\b|de\\s+${MES}\\b|${UNIDADE}|\\d))${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    // Período/época de tempo ("no período de férias (escolares)",
    // "durante o período de férias", "na época do natal" —
    // reauditoria 16: citava "periodo" e confirmava à toa) inteiro,
    // antes de a forma de férias comer só um pedaço.
    .replace(
      regexTempo(
        `\\b(?:durante |no |na |em |de |ate o |ate a |ate )?(?:o |a )?(?:periodo|epoca|temporada) (?:de|do|da|das|dos) (?:ferias(?: escolares)?(?: de ${MES})?|${FERIADO}|${MES}|${UNIDADE}|verao|inverno|primavera|outono|feriado|festas?)\\b`,
        "g",
      ),
      " ",
    )
    .replace(/\b(?:no |na |em |durante o |durante a )?periodo (?:escolar|letivo)\b/g, " ")
    // Férias de mês/estação ("durante as férias de julho", "nas
    // férias de dezembro") inteiras, antes de "durante as férias"
    // deixar o mês sobrando.
    .replace(
      regexTempo(
        `\\b(?:durante |nas |nos |em |na |no |de )?(?:as |os )?ferias (?:escolares )?(?:de|do|da) (?:${MES}|verao|inverno|primavera|outono)(?: de (?:19|20)\\d\\d)?\\b`,
        "g",
      ),
      " ",
    )
    // Dias úteis com qualquer preposição ("nos dias úteis"
    // igual a "em dias úteis"); o solto sai mais abaixo, depois
    // da forma com quantidade ("3 dias úteis pizzas" confirma).
    .replace(/\b(?:em|no|na|nos|nas|aos|as|de|para|pra|durante(?: os| as)?) dias? (?:util|uteis)\b/g, " ")
    // Advérbio de tempo: "por enquanto/ora", "um pouco mais
    // cedo/tarde" inteiro (não sobra "um pouco"), "o mais
    // cedo/tarde possível", "alta madrugada" inteira.
    .replace(/\bpor (?:enquanto|ora)\b/g, " ")
    .replace(/\b(?:um )?(?:pouco|pouquinho) (?:mais )?(?:cedo|tarde|antes|depois)\b/g, " ")
    .replace(/\b(?:bem|muito|bastante) mais (?:cedo|tarde)\b/g, " ")
    .replace(/\b(?:o )?mais (?:cedo|tarde) possivel\b/g, " ")
    .replace(/\b(?:na |de |pela )?alta madrugada\b/g, " ")
    .replace(/\bmadrugada alta\b/g, " ")
    // Construções da reauditoria 15 (confirmavam à toa citando a
    // palavra de tempo/contexto): quantidade + unidade + depois/
    // antes ("três dias depois", "uma semana depois", "2 dias
    // depois" — "daqui a 3 dias" já precificava), falta/faltando
    // pouco, "mais tarde um pouco" (ordem inversa de "um pouco
    // mais tarde"), "de momento" (= por enquanto), número de
    // pessoas ("para 10 pessoas", "somos 20 pessoas" — contexto,
    // nunca quantidade do item; quantidade real antes continua
    // multiplicando), recesso e idade/festa ("no recesso de
    // dezembro", "festa de 15 anos", "tenho 30 anos").
    .replace(
      regexTempo(`\\b(?:${QTD_TEMPO} )?${UNIDADE} (?:depois|antes)\\b`, "g"),
      " ",
    )
    .replace(
      /\b(?:faltando|falta|faltam|restando|resta|restam|sobrando|sobra) (?:muito |bem )?(?:pouco|pouquinho)(?: tempo)?\b/g,
      " ",
    )
    .replace(/\b(?:em|daqui a) (?:um )?(?:bem |muito )?(?:pouco|pouquinho)(?: tempo)?\b/g, " ")
    .replace(/\bmais (?:tarde|cedo) (?:um )?(?:pouco|pouquinho)\b/g, " ")
    .replace(/\bde momento\b/g, " ")
    .replace(
      regexTempo(
        `\\b(?:para|pra|pro|somos|sao|temos|tem|seremos|serao|vem|vao|familia de|grupo de|turma de)? ?(?:\\d+|${QTD_TEMPO}) (?:pessoas?|convidados?)\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:no|na|em|durante(?: o| a)?|de)? ?recesso(?: escolar)?(?: (?:de|do|da) (?:${MES}|ano|fim de ano))?\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:festa|aniversario) de (?:\\d+|${QTD_TEMPO}) anos\\b|\\b(?:tenho|tem|faz|fez|ha|completa|completando|completou) (?:\\d+|${QTD_TEMPO}) anos(?: de idade)?\\b|\\b(?:\\d+|${QTD_TEMPO}) anos de idade\\b`,
        "g",
      ),
      " ",
    )
    // Construções da reauditoria 13, antes das formas que comem só
    // um pedaço ("8h" deixando "em ponto", "agosto de 2027" deixando
    // o dia "15", "cedo" deixando o "mais"): cada forma exige a
    // palavra de tempo, então item/sabor/quantidade reais ficam —
    // número colado no produto continua quantidade (NAO_PRODUTO).
    // Hora: "8h/18h/21h em ponto", "às nove horas em ponto",
    // "dez/quinze para as sete/oito" (com ou sem "faltam"). HH:MMh
    // ("18 30h") antes do Nh, senão o "30h" sai e sobra o "18".
    .replace(
      regexTempo(
        `\\b(?:ate (?:as |a )?|(?:antes|depois) (?:das|da|do|de) |as |a )?(?:[01]?\\d|2[0-3])[. ](?:[0-5]\\d)h(?: em ponto)?\\b${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    // Nh solto pode ser prazo ("daqui a 1h", "em 1h30") e sai
    // inteiro na construção de prazo; cedo só "às Nh" ou "Nh em ponto".
    .replace(
      regexTempo(`\\b(?<!daqui )(?:(?:as|a) \\d{1,2}h(?:\\d{2})?(?: em ponto)?|\\d{1,2}h(?:\\d{2})? em ponto)\\b${NAO_PRODUTO}`, "g"),
      " ",
    )
    // Só com "às" ou "em ponto": "uma hora" solta pode ser prazo
    // ("dentro de uma hora") e sai inteira na construção de prazo.
    .replace(
      regexTempo(`\\b(?<!daqui )(?:(?:as|a) ${HORA_NUM} horas?(?: em ponto)?|${HORA_NUM} horas em ponto)\\b${NAO_PRODUTO}`, "g"),
      " ",
    )
    .replace(
      regexTempo(
        `\\b${PRAZO_PREFIXO}(?:faltam? )?(?:${MINUTO_EXTENSO}|um|uma) (?:(?:para|pra) (?:as|a)|pras|pro) ${HORA_NUM}(?: da ${PERIODO})?\\b${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    // Data: dia em algarismo de mês de ano ("15 de agosto de 2027",
    // antes de "mês de ano" comer o mês) e ano curto ("03/03/27",
    // "03.03.27" — o norm troca "/" por espaço).
    .replace(
      regexTempo(`\\b${PRAZO_PREFIXO}(?:dia |no |em |pra |para )?\\d{1,2} de ${MES}(?: de (?:19|20)\\d\\d)?\\b`, "g"),
      " ",
    )
    .replace(/\b\d{1,2}\.\d{1,2}\.\d{2}\b/g, " ")
    .replace(regexTempo(`\\b(?:[0-2]?\\d|3[01]) (?:0?[1-9]|1[0-2]) \\d{2}\\b${NAO_PRODUTO}`, "g"), " ")
    // Prazo: "daqui a 45min/45 min/10 minutinhos/um instante" (min/
    // minutinhos/instante entraram na UNIDADE), "em até 2 dias", "no
    // prazo de 2 dias/uma semana", "dentro do prazo de uma semana",
    // "dentro de 3 dias úteis" (úteis na UNIDADE), "de amanhã a uma
    // semana", "faltam 3 dias".
    .replace(
      /\b(?:daqui(?: a)?|dentro de|em ate|ate|em|faltam?|faltando|restam?|restando|sobram?|sobrando) \d+ ?(?:min|minutinhos?|minutos?)\b/g,
      " ",
    )
    .replace(regexTempo(`\\b\\d+ ?(?:min|minutinhos?)\\b${NAO_PRODUTO}`, "g"), " ")
    .replace(
      regexTempo(
        `\\b(?:em ate|ate|(?:dentro do |no |em )?prazo (?:maximo |minimo )?de(?: no maximo| no minimo)?) (?:${QTD_TEMPO} )?${UNIDADE}(?: e meia)?\\b`,
        "g",
      ),
      " ",
    )
    // "Faltam/faltando/restam/restando/sobram + quantidade +
    // unidade" ("faltando 3 dias", "restam 3 dias", "falta uma
    // semana", "faltam 45min") é prazo, nunca quantidade do item
    // (reauditoria 14); sem unidade ("restam 3 pizzas") fica.
    .replace(
      regexTempo(
        `\\b(?:faltam?|faltando|restam?|restando|sobram?|sobrando) (?:${APROX} )?(?:\\d+ ?(?:min|minutinhos?|minutos?)|(?:${QTD_TEMPO} )?${UNIDADE})\\b`,
        "g",
      ),
      " ",
    )
    .replace(regexTempo(`\\bde (?:hoje|amanha) a (?:${QTD_TEMPO} )?${UNIDADE}\\b`, "g"), " ")
    // Frequência: "duas vezes por semana/mês", "uma vez por mês",
    // "3x por semana", "de 15 em 15 dias" (qualquer N), "às sextas"
    // (dia no plural com preposição), "todo santo dia", "em dias
    // alternados", "dia sim dia não".
    .replace(
      regexTempo(
        `\\b(?:${QTD_TEMPO} )?(?:vez|vezes) por (?:${UNIDADE}|${DIA}(?: feira)?|(?:fim|final) de semana)\\b`,
        "g",
      ),
      " ",
    )
    .replace(regexTempo(`\\b\\d+ ?x por (?:${UNIDADE}|${DIA}(?: feira)?)\\b`, "g"), " ")
    .replace(regexTempo(`\\bde (?:\\d+|${QTD_TEMPO}) em (?:\\d+|${QTD_TEMPO}) ${UNIDADE}\\b`, "g"), " ")
    .replace(/\b(?:as|aos|nas|nos) (?:segundas|tercas|quartas|quintas|sextas|sabados|domingos)(?: feiras?)?\b/g, " ")
    // "Todo santo dia" e "todo santo domingo"/"toda santa
    // sexta(-feira)"/"todo santo sábado": santo/santa + unidade
    // ou dia da semana é frequência, nunca item (reauditoria 14).
    .replace(
      regexTempo(
        `\\btod[oa]s?(?: (?:os|as))? sant[oa]s? (?:dias?|semanas?|mes|meses|anos?|noites?|tardes?|manhas?|madrugadas?|feriados?|${DIA}s?(?: feiras?)?|(?:fim|final) de semana)(?: (?:util|uteis))?\\b`,
        "g",
      ),
      " ",
    )
    .replace(/\b(?:durante |nas |nos |em |na |no )?(?:as )?ferias escolares\b/g, " ")
    .replace(/\b(?:em )?dias alternados\b/g, " ")
    .replace(/\bdia sim dia nao\b/g, " ")
    // Período: "primeira/última semana do mês", "meados do mês/de
    // julho", "último dia do mês", "durante o verão/as férias" (em
    // qualquer produto), "na passagem de ano", "ao entardecer/
    // anoitecer". Ordinal sem "semana do mês" fica (repetição).
    .replace(
      regexTempo(
        `\\b${PRAZO_PREFIXO}(?:na|no|em|da|do|pras|pros|numa|num)? ?(?:primeira|segunda|terceira|quarta|ultima) (?:semana|quinzena)(?: (?:do|da|de) (?:mes|ano|${MES}))?\\b`,
        "g",
      ),
      " ",
    )
    .replace(regexTempo(`\\b${PRAZO_PREFIXO}(?:em|no|na)? ?meados (?:do|da|de) (?:mes|ano|semana|${MES})\\b`, "g"), " ")
    .replace(
      regexTempo(`\\b${PRAZO_PREFIXO}(?:no|na|em|o|a)? ?(?:primeiro|ultimo) dia (?:do|da|de) (?:mes|ano|semana|${MES})\\b`, "g"),
      " ",
    )
    .replace(regexTempo(`\\b${PRAZO_PREFIXO}(?:na|no|em)? ?passagem (?:de|do|da) (?:ano|mes)\\b`, "g"), " ")
    .replace(regexTempo(`\\b${PRAZO_PREFIXO}(?:ao|no|na|em|de)? ?(?:entardecer|anoitecer|amanhecer|alvorecer)\\b`, "g"), " ")
    .replace(/\b(?:(?:ate )?(?:antes|depois) (?:das|dos|da|do|de)|durante|dentro d(?:e|a|o|as|os)|nas|nos|em|de|na|no) (?:as |os |a |o )?(?:ferias(?: escolares)?|verao|inverno|primavera|outono)\b/g, " ")
    // Refeição/evento por verbo e nome ("depois de almoçar", "antes
    // de dormir", "ao acordar", "antes do jogo", "depois da missa";
    // lanche/café entram na lista de refeição abaixo), "na hora do
    // rush", "horário comercial".
    .replace(/\b(?:ate )?(?:antes|depois) de (?:almocar|jantar|lanchar|cear|dormir|acordar|tomar cafe)\b/g, " ")
    .replace(
      /\b(?:ate )?(?:antes|depois) (?:do|da|de) (?:jogo|missa|filme|novela|aula|trabalho|escola|igreja|culto|festa|show|banho|treino|academia)\b/g,
      " ",
    )
    .replace(/\bao (?:acordar|dormir)\b/g, " ")
    .replace(/\bhora (?:do|da) (?:rush|pico|pique)\b/g, " ")
    .replace(/\bhorario (?:comercial|de funcionamento|de atendimento)\b/g, " ")
    // Advérbio: "mais cedo" inteiro (antes do "cedo" solto deixar o
    // "mais" como quantidade), "neste/nesse instante", "de
    // tardinha/manhãzinha", "quando der/puder", "em dia útil".
    .replace(/\bmais (?:cedo|tarde)\b/g, " ")
    .replace(/\b(?:neste|nesse|no|num|naquele) instante\b/g, " ")
    .replace(/\b(?:de )?(?:tardinha|manhazinha|tardezinha|noitinha|cedinho)\b/g, " ")
    .replace(/\bquando (?:der|puder|quiser|possivel)\b/g, " ")
    .replace(/\b(?:em|no) dias? (?:util|uteis)\b/g, " ")
    .replace(/\bdia util\b/g, " ")
    // Data com ponto ("05.01.2027", "05.01") é data, não quantidade
    // quebrada (menor da reauditoria 12); com produto depois fica.
    .replace(/\b\d{1,2}\.\d{1,2}\.(?:19|20)\d\d\b/g, " ")
    .replace(regexTempo(`\\b(?:0\\d|[12]\\d|3[01])\\.(?:0\\d|1[0-2])\\b${NAO_PRODUTO}`, "g"), " ")
    // Hora HH:MM (o norm apaga o ":", sobra "18 30"; com ponto fica
    // "18.30"; "18:30h" sobra "18 30h") é hora, não quantidade
    // (reauditorias 12 e 13). Com produto logo depois é quantidade
    // e fica p/ confirmar.
    .replace(
      regexTempo(
        `\\b(?:ate (?:as |a )?|(?:antes|depois) (?:das|da|do|de) |as |a )?(?:[01]?\\d|2[0-3])[. ](?:[0-5]\\d)h?(?: em ponto)?\\b${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    // Meio-dia/meia-noite são hora, nunca meio a meio ("meia pizza"
    // sem o dia/noite continua metade), com "em ponto" e minutos
    // ("meio-dia e quinze" — reauditoria 13) idem; minutos colados
    // no produto continuam quantidade.
    .replace(regexTempo(`\\b${PRAZO_PREFIXO}(?:meio dia|meia noite) e ${MINUTO_EXTENSO}\\b${NAO_PRODUTO}`, "g"), " ")
    .replace(/(?:\b(?:ao|a|no|na|em|daqui a|dentro de|(?:ate )?(?:antes|depois) (?:do|da|de))\s+)?\b(?:meio dia|meia noite)(?:\s+e meia|\s+em ponto)?\b/g, " ")
    // Hora falada "N e <minutos>" ("sete e quinze", "sete e quarenta
    // e cinco") e "N em ponto" são hora igual a "sete e meia"
    // (reauditoria 12); produto depois decide ("duas e meia pizzas"
    // continua quantidade e confirma).
    .replace(
      regexTempo(
        `\\b(?:as |a )?${HORA_NUM} e (?:cinco|dez|quinze|vinte(?: e cinco)?|trinta(?: e cinco)?|quarenta(?: e cinco)?|cinquenta(?: e cinco)?|\\d{1,2})(?: da ${PERIODO})?\\b${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(`\\b(?:as |a )?${HORA_NUM} em ponto(?: da ${PERIODO})?\\b${NAO_PRODUTO}`, "g"),
      " ",
    )
    // Dentro de/daqui a/daqui/em + quantidade + unidade ("dentro de
    // uma semana/2 dias/uma hora", "daqui a vários dias/uma
    // quinzena/1h/1h30", "em dois dias") — mesma construção
    // (reauditoria 12).
    // "Daqui a bem pouco/pouquinho" e "daqui a um pouquinho" são o
    // mesmo "daqui a pouco" (reauditoria 17: confirmava citando
    // "daqui pouco").
    .replace(/\bdaqui(?: a)? (?:um )?(?:bem |muito )?(?:pouquinho|pouco tempo|pouco|ja|agora|instantes)\b/g, " ")
    .replace(
      regexTempo(`\\b(?:daqui(?: a)?|dentro de|em) (?:${APROX} )?\\d{1,2}h(?:\\d{2})?\\b`, "g"),
      " ",
    )
    .replace(regexTempo(`\\b(?:daqui(?: a)?|dentro de) (?:${APROX} )?(?:${QTD_TEMPO} )?${UNIDADE}(?: e meia)?\\b`, "g"), " ")
    .replace(regexTempo(`\\bem (?:${APROX} )?${QTD_TEMPO} ${UNIDADE}(?: e meia)?\\b`, "g"), " ")
    // Aproximado solto também é prazo ("umas duas horas", "cerca
    // de três dias", "faltam umas duas horas" pelo faltam abaixo
    // nas formas de prazo); produto depois da unidade não casa.
    .replace(regexTempo(`\\b(?:${APROX}) ${QTD_TEMPO} ${UNIDADE}(?: e meia)?\\b`, "g"), " ")
    // "3 dias úteis" solto, depois do prazo com preposição já ter
    // saído inteiro (reauditoria 13).
    .replace(regexTempo(`\\b${QTD_TEMPO} dias uteis\\b${NAO_PRODUTO}`, "g"), " ")
    // "Dias úteis" solto também é tempo (reauditoria 14), depois
    // da forma com quantidade acima p/ "3 dias úteis pizzas"
    // continuar confirmando a quantidade.
    .replace(/\bdias? (?:util|uteis)\b/g, " ")
    .replace(regexTempo(`\\bdentro (?:da|do|de) (?:${UNIDADE}|${FERIADO}|${DATA}|${MES}|feriado)\\b`, "g"), " ")
    // Frequência: cada/a cada + unidade e advérbio -mente ("cada
    // semana", "a cada mês", "semanalmente/mensalmente/diariamente")
    // são o mesmo contexto de "toda semana" (reauditoria 12).
    .replace(
      regexTempo(
        `\\b(?:a |em |por |para |pra |pro |pros |pras |p )?cada (?:${QTD_TEMPO} )?(?:${UNIDADE}|${DIA}(?: feira)?|feriado|ferias(?: escolares)?|verao|inverno|primavera|outono|(?:fins|fim|finais|final) de semana|${FERIADO}|${DATA}|temporada (?:de|do|da) (?:ferias|${FERIADO}|${ESTACAO}))\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      /\b(?:diariamente|semanalmente|quinzenalmente|mensalmente|bimestralmente|trimestralmente|semestralmente|anualmente|diari[oa]s?|semana(?:l|is)|quinzena(?:l|is)|mensa(?:l|is)|bimestra(?:l|is)|trimestra(?:l|is)|semestra(?:l|is)|anua(?:l|is))\b/g,
      " ",
    )
    .replace(/\bde (semana|mes|ano|dia|quinzena) em \1\b/g, " ")
    // Começo/meio/fim/final/início/metade/virada/durante + unidade,
    // mês nomeado ou feriado ("no fim do mês", "meio da semana",
    // "na metade do mês", "na virada do ano", "durante o carnaval/
    // a páscoa/o natal") — reauditoria 12. "Metade da pizza" não
    // casa: o alvo exige unidade/mês/feriado.
    .replace(
      regexTempo(
        `\\b(?:no|na|em|ao|durante|antes|depois|proxim[oa]|esse|este|nesse|neste)? ?(?:o|a|do|da)? ?(?:comeco|inicio|meio|metade|virada|fim|final) (?:do|da|de) (?:${FERIADO}|mes|semana|ano|quinzena|trimestre|semestre|feriado|dia|${PERIODO}|${MES})\\b`,
        "g",
      ),
      " ",
    )
    .replace(
      regexTempo(
        `\\b(?:durante (?:o|a|os|as)? ?|ao longo (?:do|da|de) |no decorrer (?:do|da|de) )(?:${FERIADO}|mes|semana|ano|quinzena|dia|feriado|ferias|verao|inverno|primavera|outono|fim de semana|final de semana|${PERIODO}|${MES})\\b`,
        "g",
      ),
      " ",
    )
    // Antes/depois + feriado/mês/dia ("depois do natal", "antes do
    // carnaval"); refeição logo abaixo, mesma construção.
    .replace(
      regexTempo(
        `\\b(?:ate )?(?:(?:antes|depois) (?:do|da|de) (?:${TEMPO_DETERMINADO}|${FERIADO}|${DATA}|${MES}|${DIA}(?: feira)?|feriado|semana|mes|ano|quinzena|hoje|amanha|ontem|anteontem)|(?:antes|depois) ${NOUTRO_TEMPO})${SUFIXO_TEMPO}\\b`,
        "g",
      ),
      " ",
    )
    // Semana/mês/ano do/da/de + nome ("semana do natal", "mês de
    // dezembro") e feriado nomeado com ou sem preposição ("no
    // carnaval", "na páscoa", "no são joão").
    .replace(regexTempo(`\\b(?:semana|mes|ano) (?:do|da|de) (?:${FERIADO}|${DATA}|${MES}|feriado)\\b`, "g"), " ")
    .replace(regexTempo(`\\bvespera (?:do|da|de) (?:${FERIADO}|${DATA}|feriado)\\b`, "g"), " ")
    .replace(regexTempo(`\\b(?:no|na|em|pra|para|pro) ${FERIADO}\\b`, "g"), " ")
    .replace(regexTempo(`\\b${FERIADO}\\b`, "g"), " ")
    // Refeição como contexto, com preposição ("no almoço", "na
    // janta", "depois do almoço", "antes da janta", "depois do
    // jantar" — reauditoria 12; "antes/depois do lanche", "na hora
    // do café" — reauditoria 13, sem virar segundo item); sem
    // preposição pode ser item e fica ("quanto custa o lanche").
    .replace(
      /\b(?:no|na|em|pro|pra|para|ate (?:antes|depois) (?:do|da|de)|ate o|ate a|ate|durante o|durante a|hora do|hora da|antes do|antes da|antes de|depois do|depois da|depois de) (?:almoco|janta|jantar|ceia|cafe da manha|cafe|lanche|merenda)\b/g,
      " ",
    )
    // Advérbios de tempo/urgência comuns ("logo logo", "agorinha",
    // "neste momento", "de imediato", "o quanto antes", "assim que
    // possível", "mais à noite", "rapidinho" — reauditoria 12).
    .replace(
      /\b(?:logo (?:logo|depois|mais|cedo)|em breve|bem (?:cedo|tarde)|agorinha|cedinho|tardezinha|noitinha|manhazinha|logo|cedo|neste momento|nesse momento|no momento|a qualquer momento|de imediato|imediatamente|o quanto antes|quanto antes|assim que (?:possivel|der|puder)|mais a (?:noite|tarde|manha|madrugada)|rapidinho|rapidamente|com urgencia|urgentemente|pra ja|para ja|ja ja|em instantes|num instante|o mais (?:rapido|breve) possivel|brevemente|agora mesmo)\b/g,
      " ",
    )
    // Hora falada: número (algarismo/extenso) + da noite/manhã/tarde,
    // + horas, + e meia ("8 da noite", "oito horas", "às 7 e meia").
    // Com produto logo depois é quantidade ("duas e meia pizzas") e
    // fica p/ confirmar.
    .replace(regexTempo(`\\b${HORA_FALADA} e meia(?: da ${PERIODO})?\\b${NAO_PRODUTO}`, "g"), " ")
    // Às + hora falada inteira, treze a vinte e quatro inclusive
    // ("às dezenove/vinte horas", "às vinte e uma", "às dezenove
    // e trinta/em ponto" — reauditoria 14).
    .replace(
      regexTempo(
        `\\b(?:as|a) ${HORA_FALADA}(?: horas?)?(?: e (?:meia|${MINUTO_EXTENSO}))?(?: em ponto)?(?: da ${PERIODO})?\\b(?!\\s+(?:horas?\\b|e\\s+(?:meia|${MINUTO_EXTENSO}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove)\\b))${NAO_PRODUTO}`,
        "g",
      ),
      " ",
    )
    .replace(regexTempo(`\\b${HORA_FALADA} da ${PERIODO}\\b`, "g"), " ")
    .replace(regexTempo(`\\b${HORA_FALADA} horas?\\b`, "g"), " ")
    .replace(regexTempo(`\\b${QTD_TEMPO} (?:minutos?|minutinhos?|min)\\b${NAO_PRODUTO}`, "g"), " ")
    // Dia por extenso, ano e data completa ("dia cinco", "em 2027",
    // "25/12/2026", "01/01"). Fração de quantidade ("1/2 pizza") não
    // é data: sem ano/preenchimento e com produto depois, fica.
    // Data por extenso ("quinze de agosto", "primeiro de maio",
    // "vinte e cinco de dezembro") e mês de ano ("dezembro de
    // 2027") — reauditoria 12. O mês nomeado é a palavra de tempo:
    // quantidade/sabor reais não saem.
    .replace(
      regexTempo(
        `\\b(?:dia |no |em |pra |para )?(?:primeiro|${DIA_EXTENSO}) de ${MES}(?: de (?:19|20)\\d\\d)?\\b`,
        "g",
      ),
      " ",
    )
    .replace(regexTempo(`\\b${MES} de (?:19|20)\\d\\d\\b`, "g"), " ")
    .replace(regexTempo(`\\bdia (?:primeiro|${DIA_EXTENSO})(?: de ${MES})?\\b`, "g"), " ")
    .replace(/\b\d{1,2} \d{1,2} (?:19|20)\d\d\b/g, " ")
    .replace(regexTempo(`\\b(?:dia|no|em|pra|para) \\d{1,2} \\d{1,2}\\b${NAO_PRODUTO}`, "g"), " ")
    .replace(/\b(?:0\d|[12]\d|3[01]) (?:0\d|1[0-2])\b/g, " ")
    .replace(regexTempo(`\\b(?:em|no|ano de) (?:19|20)\\d\\d\\b`, "g"), " ")
    .replace(regexTempo(`\\b(?:19|20)\\d\\d\\b${NAO_PRODUTO}`, "g"), " ")
    .replace(regexTempo(`\\b(?:de|desde|entre)\\s+${DIA}(?:\\s+feira)?\\s+(?:a|ate|e)\\s+${DIA}(?:\\s+feira)?\\b`, "g"), " ")
    .replace(regexTempo(`\\b${DIA}\\s+a\\s+${DIA}\\b`, "g"), " ")
    .replace(/\b(?:primeira|segunda)\s+(metades?)\b/g, "$1")
    .replace(/\b(?:segunda|terca|quarta|quinta|sexta)\s+feira\b/g, " ")
    // Construções de tempo sem preposição (reauditoria 10) e vizinhas
    // claras, antes da preposição + dia p/ o resto cair no vocabulário.
    .replace(/\b(?:ate )?depois de amanha\b/g, " ")
    .replace(/\b(?:ate )?antes de ontem\b/g, " ")
    .replace(/\b(?:anteontem|ontem)\b/g, " ")
    .replace(/\bproxim[oa] (?:fim|final) de semana\b/g, " ")
    .replace(/\b(?:fins|fim|final) (?:de|da) semana\b/g, " ")
    // Unidade que entra/vem/chega ("semana/mês/ano que entra") é o
    // mesmo contexto de "que vem" (reauditoria 12).
    .replace(
      /\b(?:semana|mes|ano|quinzena|trimestre|semestre) (?:que (?:vem|entra|chega|comeca|inicia|passou)|seguinte|entrante|passada|passado|retrasada|retrasado)\b/g,
      " ",
    )
    .replace(regexTempo(`\\b${DIA} (?:que passou|passada|passado|retrasada|retrasado)\\b`, "g"), " ")
    .replace(regexTempo(`\\b${MES} (?:que vem|que passou|passado|retrasado)\\b`, "g"), " ")
    .replace(/\bvespera de (?:natal|ano novo)\b/g, " ")
    .replace(/\bano novo\b/g, " ")
    .replace(/\b(?:no|na|em|pra|para|pro) natal\b/g, " ")
    .replace(regexTempo(`\\b${DIA} que vem\\b`, "g"), " ")
    .replace(regexTempo(`\\b${DIA}(?:\\s+(?:a|de|pela|na|no))?\\s+${PERIODO}\\b`, "g"), " ")
    .replace(regexTempo(`\\b${DIA} cedo\\b`, "g"), " ")
    .replace(regexTempo(`\\b(?:hoje|amanha)(?:\\s+(?:a|de|pela|na|no))?\\s+${PERIODO}\\b`, "g"), " ")
    .replace(
      regexTempo(`\\bproxim[oa] (?:${DIA}|semana|mes|ano|feriado)\\b`, "g"),
      " ",
    )
    .replace(
      /\b(?:essa|esta|nessa|nesta|naquela|esse|este|nesse|neste|naquele) (?:semana|quinzena|mes|trimestre|semestre|ano|noite|tarde|manha|madrugada|feriado)\b/g,
      " ",
    )
    .replace(
      regexTempo(
        `\\btod[oa]s?(?: (?:os|as))? (?:dias?|semanas?|quinzenas?|mes|meses|bimestres?|trimestres?|semestres?|anos?|noites?|tardes?|manhas?|madrugadas?|feriados?|(?:fim|final) de semana|${DIA}s?)\\b`,
        "g",
      ),
      " ",
    )
    .replace(/\bferiados?\b/g, " ")
    .replace(/\bvespera\b/g, " ")
    .replace(/\bmadrugada\b/g, " ")
    .replace(/\bmais (?:tarde|cedo)\b/g, " ")
    .replace(/\blogo mais\b/g, " ")
    .replace(/\bdaqui a pouco\b/g, " ")
    .replace(/\b(?:daqui a|em) \d+ (?:horas?|minutos?|dias?|semanas?)\b/g, " ")
    .replace(regexTempo(`\\b\\d{1,2}h\\d{0,2}\\b${NAO_PRODUTO}`, "g"), " ")
    .replace(regexTempo(`\\b\\d{1,2} horas?\\b${NAO_PRODUTO}`, "g"), " ")
    .replace(
      /\bas \d{1,2}(?: \d{2})?(?: horas?)?\b(?!\s+(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburgueres?|coxinhas?|lanches?|bebidas?|bordas?|adicionais)\b)/g,
      " ",
    )
    .replace(regexTempo(`\\bdia \\d{1,2}(?: \\d{1,2}| de ${MES})?\\b`, "g"), " ")
    .replace(/\b(?:1[3-9]|2\d|3[01]) (?:0?[1-9]|1[0-2])\b/g, " ")
    .replace(regexTempo(`\\b\\d{1,2} de ${MES}\\b`, "g"), " ")
    .replace(regexTempo(`\\b(?:em|no|pra|para|pro) ${MES}\\b`, "g"), " ")
    .replace(regexTempo(`^${MES} (?=quanto\\b|qual\\b)`), "")
    .replace(/\bdepois\b/g, " ")
    .replace(
      regexTempo(
        `\\b(?:pra|para|na|no|em|de|nessa|nesta|nesse|neste|ate|desde|entregar|entrega|retirar|retirada|buscar|pegar|reservar|agendar)\\s+(?:proxima\\s+|proximo\\s+)?${DIA}\\b`,
        "g",
      ),
      " ",
    )
    .replace(/\b(?:sabado|domingo)s?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Segunda a sexta soltos: dia da semana só fora de construção de
  // ordinal ("calabresa segunda", "segunda quanto custa..."). Com
  // artigo/outra/e/mais antes ou de/metade/produto/tamanho depois é
  // repetição/ordinal e fica p/ confirmar a quantidade.
  const palavras = limpo.split(" ").filter(Boolean);
  return palavras
    .filter((palavra, i) => {
      if (!/^(segunda|terca|quarta|quinta|sexta)$/.test(palavra)) return true;
      const anterior = palavras[i - 1] ?? "";
      const seguinte = palavras[i + 1] ?? "";
      // "segunda e terça" é lista de dias; "e segunda" solto depois
      // do item é ambíguo (repetição ou dia) e fica p/ confirmar.
      if (/^(um|uma|a|o|outra|outro|outras|outros|mais)$/.test(anterior)) return true;
      if (
        anterior === "e" &&
        !/^(segunda|terca|quarta|quinta|sexta|sabado|domingo)$/.test(palavras[i - 2] ?? "")
      ) {
        return true;
      }
      if (
        /^(de|metade|metades|feira|pizza|pizzas|macarronada|macarronadas|calzone|calzones|pastel|pasteis|suco|sucos|vitamina|vitaminas|hamburguer|hamburgueres|coxinha|coxinhas|lanche|lanches|bebida|bebidas|grande|grandes|media|medias|pequena|pequenas|familia|familias|mini|minis)$/.test(
          seguinte,
        )
      ) {
        return true;
      }
      return false;
    })
    .join(" ");
}

/**
 * Ponto de entrada. Flag desligada (padrão) OU texto sem intenção de
 * preço/promoção/cupom => `null` (comportamento atual intocado).
 */
export function responderPrecoWhatsApp(texto: string, ctx: ContextoPrecoWhatsApp = {}): RespostaPreco | null {
  const habilitado = ctx.habilitado ?? PRECOS_WHATSAPP_HABILITADO;
  if (!habilitado) return null;

  const fonte = ctx.fonte ?? FONTE_PRECOS_OFICIAL;
  const esgotados = new Set(ctx.esgotadosIds ?? []);
  const linkBase = ctx.linkBase ?? LINK_OFICIAL_CARDAPIO;
  // Negação sai antes de qualquer leitura: extra/sabor negado nunca é
  // cobrado nem escolhido (ver removerNegacoes).
  const nOriginal = norm(texto ?? "");
  // Contexto de dia da semana sai antes da negação também: "tira
  // eles dois pra segunda-feira" cancela os dois igual à forma sem
  // o dia, sem o contexto atrapalhar o alvo do cancelamento.
  const nSemTempo = semContextoTempo(nOriginal);
  const { texto: n, negados } = removerNegacoes(fonte, nSemTempo);
  if (!n) return null;

  const link = (itemId?: string) => linkOficialComCodigo(itemId, linkBase);
  const resposta = (tipo: TipoRespostaPreco, mensagem: string, itemIds: string[] = [], precoCents?: number): RespostaPreco => ({
    tipo,
    mensagem: `${mensagem}\n\nCardápio oficial: ${link(itemIds[0])}`,
    itemIds,
    precoCents,
    link: link(itemIds[0]),
  });
  const indisponivel = (item: ItemPrecoOficial, rotulo: string): RespostaPreco => {
    const alternativa = fonte.itens.find(
      (i) => i.tipo === item.tipo && i.id !== item.id && !esgotados.has(i.id),
    );
    const alt = alternativa ? `\nQue tal *${alternativa.nome}*?` : "";
    return resposta("indisponivel", `*${rotulo}* está indisponível no momento 😅${alt}`, [item.id]);
  };

  // Cupom não existe no sistema: nunca inventar código/desconto.
  if (/\bcupom\b|\bcupons\b|\bcupon\b/.test(n)) {
    return resposta("cupom", "No momento não temos cupom ativo 😊");
  }

  const mencionados = itensMencionados(fonte, n);

  // Promoção: só vigente (ativa/janela/válida/sem esgotado), pela fonte.
  if (/\bpromocao\b|\bpromocoes\b|\bpromo\b|\bdesconto\b|\bcombo\b/.test(n)) {
    const publicas = promocoesPublicasOficiais(fonte, ctx.promocoes ?? [], esgotados, ctx.agora ?? new Date());
    const idsPerguntados = new Set(mencionados.map((m) => m.item.id));
    const filtradas = idsPerguntados.size > 0
      ? publicas.filter((p) => [...p.itens, ...(p.gratis ?? [])].some((i) => idsPerguntados.has(i.itemId)))
      : publicas;
    if (filtradas.length === 0) {
      return resposta(
        "sem_promocao",
        idsPerguntados.size > 0
          ? "Esse item não está em promoção no momento 😊"
          : "No momento não temos promoção ativa 😊",
        [...idsPerguntados],
      );
    }
    const linhas = filtradas.map((p) => {
      const gratis = (p.gratis ?? [])
        .map((g) => itemPorId(fonte, g.itemId)?.nome)
        .filter(Boolean)
        .join(", ");
      const de = p.precoFinalCents < p.precoOriginalCents ? ` (de ${reais(p.precoOriginalCents)})` : "";
      const brinde = gratis ? ` + grátis: ${gratis}` : "";
      return `• *${p.titulo}* — *${reais(p.precoFinalCents)}*${de}${brinde}`;
    });
    return resposta("promocao", `Promoção vigente 😋\n${linhas.join("\n")}`, filtradas.flatMap((p) => p.itens.map((i) => i.itemId)));
  }

  if (!TEM_INTENCAO_PRECO(n)) return null;

  // Autocorreção de quantidade (algarismo ou extenso) confirma qual
  // vale, sem cobrar a recusada nem perder o sabor (reauditoria 4).
  // Lê o texto já sem tempo: corrigir a hora ("18:30, não, 19:30")
  // não é corrigir a quantidade.
  const correcaoQtd = correcaoQuantidade(nSemTempo);
  if (correcaoQtd) {
    return resposta(
      "confirmacao",
      `Você corrigiu a quantidade para *${correcaoQtd.depois}*? 😊 Qual vale: *${correcaoQtd.antes}* ou *${correcaoQtd.depois}*? Me confirma que eu te passo o preço certinho.`,
      // IDs do texto original: o sabor não se perde na correção.
      [...new Set(itensMencionados(fonte, nOriginal).map((m) => m.item.id))],
    );
  }
  // Dois sinais de quantidade diferentes confirmam, nunca o primeiro
  // ganha em silêncio ("2 pizzas..., quantidade: 3").
  const sinaisQtd = [...new Set(sinaisQuantidade(n))];
  if (sinaisQtd.length > 1) {
    return resposta(
      "confirmacao",
      `Você citou duas quantidades (${sinaisQtd.map((q) => `*${q}*`).join(" e ")}) 😊 Qual vale? Me confirma que eu te passo o preço certinho.`,
      [...new Set(mencionados.map((m) => m.item.id))],
    );
  }

  // Quantidade zero confirma, nunca vira 1 em silêncio.
  if (/\b(?:0|zero)\s+(?:pizzas?|macarronadas?|calzones?|pasteis|pastel|hamburguer(?:es)?|sucos?|vitaminas?|coxinhas?|lanches?)\b/.test(n)) {
    return resposta("confirmacao", "Quantidade zero? 😊 Me fala quantos você quer que eu te passo o preço certinho.");
  }

  // Quantidade decimal/negativa confirma, nunca vira outro número.
  if (quantidadeQuebrada(n, texto ?? "")) {
    return resposta("confirmacao", "Quantidade quebrada ou negativa? 😊 Me fala quantos inteiros você quer que eu te passo o preço certinho.");
  }
  // Palavra de quantidade sem número fechado ("algumas pizzas",
  // "dezenas de pizzas") confirma, nunca vira 1 em silêncio.
  if (quantidadeDesconhecida(n)) {
    return resposta("confirmacao", "Quantos você quer? 😊 Me fala a quantidade certinha que eu te passo o preço sem errar.");
  }
  // Extra dobrado confirma, nunca é cobrado como um só em silêncio.
  if (quantidadeExtraDobrada(fonte, n)) {
    return resposta("confirmacao", "Você quer o extra dobrado, mais de um do mesmo extra? 😊 Me confirma quantos você quer que eu te passo o preço certinho, sem cobrar um só.");
  }

  const qty = quantidadeMencionada(n);
  if (qty === 0) {
    return resposta("confirmacao", "Quantidade zero? 😊 Me fala quantos você quer que eu te passo o preço certinho.");
  }
  if (qty > 999) {
    return resposta("confirmacao", `São ${qty} mesmo? 😊 Me confirma a quantidade que eu te passo o preço certinho.`);
  }
  const total = (unitario: number) => unitario * qty;
  const rotuloQty = qty > 1 ? `${qty}x ` : "";

  const porTipo = (tipo: TipoItemPreco) => mencionados.filter((m) => m.item.tipo === tipo).map((m) => m.item);
  const querBorda = /\bbordas?\b/.test(n);
  const querAdicional = /\badiciona(?:l|is)\b|\bextras?\b/.test(n);
  const tamanhoPizza = tamanhoPizzaMencionado(n);
  // "meia calabresa meia portuguesa" também é metade (grafia comum).
  // "meia dúzia"/"meio cento"/"meia centena" são quantidade, não metade.
  const sinalMetade =
    /\bmetades?\b|\bmeio a meio\b|\bmeio\b|\bmeias?\b/.test(
      n.replace(/\b(?:meia\s+duzia|meio\s+cento|meia\s+centena|meia\s+dezena)\b/g, ""),
    ) ||
    // Barra de data ("dia 25/12", "25/12/2026", "01/01", ano curto
    // "03/03/27" — reauditoria 13), barra de frequência ("duas
    // vezes/dia", "2x/semana" — reauditoria 15) e barra do "p/"
    // coloquial antes de tempo ("duas vezes p/ semana", "2x p/
    // mês", "p/ cada semana" — reauditoria 19) são tempo, não
    // meio a meio; barra entre sabores continua metade
    // ("calabresa/mussarela duas vezes p/ semana" precifica a
    // metade, a barra do sabor fica).
    (texto ?? "")
      .replace(
        /\bp\s*\/\s*(?:cada\s+)?(?:dia|semana|quinzena|m[eê]s|ano|noite|tarde|manh[aã]|madrugada|hora|minuto|f[eé]rias|carnaval|natal|p[aá]scoa|feriado|s[aá]bado|domingo|segunda|ter[cç]a|quarta|quinta|sexta|ver[aã]o|inverno|primavera|outono|janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|festa|copa|arraial|micareta|temporada|olimp[ií]adas?|black\s*friday)s?\b/gi,
        "",
      )
      .replace(/\b(?:vezes?|\d+\s*x|x)\s*\/\s*(?:dia|semana|m[eê]s|ano|noite|tarde|manh[aã]|madrugada|hora|minuto)s?\b/gi, "")
      // Intervalo de data curta ("de 3/3 a 7/3", reauditoria 25)
      // idem; produto colado depois do segundo lado continua
      // sinal, igual à quantidade quebrada.
      .replace(
        /\b(?:de|desde|entre)?\s*(?:[0-2]?\d|3[01])\s*\/\s*(?:0?[1-9]|1[0-2])\s+(?:a|ao|at[eé]|e)\s+(?:dia\s+)?(?:[0-2]?\d|3[01])\s*\/\s*(?:0?[1-9]|1[0-2])\b(?!\s+(?:pizzas?|macarronadas?|calzones?|pastel|past[eé]is|sucos?|vitaminas?|hamb[uú]rgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\b)/gi,
        "",
      )
      .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\s*\/\s*(?:19|20)\d\d\b/g, "")
      .replace(/\b(?:[0-2]?\d|3[01])\s*\/\s*(?:0?[1-9]|1[0-2])\s*\/\s*\d{2}\b/g, "")
      .replace(
        /\b(?:dia|no|na|em|pra|para|pro|pras|pros|cada|todo|toda|todos|todas|durante|at[eé]|pelo|pela|pelos|pelas|v[eé]spera de|semana de|feriado de|antes de|depois de|dentro de)\s+\d{1,2}\s*\/\s*\d{1,2}(?:\s*\/\s*\d{2,4})?\b/gi,
        "",
      )
      .replace(
        /\b\d{1,2}\s*\/\s*\d{1,2}(?:\s*\/\s*\d{2,4})?\s+(?:(?:duas|dois|tr[eê]s|quatro|cinco|\d+)\s+)?(?:vezes|vez|x)\b/gi,
        "",
      )
      .replace(
        /\b(?:vezes|vez)\s+\d{1,2}\s*\/\s*\d{1,2}\b(?!\s+(?:pizzas?|macarronadas?|calzones?|pastel|past[eé]is|sucos?|vitaminas?|hamb[uú]rgueres?|coxinhas?|lanches?|bebidas?|refrigerantes?)\b)/gi,
        "",
      )
      .replace(/\b(?:0\d|[12]\d|3[01])\s*\/\s*(?:0\d|1[0-2])\b/g, "")
      .replace(/\b(?:1[3-9]|2\d|3[01])\s*\/\s*(?:0?[1-9]|1[0-2])\b/g, "")
      .includes("/");

  // --- Borda / adicional de pizza: LISTA, igual ao checkout -------------
  // Cada nome citado vale pelo comando que o governa ("borda de X",
  // "adicional de Y e Z"): borda + N adicionais somam todos. Nome depois
  // de "borda/adicional" NÃO é sabor da pizza (adicional nunca herda o
  // sabor), e um novo "pizza" depois do extra devolve o sabor à pizza
  // ("borda de cheddar na pizza grande de calabresa" = pizza com borda).
  const textoEspaco = ` ${n} `;
  const comandosExtra: { tipo: "borda" | "adicional"; inicio: number; fim: number }[] = [];
  for (const m of textoEspaco.matchAll(/\b(bordas?|adiciona(?:l|is)|extras?)\b/g)) {
    comandosExtra.push({
      tipo: m[1].startsWith("borda") ? "borda" : "adicional",
      inicio: m.index,
      fim: m.index + m[1].length,
    });
  }
  const comandoDoMencionado = (m: Mencionado): "borda" | "adicional" | null => {
    const antes = [...comandosExtra].reverse().find((c) => c.fim <= m.inicio + 1);
    if (antes) {
      const entre = textoEspaco.slice(antes.fim, m.inicio + 1);
      // Novo produto entre o comando e o nome encerra o comando do extra.
      if (!/\b(pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburguer(?:es)?)\b/.test(entre)) {
        return antes.tipo;
      }
    }
    // "cheddar na borda": comando logo depois do nome.
    const depois = comandosExtra.find((c) => c.inicio >= m.inicio + 1 + m.trecho.length);
    if (depois && /^\s*(na|no|de)?\s*$/.test(textoEspaco.slice(m.inicio + 1 + m.trecho.length, depois.inicio))) {
      return depois.tipo;
    }
    return null;
  };
  const mencionadosComComando = mencionados.map((m) => ({ ...m, comando: comandoDoMencionado(m) }));
  const extrasMencionados = mencionadosComComando.filter(
    (m) =>
      (m.item.tipo === "borda" && m.comando === "borda") ||
      (m.item.tipo === "adicional_pizza" && m.comando === "adicional"),
  );
  const extrasPizza = [...new Map(extrasMencionados.map((m) => [m.item.id, m.item])).values()];
  const bordasNomeadas = extrasPizza.filter((i) => i.tipo === "borda");
  const adicionaisNomeados = extrasPizza.filter((i) => i.tipo === "adicional_pizza");
  const extraDuplicado = extrasMencionados.some(
    (m, idx) => extrasMencionados.findIndex((o) => o.item.id === m.item.id) !== idx,
  );
  // Nome governado por borda/adicional sem extra correspondente nesse
  // trecho (ex.: "borda de mussarela", "adicional de frango"): confirma,
  // nunca ignora nem transforma em sabor.
  const trechosComExtra = new Set(extrasMencionados.map((m) => `${m.inicio}:${m.trecho}`));
  const extraInvalido = mencionadosComComando.find(
    (m) =>
      m.comando !== null &&
      m.item.tipo !== "borda" &&
      m.item.tipo !== "adicional_pizza" &&
      !trechosComExtra.has(`${m.inicio}:${m.trecho}`),
  );
  // Cada comando "borda/adicional" precisa do SEU nome válido no trecho
  // dele (reauditoria 2): "adicional de bacon e adicional de sushi" e
  // "borda de cheddar e borda de catupiry" (nome parcial) confirmam
  // igual ao caso sozinho — o segundo extra nunca some atrás do válido.
  // Continuação desconhecida sem repetir o comando ("adicional de bacon
  // e sushi") também confirma.
  const extrasValidosSegmento = mencionadosComComando.filter(
    (m) =>
      (m.item.tipo === "borda" && m.comando === "borda") ||
      (m.item.tipo === "adicional_pizza" && m.comando === "adicional") ||
      (m.item.tipo === "adicional_macarronada" && m.comando === "adicional"),
  );
  const fimTrecho = (m: Mencionado) => m.inicio + 1 + m.trecho.length;
  const PALAVRA_ESTRUTURA =
    /^(e|ou|de|do|da|na|no|nas|nos|em|para|pra|com|quanto|custa|valor|preco|tamanho|grandes?|medias?|medios?|pequenas?|pequenos?|familias?|familiar(?:es)?|minis?|mines?|por|favor|ai|ne|mesmo|so|apenas|tambem|mais|muito|bem|obrigado|obrigada|queria|quero|saber|qual|recheada|recheado|iguais|igual|dessas|dessa|desses|desse|mesmas|mesmos|\d+)$/;
  // Quantidade somada depois do extra ("com borda de cheddar + 1
  // igual") é sinal de quantidade resolvido, não extra desconhecido
  // no segmento do comando (reauditoria 5).
  const ehEstrutura = (palavra: string) =>
    PALAVRA_ESTRUTURA.test(palavra) || palavra in QTD_PALAVRA || palavra === "mil";
  const segmentoComando = (indice: number): { inicio: number; fim: number } => {
    const comando = comandosExtra[indice];
    let fim = comandosExtra[indice + 1]?.inicio ?? textoEspaco.length;
    const produto = textoEspaco
      .slice(comando.fim, fim)
      .search(/\b(pizzas?|macarronadas?|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburguer(?:es)?)\b/);
    if (produto >= 0) fim = comando.fim + produto;
    return { inicio: comando.fim, fim };
  };
  const validosNoSegmento = (indice: number) => {
    const { inicio, fim } = segmentoComando(indice);
    return extrasValidosSegmento.filter(
      (m) => m.comando === comandosExtra[indice].tipo && m.inicio + 1 >= inicio && m.inicio + 1 < fim,
    );
  };
  const faltandoExtra: ("borda" | "adicional")[] = [];
  comandosExtra.forEach((comando, indice) => {
    const validos = validosNoSegmento(indice);
    if (validos.length === 0) {
      // "cheddar na borda": nome válido colado antes do comando vale —
      // mas desconhecido citado ANTES dele ("sushi e cheddar na borda",
      // "catupiry e cheddar na borda") confirma igual (reauditoria 3).
      const antesValido = extrasValidosSegmento.find(
        (m) =>
          m.comando === comando.tipo &&
          fimTrecho(m) <= comando.inicio &&
          /^\s*(na|no|de)?\s*$/.test(textoEspaco.slice(fimTrecho(m), comando.inicio)),
      );
      if (antesValido) {
        const palavrasAntes = textoEspaco.slice(0, antesValido.inicio + 1).trim().split(" ").filter(Boolean);
        const anterior = palavrasAntes[palavrasAntes.length - 2];
        const ligacao = palavrasAntes[palavrasAntes.length - 1];
        if ((ligacao === "e" || ligacao === "ou") && anterior && !PALAVRA_ESTRUTURA.test(anterior)) {
          // Palavra antes do "e" que fecha nome de produto/sabor contado
          // ("pizza de calabresa e cheddar na borda") é legítima; nome
          // desconhecido/parcial ou de outro extra não some.
          const contado = mencionados.some(
            (m) =>
              m.trecho.split(" ").pop() === anterior &&
              !["borda", "adicional_pizza", "adicional_macarronada"].includes(m.item.tipo),
          );
          if (!contado && !faltandoExtra.includes(comando.tipo)) faltandoExtra.push(comando.tipo);
        }
        return;
      }
      const { inicio, fim } = segmentoComando(indice);
      const conteudo = textoEspaco
        .slice(inicio, fim)
        .split(" ")
        .filter((palavra) => palavra && !ehEstrutura(palavra));
      // "borda, borda de cheddar": comando vazio especificado pelo
      // próximo do mesmo tipo não é extra faltando.
      const especificadoDepois =
        conteudo.length === 0 &&
        comandosExtra.some(
          (outro, j) => j > indice && outro.tipo === comando.tipo && validosNoSegmento(j).length > 0,
        );
      if (!especificadoDepois && !faltandoExtra.includes(comando.tipo)) faltandoExtra.push(comando.tipo);
      return;
    }
    // Trecho INTEIRO do comando (reauditoria 3): palavra fora da
    // estrutura e fora dos extras válidos é extra desconhecido/parcial
    // em QUALQUER posição — antes do válido ("adicional de sushi e
    // bacon", "borda de catupiry e cheddar"), no meio ("bacon e sushi
    // e calabresa") ou depois ("bacon e sushi"). Nunca some atrás do
    // válido cobrando um extra só.
    const { inicio, fim } = segmentoComando(indice);
    const trecho = textoEspaco.slice(inicio, fim).split("");
    for (const valido of validos) {
      const comeco = valido.inicio + 1 - inicio;
      for (let k = comeco; k < comeco + valido.trecho.length && k < trecho.length; k++) {
        if (k >= 0) trecho[k] = " ";
      }
    }
    const sobra = trecho
      .join("")
      .split(" ")
      .filter((palavra) => palavra && !ehEstrutura(palavra));
    if (sobra.length > 0 && !faltandoExtra.includes(comando.tipo)) faltandoExtra.push(comando.tipo);
  });
  if (extraInvalido?.comando && !faltandoExtra.includes(extraInvalido.comando)) {
    faltandoExtra.push(extraInvalido.comando);
  }
  const rotuloExtra = (item: ItemPrecoOficial) => (item.tipo === "borda" ? `Borda de ${item.nome}` : `Adicional de ${item.nome}`);
  const rotulosExtras = extrasPizza
    .map((e) => rotuloExtra(e).charAt(0).toLowerCase() + rotuloExtra(e).slice(1))
    .join(" e ");
  const opcoesExtra = (tipo: "borda" | "adicional") =>
    fonte.itens.filter((i) => i.tipo === (tipo === "borda" ? "borda" : "adicional_pizza") && !esgotados.has(i.id));
  // "Com borda/adicional" sem nome (ou nome que não existe como extra):
  // confirma qual ANTES do preço, nunca preço sem o extra pedido.
  const confirmaExtraFaltando = (): RespostaPreco => {
    const partes = faltandoExtra.map((tipo) => {
      const opcoes = opcoesExtra(tipo);
      return opcoes.length > 0
        ? `${tipo} de qual? Temos: ${opcoes.map((o) => `*${o.nome}*`).join(", ")}`
        : `no momento não temos ${tipo} disponível`;
    });
    const ids = faltandoExtra.flatMap((tipo) => opcoesExtra(tipo).map((o) => o.id));
    return resposta("confirmacao", `${partes.join(". ")} 😊 Me confirma que eu te passo o preço certinho.`, ids);
  };
  const confirmaDuasBordas = (): RespostaPreco =>
    resposta(
      "confirmacao",
      `Você citou duas bordas (${bordasNomeadas.map((b) => `*${b.nome}*`).join(" e ")}). Qual borda você quer? 😊`,
      bordasNomeadas.map((b) => b.id),
    );

  const saboresPizza = [
    ...new Map(
      mencionadosComComando
        .filter((m) => m.item.tipo === "pizza_sabor" && m.comando === null)
        .map((m) => [m.item.id, m.item]),
    ).values(),
  ];

  // Dois produtos principais perguntados juntos: confirma, nunca responde
  // um só fingindo que o outro não foi perguntado.
  const produtosPerguntados: [RegExp, string][] = [
    [/\bpizzas?\b/, "pizza"],
    [/\bmacarronadas?\b|\bmacarrao\b|\bmacarroes\b/, "macarronada"],
    [/\bcalzones?\b/, "calzone"],
    [/\bpasteis\b|\bpastel\b/, "pastel"],
    [/\bhamburguer(?:es)?\b|\bhamburgues\b/, "hambúrguer"],
    [/\bsucos?\b/, "suco"],
    [/\bvitaminas?\b/, "vitamina"],
  ];
  const produtosCitados = produtosPerguntados.filter(([re]) => re.test(n)).map(([, rotulo]) => rotulo);

  // Contradição positivo + negado do MESMO item confirma qual vale
  // (reauditoria 2): "com borda de cheddar, sem cheddar", "com adicional
  // de bacon sem bacon", "macarronada com bacon, sem bacon", "suco com
  // leite sem leite" — nas duas ordens, nunca cobra o recusado por
  // padrão. Papel importa: adicional negado com nome do sabor NÃO é
  // contradição com o sabor positivo ("pizza de calabresa sem adicional
  // de calabresa" precifica a pizza pura).
  if (negados.length > 0) {
    interface Positivo {
      tipo: string;
      nome: string | null;
      rotulo: string;
      id?: string;
    }
    const positivos: Positivo[] = [];
    for (const m of mencionadosComComando) {
      const extraValido =
        (m.item.tipo === "borda" && m.comando === "borda") ||
        (m.item.tipo === "adicional_pizza" && m.comando === "adicional") ||
        (m.item.tipo === "adicional_macarronada" && m.comando === "adicional");
      if (extraValido && m.comando) {
        positivos.push({ tipo: m.comando, nome: m.trecho, rotulo: rotuloExtra(m.item), id: m.item.id });
        positivos.push({ tipo: m.comando, nome: norm(m.item.nome), rotulo: rotuloExtra(m.item), id: m.item.id });
      } else if (m.comando === null) {
        const tipo = m.item.tipo === "pizza_sabor" ? "sabor" : m.item.tipo;
        positivos.push({ tipo, nome: m.trecho, rotulo: m.item.nome, id: m.item.id });
        positivos.push({ tipo, nome: norm(m.item.nome), rotulo: m.item.nome, id: m.item.id });
      }
    }
    if (querBorda) positivos.push({ tipo: "borda", nome: null, rotulo: "borda" });
    if (querAdicional) positivos.push({ tipo: "adicional", nome: null, rotulo: "adicional" });
    if (/\bcom leite\b/.test(n)) positivos.push({ tipo: "leite", nome: "leite", rotulo: "leite" });
    if (tamanhoPizza) {
      const nomeTamanho = { G: "grande", M: "media", P: "pequena", F: "familia", MINI: "mini" }[tamanhoPizza];
      positivos.push({ tipo: "tamanho", nome: nomeTamanho, rotulo: `tamanho ${nomeTamanho}` });
    }
    if (/\bmacarronadas?\b|\bmacarrao\b/.test(n)) {
      const tamanhoMac = tamanhoMacarronadaMencionado(n);
      if (tamanhoMac && tamanhoMac !== "AMBIGUO_P_PP") {
        positivos.push({ tipo: "tamanho", nome: tamanhoMac.toLowerCase(), rotulo: `tamanho ${tamanhoMac}` });
      }
    }
    for (const produto of produtosCitados) {
      positivos.push({ tipo: "produto", nome: norm(produto), rotulo: produto });
    }
    const tokens = (nome: string) =>
      nome.split(" ").map((palavra) => (palavra.length > 3 ? palavra.replace(/s$/, "") : palavra));
    const mesmoNome = (a: string, b: string) => {
      const ta = tokens(a);
      const tb = tokens(b);
      return ta.every((t) => tb.includes(t)) || tb.every((t) => ta.includes(t));
    };
    // Autocorreção (reauditoria 3): "pizza grande de calabresa, não,
    // média" — o "não" solto NÃO apaga o tamanho novo nem cobra o
    // recusado; confirma qual vale. Vale p/ tamanho, sabor/produto e
    // extra trocado ("com borda de cheddar, não, borda de catupiry
    // original"). Recusa de verdade ("sem média", "não quero média",
    // "não borda de cheddar" sem outra borda) não cai aqui.
    const canonicoTamanho = (nome: string) =>
      ({ grande: "grande", grandes: "grande", g: "grande", media: "media", medias: "media", medio: "media", medios: "media", m: "media", pequena: "pequena", pequenas: "pequena", pequeno: "pequena", pequenos: "pequena", p: "pequena", familia: "familia", familias: "familia", familiar: "familia", familiares: "familia", f: "familia", mini: "mini", minis: "mini", mine: "mini", mines: "mini", pp: "pp" })[nome] ?? nome;
    for (const negado of negados) {
      if (!negado.correcao || !negado.nome) continue;
      const rotuloNegado =
        negado.tipo === "tamanho"
          ? `tamanho ${negado.nome}`
          : negado.tipo === "borda" || negado.tipo === "adicional"
            ? `${negado.tipo} de ${negado.nome}`
            : negado.nome;
      let contraparte: Positivo | undefined;
      if (negado.tipo === "tamanho") {
        contraparte = positivos.find(
          (pos) => pos.tipo === "tamanho" && pos.nome && canonicoTamanho(pos.nome) !== canonicoTamanho(negado.nome!),
        );
        if (!contraparte && positivos.some((pos) => pos.tipo === "tamanho")) continue;
      } else if (negado.tipo === "borda" || negado.tipo === "adicional") {
        contraparte = positivos.find(
          (pos) => pos.tipo === negado.tipo && pos.nome && !mesmoNome(pos.nome, negado.nome!),
        );
        if (!contraparte) continue;
      } else {
        contraparte = positivos.find(
          (pos) => pos.nome && !mesmoNome(pos.nome, negado.nome!) && pos.tipo !== "tamanho",
        );
      }
      return resposta(
        "confirmacao",
        contraparte
          ? `Você corrigiu para *${rotuloNegado}*? 😊 Qual vale: *${contraparte.rotulo}* ou *${rotuloNegado}*? Me confirma que eu te passo o preço certinho.`
          : `Você quer *${rotuloNegado}* mesmo? 😊 Me confirma que eu te passo o preço certinho.`,
        contraparte?.id ? [contraparte.id] : [],
      );
    }
    for (const negado of negados) {
      const positivo = positivos.find((pos) => {
        if (negado.tipo && pos.tipo !== negado.tipo) {
          // "sem pizza de calabresa" x sabor calabresa positivo também
          // é contradição; os demais papéis diferentes não são.
          if (!(negado.tipo === "produto" && (pos.tipo === "sabor" || pos.tipo === "produto"))) return false;
        }
        if (negado.nome && pos.nome) return mesmoNome(negado.nome, pos.nome);
        // "sem borda" genérico x borda nomeada positiva: contradição.
        // Nome negado x comando genérico positivo ("com borda, sem
        // borda de cheddar") não: confirma qual borda pelo faltando.
        return !negado.nome && !!negado.tipo && pos.tipo === negado.tipo;
      });
      if (positivo) {
        return resposta(
          "confirmacao",
          `Você pediu *${positivo.rotulo}* e também disse sem ${negado.nome ?? negado.tipo} 😊 Qual vale: com ou sem? Me confirma que eu te passo o preço certinho.`,
          positivo.id ? [positivo.id] : [],
        );
      }
    }
  }

  if (produtosCitados.length > 1) {
    return resposta(
      "confirmacao",
      `Você perguntou ${produtosCitados.map((p) => `*${p}*`).join(" e ")} 😊 Quer o preço de qual primeiro? Me fala um de cada vez que eu te passo certinho.`,
      [...new Set(mencionados.map((m) => m.item.id))],
    );
  }
  // Item principal + bebida/lanche/hambúrguer nomeado junto (ex.:
  // "pizza grande de calabresa e um guaraná 2l", "calabresa grande e
  // uma água"): o segundo não some, com ou sem a palavra do produto.
  if (produtosCitados.length === 1 || saboresPizza.length > 0 || extrasPizza.length > 0) {
    const simplesCitados = [
      ...new Map(
        mencionados
          .filter((m) => {
            if (!["bebida", "lanche", "hamburguer"].includes(m.item.tipo)) return false;
            if (produtosCitados[0] === "hambúrguer" && m.item.tipo === "hamburguer") return false;
            if (produtosCitados.length > 0 || extrasPizza.length > 0) return true;
            // Sabor colado depois do lanche é o recheio dele
            // ("coxinha de frango"), não um segundo item.
            return mencionadosComComando.some(
              (s) =>
                s.item.tipo === "pizza_sabor" &&
                s.comando === null &&
                !(s.inicio === m.inicio + m.trecho.length + 4 && n.slice(m.inicio + m.trecho.length, s.inicio) === " de "),
            );
          })
          .map((m) => [m.item.id, m.item]),
      ).values(),
    ];
    if (simplesCitados.length > 0) {
      const primeiro = produtosCitados[0] ?? saboresPizza[0]?.nome ?? rotulosExtras;
      return resposta(
        "confirmacao",
        `Você perguntou *${primeiro}* e ${simplesCitados.map((i) => `*${i.nome}*`).join(" e ")} 😊 Quer o preço de qual primeiro?`,
        simplesCitados.map((i) => i.id),
      );
    }
  }
  // Segundo item GENÉRICO também não some (reauditoria 3): "pizza
  // grande de calabresa e um refrigerante/uma bebida/um lanche/uma
  // coca/um guaraná", "calzone de frango e um refrigerante", invertido
  // "um refrigerante e uma pizza..." — confirma um de cada vez igual
  // ao nomeado. Genérico colado no item nomeado dele ("bebida guaraná
  // 2l", "refrigerante coca-cola 2l") é descrição do mesmo item.
  const genericos: [RegExp, string][] = [
    [/\brefrigerantes?\b|\brefris?\b/, "refrigerante"],
    [/\bbebidas?\b/, "bebida"],
    [/\blanches?\b/, "lanche"],
    [/\bcoca(?: cola)?\b/, "coca-cola"],
    [/\bguarana(?: zero)?\b/, "guaraná"],
    [/\bfanta\b/, "fanta"],
    [/\bjesus\b/, "jesus"],
    [/\bkuat\b/, "kuat"],
    [/\bpepsi\b/, "pepsi"],
    [/\bagua\b/, "água"],
    [/\bcervejas?\b/, "cerveja"],
  ];
  const temOutroItem =
    produtosCitados.length > 0 ||
    saboresPizza.length > 0 ||
    extrasPizza.length > 0 ||
    mencionados.some((m) => ["bebida", "lanche", "hamburguer"].includes(m.item.tipo));
  if (temOutroItem) {
    for (const [re, rotulo] of genericos) {
      const achado = n.match(re);
      if (!achado || achado.index === undefined) continue;
      const inicioGen = achado.index;
      const fimGen = inicioGen + achado[0].length;
      const sobrepoeMencionado = mencionados.some(
        (m) => inicioGen < m.inicio + m.trecho.length && fimGen > m.inicio,
      );
      if (sobrepoeMencionado) continue;
      const descricaoDoNomeado =
        produtosCitados.length === 0 &&
        saboresPizza.length === 0 &&
        extrasPizza.length === 0 &&
        mencionados.some(
          (m) =>
            ["bebida", "lanche"].includes(m.item.tipo) &&
            (Math.abs(m.inicio - fimGen) <= 1 || Math.abs(inicioGen - (m.inicio + m.trecho.length)) <= 1),
        );
      if (descricaoDoNomeado) continue;
      const primeiro =
        produtosCitados[0] ??
        saboresPizza[0]?.nome ??
        mencionados.find((m) => ["bebida", "lanche", "hamburguer"].includes(m.item.tipo))?.item.nome ??
        rotulosExtras;
      return resposta(
        "confirmacao",
        `Você perguntou *${primeiro}* e *${rotulo}* 😊 Quer o preço de qual primeiro? Me fala um de cada vez que eu te passo certinho.`,
        [...new Set(mencionados.map((m) => m.item.id))],
      );
    }
  }

  // Repetir o MESMO item na frase nunca cobra 1 só (reauditoria 6):
  // "uma pizza grande de calabresa e outra pizza grande de
  // calabresa", "e a mesma (pizza)", "e uma/outra calabresa grande",
  // suco/macarronada repetidos — a segunda menção é outro item (ou
  // quantidade a confirmar), não a mesma citação explicada pelo
  // resíduo. Nome governado por borda/adicional não conta ("pizza de
  // calabresa com adicional de calabresa" soma o adicional), metade
  // de sabores diferentes não conta, e quantidade já resolvida
  // ("mais duas iguais", "outra igual a essa") não cai aqui.
  const principaisRepetidos = mencionadosComComando.filter(
    (m) =>
      m.comando === null &&
      !["borda", "adicional_pizza", "adicional_macarronada"].includes(m.item.tipo),
  );
  const itemRepetido = principaisRepetidos.find((m, idx) =>
    principaisRepetidos.some((o, j) => j < idx && o.item.id === m.item.id && o.inicio !== m.inicio),
  );
  const cabecaProduto = (palavra: string): string =>
    ({
      pizzas: "pizza",
      macarronadas: "macarronada",
      macarrao: "macarronada",
      macarroes: "macarronada",
      calzones: "calzone",
      pasteis: "pastel",
      hamburgueres: "hamburguer",
      hamburgues: "hamburguer",
      sucos: "suco",
      vitaminas: "vitamina",
    })[palavra] ?? palavra;
  const variantesProduto: Record<string, string> = {
    pizza: "pizzas?",
    macarronada: "macarronadas?|macarrao|macarroes",
    calzone: "calzones?",
    pastel: "pasteis|pastel",
    hamburguer: "hamburguer(?:es)?|hamburgues",
    suco: "sucos?",
    vitamina: "vitaminas?",
  };
  let produtoRepetido: string | null = null;
  for (const m of n.matchAll(
    /\b(?:(?:e|mais)\s+(?:a|o|as|os|um|uma|uns|umas|outra|outro|outras|outros|mesma|mesmo|mesmas|mesmos|essa|esse|esta|este|duas|dois|tres|quatro|cinco|\d+)\s+|(?:outra|outro|outras|outros|mesma|mesmo|mesmas|mesmos)\s+)(pizzas?|macarronadas?|macarrao|macarroes|calzones?|pasteis|pastel|hamburguer(?:es)?|hamburgues|sucos?|vitaminas?)\b/g,
  )) {
    const cabeca = cabecaProduto(m[1]);
    const antes = n.slice(0, m.index);
    // Mesmo produto citado antes, ou item principal antes do segmento
    // aditivo ("calabresa grande e uma pizza"): é segundo item, nunca
    // a mesma citação. Extra antes ("borda de cheddar e uma pizza
    // grande de calabresa") não conta: a pizza é o principal dela.
    if (
      new RegExp(`\\b(?:${variantesProduto[cabeca]})\\b`).test(antes) ||
      principaisRepetidos.some((principal) => principal.inicio < (m.index ?? 0))
    ) {
      produtoRepetido = cabeca;
      break;
    }
  }
  const mesmaRepetida =
    principaisRepetidos.length > 0 &&
    (/\b(?:e|mais)\s+(?:a|o|as|os|essa|esse|esta|este)?\s*(?:mesma|mesmo|mesmas|mesmos)\b/.test(n) ||
      /\b(?:a|o)\s+(?:mesma|mesmo)\s*$/.test(n) ||
      /\be\s+(?:essa|esse|esta|este)(?:\s+(?:ai|mesma|mesmo))?\s*$/.test(n));
  // Segunda menção ABREVIADA do mesmo item também é outro item
  // (reauditoria 7): "macarronada de carne G e outra de carne G",
  // "e uma de carne G", "macarronada de frango M e outra de frango M",
  // "vitamina de banana e outra de banana" — sem repetir o nome do
  // produto, só o tipo/sabor. Não pode ser explicada como a mesma
  // citação cobrando 1 só (o "carne"/"frango" solto casa com outro
  // produto e o "banana" caía na deferência do fuzzy): confirma a
  // quantidade igual à menção completa, igual pizza/suco já faziam.
  // "Outra de <tipo>" depois só do produto ("macarronada G e outra de
  // carne G") também é segunda menção; "uma de <tipo>" só conta com o
  // item completo antes, porque sem ele pode estar especificando o
  // primeiro ("macarronada G, uma de carne" / "pizza grande, uma de
  // calabresa" precificam 1 certo). Nome governado por borda/adicional
  // não conta ("adicional de bacon e um de calabresa" soma o segundo
  // adicional), e quantidade já resolvida ("outra igual", "mais duas
  // iguais", "uma dúzia de...") não tem tipo depois do marcador.
  const TIPOS_POR_PRODUTO: Record<string, TipoItemPreco[]> = {
    pizza: ["pizza_sabor"],
    macarronada: ["macarronada"],
    calzone: ["calzone"],
    pastel: ["pastel_forno", "pastel_feira"],
    hamburguer: ["hamburguer"],
    suco: ["suco"],
    vitamina: ["vitamina"],
  };
  const tiposAbreviadosDoItem = (item: ItemPrecoOficial): string[] => {
    const nome = norm(item.nome);
    // "macarronada de carne" -> "carne"; "vitamina de banana" ->
    // "banana"; "coxinha de frango" -> "frango".
    const semProduto = nome.replace(/^[a-z]+ de /, "");
    const tipos = new Set([nome, semProduto]);
    for (const candidato of [nome, semProduto]) {
      const partes = candidato.split(" ");
      if (partes.length < 2) continue;
      // Primeira/última palavra do tipo composto também abrevia
      // ("frango com requeijão" -> "outra de frango").
      for (const palavra of [partes[0], partes[partes.length - 1]]) {
        if (
          palavra.length >= 4 &&
          !/^(pizza|macarronada|vitamina|pastel|calzone|suco|hamburguer|bebida|lanche)$/.test(palavra)
        ) {
          tipos.add(palavra);
        }
      }
    }
    return [...tipos].filter(Boolean);
  };
  let abreviadaRepetida: string | null = null;
  for (const m of n.matchAll(
    /\b(outras|outra|outros|outro|umas|uma|uns|um|duas|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|\d+)\s+(?:de\s+)?/g,
  )) {
    const inicioMarcador = m.index ?? 0;
    const ehOutra = m[1].startsWith("outr");
    const antes = n.slice(0, inicioMarcador);
    const principaisAntes = principaisRepetidos.filter((principal) => principal.inicio < inicioMarcador);
    const produtosAntes = Object.keys(TIPOS_POR_PRODUTO).filter((cabeca) =>
      new RegExp(`\\b(?:${variantesProduto[cabeca]})\\b`).test(antes),
    );
    if (principaisAntes.length === 0 && (!ehOutra || produtosAntes.length === 0)) continue;
    // Marcador governado por borda/adicional é extra abreviado, não
    // segundo item principal: quem confirma/soma é o ramo do extra.
    const comandoAntes = [...comandosExtra].reverse().find((c) => c.fim - 1 <= inicioMarcador);
    if (
      comandoAntes &&
      !/\b(pizzas?|macarronadas?|macarrao|macarroes|calzones?|pasteis|pastel|sucos?|vitaminas?|hamburguer(?:es)?)\b/.test(
        n.slice(comandoAntes.fim - 1, inicioMarcador),
      )
    ) {
      continue;
    }
    const itensCandidatos =
      principaisAntes.length > 0
        ? [...new Map(principaisAntes.map((principal) => [principal.item.id, principal.item])).values()]
        : fonte.itens.filter((item) =>
            produtosAntes.some((cabeca) => TIPOS_POR_PRODUTO[cabeca].includes(item.tipo)),
          );
    const depois = n.slice(inicioMarcador + m[0].length);
    const achado = itensCandidatos
      .flatMap((item) => tiposAbreviadosDoItem(item).map((tipo) => ({ item, tipo })))
      .sort((a, b) => b.tipo.length - a.tipo.length)
      .find(({ tipo }) => depois === tipo || depois.startsWith(`${tipo} `));
    if (achado) {
      abreviadaRepetida = achado.item.nome;
      break;
    }
  }
  // Segunda menção com ordinal também é outro item (reauditoria 8):
  // "vitamina de banana e uma segunda de banana", "e uma segunda",
  // "e a segunda de banana" — o ordinal depois do item principal
  // citado é a segunda unidade, não a mesma citação explicada pelo
  // resíduo/fuzzy cobrando 1 só. Vale p/ qualquer produto, igual à
  // abreviada. Dia da semana ("pra segunda", "segunda-feira") e
  // "segunda metade" não são repetição; ordinal solto sem artigo só
  // conta com o tipo do item logo depois ("segunda de banana").
  let ordinalRepetida: string | null = null;
  for (const m of n.matchAll(
    /\b(?:(?:e|mais)\s+(?:um|uma|a|o|outra|outro)?\s*|(?:um|uma|a|o|outra|outro)\s+)?(segunda|segundo|terceira|terceiro|quarta|quarto|quinta|quinto|sexta|sexto)\b(?!\s+(?:feira|metade|via)\b)/g,
  )) {
    const inicioOrdinal = m.index ?? 0;
    const antes = n.slice(0, inicioOrdinal);
    const principalAntes = principaisRepetidos.find((principal) => principal.inicio < inicioOrdinal);
    const produtoAntes = Object.keys(TIPOS_POR_PRODUTO).some((cabeca) =>
      new RegExp(`\\b(?:${variantesProduto[cabeca]})\\b`).test(antes),
    );
    if (!principalAntes && !produtoAntes) continue;
    const comMarcador = !m[0].startsWith(m[1]);
    if (!comMarcador) {
      const palavraAntes = antes.trim().split(" ").pop() ?? "";
      if (/^(pra|para|na|no|de|em|a)$/.test(palavraAntes)) continue;
      const depois = n.slice(inicioOrdinal + m[0].length).trimStart();
      const tipoDepois =
        principalAntes &&
        tiposAbreviadosDoItem(principalAntes.item).some(
          (tipo) => depois === `de ${tipo}` || depois.startsWith(`de ${tipo} `),
        );
      if (!tipoDepois) continue;
    }
    ordinalRepetida = principalAntes?.item.nome ?? "o mesmo item";
    break;
  }
  if (itemRepetido || produtoRepetido || mesmaRepetida || abreviadaRepetida || ordinalRepetida) {
    const rotulo =
      itemRepetido?.item.nome ?? abreviadaRepetida ?? ordinalRepetida ?? produtoRepetido ?? "o mesmo item";
    return resposta(
      "confirmacao",
      `Você citou *${rotulo}* duas vezes 😊 São 2 mesmo ou é um só? Me confirma a quantidade certinha que eu te passo o preço sem cobrar um só.`,
      [...new Set(mencionados.map((m) => m.item.id))],
    );
  }

  // Resíduo não explicado confirma antes de qualquer preço
  // (reauditoria 4, estrutural): segundo item desconhecido em qualquer
  // posição e sinal de quantidade sem dono nunca somem. Deferido só
  // p/ confirmação específica que já existe: extra sem nome/inválido
  // (lista as opções), adicional desconhecido da macarronada depois
  // do "com" (bacon ou ovo) e erro de escrita de sabor sem sabor
  // reconhecido (confirma o sabor provável).
  const temItemPrincipal =
    produtosCitados.length > 0 ||
    mencionados.length > 0 ||
    tamanhoPizza !== null ||
    querBorda ||
    querAdicional ||
    sinalMetade;
  if (temItemPrincipal && faltandoExtra.length === 0) {
    const residuo = residuoNaoExplicado(n, mencionados);
    const contextoMacResiduo = /\bmacarronadas?\b|\bmacarrao\b|\bmacarroes\b/.test(n);
    const posCom = n.search(/\bcom\b/);
    const residuoSoDoComMac =
      contextoMacResiduo &&
      posCom >= 0 &&
      residuo.length > 0 &&
      residuo.every((palavra) => n.indexOf(palavra) > posCom) &&
      !/\be\s+(?:um|uma|dois|duas|algo|outra|outro)\b/.test(n.slice(posCom));
    const fuzzySaborSemReconhecido =
      saboresPizza.length === 0 &&
      residuo.length > 0 &&
      residuo.length <= 2 &&
      fuzzyItens(fonte, n).some((i) => i.tipo === "pizza_sabor");
    if (residuo.length > 0 && !residuoSoDoComMac && !fuzzySaborSemReconhecido) {
      const soQuantidade = residuo.every(
        (palavra) =>
          /^\d+$/.test(palavra) ||
          palavra in QTD_PALAVRA ||
          /^(mil|quantidade|qtd|qtde|quant|vezes|mais|muito|muita|outra|outro|outras|outros|igual|iguais|trio|trios|dupla|duplas|quarteto|quartetos|quinteto|quintetos|trinca|trincas|conjunto|conjuntos|kit|kits|pacote|pacotes|lote|lotes|caixa|caixas|unidade|unidades|duzia|duzias|par|pares|cento|centos|centena|centenas|dezena|dezenas)$/.test(
            palavra,
          ),
      );
      return resposta(
        "confirmacao",
        soQuantidade
          ? `Você citou também *${residuo.join(" ")}* 😊 Me confirma a quantidade certinha que eu te passo o preço sem errar.`
          : `Você citou também *${residuo.slice(0, 4).join(" ")}* 😊 Quer o preço de qual primeiro? Me fala um de cada vez que eu te passo certinho.`,
        [...new Set(mencionados.map((m) => m.item.id))],
      );
    }
  }

  // --- Pizza --------------------------------------------------------------
  const contextoMacarronada = /\bmacarronadas?\b|\bmacarrao\b|\bmacarroes\b/.test(n);
  const temPalavraPizza = /\bpizzas?\b/.test(n);
  const contextoPizza = temPalavraPizza || tamanhoPizza !== null || sinalMetade || querBorda || querAdicional;
  // Sem sabor: "pizza grande com borda de cheddar" pergunta a pizza (entra
  // aqui); "borda de cheddar na pizza grande" pergunta a borda (ramo do
  // extra sozinho, abaixo). O que vem primeiro na frase é o foco.
  const posPalavraPizza = textoEspaco.search(/\bpizzas?\b/);
  const posPrimeiroComandoExtra = comandosExtra[0]?.inicio ?? -1;
  const focoPizzaSemSabor =
    posPalavraPizza >= 0 && (posPrimeiroComandoExtra < 0 || posPalavraPizza < posPrimeiroComandoExtra);
  // Dois tamanhos diferentes citados ("grande ou média", ou tamanho
  // negado com outro positivo sobrando): confirma, nunca escolhe um.
  const tamanhosPizzaCitados = ([
    ["MINI", /\bminis?\b|\bmines?\b/],
    ["F", /\bfamilias?\b|\bfamiliar(?:es)?\b|\b(?:tamanho|pizzas?) f\b/],
    ["G", /\bgrandes?\b|\b(?:tamanho|pizzas?) g\b/],
    ["M", /\bmedias?\b|\bmedios?\b|\b(?:tamanho|pizzas?) m\b/],
    ["P", /\bpequenas?\b|\bpequenos?\b|\b(?:tamanho|pizzas?) p\b/],
  ] as [PizzaSizeCode, RegExp][]).filter(([, re]) => re.test(n)).map(([t]) => t);
  const confirmaDoisTamanhos = (): RespostaPreco =>
    resposta(
      "confirmacao",
      `Você citou dois tamanhos (${tamanhosPizzaCitados.map((t) => `*${ROTULO_TAMANHO_PIZZA[t]}*`).join(" e ")}). Qual tamanho você quer? 😊`,
      saboresPizza.map((s) => s.id),
    );
  if (
    !contextoMacarronada &&
    contextoPizza &&
    (saboresPizza.length > 0 ||
      ((temPalavraPizza || tamanhoPizza !== null) &&
        (extrasPizza.length === 0 || focoPizzaSemSabor || faltandoExtra.length > 0)))
  ) {
    // Extra pedido sem nome (ou nome inválido) e duas bordas: confirma
    // antes de qualquer preço — nunca preço sem o extra pedido.
    if (tamanhosPizzaCitados.length > 1) return confirmaDoisTamanhos();
    if (faltandoExtra.length > 0) return confirmaExtraFaltando();
    if (bordasNomeadas.length > 1) return confirmaDuasBordas();
    if (extraDuplicado) {
      return resposta("confirmacao", `Você citou o mesmo extra duas vezes (${rotulosExtras}). É um só mesmo? 😊`, extrasPizza.map((e) => e.id));
    }
    // Metade / meio a meio é exatamente 2 sabores: 3 ou mais confirma,
    // o terceiro nunca some em silêncio.
    if (sinalMetade && saboresPizza.length > 2) {
      return resposta(
        "confirmacao",
        `Meio a meio é de 2 sabores, e você citou ${saboresPizza.length}: ${saboresPizza.map((s) => `*${s.nome}*`).join(", ")}. Quais 2 você quer? 😊`,
        saboresPizza.map((s) => s.id),
      );
    }
    if (sinalMetade && saboresPizza.length === 2) {
      const [a, b] = saboresPizza;
      if (!tamanhoPizza) {
        const comExtras = extrasPizza.length > 0 ? ` com ${rotulosExtras}` : "";
        return resposta("confirmacao", `Pizza meio a meio *${a.nome}* e *${b.nome}*${comExtras}: qual tamanho você quer? (Pequena, Média, Grande ou Família)`, [a.id, b.id, ...extrasPizza.map((e) => e.id)]);
      }
      if (tamanhoPizza === "MINI") {
        return resposta("confirmacao", "A Mini é de um sabor só, não dá meio a meio 😊 Qual sabor você quer na Mini?", [a.id, b.id]);
      }
      const esgotado = [a, b].find((s) => esgotados.has(s.id));
      if (esgotado) return indisponivel(esgotado, `Pizza ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]} de ${esgotado.nome}`);
      const base = precoMetadeCents(fonte, a.id, b.id, tamanhoPizza);
      if (base === null) {
        return resposta("confirmacao", `Um desses sabores não tem no tamanho ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]} 😅 Quer outro tamanho?`, [a.id, b.id]);
      }
      return comExtraPizza(base, `Pizza ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]} meio a meio *${a.nome}* e *${b.nome}*`, [a.id, b.id]);
    }
    if (sinalMetade && saboresPizza.length === 1) {
      return resposta("confirmacao", `Meio a meio com *${saboresPizza[0].nome}* e qual outro sabor?`, [saboresPizza[0].id]);
    }
    if (sinalMetade && saboresPizza.length === 0) {
      return resposta("confirmacao", "Pizza meio a meio de quais 2 sabores? 😊", []);
    }

    if (saboresPizza.length === 1) {
      const sabor = saboresPizza[0];
      if (esgotados.has(sabor.id)) return indisponivel(sabor, `Pizza de ${sabor.nome}`);
      if (tamanhoPizza) {
        const base = precoOficialPorId(fonte, sabor.id, { tamanho: tamanhoPizza });
        if (base === null) {
          // Ex.: Especial no Mini — avisa e mostra o menor tamanho que existe.
          const menor = ORDEM_TAMANHOS_PIZZA.find((t) => precoOficialPorId(fonte, sabor.id, { tamanho: t }) !== null);
          const alt = menor ? ` O menor tamanho dela é ${ROTULO_TAMANHO_PIZZA[menor]}: *${reais(precoOficialPorId(fonte, sabor.id, { tamanho: menor })!)}* (só a pizza).` : "";
          return resposta("confirmacao", `A pizza de *${sabor.nome}* não tem no tamanho ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]} 😅${alt}`, [sabor.id, ...extrasPizza.map((e) => e.id)]);
        }
        return comExtraPizza(base, `Pizza ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]} de *${sabor.nome}*`, [sabor.id]);
      }
      // Só o sabor: tamanhos DELE, com o preço de cada um. Com extra
      // nomeado, cada tamanho já vai com o extra somado (Mini sem extra,
      // avisado) — o extra nunca some da lista.
      const extraEsgotado = extrasPizza.find((e) => esgotados.has(e.id));
      if (extraEsgotado) return indisponivel(extraEsgotado, rotuloExtra(extraEsgotado));
      const linhas = ORDEM_TAMANHOS_PIZZA
        .map((t) => {
          const precoSabor = precoOficialPorId(fonte, sabor.id, { tamanho: t });
          if (precoSabor === null) return null;
          if (extrasPizza.length === 0) return `• ${ROTULO_TAMANHO_PIZZA[t]} — *${reais(precoSabor)}*`;
          if (t === "MINI") return `• ${ROTULO_TAMANHO_PIZZA[t]} — *${reais(precoSabor)}* (na Mini não tem ${bordasNomeadas.length > 0 ? "borda" : "adicional"})`;
          const precosExtras = extrasPizza.map((e) => precoOficialPorId(fonte, e.id, { tamanho: t }));
          if (precosExtras.some((p) => p === null)) return null;
          const soma = precoSabor + precosExtras.reduce((acc: number, p) => acc + (p ?? 0), 0);
          return `• ${ROTULO_TAMANHO_PIZZA[t]} — *${reais(soma)}* (pizza ${reais(precoSabor)} + ${precosExtras.map((p) => reais(p!)).join(" + ")})`;
        })
        .filter((l): l is string => l !== null);
      // Com quantidade, a lista é preço de CADA uma (menor da
      // reauditoria 3): "3 pizzas de calabresa" não lista unitário
      // fingindo ser o total das 3.
      const cada = qty > 1 ? ` (${qty}x, preço de cada uma)` : "";
      const cabecalho =
        extrasPizza.length > 0
          ? `Pizza de *${sabor.nome}* com ${rotulosExtras}${cada}:`
          : `Pizza de *${sabor.nome}*${cada}:`;
      return resposta("preco", `${cabecalho}\n${linhas.join("\n")}\nQual tamanho você quer?`, [sabor.id, ...extrasPizza.map((e) => e.id)]);
    }

    if (saboresPizza.length > 1 && !sinalMetade) {
      // Sabores sem sinal de metade: confirma antes do preço.
      const nomes = saboresPizza.map((s) => `*${s.nome}*`).join(" ou ");
      const pergunta =
        saboresPizza.length === 2
          ? `Você quer a pizza de ${nomes}, ou meio a meio dos dois?`
          : `Você citou ${saboresPizza.length} sabores (${nomes}). Quer uma pizza de qual, ou meio a meio de quais 2?`;
      return resposta("confirmacao", pergunta, saboresPizza.map((s) => s.id));
    }

    // Erro de escrita no sabor ("portugeza"): confirma antes do preço,
    // nunca responde "a partir de" fingindo que não ouviu o sabor.
    const fuzzySabor = fuzzyItens(fonte, n).filter((i) => i.tipo === "pizza_sabor");
    if (fuzzySabor.length > 0) {
      const comExtras = extrasPizza.length > 0 ? ` com ${rotulosExtras}` : "";
      return resposta(
        "confirmacao",
        `Você quer dizer pizza de *${fuzzySabor[0].nome}*${comExtras}? 😊`,
        [...fuzzySabor.map((i) => i.id), ...extrasPizza.map((e) => e.id)],
      );
    }

    // Só tamanho (ou só "pizza"): "a partir de" + pedir o sabor. Extra
    // nomeado soma no "a partir de" (discriminado); quantidade multiplica.
    if (tamanhoPizza) {
      const precos = fonte.itens
        .filter((i) => i.tipo === "pizza_sabor" && !esgotados.has(i.id))
        .map((i) => precoOficialPorId(fonte, i.id, { tamanho: tamanhoPizza }))
        .filter((p): p is number => p !== null);
      if (precos.length === 0) {
        return resposta("indisponivel", `Pizza ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]} está indisponível no momento 😅`);
      }
      const aPartirDe = Math.min(...precos);
      if (extrasPizza.length > 0 && tamanhoPizza === "MINI") {
        return resposta(
          "confirmacao",
          `A Mini não tem ${bordasNomeadas.length > 0 ? "borda" : "adicional"} 😅 Pizza Mini é a partir de *${reais(total(aPartirDe))}* sem extra. Qual sabor você quer?`,
          extrasPizza.map((e) => e.id),
          total(aPartirDe),
        );
      }
      const extraEsgotado = extrasPizza.find((e) => esgotados.has(e.id));
      if (extraEsgotado) return indisponivel(extraEsgotado, rotuloExtra(extraEsgotado));
      const precosExtras = extrasPizza.map((e) => precoOficialPorId(fonte, e.id, { tamanho: tamanhoPizza }));
      if (precosExtras.some((p) => p === null)) {
        return resposta("confirmacao", "Qual tamanho da pizza? O preço do extra muda pelo tamanho 😊", extrasPizza.map((e) => e.id));
      }
      const somaExtras = precosExtras.reduce((acc: number, p) => acc + (p ?? 0), 0);
      const detalheExtras =
        extrasPizza.length > 0
          ? ` com ${rotulosExtras} (pizza a partir de ${reais(aPartirDe)} + ${precosExtras.map((p) => reais(p!)).join(" + ")})`
          : "";
      return resposta(
        "preco",
        `${rotuloQty}Pizza ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]}${detalheExtras} é a partir de *${reais(total(aPartirDe + somaExtras))}* 😋 O preço muda pelo sabor — qual sabor você quer?`,
        extrasPizza.map((e) => e.id),
        total(aPartirDe + somaExtras),
      );
    }
    if (extrasPizza.length > 0) {
      // Sem tamanho o extra não tem preço fechado, e na Mini ele nem
      // existe: confirma sabor e tamanho mencionando o extra pedido.
      return resposta(
        "confirmacao",
        `Pizza com ${rotulosExtras}: qual sabor e tamanho você quer? O preço muda pelo sabor e pelo tamanho 😊`,
        extrasPizza.map((e) => e.id),
      );
    }
    const precosMini = fonte.itens
      .filter((i) => i.tipo === "pizza_sabor" && !esgotados.has(i.id))
      .map((i) => precoOficialPorId(fonte, i.id, { tamanho: "MINI" }))
      .filter((p): p is number => p !== null);
    const aPartirDe = precosMini.length > 0 ? Math.min(...precosMini) : null;
    return resposta(
      "confirmacao",
      aPartirDe !== null
        ? `Temos pizza a partir de *${reais(total(aPartirDe))}* (Mini) 😋 Qual sabor e tamanho você quer?`
        : "Qual sabor e tamanho de pizza você quer? 😋",
      [],
      aPartirDe !== null ? total(aPartirDe) : undefined,
    );
  }

  // Pizza + TODOS os extras nomeados (borda + N adicionais), discriminado
  // igual ao checkout. Extra sem nome/duas bordas já confirmaram antes.
  function comExtraPizza(base: number, rotulo: string, ids: string[]): RespostaPreco {
    if (extrasPizza.length === 0) {
      return resposta("preco", `${rotuloQty}${rotulo} — *${reais(total(base))}* 🍕`, ids, total(base));
    }
    if (tamanhoPizza === "MINI") {
      return resposta(
        "confirmacao",
        `A Mini não tem ${bordasNomeadas.length > 0 ? "borda" : "adicional"} 😅 ${rotulo} sem ${rotulosExtras} é *${reais(total(base))}*. Pode ser?`,
        [...ids, ...extrasPizza.map((e) => e.id)],
        total(base),
      );
    }
    const extraEsgotado = extrasPizza.find((e) => esgotados.has(e.id));
    if (extraEsgotado) return indisponivel(extraEsgotado, rotuloExtra(extraEsgotado));
    const precosExtras = extrasPizza.map((e) => precoOficialPorId(fonte, e.id, { tamanho: tamanhoPizza ?? undefined }));
    if (precosExtras.some((p) => p === null)) {
      return resposta("confirmacao", "Qual tamanho da pizza? O preço do extra muda pelo tamanho 😊", [...ids, ...extrasPizza.map((e) => e.id)]);
    }
    const soma = base + precosExtras.reduce((acc: number, p) => acc + (p ?? 0), 0);
    return resposta(
      "preco",
      `${rotuloQty}${rotulo} com ${rotulosExtras} — *${reais(total(soma))}* (pizza ${reais(base)} + ${precosExtras.map((p) => reais(p!)).join(" + ")}) 🍕`,
      [...ids, ...extrasPizza.map((e) => e.id)],
      total(soma),
    );
  }

  // Borda/adicional perguntado sozinho (sem sabor de pizza): preço por
  // tamanho, somando todos os extras nomeados.
  if (!contextoMacarronada && extrasPizza.length > 0 && saboresPizza.length === 0) {
    if (tamanhosPizzaCitados.length > 1) return confirmaDoisTamanhos();
    if (faltandoExtra.length > 0) return confirmaExtraFaltando();
    if (bordasNomeadas.length > 1) return confirmaDuasBordas();
    if (extraDuplicado) {
      return resposta("confirmacao", `Você citou o mesmo extra duas vezes (${rotulosExtras}). É um só mesmo? 😊`, extrasPizza.map((e) => e.id));
    }
    const extraEsgotado = extrasPizza.find((e) => esgotados.has(e.id));
    if (extraEsgotado) return indisponivel(extraEsgotado, rotuloExtra(extraEsgotado));
    if (tamanhoPizza === "MINI") {
      return resposta("confirmacao", `A Mini não tem ${bordasNomeadas.length > 0 ? "borda" : "adicional"} 😅 Quer num tamanho maior?`, extrasPizza.map((e) => e.id));
    }
    const rotuloExtrasCapitalizado = extrasPizza.map((e) => rotuloExtra(e)).join(" e ");
    if (tamanhoPizza) {
      const precosExtras = extrasPizza.map((e) => precoOficialPorId(fonte, e.id, { tamanho: tamanhoPizza }));
      if (precosExtras.every((p) => p !== null)) {
        const soma = precosExtras.reduce((acc: number, p) => acc + (p ?? 0), 0);
        const detalhe = extrasPizza.length > 1 ? ` (${precosExtras.map((p) => reais(p!)).join(" + ")})` : "";
        return resposta(
          "preco",
          `${rotuloQty}${rotuloExtrasCapitalizado} na pizza ${ROTULO_TAMANHO_PIZZA[tamanhoPizza]} — *${reais(total(soma))}*${detalhe}`,
          extrasPizza.map((e) => e.id),
          total(soma),
        );
      }
    }
    const linhas = (["P", "M", "G", "F"] as PizzaSizeCode[])
      .map((t) => {
        const precosExtras = extrasPizza.map((e) => precoOficialPorId(fonte, e.id, { tamanho: t }));
        if (precosExtras.some((p) => p === null)) return null;
        const soma = precosExtras.reduce((acc: number, p) => acc + (p ?? 0), 0);
        return `• Pizza ${ROTULO_TAMANHO_PIZZA[t]} — *${reais(soma)}*`;
      })
      .filter((l): l is string => l !== null)
      .join("\n");
    return resposta("preco", `${rotuloExtrasCapitalizado}:\n${linhas}\n(Na Mini não tem.)`, extrasPizza.map((e) => e.id));
  }
  if (!contextoMacarronada && (querBorda || querAdicional) && extrasPizza.length === 0 && saboresPizza.length === 0) {
    return confirmaExtraFaltando();
  }

  // --- Macarronada ---------------------------------------------------------
  const macarronadas = porTipo("macarronada");
  if (contextoMacarronada) {
    // Tipo citado só pela palavra ("macarronadas de carne", "a de frango"
    // como segundo tipo) também conta — o nome completo é singular.
    for (const tipoMac of ["carne", "frango"]) {
      if (new RegExp(`\\b${tipoMac}\\b`).test(n)) {
        const item = fonte.itens.find((i) => i.tipo === "macarronada" && norm(i.nome).endsWith(tipoMac));
        if (item && !macarronadas.some((m) => m.id === item.id)) macarronadas.push(item);
      }
    }
  }
  if (contextoMacarronada || macarronadas.length > 0) {
    const macsDistintas = [...new Map(macarronadas.map((m) => [m.id, m])).values()];
    if (macsDistintas.length > 1) {
      // Dois tipos perguntados: o segundo não some em silêncio.
      return resposta(
        "confirmacao",
        `Você perguntou ${macsDistintas.map((m) => `*${m.nome}*`).join(" e ")} 😊 Quer o preço de qual primeiro?`,
        macsDistintas.map((m) => m.id),
      );
    }
    if (macarronadas.length === 0) {
      // "macarronada" sozinha NÃO vira carne em silêncio.
      const tipos = fonte.itens.filter((i) => i.tipo === "macarronada" && !esgotados.has(i.id));
      if (tipos.length === 0) return resposta("indisponivel", "Macarronada está indisponível no momento 😅");
      return resposta("confirmacao", `Macarronada de qual? Temos ${tipos.map((t) => `*${t.nome.replace("Macarronada de ", "")}*`).join(" e ")} 😊`, tipos.map((t) => t.id));
    }
    const mac = macarronadas[0];
    if (esgotados.has(mac.id)) return indisponivel(mac, mac.nome);
    const adicionaisMac = porTipo("adicional_macarronada");
    const querBacon = /\bbacon\b/.test(n);
    const querOvo = /\bovo\b|\bovos\b/.test(n);
    const tamanhoMac = tamanhoMacarronadaMencionado(n);
    const escolhidos = adicionaisMac.filter(
      (a) => (a.id.endsWith("bacon") && querBacon) || (a.id.endsWith("ovos") && querOvo),
    );
    if (querBorda) {
      // Borda é da pizza: na macarronada confirma, nunca ignora o pedido.
      return resposta("confirmacao", `A *${mac.nome}* não tem borda 😅 Você quer o preço dela com adicional de bacon ou de ovo, ou sem adicional?`, [mac.id]);
    }
    // Extra desconhecido sem comando também não some na macarronada
    // ("com sushi e bacon", "com bacon e sushi", "com sushi"):
    // palavra depois do "com" que não é bacon/ovo/tipo/estrutura
    // confirma qual adicional, em qualquer posição.
    const trechoCom = n.match(/\bcom\b(.*)$/)?.[1] ?? "";
    const desconhecidoMac = trechoCom
      .split(" ")
      .filter(
        (palavra) =>
          palavra &&
          !ehEstrutura(palavra) &&
          !/^(bacon|ovo|ovos|adicional|adicionais|extra|extras|carne|frango|macarronadas?|g|m|p|pp|hoje|agora)$/.test(palavra),
      );
    if (
      (querAdicional && escolhidos.length === 0) ||
      faltandoExtra.includes("adicional") ||
      desconhecidoMac.length > 0
    ) {
      // "Com adicional" sem nome (ou adicional desconhecido antes/
      // depois de um válido) na macarronada: confirma bacon ou ovo.
      const opcoes = fonte.itens.filter((i) => i.tipo === "adicional_macarronada" && !esgotados.has(i.id));
      if (opcoes.length === 0) return resposta("indisponivel", "Adicional da macarronada está indisponível no momento 😅", [mac.id]);
      return resposta(
        "confirmacao",
        `*${mac.nome}* com adicional de qual? Temos ${opcoes.map((o) => `*${o.nome.toLowerCase()}*`).join(" e ")} 😊`,
        [mac.id, ...opcoes.map((o) => o.id)],
      );
    }
    if (tamanhoMac === "AMBIGUO_P_PP") {
      const comAdicional = escolhidos.length === 1 ? ` com adicional de ${escolhidos[0].nome.toLowerCase()}` : "";
      return resposta("confirmacao", `*${mac.nome}* pequena${comAdicional} pode ser P ou PP. Qual você quer?`, [mac.id, ...escolhidos.map((e) => e.id)]);
    }
    if (!tamanhoMac) {
      if (escolhidos.length > 1) {
        return resposta(
          "confirmacao",
          `Na macarronada o adicional é um só: bacon ou ovo (+${reais(escolhidos[0].precoCents!)}). Qual você quer? E qual tamanho da *${mac.nome}*?`,
          [mac.id, ...escolhidos.map((e) => e.id)],
        );
      }
      const adicional = escolhidos[0];
      if (adicional && esgotados.has(adicional.id)) return indisponivel(adicional, `Adicional de ${adicional.nome}`);
      // Sem tamanho, a lista já vai com o adicional somado em cada tamanho.
      const linhas = (["PP", "P", "M", "G"] as MacarronadaSizeCode[])
        .map((t) => {
          const preco = precoOficialPorId(fonte, mac.id, { tamanho: t })!;
          return adicional
            ? `• ${ROTULO_TAMANHO_MACARRONADA[t]} — *${reais(preco + adicional.precoCents!)}* (${reais(preco)} + ${reais(adicional.precoCents!)})`
            : `• ${ROTULO_TAMANHO_MACARRONADA[t]} — *${reais(preco)}*`;
        })
        .join("\n");
      const cabecalho = adicional ? `*${mac.nome}* com adicional de ${adicional.nome.toLowerCase()}:` : `*${mac.nome}*:`;
      return resposta("preco", `${cabecalho}\n${linhas}\nQual tamanho você quer?`, [mac.id, ...(adicional ? [adicional.id] : [])]);
    }
    const base = precoOficialPorId(fonte, mac.id, { tamanho: tamanhoMac })!;
    if (escolhidos.length > 1) {
      // Adicional da macarronada é no máximo 1: nunca soma os dois.
      return resposta(
        "confirmacao",
        `Na macarronada o adicional é um só: bacon ou ovo (+${reais(escolhidos[0].precoCents!)}). Qual você quer? A *${mac.nome}* ${tamanhoMac} sem adicional é *${reais(total(base))}*.`,
        [mac.id, ...escolhidos.map((e) => e.id)],
        total(base),
      );
    }
    if (escolhidos.length === 1) {
      const adicional = escolhidos[0];
      if (esgotados.has(adicional.id)) return indisponivel(adicional, `Adicional de ${adicional.nome}`);
      const soma = base + adicional.precoCents!;
      return resposta(
        "preco",
        `${rotuloQty}*${mac.nome}* ${tamanhoMac} com adicional de ${adicional.nome.toLowerCase()} — *${reais(total(soma))}* (${reais(base)} + ${reais(adicional.precoCents!)})`,
        [mac.id, adicional.id],
        total(soma),
      );
    }
    return resposta("preco", `${rotuloQty}*${mac.nome}* ${tamanhoMac} — *${reais(total(base))}*`, [mac.id], total(base));
  }

  // --- Calzone / pastel (sabor dentro do produto) --------------------------
  const contextoCalzone = /\bcalzones?\b|\bcalzoni\b/.test(n);
  const contextoPastelForno = /\b(?:pasteis|pastel) de forno\b/.test(n);
  const contextoPastelFeira = /\b(?:pasteis|pastel) de feira\b/.test(n);
  const contextoPastel = /\bpasteis\b|\bpastel\b/.test(n);
  if (contextoCalzone || contextoPastel) {
    const tipo: TipoItemPreco | null = contextoCalzone
      ? "calzone"
      : contextoPastelForno
        ? "pastel_forno"
        : contextoPastelFeira
          ? "pastel_feira"
          : null;
    if (!tipo) {
      // "pastel" sozinho: forno e feira têm preços diferentes — confirma.
      return resposta("confirmacao", "Pastel de forno ou de feira? 😊", []);
    }
    const rotuloProduto = tipo === "calzone" ? "Calzone" : tipo === "pastel_forno" ? "Pastel de forno" : "Pastel de feira";
    const candidatos = [...new Map(porTipo(tipo).map((i) => [i.id, i])).values()];
    if (candidatos.length > 1) {
      return resposta(
        "confirmacao",
        `Você perguntou ${rotuloProduto.toLowerCase()} de ${candidatos.map((c) => `*${c.nome}*`).join(" e ")} 😊 Quer o preço de qual primeiro?`,
        candidatos.map((c) => c.id),
      );
    }
    if (candidatos.length === 0) {
      const sabores = fonte.itens.filter((i) => i.tipo === tipo && !esgotados.has(i.id));
      if (sabores.length === 0) {
        return resposta("indisponivel", `${rotuloProduto} está indisponível no momento 😅`);
      }
      if (tipo === "calzone") {
        // Calzone o preço muda pelo sabor: pedir o sabor antes do preço.
        return resposta("confirmacao", `O calzone o preço muda pelo sabor 😊 Qual sabor você quer? Temos: ${sabores.map((s) => s.nome).join(", ")}.`, sabores.map((s) => s.id));
      }
      const preco = sabores[0]?.precoCents;
      if (!Number.isInteger(preco) || preco! <= 0) {
        return resposta("indisponivel", `${rotuloProduto} está indisponível no momento 😅`);
      }
      return resposta(
        "preco",
        `${rotuloProduto} — *${reais(total(preco!))}* (qualquer recheio). Qual você quer?`,
        sabores.map((s) => s.id),
        total(preco!),
      );
    }
    const item = candidatos[0];
    if (esgotados.has(item.id)) return indisponivel(item, `${rotuloProduto} de ${item.nome}`);
    return resposta("preco", `${rotuloQty}${rotuloProduto} de *${item.nome}* — *${reais(total(item.precoCents!))}*`, [item.id], total(item.precoCents!));
  }

  // --- Hambúrguer genérico / lanche / produto simples ----------------------
  if (/\bhamburguer(?:es)?\b|\bhamburgues\b|\bburguer(?:es)?\b/.test(n) && porTipo("hamburguer").length === 0) {
    const opcoes = fonte.itens.filter((i) => i.tipo === "hamburguer" && !esgotados.has(i.id));
    if (opcoes.length === 0) return resposta("indisponivel", "Hambúrguer está indisponível no momento 😅");
    return resposta("confirmacao", `Qual hambúrguer? Temos: ${opcoes.map((o) => `*${o.nome}*`).join(", ")} 😊`, opcoes.map((o) => o.id));
  }

  // --- Suco / vitamina ------------------------------------------------------
  const sucos = [...new Map(porTipo("suco").map((i) => [i.id, i])).values()];
  const vitaminas = [...new Map(porTipo("vitamina").map((i) => [i.id, i])).values()];
  if (/\bsucos?\b/.test(n) || /\bvitaminas?\b/.test(n) || sucos.length > 0 || vitaminas.length > 0) {
    if (vitaminas.length > 1) {
      return resposta(
        "confirmacao",
        `Você perguntou ${vitaminas.map((v) => `*${v.nome}*`).join(" e ")} 😊 Quer o preço de qual primeiro?`,
        vitaminas.map((v) => v.id),
      );
    }
    if (vitaminas.length > 0) {
      const vitamina = vitaminas[0];
      if (esgotados.has(vitamina.id)) return indisponivel(vitamina, vitamina.nome);
      return resposta("preco", `${rotuloQty}*${vitamina.nome}* — *${reais(total(vitamina.precoCents!))}*`, [vitamina.id], total(vitamina.precoCents!));
    }
    if (/\bvitaminas?\b/.test(n) && sucos.length === 0) {
      const opcoes = fonte.itens.filter((i) => i.tipo === "vitamina" && !esgotados.has(i.id));
      if (opcoes.length === 0) return resposta("indisponivel", "Vitamina está indisponível no momento 😅");
      return resposta("confirmacao", `Vitamina de qual? Temos: ${opcoes.map((o) => `*${o.nome}*`).join(", ")} 😊`, opcoes.map((o) => o.id));
    }
    if (sucos.length > 1) {
      return resposta(
        "confirmacao",
        `Você perguntou suco de ${sucos.map((s) => `*${s.nome}*`).join(" e ")} 😊 Quer o preço de qual primeiro?`,
        sucos.map((s) => s.id),
      );
    }
    if (sucos.length === 0) {
      const sabores = fonte.itens
        .filter((i) => i.tipo === "suco" && !esgotados.has(i.id))
        .map((i) => precoOficialPorId(fonte, i.id))
        .filter((p): p is number => p !== null);
      // Tudo esgotado: indisponível, nunca Math.min(...[]) = Infinity.
      if (sabores.length === 0) return resposta("indisponivel", "Suco está indisponível no momento 😅");
      const aPartirDe = Math.min(...sabores);
      return resposta("confirmacao", `${rotuloQty}Suco é a partir de *${reais(total(aPartirDe))}* 😋 Qual sabor você quer?`, [], total(aPartirDe));
    }
    const suco = sucos[0];
    if (esgotados.has(suco.id)) return indisponivel(suco, `Suco de ${suco.nome}`);
    const comLeite = /\bcom leite\b/.test(n);
    const semLeite = /\bsem leite\b/.test(n);
    const preco = precoOficialPorId(fonte, suco.id, { comLeite })!;
    // Sem dizer leite, o total é SEM leite e o rótulo diz isso
    // (menor da reauditoria 3: "(com leite +R$ 1,00)" parecia incluído).
    const detalhe = comLeite
      ? ` com leite (${reais(suco.precoCents!)} + ${reais(fonte.acrescimoLeiteCents)})`
      : semLeite
        ? " sem leite"
        : ` sem leite (com leite +${reais(fonte.acrescimoLeiteCents)} cada)`;
    return resposta("preco", `${rotuloQty}Suco de *${suco.nome}*${detalhe} — *${reais(total(preco))}*`, [suco.id], total(preco));
  }

  // --- Bebida / lanche simples / hambúrguer nomeado -------------------------
  const simples = mencionados.filter((m) => ["bebida", "lanche", "hamburguer"].includes(m.item.tipo));
  // Marca sem tamanho ("guaraná", "coca", "refrigerante") = ambíguo.
  const marcasAmbiguas: Record<string, (i: ItemPrecoOficial) => boolean> = {
    guarana: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("guarana") && !norm(i.nome).startsWith("guarana zero"),
    "guarana zero": (i) => i.tipo === "bebida" && norm(i.nome).startsWith("guarana zero"),
    coca: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("coca"),
    "coca cola": (i) => i.tipo === "bebida" && norm(i.nome).startsWith("coca"),
    refrigerante: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("refrigerante"),
    refri: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("refrigerante"),
    fanta: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("fanta"),
    jesus: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("jesus"),
    kuat: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("kuat"),
    pepsi: (i) => i.tipo === "bebida" && norm(i.nome).startsWith("pepsi"),
    // Genérico sozinho confirma as opções, nunca "não achei" nem um só.
    bebida: (i) => i.tipo === "bebida",
    lanche: (i) => i.tipo === "lanche" || i.tipo === "hamburguer",
  };
  if (simples.length === 0) {
    // Marca mais longa primeiro ("guaraná zero" antes de "guaraná").
    const marcasOrdenadas = Object.entries(marcasAmbiguas).sort((a, b) => b[0].length - a[0].length);
    for (const [marca, filtro] of marcasOrdenadas) {
      if (new RegExp(`\\b${marca}\\b`).test(n)) {
        const opcoes = fonte.itens.filter((i) => filtro(i) && !esgotados.has(i.id));
        if (opcoes.length === 0) {
          return resposta("indisponivel", `*${marca}* está indisponível no momento 😅`);
        }
        if (opcoes.length > 1) {
          return resposta("confirmacao", `Qual você quer? Temos: ${opcoes.map((o) => `*${o.nome}*`).join(", ")} 😊`, opcoes.map((o) => o.id));
        }
        simples.push({ item: opcoes[0], trecho: marca, inicio: 0 });
        break;
      }
    }
  }
  if (simples.length > 0) {
    const ids = [...new Map(simples.map((s) => [s.item.id, s.item])).values()];
    if (ids.length > 1) {
      // Mesmo trecho = ambiguidade; trechos diferentes = dois itens
      // perguntados. Nos dois casos confirma, nunca responde um só.
      const mesmoTrecho = simples.every((s) => s.trecho === simples[0].trecho);
      return resposta(
        "confirmacao",
        mesmoTrecho
          ? `Qual você quer? ${ids.map((i) => `*${i.nome}*`).join(" ou ")}?`
          : `Você perguntou ${ids.map((i) => `*${i.nome}*`).join(" e ")} 😊 Quer o preço de qual primeiro?`,
        ids.map((i) => i.id),
      );
    }
    const item = simples[0].item;
    if (esgotados.has(item.id)) return indisponivel(item, item.nome);
    return resposta("preco", `${rotuloQty}*${item.nome}* — *${reais(total(item.precoCents!))}*`, [item.id], total(item.precoCents!));
  }

  // --- Sabor solto sem contexto ---------------------------------------------
  if (mencionados.length > 0) {
    const ids = [...new Map(mencionados.map((m) => [m.item.id, m.item])).values()];
    if (ids.length === 1 && ids[0].tipo === "pizza_sabor") {
      const sabor = ids[0];
      if (esgotados.has(sabor.id)) return indisponivel(sabor, `Pizza de ${sabor.nome}`);
      const linhas = ORDEM_TAMANHOS_PIZZA
        .map((t) => ({ t, preco: precoOficialPorId(fonte, sabor.id, { tamanho: t }) }))
        .filter((l): l is { t: PizzaSizeCode; preco: number } => l.preco !== null)
        .map((l) => `• ${ROTULO_TAMANHO_PIZZA[l.t]} — *${reais(l.preco)}*`);
      const cada = qty > 1 ? ` (${qty}x, preço de cada uma)` : "";
      return resposta("preco", `Pizza de *${sabor.nome}*${cada}:\n${linhas.join("\n")}\nQual tamanho você quer?`, [sabor.id]);
    }
    // Nome que existe em mais de um produto (frango, calabresa...): confirma.
    const rotulos = ids.map((i) =>
      i.tipo === "pizza_sabor" ? `pizza de ${i.nome}` : i.tipo === "calzone" ? `calzone de ${i.nome}` : i.tipo.startsWith("pastel") ? `pastel de ${i.nome}` : i.nome,
    );
    return resposta("confirmacao", `Você quer ${rotulos.map((r) => `*${r}*`).join(" ou ")}? 😊`, ids.map((i) => i.id));
  }

  // --- Erro de escrita sem alias: vencedor claro ou confirmação -------------
  const fuzzy = fuzzyItens(fonte, n);
  if (fuzzy.length === 1) {
    const item = fuzzy[0];
    if (esgotados.has(item.id)) return indisponivel(item, item.nome);
    if (item.tipo === "pizza_sabor") {
      return resposta("confirmacao", `Você quer dizer pizza de *${item.nome}*? 😊 Me confirma o tamanho que eu te passo o preço certinho.`, [item.id]);
    }
    if (item.precoCents) {
      return resposta("confirmacao", `Você quer dizer *${item.nome}*? 😊`, [item.id]);
    }
  }
  if (fuzzy.length > 1) {
    return resposta("confirmacao", `Você quer dizer ${fuzzy.slice(0, 4).map((i) => `*${i.nome}*`).join(" ou ")}? 😊`, fuzzy.map((i) => i.id));
  }

  return resposta("nao_reconhecido", "Não achei esse item 😅 Me fala o nome certinho que eu te passo o preço.");
}
