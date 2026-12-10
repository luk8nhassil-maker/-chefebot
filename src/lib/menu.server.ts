import "server-only";

import { MENU, type Menu } from "./menu";
import { redis } from "./redis";
import { bebidasComerciaisAtivas, lerBebidasComerciais } from "./catalog/bebidasComerciais.server";
import { projetarBebidasLegadas } from "./catalog/bebidasComerciais";
import { aplicarMapaEntregaAoCatalogo, type MapaEntregaPublicado } from "./mapaEntregaCatalogo";
import { lerMapaEntregaPublicado } from "./editorAreasMapaPublicacao.server";

export class CardapioIndisponivelError extends Error {
  readonly originalError: unknown;

  constructor(originalError: unknown) {
    super("Cardápio temporariamente indisponível");
    this.name = "CardapioIndisponivelError";
    this.originalError = originalError;
  }
}

function secaoPersistida<K extends keyof typeof MENU>(
  cardapio: Partial<typeof MENU>,
  chave: K,
): (typeof MENU)[K] {
  const valor = cardapio[chave];
  return Array.isArray(valor) && valor.length > 0 ? (valor as (typeof MENU)[K]) : MENU[chave];
}

/**
 * Lê o catálogo oficial persistido.
 *
 * A ausência da chave representa uma instalação ainda não inicializada e usa
 * o catálogo-base do próprio ChefeBot. Uma falha de Redis é diferente: ela
 * precisa chegar ao chamador para impedir venda com preço possivelmente antigo.
 */
export async function getMENUDinamico(opts?: { somenteLegado?: boolean; semMapaEntrega?: boolean; mapaEntrega?: MapaEntregaPublicado; incluirMapaEntrega?: boolean }): Promise<Menu> {
  try {
    const [cardapio, bebidasComerciais, mapaEntrega] = await Promise.all([
      redis.get<Partial<Menu>>("cardapio"),
      !opts?.somenteLegado && bebidasComerciaisAtivas() ? lerBebidasComerciais() : Promise.resolve(undefined),
      opts?.semMapaEntrega ? undefined : opts?.mapaEntrega ?? (opts?.incluirMapaEntrega ? lerMapaEntregaPublicado() : undefined),
    ]);
    const menu = normalizarMenuLegado(cardapio);
    const vigente = mapaEntrega ? { ...menu, neighborhoods: aplicarMapaEntregaAoCatalogo(menu.neighborhoods, mapaEntrega) } : menu;
    return bebidasComerciais
      ? { ...vigente, bebidas: projetarBebidasLegadas(vigente.bebidas, bebidasComerciais), bebidasComerciais }
      : vigente;
  } catch (error) {
    throw new CardapioIndisponivelError(error);
  }
}

function normalizarMenuLegado(cardapio: Partial<Menu> | null): Menu {
  if (!cardapio) return MENU;

  return {
    sizes: secaoPersistida(cardapio, "sizes"),
    saltyFlavors: secaoPersistida(cardapio, "saltyFlavors"),
    sweetFlavors: secaoPersistida(cardapio, "sweetFlavors"),
    calzoneFlavors: secaoPersistida(cardapio, "calzoneFlavors"),
    miniPizzaFlavors: secaoPersistida(cardapio, "miniPizzaFlavors"),
    lanches: secaoPersistida(cardapio, "lanches"),
    bebidas: secaoPersistida(cardapio, "bebidas"),
    sucos: secaoPersistida(cardapio, "sucos"),
    borders: secaoPersistida(cardapio, "borders"),
    neighborhoods: secaoPersistida(cardapio, "neighborhoods"),
    payments: secaoPersistida(cardapio, "payments"),
  };
}
