import { Pizza, Sandwich, Soup, CupSoda, GlassWater, Beef, Croissant, Milk } from "lucide-react";

// Ícones de categoria da home (menu/navegação) — lucide-react, sem emoji.
// Mantidos separados de ICONS (que continua usando emoji para os itens
// individuais do cardápio/carrinho, conteúdo decorativo por produto, não
// tocado aqui).
export const CATEGORIA_ICON = {
  pizza: Pizza,
  lanche: Sandwich,
  macarronada: Soup,
  bebidas: CupSoda,
  sucos: GlassWater,
  hamburguer: Beef,
  pastelForno: Croissant,
  vitamina: Milk,
} as const;


export function agoraEmMs() {
  return Date.now()
}

export function pedidoTemConversaPendente(pedido: unknown) {
  if (!pedido || typeof pedido !== "object") return false
  const registro = pedido as Record<string, unknown>
  return registro.escalonado === true && registro.status === "novo"
}

export function papelDeEquipeNoNavegador() {
  try {
    for (const cookie of document.cookie.split(";")) {
      const trecho = cookie.trim()
      if (!trecho.startsWith("auth-user=")) continue
      const bruto = trecho.substring("auth-user=".length)
      let decodificado = bruto
      try { decodificado = decodeURIComponent(bruto) } catch {}
      const usuario: unknown = JSON.parse(decodificado)
      if (!usuario || typeof usuario !== "object") return null
      const papel = (usuario as Record<string, unknown>).role
      return papel === "admin" || papel === "atendente" || papel === "dev" ? papel : null
    }
  } catch {}
  return null
}

export function usuarioTemPapelDeEquipe() {
  return papelDeEquipeNoNavegador() !== null
}

export function normStr(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

