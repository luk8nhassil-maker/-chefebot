"use client"

// Same five Lucide-derived glyphs approved in the private ChefBot pilot.
import Link from "next/link"
import "./operacaoMobileNav.css"

const icones = {
  pedidos: <><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></>,
  conversas: <><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719Z"/><path d="M8 12h.01m3.99 0h.01m3.99 0h.01"/></>,
  novo: <><circle cx="12" cy="12" r="9"/><path d="M8 12h8m-4-4v8"/></>,
  cardapio: <><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3zM12 7v14M6 9h2m8 0h2"/></>,
  salao: <><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r="1.12"/></>,
} as const

type Aba = keyof typeof icones
type Acao = "novo" | "salao"
type Props = {
  atual: Exclude<Aba, "novo" | "salao">
  acaoAberta?: Acao
  onNovo?: () => void
  onSalao?: () => void
  carregandoNovo?: boolean
  pedidosCount?: number
  conversasCount?: number
  conversasUrgent?: boolean
}
const abas = [
  { id: "pedidos", label: "Pedidos", href: "/pedidos" },
  { id: "conversas", label: "Conversas", href: "/conversas" },
  { id: "novo", label: "Novo pedido", href: "/pedidos?abrir=novo" },
  { id: "cardapio", label: "Cardápio", href: "/cardapio" },
  { id: "salao", label: "Salão", href: "/pedidos?abrir=salao" },
] as const

export default function OperacaoMobileNav({
  atual, acaoAberta, onNovo, onSalao, carregandoNovo,
  pedidosCount = 0, conversasCount = 0, conversasUrgent,
}: Props) {
  return (
    <nav className="ops-mobile-nav" aria-label="Navegação do atendimento">
      <div className="ops-mobile-nav__inner">
        {abas.map(({ id, label, href }) => {
          const acao = id === "novo" || id === "salao"
          const ativo = acaoAberta ? acaoAberta === id : atual === id
          const contador = id === "pedidos" ? pedidosCount : id === "conversas" ? conversasCount : 0
          const onClick = id === "novo" ? onNovo : id === "salao" ? onSalao : undefined
          const title = contador > 0 ? `${label} (${contador})` : label
          const miolo = <>
            <span className="ops-mobile-nav__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{icones[id]}</svg>
              {contador > 0 && <span className={`ops-mobile-nav__badge${id === "conversas" && conversasUrgent ? " urgente" : ""}`}>{contador > 99 ? "99+" : contador}</span>}
            </span>
            {ativo && <span className="ops-mobile-nav__label" aria-hidden="true">{label}</span>}
          </>
          return onClick && acao ? (
            <button key={id} type="button" onClick={onClick} disabled={id === "novo" && carregandoNovo} aria-label={title} aria-haspopup="dialog" aria-expanded={acaoAberta === id} className="ops-mobile-nav__tab">{miolo}</button>
          ) : (
            <Link key={id} href={href} aria-label={title} aria-current={!acao && atual === id ? "page" : undefined} className="ops-mobile-nav__tab">{miolo}</Link>
          )
        })}
      </div>
    </nav>
  )
}
