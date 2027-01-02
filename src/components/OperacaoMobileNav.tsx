"use client"

// Menu principal do painel da atendente no mobile:
// Pedidos · Conversas · Cardápio · Mais (Configurações fica dentro do Mais).
// Sólido e clean, sem vidro.
import Link from "next/link"
import "./operacaoMobileNav.css"

const icones = {
  pedidos: <><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></>,
  conversas: <><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719Z"/><path d="M8 12h.01m3.99 0h.01m3.99 0h.01"/></>,
  cardapio: <><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3zM12 7v14M6 9h2m8 0h2"/></>,
  mais: <><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/></>,
} as const

type Aba = keyof typeof icones
type Props = {
  atual: Aba
  onMais?: () => void
  maisAberto?: boolean
  pedidosCount?: number
  conversasCount?: number
  conversasUrgent?: boolean
  /** Prévia fictícia local/dev: todas as abas mantêm ?previa=ficticia. */
  previaFicticia?: boolean
}
const abas = [
  { id: "pedidos", label: "Pedidos", href: "/pedidos" },
  { id: "conversas", label: "Conversas", href: "/conversas" },
  { id: "cardapio", label: "Cardápio", href: "/cardapio" },
  { id: "mais", label: "Mais", href: "" },
] as const

export default function OperacaoMobileNav({
  atual, onMais, maisAberto,
  pedidosCount = 0, conversasCount = 0, conversasUrgent,
  previaFicticia = false,
}: Props) {
  return (
    <nav className="ops-mobile-nav" aria-label="Navegação do atendimento">
      <div className="ops-mobile-nav__inner">
        {abas.map(({ id, label, href }) => {
          const ativo = id === "mais" ? (maisAberto || atual === "mais") : atual === id
          const contador = id === "pedidos" ? pedidosCount : id === "conversas" ? conversasCount : 0
          const title = contador > 0 ? `${label} (${contador})` : label
          const miolo = <>
            <span className="ops-mobile-nav__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{icones[id]}</svg>
              {contador > 0 && <span className={`ops-mobile-nav__badge${id === "conversas" && conversasUrgent ? " urgente" : ""}`}>{contador > 99 ? "99+" : contador}</span>}
            </span>
            <span className="ops-mobile-nav__label" aria-hidden="true">{label}</span>
          </>
          if (id === "mais") {
            return (
              <button key={id} type="button" onClick={onMais} aria-label={title}
                aria-haspopup="dialog" aria-expanded={!!maisAberto}
                data-ativo={ativo ? "true" : undefined}
                aria-current={atual === "mais" && !maisAberto ? "page" : undefined}
                className="ops-mobile-nav__tab">{miolo}</button>
            )
          }
          const destino = previaFicticia ? `${href}?previa=ficticia` : href
          return (
            <Link key={id} href={destino} aria-label={title}
              aria-current={atual === id ? "page" : undefined}
              className="ops-mobile-nav__tab">{miolo}</Link>
          )
        })}
      </div>
    </nav>
  )
}
