"use client"
import { useEffect, useState } from "react"
import Image from "next/image"
import SinalWhatsapp from "./SinalWhatsapp"
import OperacaoMobileNav from "./OperacaoMobileNav"
import AdminMobileNav, { type AdminAbaMenu } from "./AdminMobileNav"

export type { AdminAbaMenu }
import { Pizza, Users, Utensils } from "lucide-react"
import { usePathname, useRouter } from "next/navigation"
import { previaFicticiaLocalNaUrlAtual } from "@/lib/previaFicticiaLocal"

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
  /** Menu inferior do ADMIN (Painel · Funcionários · Financeiro · Mais),
   *  diferente do atendente. Ligado sozinho nas rotas /admin*. */
  menuAdmin?: boolean
  adminAba?: AdminAbaMenu
  onAdminAba?: (aba: AdminAbaMenu) => void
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
  menuAdmin = false,
  adminAba,
  onAdminAba,
}: PanelShellProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [logoError, setLogoError] = useState(false)
  const [mostrarNotaFiscal, setMostrarNotaFiscal] = useState(false)
  // Admin separado: atendente não vê atalho de Gestão/Equipe (servidor também bloqueia).
  const [podeVerGestao, setPodeVerGestao] = useState(false)
  // Prévia fictícia local/dev: manter ?previa=ficticia ao trocar entre
  // painel e configurações, senão o clique cai no login real.
  const [previaFicticia] = useState(() => previaFicticiaLocalNaUrlAtual())
  const [maisAberto, setMaisAberto] = useState(false)
  const rotaPrevia = (rota: string) => previaFicticia ? `${rota}?previa=ficticia` : rota
  // Configurações lembra de onde veio para o voltar certo (Lucas).
  const rotaConfiguracoes = () => previaFicticia
    ? `/configuracoes?previa=ficticia&de=${encodeURIComponent(pathname)}`
    : `/configuracoes?de=${encodeURIComponent(pathname)}`

  // O atalho respeita a sessão visual; a página fiscal valida JWT e papel no servidor.
  // Ler o cookie após a hidratação evita diferenças entre servidor e cliente.
  useEffect(() => {
    let admin = false
    let podeGestao = false
    try {
      const cookie = document.cookie.split(";").map(part => part.trim())
        .find(part => part.startsWith("auth-user="))
      if (cookie) {
        let decoded = decodeURIComponent(cookie.slice("auth-user=".length))
        if (decoded.startsWith("%7B")) decoded = decodeURIComponent(decoded)
        admin = JSON.parse(decoded)?.role === "admin"
        podeGestao = admin || JSON.parse(decoded)?.role === "dev"
      }
    } catch {
      // Cookie ausente ou inválido: não mostrar o atalho.
    }
    queueMicrotask(() => { setMostrarNotaFiscal(admin); setPodeVerGestao(podeGestao) })
  }, [pathname])

  useEffect(() => { queueMicrotask(() => setMaisAberto(false)) }, [pathname])
  useEffect(() => {
    if (!maisAberto) return
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMaisAberto(false) }
    window.addEventListener("keydown", esc)
    return () => window.removeEventListener("keydown", esc)
  }, [maisAberto])

  const onPedidos = pathname.startsWith("/pedidos")
  const onConversas = pathname.startsWith("/conversas")
  const onCardapio = pathname.startsWith("/cardapio")
  const onAdmin = pathname === "/admin"
  const onNotaFiscal = pathname.startsWith("/configuracoes/nota-fiscal")
  const onConfiguracoes = pathname.startsWith("/configuracoes") && !onNotaFiscal
  const onFinanceiro = pathname.startsWith("/financeiro")
  const onRelatorios = pathname.startsWith("/relatorios")
  const onRadarVendas = pathname.startsWith("/admin/radar-vendas")
  const onCustosProdutos = pathname.startsWith("/admin/custos-produtos")
  const onSalaoAcesso = pathname.startsWith("/admin/salao")
  const onLojaEVagas = pathname.startsWith("/loja-e-vagas")

  const abaOperacao = pathname === "/pedidos" ? "pedidos" : onConversas ? "conversas" : onCardapio ? "cardapio" : "mais"
  // Admin tem menu próprio: nunca o do atendente (Pedidos/Conversas).
  const ehAdmin = menuAdmin || pathname.startsWith("/admin")
  // Nas rotas /admin a sessão já foi validada no servidor; fora delas,
  // Gestão/Equipe só aparecem para admin/dev (atendente não vê atalho).
  // A prévia fictícia (só development) entra pelo menuAdmin, como antes.
  const gestaoVisivel = showGestaoNav && (podeVerGestao || ehAdmin)
  const equipeVisivel = (showGestaoNav || showEquipeNav) && (podeVerGestao || ehAdmin)
  const abaAdmin: "painel" | "funcionarios" | "financeiro" | "mais" =
    adminAba === "mais" || adminAba === "config" || adminAba === "suporte" || adminAba === "cardapio" ? "mais"
    : adminAba ?? (onAdmin ? "painel" : onFinanceiro ? "financeiro" : "mais")
  const convBadgeColor = conversasUrgent ? "var(--danger)" : "var(--primary)"
  const convBadgeForeground = conversasUrgent ? "var(--on-danger)" : "var(--primary-foreground)"

  return (
    <>
      <style>{`
        .ps-sidebar { display: none; }
        .ps-mais-backdrop {
          position: fixed; inset: 0; z-index: 54;
          background: rgba(0,0,0,.38); border: none; cursor: pointer;
          -webkit-tap-highlight-color: transparent;
        }
        .ps-mais-sheet {
          position: fixed; left: 10px; right: 10px;
          bottom: calc(max(10px, env(safe-area-inset-bottom)) + 74px);
          z-index: 56; max-height: min(70svh, 560px); overflow-y: auto;
          background: var(--surface); color: var(--foreground);
          border: 1px solid var(--border, rgba(var(--overlay-rgb), .1));
          border-radius: 22px; padding: 10px;
          box-shadow: 0 16px 40px rgba(var(--overlay-rgb), .22);
          font-family: 'Archivo', sans-serif;
        }
        .ps-mais-title {
          font-size: 12px; font-weight: 800; letter-spacing: .4px;
          text-transform: uppercase; color: var(--foreground-muted);
          padding: 8px 10px 6px;
        }
        .ps-mais-item {
          display: flex; align-items: center; gap: 12px; width: 100%;
          min-height: 52px; padding: 10px; border: none; border-radius: 14px;
          background: transparent; color: var(--foreground); cursor: pointer;
          font-family: 'Archivo', sans-serif; font-size: 15px; font-weight: 750;
          text-align: left; text-decoration: none;
          -webkit-tap-highlight-color: transparent;
        }
        .ps-mais-item:active { background: rgba(var(--overlay-rgb), .06); }
        .ps-mais-item.ps-active { background: var(--primary-soft); color: var(--text-primary); }
        .ps-mais-item svg { flex-shrink: 0; }
        .ps-mais-chevron { margin-left: auto; color: var(--foreground-muted); font-weight: 800; }
        .ps-previa-aviso {
          position: fixed; left: 50%; transform: translateX(-50%);
          bottom: calc(max(10px, env(safe-area-inset-bottom)) + 78px);
          z-index: 57; max-width: calc(100% - 32px); text-align: center;
          background: var(--foreground); color: var(--background);
          border-radius: 14px; padding: 10px 14px;
          font-family: 'Archivo', sans-serif; font-size: 13px; font-weight: 750;
          box-shadow: 0 10px 28px rgba(var(--overlay-rgb), .25);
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
          .ps-mais-backdrop, .ps-mais-sheet, .ps-previa-aviso { display: none; }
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
              <div style={{ fontSize: 15, fontWeight: 900, letterSpacing: "-0.4px", color: "var(--foreground)" }}>{ehAdmin ? "Admin" : "ChefeBot"}</div>
              <div style={{ fontSize: 10, color: "var(--foreground-muted)", fontWeight: 700 }}>{ehAdmin ? "Área do dono" : "Painel operacional"}</div>
            </div>
          </div>
        </div>
        <div style={{ padding: "0 12px", marginBottom: 4 }}>
          <div style={{ height: 1, background: "var(--surface)" }} />
        </div>
        {!ehAdmin && (<>
        <button className={`ps-sidebar-btn${onPedidos ? " ps-active" : ""}`} onClick={() => router.push(rotaPrevia("/pedidos"))}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><rect x="4" y="3" width="16" height="18" rx="3" stroke="currentColor" strokeWidth="2.2"/><line x1="8" y1="9" x2="16" y2="9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><line x1="8" y1="14" x2="13" y2="14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/></svg>
          <span className="ps-label">Pedidos</span>
          {pedidosCount > 0 && <span className="ps-badge" style={{ minWidth: 20, height: 20, borderRadius: 10, background: "var(--primary)", color: 'var(--primary-foreground)', fontSize: 10, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{pedidosCount}</span>}
        </button>
        <button className={`ps-sidebar-btn${onConversas ? " ps-active" : ""}`} onClick={() => router.push(rotaPrevia("/conversas"))}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="14" rx="5" stroke="currentColor" strokeWidth="2.2"/><circle cx="8.5" cy="11" r="1.3" fill="currentColor"/><circle cx="12" cy="11" r="1.3" fill="currentColor"/><circle cx="15.5" cy="11" r="1.3" fill="currentColor"/></svg>
          <span className="ps-label">Conversas</span>
          {conversasCount > 0 && <span className="ps-badge" style={{ minWidth: 20, height: 20, borderRadius: 10, background: convBadgeColor, color: convBadgeForeground, fontSize: 10, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{conversasCount}</span>}
        </button>
        <button className={`ps-sidebar-btn${onCardapio ? " ps-active" : ""}`} onClick={() => router.push(rotaPrevia("/cardapio"))}>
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

        </>)}

        {gestaoVisivel && (
          <>
            <div style={{ padding: "12px 12px 4px" }}>
              <div style={{ height: 1, background: "var(--surface)", marginBottom: 10 }} />
              <div style={{ padding: "0 8px", fontSize: 10, fontWeight: 800, letterSpacing: "0.4px", color: "var(--border-strong)", textTransform: "uppercase" }} className="ps-group-label">Gestão</div>
            </div>
            <button className={`ps-sidebar-btn${onAdmin ? " ps-active" : ""}`} onClick={() => router.push("/admin")}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M4 11L12 4l8 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M6 10v9a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              <span className="ps-label">Dashboard</span>
            </button>
            <button className={`ps-sidebar-btn${adminAba === "funcionarios" ? " ps-active" : ""}`}
              aria-current={adminAba === "funcionarios" ? "page" : undefined}
              onClick={() => onAdminAba ? onAdminAba("funcionarios") : router.push("/admin?aba=funcionarios")}>
              <Users size={17} aria-hidden="true" />
              <span className="ps-label">Funcionários</span>
            </button>
            <button className={`ps-sidebar-btn${onConfiguracoes ? " ps-active" : ""}`} onClick={() => router.push(rotaConfiguracoes())}>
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

        {equipeVisivel && (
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

      {/* Mobile: atendente = Pedidos · Conversas · Cardápio · Mais;
          admin = Painel · Funcionários · Financeiro · Mais. Sólido, sem vidro. */}
      {ehAdmin ? (
        <AdminMobileNav atual={abaAdmin}
          onMais={() => { if (previaFicticia && onAdminAba) onAdminAba("mais"); else setMaisAberto(v => !v) }}
          maisAberto={maisAberto}
          onSelecionar={onAdminAba}
        />
      ) : (
        <OperacaoMobileNav atual={abaOperacao}
          onMais={() => setMaisAberto(v => !v)}
          maisAberto={maisAberto || acaoAberta === "novo"}
          pedidosCount={pedidosCount} conversasCount={conversasCount} conversasUrgent={conversasUrgent}
          previaFicticia={previaFicticia}
        />
      )}
      {maisAberto && (
        <>
          <button type="button" className="ps-mais-backdrop" aria-label="Fechar menu Mais"
            onClick={() => setMaisAberto(false)} />
          <div className="ps-mais-sheet" role="dialog" aria-modal="true" aria-label="Menu Mais">
            <div className="ps-mais-title">Mais</div>
            {ehAdmin && (
              <>
                {/* Telas reais que já existem; o Financeiro/Funcionários novos
                    (fictícios) NÃO estão ligados aqui. Na prévia fictícia local
                    (só development) só Configuração/Suporte entram, via onAdminAba. */}
                <button type="button" className={`ps-mais-item${adminAba === "config" ? " ps-active" : ""}`}
                  aria-current={adminAba === "config" ? "page" : undefined}
                  onClick={() => { setMaisAberto(false); if (onAdminAba) onAdminAba("config"); else router.push("/admin?aba=config") }}>
                  Configuração da loja
                  <span className="ps-mais-chevron" aria-hidden="true">›</span>
                </button>
                {!previaFicticia && (
                <button type="button" className={`ps-mais-item${adminAba === "cardapio" ? " ps-active" : ""}`}
                  aria-current={adminAba === "cardapio" ? "page" : undefined}
                  onClick={() => { setMaisAberto(false); if (onAdminAba) onAdminAba("cardapio"); else router.push("/admin?aba=cardapio") }}>
                  Cardápio
                  <span className="ps-mais-chevron" aria-hidden="true">›</span>
                </button>
                )}
                <button type="button" className={`ps-mais-item${adminAba === "suporte" ? " ps-active" : ""}`}
                  aria-current={adminAba === "suporte" ? "page" : undefined}
                  onClick={() => { setMaisAberto(false); if (onAdminAba) onAdminAba("suporte"); else router.push("/admin?aba=suporte") }}>
                  Suporte
                  <span className="ps-mais-chevron" aria-hidden="true">›</span>
                </button>
              </>
            )}
            {!ehAdmin && !previaFicticia && onNovoPedido && (
              <button type="button" className="ps-mais-item" disabled={carregandoNovo}
                onClick={() => { setMaisAberto(false); onNovoPedido() }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2"/><path d="M8 12h8M12 8v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
                Novo pedido
                <span className="ps-mais-chevron" aria-hidden="true">›</span>
              </button>
            )}
            {!(ehAdmin && previaFicticia) && (
            <button type="button" className={`ps-mais-item${onConfiguracoes ? " ps-active" : ""}`}
              aria-current={onConfiguracoes ? "page" : undefined}
              onClick={() => { setMaisAberto(false); router.push(rotaConfiguracoes()) }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="2.2"/><path d="M19.4 13.5a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V19.5a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H4.5a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H10a1.65 1.65 0 0 0 1-1.51V4.5a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V10c.36.4.86.66 1.51 1h.09a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              Configurações
              <span className="ps-mais-chevron" aria-hidden="true">›</span>
            </button>
            )}
            {!previaFicticia && (
              <>
                {!ehAdmin && (
                <button type="button" className={`ps-mais-item${onLojaEVagas ? " ps-active" : ""}`}
                  onClick={() => { setMaisAberto(false); router.push("/loja-e-vagas") }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M3 6l1.5-3h15L21 6a3.5 3.5 0 0 1-7 0 3.5 3.5 0 0 1-7 0 3.5 3.5 0 0 1-4 0z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  Loja e vagas
                  <span className="ps-mais-chevron" aria-hidden="true">›</span>
                </button>
                )}
                {!ehAdmin && showSalaoNav && (
                  <a href="/salao" target="_blank" rel="noopener" className="ps-mais-item"
                    aria-label="Salão (abre em nova aba)" onClick={() => setMaisAberto(false)}>
                    <Utensils size={20} aria-hidden="true" />
                    Salão
                    <span className="ps-mais-chevron" aria-hidden="true">›</span>
                  </a>
                )}
                {gestaoVisivel && (
                  <>
                    {!ehAdmin && (
                    <button type="button" className={`ps-mais-item${onAdmin ? " ps-active" : ""}`}
                      onClick={() => { setMaisAberto(false); router.push("/admin") }}>
                      Dashboard
                      <span className="ps-mais-chevron" aria-hidden="true">›</span>
                    </button>
                    )}
                    {mostrarNotaFiscal && (
                      <button type="button" className={`ps-mais-item${onNotaFiscal ? " ps-active" : ""}`}
                        onClick={() => { setMaisAberto(false); router.push("/configuracoes/nota-fiscal") }}>
                        Nota fiscal
                        <span className="ps-mais-chevron" aria-hidden="true">›</span>
                      </button>
                    )}
                    {!ehAdmin && (
                    <button type="button" className={`ps-mais-item${onFinanceiro ? " ps-active" : ""}`}
                      onClick={() => { setMaisAberto(false); router.push("/financeiro") }}>
                      Financeiro
                      <span className="ps-mais-chevron" aria-hidden="true">›</span>
                    </button>
                    )}
                    <button type="button" className={`ps-mais-item${onRelatorios ? " ps-active" : ""}`}
                      onClick={() => { setMaisAberto(false); router.push("/relatorios") }}>
                      Relatórios
                      <span className="ps-mais-chevron" aria-hidden="true">›</span>
                    </button>
                    <button type="button" className={`ps-mais-item${onRadarVendas ? " ps-active" : ""}`}
                      onClick={() => { setMaisAberto(false); router.push("/admin/radar-vendas") }}>
                      Radar de Vendas
                      <span className="ps-mais-chevron" aria-hidden="true">›</span>
                    </button>
                    <button type="button" className={`ps-mais-item${onCustosProdutos ? " ps-active" : ""}`}
                      onClick={() => { setMaisAberto(false); router.push("/admin/custos-produtos") }}>
                      Custos dos produtos
                      <span className="ps-mais-chevron" aria-hidden="true">›</span>
                    </button>
                  </>
                )}
                {equipeVisivel && (
                  <button type="button" className={`ps-mais-item${onSalaoAcesso ? " ps-active" : ""}`}
                    onClick={() => { setMaisAberto(false); router.push("/admin/salao") }}>
                    Acesso do salão
                    <span className="ps-mais-chevron" aria-hidden="true">›</span>
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Page content */}
      <div className="ps-content">
        <SinalWhatsapp />
        {children}
      </div>
    </>
  )
}
