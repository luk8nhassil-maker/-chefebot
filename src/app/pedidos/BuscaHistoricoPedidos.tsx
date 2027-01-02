"use client"

import { leituraComPrazo } from "./leituraComPrazo"
import { useEffect, useState } from "react"
import { SeloPremio } from "./SeloPremio"
import { COR_CANCELADO } from "@/lib/corCancelado"
import { LIMITE_BUSCA_PEDIDOS, consultaPedidoValida, type ResultadoBuscaPedido } from "@/lib/buscaPedidosPainel"

const statusLegivel: Record<string, string> = {
  novo: "Novo", em_preparo: "Em preparo", saiu_entrega: "Saiu para entrega",
  entregue: "Entregue", cancelado: "Cancelado",
}

type Pagina = { resultados: ResultadoBuscaPedido[]; proximo: number | null }

export function buscaLocalDeSalao(busca: string) {
  return /^(?:mesa|comanda)\s+\d/i.test(busca.trim())
}

export function BuscaHistoricoPedidos({ busca, abrirPedido, abertoId }: {
  busca: string
  abrirPedido: (id: string) => void
  abertoId: string | null
}) {
  const consulta = busca.trim()
  const [pagina, setPagina] = useState<{ consulta: string; inicio: number } | null>(null)
  const [tentativa, setTentativa] = useState(0)
  const inicio = pagina?.consulta === consulta ? pagina.inicio : 0
  const [retorno, setRetorno] = useState<{
    consulta: string; inicio: number; tentativa: number; dados?: Pagina; erro?: string
  } | null>(null)
  const atual = retorno?.consulta === consulta && retorno.inicio === inicio && retorno.tentativa === tentativa ? retorno : null

  useEffect(() => {
    if (!consultaPedidoValida(consulta)) return
    const abortador = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const resultado = await leituraComPrazo(async prazo => {
          const cancelar = () => pedido.abort()
          const pedido = new AbortController()
          abortador.signal.addEventListener("abort", cancelar, { once: true })
          prazo.addEventListener("abort", cancelar, { once: true })
          try {
            if (abortador.signal.aborted) pedido.abort()
            const resposta = await fetch("/api/orders/busca", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ consulta, deslocamento: inicio }),
              cache: "no-store", signal: pedido.signal,
            })
            if (resposta.status === 401) return { erro: "Sua sessão expirou. Entre novamente no painel." }
            if (!resposta.ok) throw new Error("Busca indisponível")
            const dados = await resposta.json() as Pagina
            if (!Array.isArray(dados?.resultados) || (dados.proximo !== null && !Number.isInteger(dados.proximo))) throw new Error("Resposta inválida")
            return { dados }
          } finally {
            abortador.signal.removeEventListener("abort", cancelar)
            prazo.removeEventListener("abort", cancelar)
          }
        })
        if (!abortador.signal.aborted) setRetorno({ consulta, inicio, tentativa, ...resultado })
      } catch {
        if (!abortador.signal.aborted) setRetorno({ consulta, inicio, tentativa, erro: "Não consegui buscar. Tente de novo." })
      }
    }, inicio === 0 ? 400 : 0)
    return () => {
      window.clearTimeout(timer)
      abortador.abort()
    }
  }, [consulta, inicio, tentativa])

  if (!consultaPedidoValida(consulta)) return <p role="status">Digite pelo menos duas letras ou o número do pedido.</p>
  if (!atual) return <p role="status">Buscando em todos os pedidos…</p>
  if (atual.erro) return <p role="alert">{atual.erro} <button type="button" onClick={() => setTentativa(n => n + 1)}>Tentar de novo</button></p>
  const dados = atual.dados
  if (!dados) return null

  return (
    <section aria-label="Resultados da busca de pedidos" style={{ display: "grid", gap: 8 }}>
      <p role="status" style={{ color: "var(--foreground-muted)", fontSize: 12, margin: 0 }}>
        {dados.resultados.length === 0 ? "Nenhum pedido encontrado." : "Resultados de todos os pedidos, incluindo arquivados."}
      </p>
      {dados.resultados.map(p => {
        const data = Date.parse(p.horario)
        const dataExibicao = Number.isFinite(data)
          ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(data)
          : ""
        const quando = dataExibicao || [p.data, p.horario].filter(Boolean).join(" ")
        return <button key={p.id} type="button" className="po-busca__card" data-premio={p.premio ?? undefined}
          aria-pressed={abertoId === p.id} onClick={() => abrirPedido(p.id)}>
          <span className="po-busca__linha">
            <strong>#{p.numero ?? p.id}</strong>
            <strong>{p.cliente || "Pedido"}</strong>
            {p.premio && <SeloPremio premio={p.premio} />}
            <span className="po-busca__situacao" style={p.status === "cancelado" ? { color: COR_CANCELADO.texto, background: COR_CANCELADO.fundo, borderRadius: 6, padding: "2px 6px", fontWeight: 700 } : undefined}>{[statusLegivel[p.status], p.arquivado && "Arquivado"].filter(Boolean).join(" · ")}</span>
            <span className="po-busca__abrir">Ver pedido</span>
          </span>
          {(p.bairro || quando) && <span className="po-busca__local">{[p.bairro, quando].filter(Boolean).join(" · ")}</span>}
        </button>
      })}
      {(inicio > 0 || dados.proximo !== null) && <nav aria-label="Páginas da busca" style={{ display: "flex", gap: 12 }}>
        {inicio > 0 && <button type="button" onClick={() => setPagina({ consulta, inicio: Math.max(0, inicio - LIMITE_BUSCA_PEDIDOS) })}>Anteriores</button>}
        {dados.proximo !== null && <button type="button" onClick={() => setPagina({ consulta, inicio: dados.proximo! })}>Próximos</button>}
      </nav>}
    </section>
  )
}
