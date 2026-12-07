"use client"

import { useEffect, useState } from "react"
import { LIMITE_BUSCA_PEDIDOS, consultaPedidoValida, type ResultadoBuscaPedido } from "@/lib/buscaPedidosPainel"

const statusLegivel: Record<string, string> = {
  novo: "Novo", em_preparo: "Em preparo", saiu_entrega: "Saiu para entrega",
  entregue: "Entregue", cancelado: "Cancelado",
}

type Pagina = { resultados: ResultadoBuscaPedido[]; proximo: number | null }

export function buscaLocalDeSalao(busca: string) {
  return /^(?:mesa|comanda)\s+\d/i.test(busca.trim())
}

export function BuscaHistoricoPedidos({ busca, abrirPedido, pedidosAtivos }: {
  busca: string
  abrirPedido: (id: string) => void
  pedidosAtivos: ReadonlySet<string>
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
        const resposta = await fetch("/api/orders/busca", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ consulta, deslocamento: inicio }),
          cache: "no-store",
          signal: abortador.signal,
        })
        if (resposta.status === 401) {
          if (!abortador.signal.aborted) setRetorno({ consulta, inicio, tentativa, erro: "Sua sessão expirou. Entre novamente no painel." })
          return
        }
        if (!resposta.ok) throw new Error("Busca indisponível")
        const dados: Pagina = await resposta.json()
        if (!abortador.signal.aborted) setRetorno({ consulta, inicio, tentativa, dados })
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
        return <article key={p.id} style={{
          background: "var(--surface)", borderRadius: 14, padding: "12px 14px",
          boxShadow: "0 5px 16px rgba(var(--overlay-rgb), .08)",
        }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "baseline" }}>
            {<strong>#{p.numero ?? p.id}</strong>}
            <strong>{p.cliente || "Pedido"}</strong>
            <span style={{ color: "var(--foreground-secondary)", fontSize: 12 }}>
              {[statusLegivel[p.status], p.arquivado && "Arquivado"].filter(Boolean).join(" · ")}
            </span>
          </div>
          {(p.bairro || dataExibicao) && <div style={{ marginTop: 5, color: "var(--foreground-muted)", fontSize: 12 }}>
            {[p.bairro, dataExibicao].filter(Boolean).join(" · ")}
          </div>}
          {!p.arquivado && pedidosAtivos.has(p.id) &&
            <button type="button" onClick={() => abrirPedido(p.id)}>Ver pedido</button>}
        </article>
      })}
      {(inicio > 0 || dados.proximo !== null) && <nav aria-label="Páginas da busca" style={{ display: "flex", gap: 12 }}>
        {inicio > 0 && <button type="button" onClick={() => setPagina({ consulta, inicio: Math.max(0, inicio - LIMITE_BUSCA_PEDIDOS) })}>Anteriores</button>}
        {dados.proximo !== null && <button type="button" onClick={() => setPagina({ consulta, inicio: dados.proximo! })}>Próximos</button>}
      </nav>}
    </section>
  )
}
