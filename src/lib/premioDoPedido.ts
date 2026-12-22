export type PedidoComPremio = {
  status?: string
  premioRankingId?: string
  recompensaJornadaId?: string
  resgateId?: string
}

export type PremioDoPedido = "ranking" | "presente"

export const ROTULO_PREMIO: Record<PremioDoPedido, string> = {
  ranking: "Ganhador do ranking",
  presente: "Pedido com presente",
}

/** Só apresentação. Pedido cancelado devolve o prêmio, então não é destacado. */
export function premioDoPedido(pedido: PedidoComPremio): PremioDoPedido | null {
  if (pedido.status === "cancelado") return null
  if (pedido.premioRankingId) return "ranking"
  return pedido.recompensaJornadaId || pedido.resgateId ? "presente" : null
}
