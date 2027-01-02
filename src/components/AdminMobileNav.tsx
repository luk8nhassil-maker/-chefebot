"use client"

// Menu principal do ADMIN no mobile — diferente do atendente:
// Painel · Funcionários · Financeiro · Mais (Configuração e Suporte no Mais).
// Funcionários no lugar do Cardápio (Lucas, 2027-01-02): menu do dono
// é gente e dinheiro; cardápio já mora na atendente e na Configuração.
// Mesmo visual sólido/clean do menu do atendente, sem vidro.
// Destinos REAIS: Painel = dashboard /admin; Funcionários = seção real
// de funcionários dentro de Configuração (/admin?aba=funcionarios, dados
// de /api/funcionarios); Financeiro = aba financeira real do Admin
// (/admin?aba=financeiro, custos reais de /api/financeiro; o extrato
// completo /financeiro segue no atalho e na sidebar). As telas
// novas fictícias de Financeiro/Funcionários NÃO estão ligadas aqui.
// Selecionado (Lucas, 2027-01-02): o nome some e só o ícone,
// um pouco maior, fica no centro do quadrado amarelo; os
// demais mostram ícone + nome. O nome continua no aria-label.
import Link from "next/link"
import { LayoutDashboard, Users, Wallet } from "lucide-react"
import "./operacaoMobileNav.css"

export type AdminAbaMenu = "painel" | "funcionarios" | "cardapio" | "financeiro" | "config" | "suporte" | "mais"
type AbaBarra = "painel" | "funcionarios" | "financeiro" | "mais"

const abas = [
  { id: "painel", label: "Painel", href: "/admin", Icon: LayoutDashboard },
  { id: "funcionarios", label: "Funcionários", href: "/admin?aba=funcionarios", Icon: Users },
  { id: "financeiro", label: "Financeiro", href: "/admin?aba=financeiro", Icon: Wallet },
] as const

type Props = {
  atual: AbaBarra
  onMais?: () => void
  maisAberto?: boolean
  /** Quando presente (página /admin), os itens trocam a aba interna
   *  real. Sem ele, são links para as mesmas telas reais. */
  onSelecionar?: (aba: "painel" | "funcionarios" | "financeiro") => void
}

export default function AdminMobileNav({ atual, onMais, maisAberto, onSelecionar }: Props) {
  const maisAtivo = maisAberto || atual === "mais"
  return (
    <nav className="ops-mobile-nav ops-mobile-nav--admin" aria-label="Navegação do admin">
      <div className="ops-mobile-nav__inner">
        {abas.map(({ id, label, href, Icon }) => {
          const miolo = <>
            <span className="ops-mobile-nav__icon" aria-hidden="true">
              <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className="ops-mobile-nav__label" aria-hidden="true">{label}</span>
          </>
          // Visual selecionado some enquanto o Mais está aberto (um só
          // quadrado amarelo); aria-current continua marcando a página.
          const ativoVisual = atual === id && !maisAberto
          if (onSelecionar) {
            return (
              <button key={id} type="button" onClick={() => onSelecionar(id)} aria-label={label}
                aria-current={atual === id ? "page" : undefined}
                data-ativo={ativoVisual ? "true" : undefined}
                className="ops-mobile-nav__tab">{miolo}</button>
            )
          }
          return (
            <Link key={id} href={href} aria-label={label}
              aria-current={atual === id ? "page" : undefined}
              data-ativo={ativoVisual ? "true" : undefined}
              className="ops-mobile-nav__tab">{miolo}</Link>
          )
        })}
        <button type="button" onClick={onMais} aria-label="Mais"
          aria-haspopup="dialog" aria-expanded={!!maisAberto}
          data-ativo={maisAtivo ? "true" : undefined}
          aria-current={atual === "mais" && !maisAberto ? "page" : undefined}
          className="ops-mobile-nav__tab">
          <span className="ops-mobile-nav__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>
          </span>
          <span className="ops-mobile-nav__label" aria-hidden="true">Mais</span>
        </button>
      </div>
    </nav>
  )
}
