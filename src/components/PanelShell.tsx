"use client"
import { useEffect, useState } from "react"
import Image from "next/image"
import SinalWhatsapp from "./SinalWhatsapp"
import OperacaoMobileNav from "./OperacaoMobileNav"
import { Pizza, Utensils } from "lucide-react"
import { usePathname, useRouter } from "next/navigation"

interface PanelShellProps {
  children: React.ReactNode
  pedidosCount?: number
  conversasCount?: number
  conversasUrgent?: boolean
  acaoAberta?: "novo"
  onNovoPedido?: () => void
  showSalaoNav?: boolean
  carregandoNovo?: boolean
  /** Mostra o grupo "Gestão" (Dashboard, Configurações, Financeiro, Relatórios) na sidebar desktop.
   *  Desligado por padrão para não alterar o comportamento atual de /pedidos, /cardapio e /conversas. */
  showGestaoNav?: boolean
  /** Mostra o grupo "Equipe" (hoje só "Acesso do salão") na sidebar desktop, independente do
   *  grupo Gestão — usado em /pedidos, que não deve ganhar Dashboard/Configurações/Financeiro/
   *  Relatórios só por causa deste item. `showGestaoNav` já implica este grupo também. */
  showEquipeNav?: boolean
}

export default function PanelShell({
  children,
  pedidosCount = 0,
  conversasCount = 0,
  conversasUrgent = false,
  acaoAberta, onNovoPedido, carregandoNovo,
  showSalaoNav = false,
  showGestaoNav = false,
  showEquipeNav = false,
}: PanelShellProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [logoError, setLogoError] = useState(false)
  const [mostrarNotaFiscal, setMostrarNotaFiscal] = useState(false)

  // O atalho respeita a sessão visual; a página fiscal valida JWT e papel no servidor.
  // Ler o cookie após a hidratação evita diferenças entre servidor e cliente.
  useEffect(() => {
    let admin = false
    try {
      const cookie = document.cookie.split(";").map(part => part.trim())
        .find(part => part.startsWith("auth-user="))
      if (cookie) {
        let decoded = decodeURIComponent(cookie.slice("auth-user=".length))
        if (decoded.startsWith("%7B")) decoded = decodeURIComponent(decoded)
        admin = JSON.parse(decoded)?.role === "admin"
      }
    } catch {
      // Cookie ausente ou inválido: não mostrar o atalho.
    }
    queueMicrotask(() => setMostrarNotaFiscal(admin))
  }, [pathname])

  const onPedidos = pathname.startsWith("/pedidos")
  const onConversas = pathname.startsWith("/conversas")
  const onCardapio = pathname.startsWith("/cardapio")
  const onAdmin = pathname === "/admin"
  const onNotaFiscal = pathname.startsWith("/configuracoes/nota-fiscal")
  const onConfiguracoes = pathname.startsWith("/configuracoes") && !onNotaFiscal
  const onFinanceiro = pathname.startsWith("/financeiro")
  const onRelatorios = pathname.startsWith("/relatorios")
  const onFidelidade = pathname.startsWith("/admin/fidelidade")
  const onRadarVendas = pathname.startsWith("/admin/radar-vendas")
  const onCustosProdutos = pathname.startsWith("/admin/custos-produtos")
  const onSalaoAcesso = pathname.startsWith("/admin/salao")
  const onLojaEVagas = pathname.startsWith("/loja-e-vagas")

  const abaOperacao = pathname === "/pedidos" ? "pedidos" : onConversas ? "conversas" : onCardapio ? "cardapio" : null
  const convBadgeColor = conversasUrgent ? "var(--danger)" : "var(--primary)"
  const convBadgeForeground = conversasUrgent ? "var(--on-danger)" : "var(--primary-foreground)"

  return (
    <>
      <style>{`
        .ps-sidebar { display: none; }
        .ps-bottom-nav {
          position: fixed; bottom: 0; left: 0; right: 0;
          background: color-mix(in srgb, var(--background) 96%, transparent);
          backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
          border-top: 1px solid var(--surface);
          display: grid; grid-template-columns: 1fr 1fr 1fr;
          padding: 10px 8px calc(env(safe-area-inset-bottom) + 16px);
          z-index: 200;
        }
        .ps-nav-btn {
          border: none; background: transparent;
          display: flex; flex-direction: column; align-items: center; gap: 5px;
          padding: 6px 0; cursor: pointer;
          -webkit-tap-highlight-color: transparent;
        }
        .ps-content {
          padding-bottom: calc(88px + env(safe-area-inset-bottom));
          background: var(--background); color: var(--foreground);
          font-family: 'Archivo', sans-serif;
          min-height: 100svh;
        }
        @media (min-width: 768px) {
          .ps-sidebar {
            display: flex; flex-direction: column; gap: 4px;
            position: fixed; top: 0; left: 0; bottom: 0; width: 72px;
            background: var(--background); border-right: 1px solid var(--surface);
            z-index: 100; overflow-x: hidden; overflow-y: auto; padding: 24px 0 16px;
            transition: width .22s ease, box-shadow .22s ease;
          }
          .ps-sidebar:hover, .ps-sidebar:focus-within {
            width: 240px; box-shadow: 12px 0 32px rgba(0,0,0,.14);
          }
          .ps-sidebar-brand { padding: 0 12px 16px; margin-bottom: 8px; }
          .ps-label {
            white-space: nowrap; opacity: 0; max-width: 0; overflow: hidden;
            transition: opacity .18s ease, max-width .22s ease;
          }
          .ps-sidebar:hover .ps-label, .ps-sidebar:focus-within .ps-label {
            opacity: 1; max-width: 170px;
          }
          .ps-group-label { opacity: 0; transition: opacity .18s ease; white-space: nowrap; }
          .ps-sidebar:hover .ps-group-label, .ps-sidebar:focus-within .ps-group-label { opacity: 1; }
          .ps-sidebar-btn {
            position: relative;
            display: flex; align-items: center; gap: 10px;
            padding: 10px 12px; margin: 0 10px; width: calc(100% - 20px);
            font-family: 'Archivo', sans-serif; font-size: 13px; font-weight: 800;
            color: var(--foreground-muted); background: transparent; border: none;
            border-radius: 12px; cursor: pointer;
            transition: background .15s, box-shadow .15s;
            text-align: left; justify-content: flex-start;
          }
          .ps-sidebar-btn svg { flex-shrink: 0; margin-left: 7px; }
          .ps-sidebar-link { box-sizing: border-box; text-decoration: none; }
          /* Mouse sobre a opção: só contorno suave nela, sem tooltip. */
          .ps-sidebar-btn:hover {
            background: rgba(var(--overlay-rgb), 0.04);
            box-shadow: inset 0 0 0 1px rgba(var(--overlay-rgb), 0.22);
          }
          .ps-sidebar-btn.ps-active { color: var(--text-primary); background: var(--primary-soft); }
          .ps-badge { margin-left: auto; flex-shrink: 0; }
          .ps-sidebar:not(:hover):not(:focus-within) .ps-badge {
            position: absolute; top: 2px; right: 4px; margin-left: 0;
            min-width: 16px !important; height: 16px !important; font-size: 9px !important;
          }
          .ps-sidebar-footer {
            margin-top: auto; padding: 14px 12px 0;
            border-top: 1px solid var(--surface);
            display: flex; align-items: center; gap: 10px;
          }
          .ps-sidebar-footer img { border-radius: 50%; object-fit: cover; flex-shrink: 0; margin-left: 5px; }
          .ps-bottom-nav { display: none; }
          .ps-content { margin-left: 72px; padding-bottom: 40px; min-height: 100vh; }
        }
      `}</style>

      {/* Desktop: fixed sidebar */}
      <nav className="ps-sidebar">
        <div className="ps-sidebar-brand">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
            {logoError ? (
              <div style={{ width: 34, height: 34, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Pizza size={20} color="var(--foreground)" aria-hidden="true" /></div>
            ) : (
              <Image
                src="/logo-chefe-da-pizza.jpg"
                alt="Chefe da Pizza"
                width={38}
                height={38}
                style={{ objectFit: "contain", flexShrink: 0 }}
                onError={() => setLogoError(true)}
              />
            )}
            <div className="ps-label">
              <div style={{ fontSize: 15, fontWeight: 900, letterSpacing: "-0.4px", color: "var(--foreground)" }}>ChefeBot</div>
              <div style={{ fontSize: 10, color: "var(--foreground-muted)", fontWeight: 700 }}>Painel operacional</div>
            </div>
          </div>
        </div>
        <div style={{ padding: "0 12px", marginBottom: 4 }}>
          <div style={{ height: 1, background: "var(--surface)" }} />
        </div>
        <button className={`ps-sidebar-btn${onPedidos ? " ps-active" : ""}`} onClick={() => router.push("/pedidos")}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><rect x="4" y="3" width="16" height="18" rx="3" stroke="currentColor" strokeWidth="2.2"/><line x1="8" y1="9" x2="16" y2="9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><line x1="8" y1="14" x2="13" y2="14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/></svg>
          <span className="ps-label">Pedidos</span>
          {pedidosCount > 0 && <span className="ps-badge" style={{ minWidth: 20, height: 20, borderRadius: 10, background: "var(--primary)", color: 'var(--primary-foreground)', fontSize: 10, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{pedidosCount}</span>}
        </button>
        <button className={`ps-sidebar-btn${onConversas ? " ps-active" : ""}`} onClick={() => router.push("/conversas")}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="14" rx="5" stroke="currentColor" strokeWidth="2.2"/><circle cx="8.5" cy="11" r="1.3" fill="currentColor"/><circle cx="12" cy="11" r="1.3" fill="currentColor"/><circle cx="15.5" cy="11" r="1.3" fill="currentColor"/></svg>
          <span className="ps-label">Conversas</span>
          {conversasCount > 0 && <span className="ps-badge" style={{ minWidth: 20, height: 20, borderRadius: 10, background: convBadgeColor, color: convBadgeForeground, fontSize: 10, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{conversasCount}</span>}
        </button>
        <button className={`ps-sidebar-btn${onCardapio ? " ps-active" : ""}`} onClick={() => router.push("/cardapio")}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="7" height="7" rx="2" stroke="currentColor" strokeWidth="2.2"/><rect x="13" y="4" width="7" height="7" rx="2" stroke="currentColor" strokeWidth="2.2"/><rect x="4" y="13" width="7" height="7" rx="2" stroke="currentColor" strokeWidth="2.2"/><rect x="13" y="13" width="7" height="7" rx="2" stroke="currentColor" strokeWidth="2.2"/></svg>
          <span className="ps-label">Cardápio</span>
        </button>

        {showSalaoNav && (
          <a href="/salao" target="_blank" rel="noopener" className="ps-sidebar-btn ps-sidebar-link" aria-label="Salão (abre em nova aba)">
            <Utensils size={17} aria-hidden="true" />
            <span className="ps-label">Salão</span>
          </a>
        )}

        <button className={`ps-sidebar-btn${onLojaEVagas ? " ps-active" : ""}`} onClick={() => router.push("/loja-e-vagas")}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M3 6l1.5-3h15L21 6a3.5 3.5 0 0 1-7 0 3.5 3.5 0 0 1-7 0 3.5 3.5 0 0 1-4 0z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          <span className="ps-label">Loja e vagas</span>
        </button>

        {showGestaoNav && (
          <>
            <div style={{ padding: "12px 12px 4px" }}>
              <div style={{ height: 1, background: "var(--surface)", marginBottom: 10 }} />
              <div style={{ padding: "0 8px", fontSize: 10, fontWeight: 800, letterSpacing: "0.4px", color: "var(--border-strong)", textTransform: "uppercase" }} className="ps-group-label">Gestão</div>
            </div>
            <button className={`ps-sidebar-btn${onAdmin ? " ps-active" : ""}`} onClick={() => router.push("/admin")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M4 11L12 4l8 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M6 10v9a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span className="ps-label">Dashboard</span>
            </button>
            <button className={`ps-sidebar-btn${onConfiguracoes ? " ps-active" : ""}`} onClick={() => router.push("/configuracoes")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="2.2"/><path d="M19.4 13.5a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V19.5a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H4.5a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H10a1.65 1.65 0 0 0 1-1.51V4.5a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V10c.36.4.86.66 1.51 1h.09a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span className="ps-label">Configurações</span>
            </button>
            {mostrarNotaFiscal && (
              <button
                className={"ps-sidebar-btn" + (onNotaFiscal ? " ps-active" : "")}
                onClick={() => router.push("/configuracoes/nota-fiscal")}
                aria-current={onNotaFiscal ? "page" : undefined}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
                  <path d="M14 3v5h5M8 12h8M8 16h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <span className="ps-label">Nota fiscal</span>
              </button>
            )}
            <button className={`ps-sidebar-btn${onFinanceiro ? " ps-active" : ""}`} onClick={() => router.push("/financeiro")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><line x1="12" y1="2" x2="12" y2="22" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><path d="M17 6.5c0-1.4-2.2-2.5-5-2.5s-5 1.1-5 2.5S9.2 9 12 9s5 1.1 5 2.5-2.2 2.5-5 2.5-5-1.1-5-2.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span className="ps-label">Financeiro</span>
            </button>
            <button className={`ps-sidebar-btn${onRelatorios ? " ps-active" : ""}`} onClick={() => router.push("/relatorios")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><line x1="5" y1="20" x2="5" y2="12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><line x1="12" y1="20" x2="12" y2="6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><line x1="19" y1="20" x2="19" y2="15" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/></svg>
              <span className="ps-label">Relatórios</span>
            </button>
            <button className={`ps-sidebar-btn${onFidelidade ? " ps-active" : ""}`} onClick={() => router.push("/admin/fidelidade")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span className="ps-label">Fidelidade</span>
            </button>
            <button className={`ps-sidebar-btn${onRadarVendas ? " ps-active" : ""}`} onClick={() => router.push("/admin/radar-vendas")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="2.2"/><path d="M12 12l5-3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>
              <span className="ps-label">Radar de Vendas</span>
            </button>
            <button className={`ps-sidebar-btn${onCustosProdutos ? " ps-active" : ""}`} onClick={() => router.push("/admin/custos-produtos")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M4 7h16M4 12h16M4 17h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/><circle cx="18" cy="17" r="2" stroke="currentColor" strokeWidth="2"/></svg>
              <span className="ps-label">Custos dos produtos</span>
            </button>
          </>
        )}

        {(showGestaoNav || showEquipeNav) && (
          <>
            <div style={{ padding: "12px 12px 4px" }}>
              <div style={{ height: 1, background: "var(--surface)", marginBottom: 10 }} />
              <div style={{ padding: "0 8px", fontSize: 10, fontWeight: 800, letterSpacing: "0.4px", color: "var(--border-strong)", textTransform: "uppercase" }} className="ps-group-label">Equipe</div>
            </div>
            <button className={`ps-sidebar-btn${onSalaoAcesso ? " ps-active" : ""}`} onClick={() => router.push("/admin/salao")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><circle cx="8" cy="15" r="4" stroke="currentColor" strokeWidth="2.2"/><path d="M11 12l9-9M15 8l3 3M18 5l3 3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span className="ps-label">Acesso do salão</span>
            </button>
          </>
        )}
        <div className="ps-sidebar-footer">
          {logoError ? (
            <div style={{ width: 38, height: 38, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Pizza size={20} color="var(--foreground)" aria-hidden="true" /></div>
          ) : (
            <Image src="/logo-chefe-da-pizza.jpg" alt="Chefe da Pizza" width={38} height={38} onError={() => setLogoError(true)} />
          )}
          <div className="ps-label">
            <div style={{ fontSize: 13, fontWeight: 900, color: "var(--foreground)", whiteSpace: "nowrap" }}>Chefe da Pizza</div>
            <div style={{ fontSize: 10, color: "var(--foreground-muted)", fontWeight: 700, whiteSpace: "nowrap" }}>Alto Alegre do Maranhão</div>
          </div>
        </div>
      </nav>

      {/* Mobile: fixed bottom nav — ícone amarelo quando ativo, mas o label
          NUNCA fica amarelo (texto sempre --text-primary/--text-muted). */}
      {abaOperacao ? <OperacaoMobileNav atual={abaOperacao} acaoAberta={acaoAberta}
        onNovo={onNovoPedido} carregandoNovo={carregandoNovo}
        pedidosCount={pedidosCount} conversasCount={conversasCount} conversasUrgent={conversasUrgent}
      /> : <nav className="ps-bottom-nav">
        <button className="ps-nav-btn" onClick={() => router.push("/pedidos")}>
          <span style={{ position: "relative", display: "flex" }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="4" y="3" width="16" height="18" rx="3" stroke={onPedidos ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2"/><line x1="8" y1="9" x2="16" y2="9" stroke={onPedidos ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2" strokeLinecap="round"/><line x1="8" y1="14" x2="13" y2="14" stroke={onPedidos ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2" strokeLinecap="round"/></svg>
            {pedidosCount > 0 && <span style={{ position: "absolute", top: -5, right: -9, minWidth: 17, height: 17, borderRadius: 9, background: "var(--primary)", color: 'var(--primary-foreground)', fontSize: 10.5, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>{pedidosCount}</span>}
          </span>
          <span style={{ fontSize: 11, fontWeight: onPedidos ? 900 : 800, color: onPedidos ? "var(--text-primary)" : "var(--text-muted)" }}>Pedidos</span>
        </button>
        <button className="ps-nav-btn" onClick={() => router.push("/conversas")}>
          <span style={{ position: "relative", display: "flex" }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="14" rx="5" stroke={onConversas ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2"/><circle cx="8.5" cy="11" r="1.4" fill={onConversas ? "var(--primary)" : "var(--text-muted)"}/><circle cx="12" cy="11" r="1.4" fill={onConversas ? "var(--primary)" : "var(--text-muted)"}/><circle cx="15.5" cy="11" r="1.4" fill={onConversas ? "var(--primary)" : "var(--text-muted)"}/></svg>
            {conversasCount > 0 && <span style={{ position: "absolute", top: -5, right: -9, minWidth: 17, height: 17, borderRadius: 9, background: convBadgeColor, color: convBadgeForeground, fontSize: 10.5, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>{conversasCount}</span>}
          </span>
          <span style={{ fontSize: 11, fontWeight: onConversas ? 900 : 800, color: onConversas ? "var(--text-primary)" : "var(--text-muted)" }}>Conversas</span>
        </button>
        <button className="ps-nav-btn" onClick={() => router.push("/cardapio")}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="7" height="7" rx="2" stroke={onCardapio ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2"/><rect x="13" y="4" width="7" height="7" rx="2" stroke={onCardapio ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2"/><rect x="4" y="13" width="7" height="7" rx="2" stroke={onCardapio ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2"/><rect x="13" y="13" width="7" height="7" rx="2" stroke={onCardapio ? "var(--primary)" : "var(--text-muted)"} strokeWidth="2.2"/></svg>
          <span style={{ fontSize: 11, fontWeight: onCardapio ? 900 : 800, color: onCardapio ? "var(--text-primary)" : "var(--text-muted)" }}>Cardápio</span>
        </button>
      </nav>}

      {/* Page content */}
      <div className="ps-content">
        <SinalWhatsapp />
        {children}
      </div>
    </>
  )
}
