"use client"

import { useRef, useState } from "react"
import { Printer } from "lucide-react"

export type StatusCozinhaConfirmado = "em_preparo" | "saiu_entrega" | "entregue"

export default function SalaoImprimirPedido({ comandaId, rodada, disabled, confirmarCozinha, onCozinha }: {
  comandaId: string
  rodada: { id: string; status: string; pedidoId?: string; pedidoStatus?: string }
  disabled?: boolean
  confirmarCozinha?: boolean
  onCozinha?: (status: StatusCozinhaConfirmado) => void
}) {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState("")
  const emVoo = useRef(false)
  if (rodada.status !== "enviada" || !rodada.pedidoId || rodada.pedidoStatus === "cancelado") return null

  const id = encodeURIComponent(comandaId)
  const rodadaId = encodeURIComponent(rodada.id)
  const href = `/salao/imprimir/${id}/${rodadaId}?auto=1`

  async function executar(imprimir: boolean) {
    if (emVoo.current) return
    setErro("")
    if (!confirmarCozinha) {
      if (imprimir) window.open(href, "_blank", "noopener,noreferrer")
      return
    }

    // Abre no clique para não ser bloqueado depois da espera pelo servidor.
    // A aba só recebe o cupom depois de confirmar o envio no sistema.
    let aba: Window | null = null
    if (imprimir) {
      aba = window.open("about:blank", "_blank")
      if (!aba) { setErro("O navegador bloqueou a impressão. Libere a abertura ou confirme sem imprimir."); return }
      aba.opener = null
    }
    emVoo.current = true
    setOcupado(true)
    try {
      const r = await fetch(`/api/salao/comandas/${id}/rodadas/${rodadaId}/cozinha`, {
        method: "POST", credentials: "same-origin", signal: AbortSignal.timeout(10_000),
      })
      const dados = await r.json().catch(() => null)
      const status = dados?.status
      if (!r.ok || dados?.ok !== true || (status !== "em_preparo" && status !== "saiu_entrega" && status !== "entregue")) {
        aba?.close()
        setErro(dados?.error || "Não consegui confirmar o envio. Tente novamente.")
        return
      }
      if (aba && !aba.closed) aba.location.replace(href)
      onCozinha?.(status)
    } catch {
      aba?.close()
      setErro("Não consegui confirmar o envio. Atualize o bilhete e tente de novo.")
    } finally { emVoo.current = false; setOcupado(false) }
  }

  return <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
    <button type="button" className="sal-sec-link" disabled={disabled || ocupado} onClick={() => void executar(true)}>
      <Printer size={16} aria-hidden="true" /> {ocupado ? "Confirmando…" : "Imprimir pedido"}
    </button>
    {confirmarCozinha && <button type="button" className="sal-sec-link" disabled={disabled || ocupado} onClick={() => void executar(false)}>Confirmar envio à cozinha</button>}
    {erro && <span role="alert" style={{ color: "var(--danger)" }}>{erro}</span>}
  </div>
}
