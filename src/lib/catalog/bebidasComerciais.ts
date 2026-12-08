import type { Menu } from "@/lib/menu";
import { BEBIDAS } from "./officialMenu2026";
import { slugify } from "./ids";

export const REVISAO_BEBIDAS_PADRAO = "oficial";
export const MAX_NOVAS_BEBIDAS = 100;
export const MAX_PRECO_BEBIDA = 100000; // R$ 1.000,00
export type BebidaComercial = { id: string; name: string; priceCents: number; arquivada: boolean; origem: "oficial" | "cadastrada" };
export type RegistroBebida =
  | { priceCents: number; arquivada: boolean; origem: "oficial" }
  | { name: string; priceCents: number; arquivada: boolean; origem: "cadastrada" };
export type CatalogoBebidasComerciais = {
  schema: 1;
  revisao: string;
  alteracoes: Record<string, RegistroBebida>;
};
export type AcaoBebidaComercial =
  | { acao: "cadastrar"; name: string; priceCents: number }
  | { acao: "preco"; id: string; priceCents: number }
  | { acao: "arquivar" | "reativar"; id: string };

export const CATALOGO_BEBIDAS_VAZIO: CatalogoBebidasComerciais = { schema: 1, revisao: REVISAO_BEBIDAS_PADRAO, alteracoes: {} };
const idsOficiais = new Set(BEBIDAS.map(b => b.id));
const idCadastroValido = (id: string) => /^bebida-cadastrada-[0-9a-f]{32}$/.test(id);
export const precoBebidaValido = (valor: unknown): valor is number => typeof valor === "number" && Number.isInteger(valor) && valor >= 1 && valor <= MAX_PRECO_BEBIDA;
export const revisaoBebidaValida = (valor: unknown): valor is string => valor === REVISAO_BEBIDAS_PADRAO || (typeof valor === "string" && /^[0-9a-f-]{36}$/.test(valor));
export const nomeBebidaValido = (valor: unknown): valor is string => typeof valor === "string" && valor.length <= 70
  && !/[\p{Cc}\p{Cf}<>:]/u.test(valor) && slugify(valor).length > 0;

export function validarEstadoBebidas(raw: unknown): raw is CatalogoBebidasComerciais {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const { schema, revisao, alteracoes } = raw as Record<string, unknown>;
  if (schema !== 1 || !revisaoBebidaValida(revisao) || !alteracoes || typeof alteracoes !== "object" || Array.isArray(alteracoes)) return false;
  const entries = Object.entries(alteracoes);
  if (entries.length > idsOficiais.size + MAX_NOVAS_BEBIDAS) return false;
  const nomesCadastrados = new Set(BEBIDAS.map(b => slugify(b.name)));
  return entries.every(([id, entry]) => {
    if (!entry || typeof entry !== "object") return false;
    const item = entry as Record<string, unknown>;
    if (!precoBebidaValido(item.priceCents) || typeof item.arquivada !== "boolean") return false;
    if (item.origem === "oficial") return idsOficiais.has(id);
    if (item.origem !== "cadastrada" || !idCadastroValido(id) || !nomeBebidaValido(item.name)) return false;
    const slug = slugify(item.name);
    if (nomesCadastrados.has(slug)) return false;
    nomesCadastrados.add(slug);
    return true;
  });
}

export function listarBebidasComerciais(estado?: CatalogoBebidasComerciais): BebidaComercial[] {
  const alteracoes = estado?.alteracoes ?? {};
  const existentes: BebidaComercial[] = BEBIDAS.map(base => {
    const edit = Object.hasOwn(alteracoes, base.id) ? alteracoes[base.id] : undefined;
    return { ...base, priceCents: edit?.priceCents ?? base.priceCents, arquivada: edit?.arquivada ?? false, origem: "oficial" };
  });
  const cadastradas = Object.entries(alteracoes).flatMap(([id, entry]): BebidaComercial[] =>
    entry.origem === "cadastrada" ? [{ id, ...entry }] : []);
  return [...existentes, ...cadastradas];
}

/** A lista legada agora também usa preços oficiais. Nomes legados equivalentes
 * continuam reconhecidos, sem criar duas entradas; produtos somente legados
 * que a operação já aceitava são preservados, mas não passam a ser editáveis. */
export function projetarBebidasLegadas(legado: Menu["bebidas"], estado: CatalogoBebidasComerciais): Menu["bebidas"] {
  const comercial = listarBebidasComerciais(estado);
  const oficiais = new Map(comercial.map(item => [slugify(item.name), item]));
  const vistas = new Set<string>();
  const projetadas = legado.flatMap(item => {
    const chave = slugify(item.name);
    const atual = oficiais.get(chave);
    if (!atual) return [item];
    if (vistas.has(chave)) return [];
    vistas.add(chave);
    return atual.arquivada ? [] : [{ ...item, price: atual.priceCents / 100 }];
  });
  return [...projetadas, ...[...oficiais.entries()].filter(([chave, b]) => !b.arquivada && !vistas.has(chave)).map(([, b]) => ({ name: b.name, price: b.priceCents / 100 }))];
}

export function nomesBebidasComerciaisArquivadas(estado?: CatalogoBebidasComerciais): string[] {
  return estado ? listarBebidasComerciais(estado).filter(b => b.arquivada).map(b => b.name) : [];
}

/** Sem renomear/trocar categoria: promoções antigas e resgates emitidos
 * referenciam nomes. IDs novos também não são reaproveitados após arquivar. */
export function comporAlteracoesBebidas(
  estado: CatalogoBebidasComerciais, acao: AcaoBebidaComercial, opcoes: { novoId?: string; nomesReservados: readonly string[] },
): { ok: true; alteracoes: CatalogoBebidasComerciais["alteracoes"] } | { ok: false; status: number; erro: string } {
  const itens = listarBebidasComerciais(estado);
  if (acao.acao === "cadastrar") {
    const id = opcoes.novoId;
    if (!id || !idCadastroValido(id) || itens.some(item => item.id === id)) return { ok: false, status: 409, erro: "Não consegui reservar a identificação." };
    if (itens.filter(i => i.origem === "cadastrada").length >= MAX_NOVAS_BEBIDAS) return { ok: false, status: 409, erro: "Limite de bebidas cadastradas atingido." };
    const name = acao.name.trim().normalize("NFC");
    if (!nomeBebidaValido(name) || !precoBebidaValido(acao.priceCents)) return { ok: false, status: 400, erro: "Confira nome e preço." };
    const slug = slugify(name);
    if ([...itens.map(i => i.name), ...opcoes.nomesReservados].some(n => slugify(n) === slug)) {
      return { ok: false, status: 409, erro: "Já existe uma bebida ou outro produto com esse nome, inclusive entre os arquivados." };
    }
    return { ok: true, alteracoes: { ...estado.alteracoes, [id]: { origem: "cadastrada", name, priceCents: acao.priceCents, arquivada: false } } };
  }
  const item = itens.find(i => i.id === acao.id);
  if (!item) return { ok: false, status: 404, erro: "Bebida não encontrada." };
  if (acao.acao === "preco" && !precoBebidaValido(acao.priceCents)) return { ok: false, status: 400, erro: "Preço inválido." };
  // Reservamos o arquivamento de bebidas oficiais para uma futura migração
  // de benefícios já emitidos por nome. Para bebidas novas, os snapshots
  // existentes não mudam; promoções ativas com a bebida são retiradas da lista.
  if (acao.acao === "arquivar" && item.origem === "oficial") {
    return { ok: false, status: 409, erro: "Bebida oficial: use a opção de estoque enquanto há resgates antigos vinculados ao nome." };
  }
  const priceCents = acao.acao === "preco" ? acao.priceCents : item.priceCents;
  const arquivada = acao.acao === "arquivar" ? true : acao.acao === "reativar" ? false : item.arquivada;
  const registro: RegistroBebida = item.origem === "oficial"
    ? { origem: "oficial", priceCents, arquivada }
    : { origem: "cadastrada", name: item.name, priceCents, arquivada };
  return { ok: true, alteracoes: { ...estado.alteracoes, [item.id]: registro } };
}
