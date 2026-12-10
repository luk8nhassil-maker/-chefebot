"use client"

import { Printer } from "lucide-react"

export default function SalaoImprimirPedido({ comandaId, rodada, disabled }: {
  comandaId: string
  rodada: { id: string; status: string; pedidoId?: string; pedidoStatus?: string }
  disabled?: boolean
}) {
  if (rodada.status !== "enviada" || !rodada.pedidoId || rodada.pedidoStatus === "cancelado") return null
  const href = `/salao/imprimir/${encodeURIComponent(comandaId)}/${encodeURIComponent(rodada.id)}?auto=1`
  return <button type="button" className="sal-sec-link" disabled={disabled} onClick={() => window.open(href, "_blank", "noopener,noreferrer")}><Printer size={16} aria-hidden="true" /> Imprimir pedido</button>
}
