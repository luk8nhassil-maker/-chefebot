import "server-only";

import { MENU, type Menu } from "./menu";
import { redis } from "./redis";
import { bebidasComerciaisAtivas, lerBebidasComerciais } from "./catalog/bebidasComerciais.server";
import { projetarBebidasLegadas } from "./catalog/bebidasComerciais";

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
export async function getMENUDinamico(opts?: { somenteLegado?: boolean }): Promise<Menu> {
  try {
    const [cardapio, bebidasComerciais] = await Promise.all([
      redis.get<Partial<Menu>>("cardapio"),
      !opts?.somenteLegado && bebidasComerciaisAtivas() ? lerBebidasComerciais() : Promise.resolve(undefined),
    ]);
    const menu = normalizarMenuLegado(cardapio);
    return bebidasComerciais
      ? { ...menu, bebidas: projetarBebidasLegadas(menu.bebidas, bebidasComerciais), bebidasComerciais }
      : menu;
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
