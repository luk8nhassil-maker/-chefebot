"use client";
import { useState, useEffect, useRef, useCallback, useMemo, type CSSProperties } from "react";
import { linhaAceitaContador, mesmaLinhaContavel, produtoAceitaContador } from "./contadorSacola";
import { COR_CANCELADO } from "@/lib/corCancelado";
import { Pizza, CupSoda, Zap, Banknote, CreditCard, Shuffle, Wallet, Bike, Store, UtensilsCrossed, Sun, Moon, Receipt, Gift, Pencil, Plus, Minus, Clock, CalendarClock, ChevronRight, ChevronLeft, Sparkles, Search, PartyPopper, MapPin, House, Check } from "lucide-react";
import type { AgendaEconomicaCliente } from "@/lib/expedienteEconomicoCliente";
import type { EventoLocalizacaoCheckout } from "@/lib/localizacaoCheckoutMetricas";
import { medirConfirmacaoEndereco } from "./medicaoConfirmacaoEndereco";
import { criarMedicaoTentativasEntrega, aguardarMedicao } from "./medicaoTentativasEntrega";
import type { EventoLocalizacaoCliente } from "@/lib/localizacaoTentativas";
import { criarMedicaoLocalizacao, enviarComNovaTentativa } from "./enviarMedicaoLocalizacao";
import { CHAVE_TENTATIVA, enviarCheckout, guardarEstadoTentativa, identificarTentativa, lerTentativaCheckout, TentativaPendente, type Tentativa } from "./tentativaPedido";
import { preencherEnderecoGps, ruaDepoisDeAjustarPino } from "./enderecoGps";
import { viewBoxLocalizacaoEntrega } from "./mapaLocalizacao";
import Image from "next/image";
import Link from "next/link";
import { DrinkSelection } from "./DrinkSelection";
import { imagemBebida } from "./bebidasAssets";
import { bebidasControleInterno } from "@/lib/catalog/variantesBebidas";
import { EstoqueInternoBebidas } from "./EstoqueInternoBebidas";
import { HomeMenuSearch, type SearchItem } from "./HomeMenuSearch";
import { menuIllustration } from "./menuIllustrations";
import "./sacolaAprovada.css";
import "./painelCardapio.css";
import "./inicioAprovado.css";
import "./montagemAprovada.css";
import "./pagamentoAprovado.css";
import "./navegacaoAprovada.css";
import PanelShell from "@/components/PanelShell";
import CardapioAtendentePrevia from "./CardapioAtendentePrevia";
import { previaFicticiaLocalNaUrlAtual } from "@/lib/previaFicticiaLocal";
import { useLiveMenu, cartItemEsgotadoAtual, itemEsgotadoAtual } from "./liveMenu";
import { listarEstoqueDoCardapio, normalizarBuscaEstoque, type Produto } from "./estoqueDoCardapio";
import { CARDAPIO_ILLUSTRATIONS, CardapioIllustration } from "@/lib/cardapioVisuals";
import { useTheme } from "@/components/ThemeToggle";
import ClientBottomNav, { CLIENT_BOTTOM_NAV_HEIGHT_PX } from "@/components/ClientBottomNav";
import { tabAtivaCardapio, consumirFlagAbrirSacola } from "@/lib/pedidoAtivoCliente";
import { salvarReferenciaPixPendente } from "@/lib/pixPendenteLocal";
import PixPendenteBar, { usePixPendente, PIX_PENDENTE_BAR_HEIGHT_PX } from "@/components/PixPendenteBar";
import PixPagamentoCard from "./PixPagamentoCard";
import { IconeCartao, IconeDinheiro, IconePix } from "./PagamentoIcones";
import LayoutDebugPanel from "./LayoutDebugPanel";
import { fetchCliente } from "@/lib/clienteSessaoFront";
import SeletorPinoEntrega from "./SeletorPinoEntrega";
import type { ConfigHorario } from "@/lib/horarioFuncionamento";
import { AgendamentoCheckout, TrabalheConoscoCardapio } from "@/lib/chefbot-pacote/integracao/ui/CardapioPacote";
import { rotuloDataHora } from "@/lib/chefbot-pacote/agendamento/fuso";
import { chromeNoIOS, lerRetomadaGps, type RetomadaGps } from "./gpsChromeIos";
import { GpsConfirmacao, type EstadoGps } from "./GpsConfirmacao";
import { gpsCheckoutObrigatorio, GPS_CHECKOUT_REPETIR } from "@/lib/gpsCheckout";
import { lerLocalizacao, pontoDoDispositivo } from "./localizacaoDispositivo";
import { pontoNaJanelaEndereco } from "@/lib/bairroPinoDeclarado";
import { ultimoEnderecoDispositivo, guardarUltimoEnderecoDispositivo, esquecerUltimoEnderecoDispositivo, validarUltimoEndereco, type TipoMemoriaEndereco } from "@/lib/ultimoEnderecoEntrega";
import { CasaEntregaConvite, ResumoEnderecoEntrega } from "./CasaEntregaConvite";
import { CATEGORIA_ICON, agoraEmMs, pedidoTemConversaPendente, papelDeEquipeNoNavegador, usuarioTemPapelDeEquipe, normStr } from "./cardapioUtilidades";
import { mesmaCasa, numeroCasaPadrao, lerCasaEntrega, removerCasaEntrega, salvarCasaEntrega, validarCasaEntrega, type CasaEntrega } from "./casaEntrega";
import { criarConfirmacaoPinoCheckout, recuperarPinoConfirmadoCheckout, salvarPinoDoCheckout, type PinoCheckout, type PinoConfirmadoCheckout } from "./pinoCheckout";
import { PREMIO_CARRINHO, validarReferenciaPremio, type ReferenciaPremio } from "@/lib/ranking3/cart";
import { lerReferenciaRecompensa, limparReferenciaRecompensa, migrarReferenciaLegada } from "@/lib/recompensaJornadaCarrinho";
import { extrairPagamentoComposto, montarPagamentoComposto, parseValorMonetario } from "@/lib/pagamentoComposto";
import type { PizzaCatalog } from "@/lib/catalog/pizzas";
import { todosOsProdutos, type SimpleCatalog } from "@/lib/catalog/simpleProducts";
import { isNewCatalogItemId, isNoveltyPeriodActive, noveltyExpiresAt } from "@/lib/catalog/novelties";
import { nextFlavorSelection } from "@/lib/pizzaSabores";
import { norm } from "@/lib/pedidoAppItens";
import { atualizarItensRepetidos } from "@/lib/repetirPedido";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useDialogA11y } from "@/components/useDialogA11y";
import RankingInviteModal from "@/components/RankingInviteModal";
import {
  RANKING_CONVITE_ADIADO_SESSION_KEY,
  deveMostrarConviteRankingPosPedido,
  type RankingProspeccaoStatusPagamento,
} from "@/lib/rankingProspeccao";
import { getBehaviorSessionId, installBehaviorPageExitTracking, trackBehavior } from "@/lib/behaviorClient";


type EsgMetadata = Record<string, { desde: string; ultimaRevisao?: string }>

export type MenuType = {
  sizes: { code: string; label: string; price: number }[];
  saltyFlavors: string[];
  sweetFlavors: string[];
  miniPizzaFlavors?: string[];
  // `flavors` é opcional e só populado quando o item vem do catálogo oficial
  // 2026 (ver catalogParaListagem) para produtos configuráveis de sabor
  // único (Calzone, Pastel de Forno, Pastel de Feira) — nunca presente nos
  // itens legados (name/price puro).
  lanches: { name: string; price: number; sizes?: { code: string; price: number }[]; flavors?: string[] }[];
  bebidas: { name: string; price: number }[];
  sucos: { name: string; price: number }[];
  borders: { label: string; priceSmall: number; priceLarge: number }[];
  neighborhoods: { name: string; fee: number }[];
  payments: string[];
  esgotados?: string[];
  esgotadosLegado?: string[];
  gerenciaBebidasOficiais?: boolean;
  esgotadosIds?: string[];
  esgotadosMetadata?: EsgMetadata;
  horario?: ConfigHorario & { aberto: boolean; economiaCliente?: AgendaEconomicaCliente };
  // Catálogo oficial de pizzas com IDs estáveis (Fase 2) — aditivo, vem de
  // GET /api/cardapio. Usado só para montar `pizzaSelection` no carrinho
  // (ver finalizarPizza); ausência (ex.: resposta antiga em cache) faz o
  // item de pizza cair no comportamento 100% legado (name/detail), nunca
  // bloqueia adicionar ao carrinho.
  pizzaCatalog?: PizzaCatalog;
  // Catálogo oficial 2026 dos demais produtos configuráveis (Calzone,
  // Macarronada, Pastel de Forno, Pastel de Feira, Hambúrguer, sucos,
  // vitaminas, bebidas, lanches), com IDs estáveis e disponibilidade — vem
  // de GET /api/cardapio. É a fonte de NOME/PREÇO exibidos nas listagens
  // (ver lanchesEfetivos/macarronadasEfetivas/etc. abaixo) e a fonte de IDs
  // para montar `simpleSelection` no carrinho (ver resolverSimpleSelectionIds
  // e addCalzone/addPastel/addMacarronadaSize/addSucoLeite); ausência (ex.:
  // resposta antiga em cache) faz a listagem cair nos campos legados de
  // sempre (Mini-Pizza como produto simples não tem mais equivalente no
  // catálogo oficial — ver isMiniPizzaName — e categorias novas sem
  // equivalente legado ficam vazias até o catálogo carregar, nunca quebram).
  catalog?: SimpleCatalog;
};

// ==================== ADMIN CARDÁPIO ====================


function AdminCardapio({ menu, onSair }: { menu: MenuType; onSair: () => void }) {
  const [podeEditarBebidas, setPodeEditarBebidas] = useState(false)
  useEffect(() => {
    const papel = papelDeEquipeNoNavegador()
    queueMicrotask(() => setPodeEditarBebidas(papel === "admin" || papel === "dev"))
  }, [])
  const [esgotados, setEsgotados] = useState<string[]>(menu.esgotadosLegado ?? menu.esgotados ?? [])
  const [esgotadosIds, setEsgotadosIds] = useState<string[]>(menu.esgotadosIds || [])
  const [esgotadosMetadata, setEsgotadosMetadata] = useState<EsgMetadata>(menu.esgotadosMetadata || {})
  const [salvando, setSalvando] = useState<Set<string>>(new Set())
  const [toast, setToast] = useState<{ msg: string; nome: string; id?: string; era: boolean } | null>(null)
  const [erroEstoque, setErroEstoque] = useState("")
  const [busca, setBusca] = useState("")
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "disponivel" | "esgotado">("todos")
  const [filtroCat, setFiltroCat] = useState("todas")
  const [modoSel, setModoSel] = useState(false)
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())
  const [confirmLote, setConfirmLote] = useState<"esgotado" | "disponivel" | null>(null)
  const [conversasBadge, setConversasBadge] = useState(0)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gravacaoEstoque = useRef(0)
  const refrescoEstoqueTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    // Atualizações de outro terminal chegam pelo mesmo polling do cliente.
    // Não sobrescreva a resposta de uma gravação com uma leitura iniciada antes.
    if (gravacaoEstoque.current > 0 || refrescoEstoqueTimer.current !== null) return
    queueMicrotask(() => {
      setEsgotados(menu.esgotadosLegado ?? menu.esgotados ?? [])
      setEsgotadosIds(menu.esgotadosIds ?? [])
      setEsgotadosMetadata(menu.esgotadosMetadata ?? {})
    })
  }, [menu])
  useEffect(() => () => {
    if (refrescoEstoqueTimer.current !== null) clearTimeout(refrescoEstoqueTimer.current)
  }, [])

  const hojeStr = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })

  // Badge conversas pendentes
  useEffect(() => {
    const atualizar = () => {
      fetch("/api/orders")
        .then(r => r.ok ? r.json() : [])
        .then((data: unknown) => {
          if (Array.isArray(data)) {
            setConversasBadge(data.filter(pedidoTemConversaPendente).length)
          }
        })
        .catch(() => {})
    }
    atualizar()
    const iv = setInterval(atualizar, 20000)
    return () => clearInterval(iv)
  }, [])

  const todos = listarEstoqueDoCardapio(menu)

  const CATS = [
    "todas", "Tradicionais", "Especiais", "Doces", "Bordas", "Adicionais",
    "Lanches", "Calzone", "Pastel de Forno", "Pastel de Feira", "Hambúrguer",
    "Macarronada", "Sucos", "Vitaminas", "Bebidas", "Salgados",
  ].filter(c => c === "todas" || todos.some(p => p.categoria === c))
  const totalProd = todos.length
  const produtoEsgotado = (produto: Produto) => esgotados.some(nome => normStr(nome) === normStr(produto.nome)) || (!!produto.id && esgotadosIds.includes(produto.id))
  const chaveProduto = (produto: Produto) => `${produto.categoria}:${produto.id ?? produto.nome}`
  const totalEsg = todos.filter(produtoEsgotado).length
  const totalDisp = totalProd - totalEsg

  const produtosParaRevisar = todos.filter(produto => {
    if (!produtoEsgotado(produto)) return false
    const meta = esgotadosMetadata[produto.nome]
    return !!meta && meta.desde !== hojeStr && meta.ultimaRevisao !== hojeStr
  })

  const bNorm = normalizarBuscaEstoque(busca)
  const bebidasParaContar = bebidasControleInterno(menu.catalog?.bebidas ?? [])
    .filter(({ nome }) => !bNorm || normalizarBuscaEstoque(nome).includes(bNorm))
  const semCadastro = [...new Set([...(menu.esgotados ?? []), ...esgotados])]
    .filter(nome => !todos.some(p => normStr(p.nome) === normStr(nome)) && (!bNorm || normalizarBuscaEstoque(nome).includes(bNorm)))
  const lista = todos
    .filter(p => {
      if (bNorm && !normalizarBuscaEstoque(p.nome).includes(bNorm)) return false
      if (filtroCat !== "todas" && p.categoria !== filtroCat) return false
      if (filtroStatus === "disponivel" && produtoEsgotado(p)) return false
      if (filtroStatus === "esgotado" && !produtoEsgotado(p)) return false
      return true
    })
    .sort((a, b) => {
      const ae = produtoEsgotado(a), be = produtoEsgotado(b)
      return ae === be ? 0 : ae ? -1 : 1
    })

  async function toggleEsgotado(nome: string, novoEstado: boolean, withToast = true, id?: string) {
    const chave = id ?? nome
    gravacaoEstoque.current++
    setErroEstoque("")
    setSalvando(prev => new Set([...prev, chave]))
    try {
      const r = await fetch("/api/cardapio", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, nome, esgotado: novoEstado }),
      })
      const d = await r.json()
      if (!r.ok || !d.ok) throw new Error("Falha ao atualizar estoque")
      if (refrescoEstoqueTimer.current !== null) clearTimeout(refrescoEstoqueTimer.current)
      refrescoEstoqueTimer.current = setTimeout(() => { refrescoEstoqueTimer.current = null }, 3000)
      {
        setEsgotados(d.esgotados || [])
        setEsgotadosIds(d.esgotadosIds || [])
        if (d.esgotadosMetadata) setEsgotadosMetadata(d.esgotadosMetadata)
        if (withToast) {
          if (toastTimer.current) clearTimeout(toastTimer.current)
          const msg = novoEstado
            ? `${nome} esgotado. O bot não vai vender esse produto.`
            : `${nome} disponível. O bot já pode vender novamente.`
          setToast({ msg, nome, id, era: !novoEstado })
          toastTimer.current = setTimeout(() => setToast(null), 5500)
        }
        return true
      }
    } catch {
      setErroEstoque(`Não deu para atualizar "${nome}". Tente de novo.`)
      return false
    } finally {
      gravacaoEstoque.current--
      setSalvando(prev => { const n = new Set(prev); n.delete(chave); return n })
    }
  }

  async function desfazer() {
    if (!toast || !toast.nome) return
    if (toastTimer.current) clearTimeout(toastTimer.current)
    const voltarPara = toast.era
    setToast(null)
    await toggleEsgotado(toast.nome, voltarPara, false, toast.id)
  }

  function toggleSel(chave: string) {
    setSelecionados(prev => {
      const n = new Set(prev)
      if (n.has(chave)) n.delete(chave); else n.add(chave)
      return n
    })
  }

  async function revisarHoje(nome: string, id?: string) {
    try {
      const r = await fetch("/api/cardapio", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome, id, revisaoHoje: true }),
      })
      const d = await r.json()
      if (d.ok && d.esgotadosMetadata) setEsgotadosMetadata(d.esgotadosMetadata)
    } catch {}
  }

  async function aplicarLote(esgotado: boolean) {
    setConfirmLote(null)
    const produtos = [...new Map(todos.filter(produto => selecionados.has(chaveProduto(produto))).map(produto => [produto.id ?? produto.nome, produto])).values()]
    let count = 0
    for (const produto of produtos) {
      if (await toggleEsgotado(produto.nome, esgotado, false, produto.id)) count++
    }
    if (count < produtos.length) setErroEstoque(`${produtos.length - count} item(ns) não foram atualizados. Tente de novo.`)
    setSelecionados(new Set())
    setModoSel(false)
    if (!count) return
    if (toastTimer.current) clearTimeout(toastTimer.current)
    const msg = esgotado
      ? `${count} produto${count > 1 ? "s" : ""} marcado${count > 1 ? "s" : ""} como esgotado${count > 1 ? "s" : ""}. O bot não vai vender.`
      : `${count} produto${count > 1 ? "s" : ""} voltou${count > 1 ? "ram" : ""} a ficar disponíve${count > 1 ? "is" : "l"}. O bot já pode vender.`
    setToast({ msg, nome: "", era: !esgotado })
    toastTimer.current = setTimeout(() => setToast(null), 4500)
  }

  async function copiarLinkCliente() {
    const url = `${window.location.origin}/pedido`
    let ok = false
    try { await navigator.clipboard.writeText(url); ok = true } catch {}
    if (!ok) {
      try {
        const ta = document.createElement("textarea")
        ta.value = url
        ta.style.position = "fixed"
        ta.style.opacity = "0"
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand("copy")
        document.body.removeChild(ta)
      } catch {}
    }
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ msg: ok ? "Link copiado" : `Não consegui copiar. Link: ${url}`, nome: "", era: false })
    toastTimer.current = setTimeout(() => setToast(null), 4500)
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800;900&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        html, body { margin: 0; padding: 0; background: var(--background); }
        button { cursor: pointer; font-family: 'Archivo', sans-serif; border: none; }
        @keyframes cbToastIn { from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:none} }
        @keyframes cbFadeIn { from{opacity:0} to{opacity:1} }
        @keyframes cbSheetUp { from{transform:translateY(100%)} to{transform:none} }
      `}</style>

      <PanelShell conversasCount={conversasBadge}>

        {/* ── HEADER ── */}
        <header className="cb-header">

          {/* Linha 1: título + botões */}
          <div className="cbTitleRow">
            <h1>Cardápio</h1>
            {menu.gerenciaBebidasOficiais && podeEditarBebidas && <a href="/cardapio/bebidas-comerciais" style={{ fontSize: 12, fontWeight: 800, color: "var(--brand-text)" }}>Gerenciar bebidas</a>}
            <button
              onClick={() => { setModoSel(!modoSel); setSelecionados(new Set()) }}
              style={{
                height: 32, padding: "0 11px",
                border: `1px solid ${modoSel ? "var(--primary)" : "var(--border)"}`,
                borderRadius: 9,
                background: modoSel ? "var(--primary-soft)" : "transparent",
                color: modoSel ? "var(--text-primary)" : "var(--text-secondary)",
                fontSize: 12, fontWeight: 900,
              }}
            >{modoSel ? "Cancelar" : "Selecionar"}</button>
            <a
              href="/pedido"
              target="_blank"
              rel="noopener noreferrer"
              style={{ height: 32, padding: "0 11px", border: "1px solid var(--border)", borderRadius: 9, background: "transparent", color: "var(--text-secondary)", fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", textDecoration: "none" }}
            >🌐 Link cliente</a>
            <button
              onClick={copiarLinkCliente}
              title="Copiar link do cliente"
              aria-label="Copiar link do cliente"
              style={{ height: 32, width: 32, padding: 0, border: "1px solid var(--border)", borderRadius: 9, background: "transparent", color: "var(--text-secondary)", fontSize: 13, fontWeight: 700 }}
            >📋</button>
            <button
              onClick={onSair}
              style={{ height: 32, padding: "0 11px", border: "1px solid var(--border)", borderRadius: 9, background: "transparent", color: "var(--text-secondary)", fontSize: 12, fontWeight: 700 }}
            >Sair</button>
          </div>

          <a href="/cardapio/promocoes" style={{ display: "block", textAlign: "center", padding: "9px 0", marginBottom: 10, border: "1px solid var(--border)", borderRadius: 10, background: "var(--surface)", color: "var(--text-primary)", fontSize: 12.5, fontWeight: 800, textDecoration: "none" }}>🏷️ Gerenciar promoções</a>

          <div className="cbStockSearch" role="search">
            <Search size={18} aria-hidden="true" />
            <input type="search" aria-label="Buscar produto" placeholder="Buscar produto…" value={busca} onChange={e => setBusca(e.target.value)} />
            {busca && <button type="button" aria-label="Limpar busca" onClick={() => setBusca("")}>×</button>}
          </div>

          <div className="cbStatusFilters" role="group" aria-label="Disponibilidade">
            {(["todos", "disponivel", "esgotado"] as const).map(f => (
              <button key={f} type="button" data-filter={f} aria-pressed={filtroStatus === f} onClick={() => setFiltroStatus(f)}>
                {{ todos: "Todos", disponivel: "Disponíveis", esgotado: "Esgotados" }[f]}
                <span>{{ todos: totalProd, disponivel: totalDisp, esgotado: totalEsg }[f]}</span>
              </button>
            ))}
          </div>

          <div className="cbCategories" role="group" aria-label="Categorias">
            {CATS.map(cat => (
              <button key={cat} type="button" aria-pressed={filtroCat === cat} onClick={() => setFiltroCat(cat)}>
                {cat === "todas" ? "Todas" : cat}
              </button>
            ))}
          </div>
        </header>

        {/* Barra de lote (quando há selecionados) */}
        {modoSel && selecionados.size > 0 && (
          <div style={{ flexShrink: 0, background: "var(--background)", borderBottom: "1px solid var(--border)", padding: "9px 16px", display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ flex: 1, fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)" }}>{selecionados.size} selecionado{selecionados.size > 1 ? "s" : ""}</span>
            <button onClick={() => setConfirmLote("esgotado")} style={{ height: 34, padding: "0 12px", border: "1px solid var(--danger-border)", borderRadius: 9, background: "var(--danger-surface)", color: "var(--danger-text)", fontSize: 12, fontWeight: 900 }}>Esgotar</button>
            <button onClick={() => setConfirmLote("disponivel")} style={{ height: 34, padding: "0 12px", border: "1px solid var(--success-border)", borderRadius: 9, background: "var(--success-surface)", color: "var(--success-text)", fontSize: 12, fontWeight: 900 }}>Disponibilizar</button>
          </div>
        )}

        {/* ── LISTA ── */}
        <main
          className="cb-main cbCardGrid"
        >
          {erroEstoque && <p className="cbGridFull" role="alert" style={{ color: "var(--danger-text)" }}>{erroEstoque}</p>}
          {semCadastro.length > 0 && filtroStatus !== "disponivel" && filtroCat === "todas" && (
            <section className="cbGridFull" style={{ borderRadius: 13, padding: 14, background: "var(--surface)" }}>
              <strong>Registros sem produto no cardápio</strong>
              <p>Esses itens têm registro antigo de estoque, mas não têm cadastro para voltar a vender.</p>
              <ul>{semCadastro.map(nome => <li key={nome}>{nome}</li>)}</ul>
            </section>
          )}
          {bebidasParaContar.length > 0 && filtroStatus !== "disponivel" && (filtroCat === "todas" || filtroCat === "Bebidas") && (
            <EstoqueInternoBebidas itens={bebidasParaContar} />
          )}
          {/* Verificar reposição */}
          {produtosParaRevisar.length > 0 && (
            <div className="cbGridFull" style={{ background: "color-mix(in srgb, var(--primary) 4%, transparent)", border: "1px solid color-mix(in srgb, var(--primary) 20%, transparent)", borderRadius: 14, padding: "14px 16px", marginBottom: 4, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--primary)", flexShrink: 0 }} />
                <span style={{ fontSize: 10, fontWeight: 900, color: "var(--brand-text)", textTransform: "uppercase", letterSpacing: "1px" }}>Verificar reposição hoje</span>
              </div>
              {produtosParaRevisar.map(({ nome, id, categoria }) => (
                <div key={`${categoria}:${id ?? nome}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: "var(--background)", borderRadius: 10, border: "1px solid var(--surface)" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nome}</div>
                    <div style={{ fontSize: 10, fontWeight: 700, color: "var(--foreground-muted)", marginTop: 2 }}>{categoria} · Esgotado desde {esgotadosMetadata[nome]?.desde}</div>
                  </div>
                  <button
                    disabled={salvando.has(id ?? nome)}
                    onClick={() => toggleEsgotado(nome, false, true, id)}
                    style={{ height: 32, padding: "0 10px", border: "1px solid var(--success-border)", borderRadius: 8, background: "var(--success-surface)", color: "var(--success-text)", fontSize: 11, fontWeight: 900, flexShrink: 0 }}
                  >Voltou</button>
                  <button
                    onClick={() => revisarHoje(nome, id)}
                    style={{ height: 32, padding: "0 10px", border: "1px solid var(--border)", borderRadius: 8, background: "transparent", color: "var(--foreground-secondary)", fontSize: 11, fontWeight: 900, flexShrink: 0 }}
                  >Continua esgotado</button>
                </div>
              ))}
            </div>
          )}

          {lista.length === 0 && (
            <div className="cbGridFull" style={{ background: "var(--surface)", border: "1px dashed var(--surface-secondary)", borderRadius: 14, padding: "40px 20px", textAlign: "center", marginTop: 6 }}>
              <div style={{ fontSize: 32, marginBottom: 10 }}>{busca ? "🔍" : filtroStatus === "esgotado" ? "✅" : "📦"}</div>
              <div style={{ fontSize: 14, fontWeight: 800, color: "var(--foreground-secondary)" }}>
                {busca
                  ? "Nenhum produto encontrado."
                  : filtroStatus === "esgotado"
                  ? "Nenhum produto esgotado agora."
                  : "Nenhum produto disponível."}
              </div>
            </div>
          )}

          {lista.map(produto => {
            const esg = produtoEsgotado(produto)
            const chave = chaveProduto(produto)
            const loading = salvando.has(produto.id ?? produto.nome)
            const sel = selecionados.has(chave)

            const arte = menuIllustration(produto.arteId ?? produto.id)
            const Icone = produto.categoria === "Bebidas" ? CupSoda
              : ["Tradicionais", "Especiais", "Doces", "Salgados"].includes(produto.categoria) ? Pizza : UtensilsCrossed
            return (
              <article key={chave} className="cbItem" data-selected={sel || undefined}>
                <div className="cbItemInfo">
                  {modoSel && <input type="checkbox" aria-label={`Selecionar ${produto.nome}`} checked={sel} onChange={() => toggleSel(chave)} />}
                  <div className="cbItemArt" aria-hidden="true">
                    {arte ? <Image src={arte} alt="" width={56} height={56} loading="lazy" unoptimized /> : <Icone size={24} />}
                  </div>
                  <div className="cbItemText">
                    <p className="cbItemCategory">{produto.categoria}{produto.estoqueCompartilhado && " · Estoque compartilhado"}</p>
                    <h2>{produto.nome}</h2>
                    {produto.preco != null && produto.preco > 0 && <p className="cbItemPrice">{money(produto.preco)}</p>}
                    <span className="cbItemStatus" data-sold={esg}>{esg ? "Esgotado" : "Disponível"}</span>
                  </div>
                </div>
                {!modoSel && (
                  <div className="cbItemActions">
                    <button type="button" className="cbStockAction" data-sold={esg} onClick={() => toggleEsgotado(produto.nome, !esg, true, produto.id)} disabled={loading}>
                      {loading ? "Salvando…" : esg ? "Voltar a vender" : "Marcar esgotado"}
                    </button>
                    {menu.gerenciaBebidasOficiais && podeEditarBebidas && produto.categoria === "Bebidas" && produto.id && (
                      <a className="cbStockEdit" href={`/cardapio/bebidas-comerciais?editar=${encodeURIComponent(produto.id)}`} aria-label={`Editar preço de ${produto.nome}`} title="Editar preço"><Pencil size={18} aria-hidden="true" /></a>
                    )}
                  </div>
                )}
              </article>
            )
          })}

        </main>

      </PanelShell>

      {/* Toast com desfazer — fora do app-shell para ficar sobre tudo */}
      {toast && (
        <div role="status" style={{
          position: "fixed",
          bottom: "calc(env(safe-area-inset-bottom) + 80px)",
          left: 0, right: 0, marginInline: "auto",
          width: "calc(100% - 32px)", maxWidth: 358,
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 14,
          padding: "12px 14px",
          display: "flex", alignItems: "center", gap: 10,
          animation: "cbToastIn .22s ease both",
          zIndex: 80,
          boxShadow: "0 8px 30px rgba(51,46,41,.7)",
          fontFamily: "'Archivo', sans-serif",
        }}>
          <p style={{ flex: 1, fontSize: 13, fontWeight: 700, color: "var(--foreground-secondary)", margin: 0, lineHeight: 1.4 }}>{toast.msg}</p>
          {toast.nome && (
            <button
              onClick={desfazer}
              style={{ background: "color-mix(in srgb, var(--primary) 14%, transparent)", color: "var(--brand-text)", fontSize: 12, fontWeight: 900, padding: "8px 12px", borderRadius: 9, flexShrink: 0 }}
            >Desfazer</button>
          )}
        </div>
      )}

      {/* Modal confirmação lote */}
      <ConfirmDialog
        aberto={!!confirmLote}
        titulo={confirmLote === "esgotado"
          ? `Esgotar ${selecionados.size} produto${selecionados.size > 1 ? "s" : ""}?`
          : `Disponibilizar ${selecionados.size} produto${selecionados.size > 1 ? "s" : ""}?`}
        descricao={confirmLote === "esgotado"
          ? "O bot para de vender esses produtos imediatamente."
          : "O bot volta a oferecer esses produtos."}
        confirmarLabel={confirmLote === "esgotado" ? "Esgotar" : "Disponibilizar"}
        tom={confirmLote === "esgotado" ? "perigo" : "sucesso"}
        onConfirmar={() => aplicarLote(confirmLote === "esgotado")}
        onCancelar={() => setConfirmLote(null)}
      />
    </>
  )
}

// ==================== PUBLIC CARDÁPIO ====================

type CartItem = {
  emoji: string;
  kind: "pizza" | "simple" | "promo";
  name: string;
  detail: string;
  price: number;
  qty: number;
  // Nomes de produtos (sabores/borda da pizza ou nome do item simples) usados
  // para detectar se o item ficou esgotado depois de adicionado ao carrinho.
  keys?: string[];
  // Presente quando o item veio de uma promoção do cardápio.
  promoId?: string;
  // Presente quando este item é o presente resgatado da Jornada do Chef —
  // preço sempre 0, nunca combinado visualmente com promoção comum, e a
  // remoção libera a reserva no servidor (ver rmItem). `name`/`detail` aqui
  // são só para exibição (vêm da API autenticada, nunca do sessionStorage) —
  // o servidor reconstrói o item de verdade a partir do snapshot da própria
  // recompensa no momento do pedido, nunca confia neste item do carrinho.
  recompensaJornadaId?: string;
  premioRanking?: ReferenciaPremio;
  // Escolha do cliente (só sabor da pizza-presente, hoje) — transportada até
  // o pedido final; o servidor valida contra os sabores permitidos da
  // recompensa antes de aceitar.
  recompensaEscolha?: { sabor?: string };
  // Presente só em pizzas normais (1/2 sabores + borda) quando o catálogo
  // oficial (menu.pizzaCatalog) estava disponível no momento de montar o
  // item — ver finalizarPizza. name/detail/price continuam sendo
  // calculados e enviados do mesmo jeito de sempre (exibição/compatibilidade
  // com carrinho antigo); o servidor SEMPRE recalcula o preço a partir de
  // pizzaSelection quando presente, nunca confia no price daqui. Ausente =
  // item 100% legado (mini-pizza, calzone, ou pizza normal sem catálogo
  // carregado ainda) — comportamento inalterado.
  pizzaSelection?: { sizeId: string; flavorIds: string[]; borderId?: string; addOnIds?: string[] };
  // Mesma ideia de pizzaSelection (Fase 6), para os demais produtos
  // configuráveis do carrinho — Calzone, Pastel de Forno/Feira, Macarronada,
  // sucos — a partir de menu.catalog. Ausente = item 100% legado
  // (comportamento inalterado); nunca bloqueia adicionar à sacola quando o
  // catálogo ainda não carregou ou o nome não bate. `addOnId` só é usado
  // pela Macarronada (Bacon OU Ovo, nunca os dois — ver addOnGroup).
  simpleSelection?: { productId: string; sizeId?: string; flavorId?: string; milk?: "com" | "sem"; addOnId?: string };
};

type PromocaoPublica = {
  id: string;
  badge: string;
  title: string;
  description: string;
  buttonText: string;
  promotionalPrice?: number;
  includedText: string;
  maxUsesPerOrder?: number;
  mainItems: { productId: string; productName: string; category: string; sizeRequired?: string; quantity: number; customerMustChooseFlavor?: boolean }[];
  freeItems: { productId: string; productName: string; category: string; quantity: number }[];
};

type PedidoConfirmadoStatus = "novo" | "em_preparo" | "saiu_entrega" | "entregue" | "cancelado";

const STATUS_PEDIDO_LABEL: Record<PedidoConfirmadoStatus, string> = {
  novo: "Pedido recebido",
  em_preparo: "Preparando seu pedido",
  saiu_entrega: "Saiu para entrega",
  entregue: "Pedido entregue",
  cancelado: "Pedido cancelado",
};

type PixClientePedido = {
  provider: "mercadopago" | "manual";
  qrCode?: string;
  copiaECola?: string;
  chavePix?: string;
  beneficiario?: string;
  whatsappPizzaria?: string;
  ticketUrl?: string;
  valorEsperado?: number;
};

type PagamentoPixClienteStatus = "aguardando_pix" | "pago" | "pago_total" | "em_revisao" | "conferencia_manual" | "nao_pix";

type PedidoStatusCliente = {
  status?: PedidoConfirmadoStatus;
  pixConfirmado?: boolean;
  pagamentoStatus?: PagamentoPixClienteStatus;
  titulo?: string;
  mensagem?: string;
  pix?: {
    status?: string;
    confirmadoPor?: string;
    evidencia?: { decisao?: string };
  };
};

type PedidoConfirmadoCliente = {
  id: string;
  numero: number;
  total: number;
  statusToken?: string;
  pix?: PixClientePedido;
};

const PIX_STATUS_LABEL: Record<PagamentoPixClienteStatus, string> = {
  aguardando_pix: "Aguardando Pix",
  pago: "Pagamento confirmado",
  pago_total: "Pagamento confirmado",
  em_revisao: "Comprovante em análise",
  conferencia_manual: "Conferência manual necessária",
  nao_pix: "Pedido recebido",
};

const money = (v: number) => "R$ " + v.toFixed(2).replace(".", ",");
const bigBorder = (sz: string) => !(sz === "P" || sz === "M");

// Cartões de opção (.opt) são <div onClick>, então nativamente inacessíveis
// por teclado. Este helper só cobre role/tabIndex/aria-disabled — sem
// closure de callback — para cada cartão continuar tirando do fluxo de tab
// e sinalizando estado quando `disabled` (ex.: item esgotado), espelhando a
// mesma guarda que o próprio onClick já usa (`!esg && ...`). O onKeyDown que
// acorda Enter/Espaço fica inline em cada cartão, ao lado do onClick — nunca
// roteado por uma função helper, para o analisador de regras dos hooks do
// React não marcar o fechamento de uma função de seleção como acesso a ref
// durante o render (só ocorre de fato ao apertar a tecla, nunca no render).
function optA11yAttrs(disabled?: boolean) {
  return {
    role: "button" as const,
    tabIndex: disabled ? -1 : 0,
    "aria-disabled": disabled || undefined,
  };
}
const isActivateKey = (e: React.KeyboardEvent) => e.key === "Enter" || e.key === " ";
const itemSlug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const isMiniPizzaName = (value: string) => itemSlug(value) === "minipizza";
const isCalzoneName = (value: string) => itemSlug(value) === "calzone";

function NoveltyBadge({ className = "" }: { className?: string }) {
  return <span className={`novelty-badge ${className}`.trim()}>Novidade</span>;
}

// Converte um produto do catálogo oficial 2026 (preço em centavos, ver
// @/lib/catalog/simpleProducts) para o formato de exibição (reais) já usado
// pela grade genérica de Lanches/Macarronada/Bebidas/Sucos/Hambúrguer/Pastel
// de Forno/Vitaminas (addSimple/simplePriceLabel/sc-list) — nunca inventa
// nome nem preço, só converte a unidade. `flavors` só é incluído quando o
// produto exige exatamente 1 sabor (single_flavor/flavor_priced — Calzone,
// Pastel de Forno, Pastel de Feira), usado por addSimple para desviar para
// o seletor de sabor (ver pickPastel) em vez de adicionar direto.
// Leitura segura de `ingredients` num item de união heterogênea (catálogo
// oficial vs. formato legado do Menu) sem `any` — string quando o item
// carrega o campo, `undefined` quando não (nunca inventa).
export function ingredientesDoItem(it: unknown): string | undefined {
  if (it && typeof it === "object" && "ingredients" in it) {
    const v = (it as { ingredients?: unknown }).ingredients;
    return typeof v === "string" ? v : undefined;
  }
  return undefined;
}

// Se um item bate a busca por texto (nome OU ingredientes). Função solta
// (não `.filter()` encadeado) porque `cfg.data` é uma união de 7 formatos de
// produto diferentes — o TypeScript perde o tipo específico do elemento ao
// encadear `.filter()` sobre essa união (mas preserva bem em `.map()`), então
// a lista renderizada usa `.map()` sempre e só decide null/render aqui.
export function itemBateBusca(it: { name: string; ingredients?: string }, termoNorm: string): boolean {
  if (!termoNorm) return true;
  if (norm(it.name).includes(termoNorm)) return true;
  const ing = ingredientesDoItem(it);
  return !!ing && norm(ing).includes(termoNorm);
}

// Busca de bairro do checkout: sempre sobre `neighborhoods` vindo do menu
// (mesma fonte do Admin — nunca uma lista paralela hardcoded). Query vazia
// devolve todos, na ordem do Admin (útil ao focar o campo com busca em
// branco). Com texto, normaliza acento/caixa/espaços extras só para
// comparar (nunca muda nome/taxa reais) e prioriza quem COMEÇA com o termo
// antes de quem só CONTÉM o termo em outra posição — `.sort` é estável, então
// a ordem do Admin é preservada dentro de cada grupo.
export function filtrarBairros<T extends { name: string }>(neighborhoods: T[], query: string): (T & { i: number })[] {
  const termoNorm = norm(query.trim().replace(/\s+/g, " "));
  return neighborhoods
    .map((b, i) => ({ ...b, i }))
    .filter((b) => norm(b.name).includes(termoNorm))
    .sort((a, b) => {
      if (!termoNorm) return 0;
      const aPrefix = norm(a.name).startsWith(termoNorm) ? 0 : 1;
      const bPrefix = norm(b.name).startsWith(termoNorm) ? 0 : 1;
      return aPrefix - bPrefix;
    });
}

export function catalogParaListagem(p: {
  id: string;
  available: boolean;
  name: string;
  priceCents: number;
  sizes?: { code: string; priceCents: number }[];
  flavors?: { name: string; available: boolean }[];
  addOnGroup?: { max: 1; options: { id: string; label: string; priceCents: number; available: boolean }[] };
  ingredients?: string;
}): {
  id: string;
  name: string;
  price: number;
  available: boolean;
  sizes?: { code: string; price: number }[];
  flavors?: string[];
  addOnGroup?: { max: 1; options: { id: string; label: string; price: number; available: boolean }[] };
  ingredients?: string;
} {
  return {
    id: p.id,
    name: p.name,
    price: p.priceCents / 100,
    available: p.available,
    ...(p.sizes ? { sizes: p.sizes.map((s) => ({ code: s.code, price: s.priceCents / 100 })) } : {}),
    ...(p.flavors && p.flavors.length > 0 ? { flavors: p.flavors.filter((f) => f.available).map((f) => f.name) } : {}),
    ...(p.addOnGroup
      ? { addOnGroup: { max: 1 as const, options: p.addOnGroup.options.map((o) => ({ id: o.id, label: o.label, price: o.priceCents / 100, available: o.available })) } }
      : {}),
    // Só produtos de composição fixa (Hambúrguer, Macarronada) carregam este
    // campo na fonte (ver officialMenu2026.ts) — Bebidas/Sucos/Vitaminas nunca
    // têm `ingredients` definido lá, então aqui continuam sem descrição
    // nenhuma (nunca inventada nesta camada, só repassada quando já existe).
    ...(p.ingredients ? { ingredients: p.ingredients } : {}),
  };
}

// Regra central de seleção de sabor, compartilhada pela pizza normal (até 2
// sabores, o 2º vira meio a meio), pela mini-pizza e pelo calzone (1 sabor
// só, travado por singleFlavor). Mora em @/lib/pizzaSabores para ser a MESMA
// função usada também pela edição de pedido do cliente (/pedido/editar/[id]),
// que antes mantinha uma cópia divergente; re-exportada aqui porque esta
// página é o consumidor histórico da regra.
export { nextFlavorSelection };

// Resolve a seleção de pizza normal (tamanho + 1/2 sabores + borda, os
// mesmos já escolhidos pela UI hoje por nome) para os IDs estáveis do
// catálogo oficial (Fase 2, GET /api/cardapio -> menu.pizzaCatalog) — puro,
// sem nenhuma chamada de rede. Nunca inventa nem "corrige" nada: se o
// catálogo ainda não carregou, ou qualquer nome não bate com um ID
// conhecido (ex.: cardápio mudou entre a carga da tela e o clique), devolve
// undefined — o item cai no formato 100% legado (name/detail), exatamente
// o comportamento de antes desta etapa, nunca bloqueia adicionar à sacola.
export function resolverPizzaSelectionIds(
  pizzaCatalog: PizzaCatalog | undefined,
  sizeCode: string,
  flavor1: string,
  flavor2: string | null,
  borderLabel: string | null,
  addOnLabels: readonly string[] = []
): { sizeId: string; flavorIds: string[]; borderId?: string; addOnIds?: string[] } | undefined {
  if (!pizzaCatalog) return undefined;
  const size = pizzaCatalog.sizes.find((s) => s.code === sizeCode);
  if (!size) return undefined;
  const flavorNames = [flavor1, ...(flavor2 ? [flavor2] : [])];
  const flavorIds: string[] = [];
  for (const name of flavorNames) {
    const flavor = pizzaCatalog.flavors.find((f) => f.name === name);
    if (!flavor) return undefined;
    flavorIds.push(flavor.id);
  }
  let borderId: string | undefined;
  if (borderLabel) {
    const border = pizzaCatalog.borders.find((b) => b.label === borderLabel);
    if (!border) return undefined;
    borderId = border.id;
  }
  const addOnIds: string[] = [];
  for (const label of addOnLabels) {
    const addOn = pizzaCatalog.addOns.find((a) => a.label === label);
    if (!addOn) return undefined;
    addOnIds.push(addOn.id);
  }
  return {
    sizeId: size.id,
    flavorIds,
    ...(borderId ? { borderId } : {}),
    ...(addOnIds.length > 0 ? { addOnIds } : {}),
  };
}

// Preço local (só para EXIBIÇÃO — o servidor sempre recalcula do zero a
// partir de pizzaSelection, nunca confia neste valor) de uma pizza normal
// (1/2 sabores + borda opcional + adicionais opcionais) no tamanho
// escolhido — mesma regra do motor nativo (@/lib/pricing/pizzaEngine):
// meio a meio entre categorias diferentes cobra 50% de cada sabor; na mesma categoria mantém o maior preço; borda e
// adicionais são somados depois. Devolve `undefined` quando o catálogo
// ainda não carregou ou algum nome não bate com um sabor/borda/adicional
// válido para este tamanho (ex.: sabor Especial + MINI) — o chamador cai
// para "preço indisponível" (nunca inventa um número).
export function precoPizzaLocalCents(
  pizzaCatalog: PizzaCatalog | undefined,
  sizeCode: string,
  flavor1: string,
  flavor2: string | null,
  borderLabel: string | null,
  addOnLabels: readonly string[] = []
): number | undefined {
  if (!pizzaCatalog) return undefined;
  const flavor1Entry = pizzaCatalog.flavors.find((f) => f.name === flavor1);
  const preco1 = flavor1Entry?.pricesBySizeCode[sizeCode as "P" | "M" | "G" | "F" | "MINI"];
  if (preco1 === undefined) return undefined;
  let base = preco1;
  if (flavor2) {
    const flavor2Entry = pizzaCatalog.flavors.find((f) => f.name === flavor2);
    const preco2 = flavor2Entry?.pricesBySizeCode[sizeCode as "P" | "M" | "G" | "F" | "MINI"];
    if (preco2 === undefined) return undefined;
    base = flavor1Entry?.category !== flavor2Entry?.category
      ? Math.round((preco1 + preco2) / 2)
      : Math.max(preco1, preco2);
  }
  let total = base;
  if (borderLabel) {
    const border = pizzaCatalog.borders.find((b) => b.label === borderLabel);
    if (!border) return undefined;
    total += border.pricesBySizeCode[sizeCode as "P" | "M" | "G" | "F"];
  }
  for (const label of addOnLabels) {
    const addOn = pizzaCatalog.addOns.find((a) => a.label === label);
    if (!addOn) return undefined;
    total += addOn.pricesBySizeCode[sizeCode as "P" | "M" | "G" | "F"];
  }
  return total;
}

// Menor preço entre os sabores disponíveis de um tamanho — usado para
// exibir "A partir de R$X" no seletor de tamanho antes de escolher sabor.
// `undefined` quando o catálogo ainda não carregou ou nenhum sabor
// disponível tem preço para este tamanho (nunca deveria acontecer com o
// cardápio oficial, mas nunca inventa um número nesse caso).
export function precoMinimoPorTamanho(pizzaCatalog: PizzaCatalog | undefined, sizeCode: string): number | undefined {
  if (!pizzaCatalog) return undefined;
  const precos = pizzaCatalog.flavors
    .filter((f) => f.available)
    .map((f) => f.pricesBySizeCode[sizeCode as "P" | "M" | "G" | "F" | "MINI"])
    .filter((p): p is number => p !== undefined);
  if (precos.length === 0) return undefined;
  return Math.min(...precos);
}

// Resolve a seleção de um produto simples configurável (Calzone, Macarronada,
// Pastel de Forno, Pastel de Feira, sucos) para os IDs estáveis do catálogo
// oficial 2026 (GET /api/cardapio -> menu.catalog) — puro, sem nenhuma
// chamada de rede. Mesma regra de resolverPizzaSelectionIds: catálogo
// ausente ou nome sem correspondência devolve undefined, e o item cai no
// formato 100% legado.
//
// Busca em `todosOsProdutos(catalog)` — todas as seções do catálogo
// (lanches, calzone, macarronadas, pastelForno, hamburgueres, sucos,
// vitaminas, bebidas) achatadas numa lista só (ver
// @/lib/catalog/simpleProducts) — nunca uma seção fixa: cada produto tem sua
// identidade comercial própria (Calzone não é mais um "lanche" no catálogo
// oficial, por exemplo), e a busca por nome não deve presumir em qual seção
// ele mora.
//
// ZERO acoplamento por nome além disso: uma vez encontrado o produto,
// tamanho e sabor são lidos direto de `produto.sizes`/`produto.flavors`, já
// filtrados pelo servidor conforme a `strategy` daquele produto. Sabor de
// Calzone/Pastel de Forno/Pastel de Feira é resolvido contra a lista oficial
// DAQUELE produto (`produto.flavors`) — nunca contra a lista de sabores de
// pizza, que é uma lista comercial diferente.
export function resolverSimpleSelectionIds(
  catalog: SimpleCatalog | undefined,
  productName: string,
  opts: { sizeCode?: string; flavorName?: string; milk?: "com" | "sem"; addOnLabel?: string }
): { productId: string; sizeId?: string; flavorId?: string; milk?: "com" | "sem"; addOnId?: string } | undefined {
  if (!catalog) return undefined;
  const produto = todosOsProdutos(catalog).find((p) => p.name === productName);
  if (!produto) return undefined;

  if (opts.milk !== undefined) return { productId: produto.id, milk: opts.milk };

  if (opts.sizeCode !== undefined) {
    const size = produto.sizes?.find((s) => s.code === opts.sizeCode);
    if (!size) return undefined;
    // `addOnLabel` é opcional mesmo quando o produto tem addOnGroup (ex.:
    // Macarronada sem Bacon nem Ovo é uma escolha válida) — só resolve
    // quando o cliente escolheu um dos dois.
    if (opts.addOnLabel !== undefined) {
      const opcao = produto.addOnGroup?.options.find((o) => o.label === opts.addOnLabel);
      if (!opcao) return undefined;
      return { productId: produto.id, sizeId: size.id, addOnId: opcao.id };
    }
    return { productId: produto.id, sizeId: size.id };
  }

  if (opts.flavorName !== undefined) {
    const flavor = produto.flavors?.find((f) => f.name === opts.flavorName);
    if (!flavor) return undefined;
    return { productId: produto.id, flavorId: flavor.id };
  }

  return { productId: produto.id };
}

// Pagamento misto (Pix + Dinheiro): mesma string canônica já validada no
// backend/WhatsApp ("Pix (R$ X,XX) + Dinheiro (R$ Y,YY)"), ver src/lib/bot.ts
// (temPixNoPagamento/temDinheiroNoPagamento/valorPixEsperado/valorDinheiroEsperado).
// O parse, a validação e a montagem da string vivem em src/lib/pagamentoComposto.ts
// — módulo puro compartilhado com o checkout, a edição do pedido e o servidor,
// para que exista uma única gramática de pagamento composto no projeto.
const parseValorInput = (v: string): number => {
  const valor = parseValorMonetario(v);
  return valor === null ? NaN : valor;
};

// Sistema inicial de ícones do fluxo público, reaproveitável em qualquer tela
// (bottom nav, categorias, símbolos de ação). Sem biblioteca externa — só emoji.
const ICONS = {
  inicio: "🏠",
  sacola: "🛒",
  pedido: "🧾",
  pizza: "🍕",
  lanche: "🍔",
  macarronada: "🍝",
  bebidas: "🥤",
  sucos: "🧃",
  entrega: "🛵",
  retirada: "🏪",
  consumoLocal: "🍽️",
  pagamento: "💰",
  pix: "⚡",
  cartao: "💳",
  dinheiro: "💵",
  misto: "🔀",
  remover: "✕",
  adicionar: "➕",
  check: "✓",
  alerta: "⚠️",
  vazio: "🛒",
  busca: "🔍",
  editar: "✎",
  relogio: "🕐",
  localizacao: "📍",
  pessoa: "👤",
  nota: "📝",
} as const;

// Banco de ilustrações leves (src/lib/cardapioVisuals.tsx) já aplicado em:
// sacola vazia (sc-cart), categoria sem itens (sc-list) e aguardando Pix
// (sc-done). "Pedido enviado" já usa o mesmo padrão nativamente (check grande
// + título + texto) e não foi tocado para preservar a copy já validada.
// Seguem só mapeados para uso futuro (evitar aumentar risco deste patch):
// pedido em preparo / saiu para entrega (STATUS_PEDIDO_LABEL), cardápio
// vazio e erro de carregamento — este último some no fallback isolado de
// `CardapioPage` (fora do <style>{CSS}</style> de PublicCardapio).

// Definidos fora de PublicCardapio (nunca dentro do corpo do componente):
// componentes recriados a cada render perderiam estado interno a cada
// re-render do pai — aqui nenhum dos dois tem estado próprio, mas mantê-los
// como closures locais ainda paga o custo de uma nova identidade de função
// (e de componente) a cada render, sem necessidade.
function PizzaCtx({ badge, txt, dots }: { badge: string; txt: string; dots: { cls: string }[] }) {
  return badge ? (
    <div className="pizza-ctx"><span className="pc-badge">{badge}</span><span className="pc-txt" dangerouslySetInnerHTML={{ __html: txt }} />{dots.length > 0 && <span className="pizza-dots">{dots.map((d, i) => <span key={i} className={`pd ${d.cls}`} />)}</span>}</div>
  ) : null;
}
function CategoryFigure({ food, children }: { food: string; children: React.ReactNode }) {
  return (
    <span className={food === "bebida" ? "pilot-category-figure pilot-drink-stack" : "pilot-category-figure"}
      data-food={food} aria-hidden="true">
      {food === "bebida" ? [
        { name: "fanta-uva", position: "left" }, { name: "guarana-antarctica", position: "right" }, { name: "coca-cola", position: "front" },
      ].map(({ name, position }) => (
        <Image key={name} className="pilot-drink-mini" data-position={position} src={`/cardapio/ilustracoes/home/${name}.webp`}
          width={44} height={44} alt="" loading="lazy" decoding="async" unoptimized draggable={false} onError={(e) => { e.currentTarget.hidden = true; }} />
      )) : (
        <Image className="pilot-category-art" src={`/cardapio/ilustracoes/home/${food}.webp`} width={128} height={128}
          alt="" loading="lazy" decoding="async" unoptimized draggable={false} onError={(e) => { e.currentTarget.hidden = true; }} />
      )}
      <span className="pilot-category-fallback">{children}</span>
    </span>
  );
}

function MenuIllustration({ id, extra, fallback }: { id?: string; extra?: boolean; fallback?: string }) {
  const src = menuIllustration(id);
  if (!src) return fallback ? <div className="menu-illustration-fallback" aria-hidden="true">{fallback}</div> : null;
  const size = extra ? 48 : 50;
  return (
    <Image className={extra ? "menu-illustration menu-illustration-extra" : "menu-illustration"}
      src={src} alt="Imagem ilustrativa" width={size} height={size} loading="lazy" decoding="async" unoptimized
      onError={(e) => { e.currentTarget.hidden = true; }} />
  );
}

function TopBack({ onClick, title }: { onClick: () => void; title?: string }) {
  return (
    <div className="top-back">
      <button type="button" onClick={onClick} aria-label="Voltar"><ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></button>
      {title && <span className="top-back-title">{title}</span>}
    </div>
  );
}

export function PublicCardapio({ menu, atualizarMenu }: { menu: MenuType; atualizarMenu?: () => void }) {
  // Tema compartilhado com o resto do site (localStorage['chefebot-theme']):
  // Light por padrão, Dark só por escolha explícita — nunca hardcoded aqui.
  const { theme, setTheme } = useTheme();
  const [screen, setScreen] = useState("sc-start");
  // Cara de app: só o meio rola; guarda onde parou em cada tela.
  const conteudoRef = useRef<HTMLElement | null>(null);
  const rolagemPorTela = useRef<Record<string, number>>({});
  const telaAtualRef = useRef(screen);
  telaAtualRef.current = screen;
  const [previousStepBeforeCart, setPreviousStepBeforeCart] = useState<string | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const produtosContador = useMemo(() => {
    const produtos = menu.catalog ? todosOsProdutos(menu.catalog) : [];
    return { porId: new Map(produtos.map(p => [p.id, p])), porNome: new Map(produtos.map(p => [p.name, p])) };
  }, [menu.catalog]);
  function linhaContavel(linha: CartItem) {
    const produto = (linha.simpleSelection?.productId ? produtosContador.porId.get(linha.simpleSelection.productId) : undefined)
      ?? produtosContador.porNome.get(linha.name);
    return linhaAceitaContador(linha, produto);
  }
  function indiceContador(item: { id?: string; name: string }) {
    const produto = (item.id ? produtosContador.porId.get(item.id) : undefined) ?? produtosContador.porNome.get(item.name);
    if (produto && !produtoAceitaContador(produto)) return -1;
    return cart.findIndex(linha => linhaContavel(linha) && mesmaLinhaContavel(linha, item));
  }
  function quantidadeContador(item: { id?: string; name: string }) {
    return cart[indiceContador(item)]?.qty ?? 0;
  }
  const premioCarregado = useRef(false);
  const premioMontado = useRef(false);
  useEffect(() => {
    premioMontado.current = true;
    return () => { premioMontado.current = false; };
  }, []);
  useEffect(() => {
    // Sem referência não há chamada adicional para clientes existentes.
    let raw: string | null;
    try { raw = localStorage.getItem(PREMIO_CARRINHO); } catch { return; }
    if (!raw || !menu.pizzaCatalog || premioCarregado.current) return;
    premioCarregado.current = true;
    void (async () => {
      try {
        const ref = JSON.parse(raw) as ReferenciaPremio;
        const resposta = await fetchCliente("/api/cliente/ranking3", { cache: "no-store" });
        if (!resposta.ok || !premioMontado.current) return;
        const dados = await resposta.json();
        // Uma resposta 500 pode vir DEPOIS da reserva. Não apagar a tentativa
        // estável: o mesmo carrinho pode recuperar o pedido sem novo resgate.
        if (dados.premios.some((p: { id: string; estado: string }) => p.id === ref.id && p.estado === "associado")) return;
        const item = validarReferenciaPremio(ref, dados.premios, menu.pizzaCatalog!);
        if (!item) { localStorage.removeItem(PREMIO_CARRINHO); return; }
        setCart((atual) => atual.some((i) => i.premioRanking?.id === ref.id) ? atual : [...atual.filter((i) => !i.premioRanking), { ...item, detail: item.detail ?? "", emoji: "🎁", premioRanking: ref }]);
      } catch { /* Rede/storage: direito permanece no servidor. */ }
    })();
  }, [menu.pizzaCatalog]);
  const [sending, setSending] = useState(false);
  const envioEmCurso = useRef(false);
  const tentativaCheckout = useRef<Tentativa | null>(null);
  const [envioCheckoutIncerto, setEnvioCheckoutIncerto] = useState(false);
  // Resgate de fidelidade (Etapa 5): reserva feita na Área do Cliente
  // (/cliente), repassada via sessionStorage. Só aplica o desconto se ainda
  // não expirou — o servidor sempre revalida de novo no POST /api/pedido-app,
  // isso aqui é só para refletir o mesmo valor na tela antes de enviar.
  const [resgatePontos, setResgatePontos] = useState<{ resgateId: string; valorDescontoMaximo: number; expiraEm: string } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const raw = sessionStorage.getItem("cf_resgate_pontos");
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.resgateId && typeof parsed.valorDescontoMaximo === "number" && parsed.expiraEm && new Date(parsed.expiraEm).getTime() > agoraEmMs()) {
          setResgatePontos(parsed);
        } else {
          sessionStorage.removeItem("cf_resgate_pontos");
        }
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Presente da Jornada do Chef reservado na Área do Cliente (/cliente/jornada),
  // repassado via referência local persistente (localStorage — ver
  // recompensaJornadaCarrinho.ts). A referência carrega só recompensaId +
  // escolha de sabor — nunca é a fonte de verdade do produto/preço (o servidor
  // sempre rematerializa do snapshot da recompensa no POST /api/pedido-app).
  //
  // O item grátis só entra no carrinho DEPOIS de a API autenticada confirmar
  // que a reserva continua de pé no servidor — nunca um item-presente
  // "fantasma". Se o servidor disser que a reserva não existe mais
  // (resgatada/cancelada/expirada), a referência é limpa e nada é injetado.
  // A referência NÃO é consumida na injeção: ela vive enquanto a reserva
  // viver, para o item ser rematerializado mesmo depois de fechar/reabrir o
  // navegador (o rascunho da sacola é por aba). Duplicação é impossível: a
  // injeção é idempotente por recompensaJornadaId, e remover o item da sacola
  // limpa a referência junto (nunca reinjeta sozinho).
  useEffect(() => {
    migrarReferenciaLegada(sessionStorage, localStorage);
    const referencia = lerReferenciaRecompensa(localStorage);
    if (!referencia) return;
    const recompensaId = referencia.recompensaId;
    const escolha = referencia.escolha;

    (async () => {
      try {
        const res = await fetchCliente("/api/cliente/jornada-chef", { cache: "no-store" });
        // Sem sessão/erro transitório: não injeta nem apaga a referência — a
        // próxima carga tenta de novo e o servidor revalida tudo no POST.
        if (!res.ok) return;
        const data = await res.json();
        const reservada = (data?.recompensasReservadas || []).find(
          (r: { recompensaId: string; reservaPedidoId?: string }) => r.recompensaId === recompensaId && !r.reservaPedidoId
        );
        if (!reservada) {
          limparReferenciaRecompensa(localStorage);
          return;
        }
        let nomeExibicao = reservada.produtoNome || referencia.produtoNome || "Presente da Jornada do Chef";
        const detalheExibicao = escolha?.sabor || "";
        if (reservada.tipo === "pizza" && reservada.pizza) nomeExibicao = `Pizza ${reservada.pizza.tamanho}`;
        setCart((atual) => {
          if (atual.some((it) => it.recompensaJornadaId === recompensaId)) return atual;
          return [
            ...atual,
            {
              emoji: "🎁",
              kind: "simple" as const,
              name: nomeExibicao,
              detail: detalheExibicao,
              price: 0,
              qty: 1,
              recompensaJornadaId: recompensaId,
              ...(escolha ? { recompensaEscolha: escolha } : {}),
            },
          ];
        });
      } catch {}
    })();
  }, []);

  const [size, setSize] = useState<string | null>(null);
  const [sizePrice, setSizePrice] = useState(0);
  const [f1, setF1] = useState<string | null>(null);
  const [f2, setF2] = useState<string | null>(null);
  const [border, setBorder] = useState<string | null>(null);
  const [borderPrice, setBorderPrice] = useState(0);
  // Adicionais de pizza (Fase — cardápio oficial 2026): multi-seleção por
  // ID, nunca por nome (o mesmo rótulo nunca aparece duas vezes na lista
  // oficial, então guardar o `id` já impede duplicidade por construção —
  // ver toggleAddOn). Ausente/vazio em MINI (nunca oferecido) e no caminho
  // 100% legado (catálogo ausente).
  const [addOnIds, setAddOnIds] = useState<string[]>([]);
  const [flavorModalOpen, setFlavorModalOpen] = useState(false);
  // Busca dentro do modal de sabores — filtra por nome OU ingredientes (ver
  // ingredientesDoSabor). Some sozinha quando o modal fecha, pra não filtrar
  // silenciosamente a próxima abertura.
  const [flavorSearchQuery, setFlavorSearchQuery] = useState("");
  const [homeFlavor, setHomeFlavor] = useState("");
  useEffect(() => {
    const query = flavorSearchQuery.trim();
    if (!flavorModalOpen || query.length < 2) return;
    const timer = setTimeout(() => trackBehavior("search_used", { source: "cardapio", screen: "flavor-modal", queryLength: query.length }), 600);
    return () => clearTimeout(timer);
  }, [flavorSearchQuery, flavorModalOpen]);
  // Reseta durante a renderização (não em efeito) ao detectar que o modal
  // fechou — padrão recomendado pelo React pra "resetar estado quando algo
  // muda", sem o round-trip extra de um useEffect.
  const [prevFlavorModalOpen, setPrevFlavorModalOpen] = useState(flavorModalOpen);
  if (flavorModalOpen !== prevFlavorModalOpen) {
    setPrevFlavorModalOpen(flavorModalOpen);
    if (!flavorModalOpen) setFlavorSearchQuery("");
  }
  const [plan, setPlan] = useState<{ total: number; current: number; openEnded: boolean }>({ total: 0, current: 0, openEnded: false });
  const [listCat, setListCat] = useState<"lanche" | "macarronada" | "bebida" | "suco" | "hamburguer" | "pastelForno" | "vitamina">("lanche");
  // Busca da tela "sc-list" (Lanches/Hambúrguer/Bebidas/Sucos/etc.) — mesma
  // regra da busca de sabores: reseta ao trocar de categoria, nunca filtra
  // silenciosamente a lista seguinte.
  const [listSearchQuery, setListSearchQuery] = useState("");
  useEffect(() => {
    const query = listSearchQuery.trim();
    if (query.length < 2) return;
    const timer = setTimeout(() => trackBehavior("search_used", { source: "cardapio", screen: "sc-list", categoryId: listCat, queryLength: query.length }), 600);
    return () => clearTimeout(timer);
  }, [listSearchQuery, listCat]);
  const [homeListName, setHomeListName] = useState("");
  // Upsell contextual de bebida: rastreia o tipo do último item adicionado e
  // se o cliente já ignorou a sugestão nesta compra (reseta só em resetAll()).
  const [macarronadaPendente, setMacarronadaPendente] = useState<{
    name: string;
    price: number;
    sizes?: { code: string; price: number }[];
    addOnGroup?: { max: 1; options: { id: string; label: string; price: number; available: boolean }[] };
  } | null>(null);
  // Tamanho já escolhido, aguardando a escolha opcional de Bacon/Ovo (nunca
  // os dois — ver addOnGroup) antes de ir para a sacola.
  const [macarronadaSizeEscolhido, setMacarronadaSizeEscolhido] = useState<{ code: string; price: number } | null>(null);
  const [sucoPendente, setSucoPendente] = useState<{ name: string; price: number } | null>(null);
  const [delType, setDelType] = useState<"delivery" | "retirada" | "dine_in" | null>(null);
  // O mapa pode publicar ou remover áreas numa consulta ao vivo. Guardar
  // um índice trocaria silenciosamente o bairro de uma sacola já aberta.
  const [bairroNome, setBairroNome] = useState("");
  const indiceBairro = bairroNome ? menu.neighborhoods.findIndex(b => b.name === bairroNome) : -1;
  const bairroIdx = indiceBairro < 0 ? "" : String(indiceBairro);
  const setBairroIdx = (idx: string) => setBairroNome(idx === "" ? "" : menu.neighborhoods[Number(idx)]?.name ?? "");
  const gpsEstrito = gpsCheckoutObrigatorio();
  const gpsObrigatorio = gpsEstrito || process.env.NEXT_PUBLIC_CHEFE_CHECKOUT_GPS_OBRIGATORIO === "1";
  const gpsProva = useRef<{token:string; validade:number; bairro:string} | null>(null);
  const [gpsModal, setGpsModal] = useState<EstadoGps>("fechado");
  const [gpsTremida, setGpsTremida] = useState(0);
  const [gpsAvisoRepetido, setGpsAvisoRepetido] = useState(false);
  const [gpsChromeIos, setGpsChromeIos] = useState(false);
  const [gpsRecuperacao, setGpsRecuperacao] = useState<RetomadaGps | null>(null);
  const [gpsTentativaFalhou, setGpsFalhou] = useState(false);
  const gpsRepeticoes = useRef(0);
  const gpsAindaValido = (bairro: string) => gpsProva.current?.bairro === bairro && gpsProva.current.validade > Date.now();
  const [oferecerPinoManual, setOferecerPinoManual] = useState(false);
  const [gpsDisponivel, setGpsDisponivel] = useState<boolean | null>(null);
  const [gpsNota, setGpsNota] = useState("");
  const [gpsEmBusca, setGpsEmBusca] = useState(false);
  const [bairroGpsConfirmado, setBairroGpsConfirmado] = useState(false);
  const [mapaConfirmado, setMapaConfirmado] = useState<string | null>(null);
  const [casaEntrega, setCasaEntrega] = useState<CasaEntrega | null>(null);
  const [casaEscolha, setCasaEscolha] = useState<CasaEntrega | false | null>(null);
  const casaConferindo=useRef(false);
  const casaDireto=gpsEstrito&&mesmaCasa(casaEscolha,casaEntrega);
  const [memoriaEnderecoTipo,setMemoriaEnderecoTipo]=useState<TipoMemoriaEndereco|null>(null);
  const [ultimoEhCasa,setUltimoEhCasa]=useState(false);
  const [nomeMinhaCasa,setNomeMinhaCasa]=useState<boolean|null>(null);
  const [casaOcupada, setCasaOcupada] = useState(false);
  const [validandoCamposCasa, setValidandoCamposCasa] = useState(false);
  const casaRevisao = useRef(0);
  useEffect(() => {
    if (!gpsEstrito) {
      queueMicrotask(() => {
        try { setCasaEntrega(lerCasaEntrega(window.localStorage)); } catch {}
      });
      return;
    }
    if (screen !== "sc-start" && (delType !== "delivery" || screen !== "sc-delivery")) return;
    const abort = new AbortController();
    const revisao = casaRevisao.current;
    void fetchCliente("/api/cliente/ultimo-endereco", { cache: "no-store", signal: abort.signal })
      .then(async r => {
        if (abort.signal.aborted || casaRevisao.current !== revisao) return;
        if (r.status===401) {
          const anterior=ultimoEnderecoDispositivo(localStorage);
          setMemoriaEnderecoTipo("dispositivo");setCasaEntrega(anterior?.endereco??null);setUltimoEhCasa(anterior?.minhaCasa??false);
          return;
        }
        if(!r.ok){setMemoriaEnderecoTipo(null);setCasaEntrega(null);setUltimoEhCasa(false);return}
        const salvo=validarUltimoEndereco((await r.json()).ultimo);
        if(!abort.signal.aborted&&casaRevisao.current===revisao){setMemoriaEnderecoTipo("conta");setCasaEntrega(salvo?.endereco??null);setUltimoEhCasa(salvo?.minhaCasa??false)}
      }).catch(()=>{if(!abort.signal.aborted&&casaRevisao.current===revisao){setMemoriaEnderecoTipo(null);setCasaEntrega(null);setUltimoEhCasa(false)}});
    return () => abort.abort();
  }, [gpsEstrito, delType, screen]);
  const [marcandoPinoEntrega, setMarcandoPinoEntrega] = useState(false);
  const [pinoInicialAproximado, setPinoInicialAproximado] = useState(false);
  const [mapaSemArea, setMapaSemArea] = useState(false);
  const [centroPinoManual, setCentroPinoManual] = useState<{ lat: number; lng: number } | null>(null);
  const pontoGpsEntrega = useRef<PinoCheckout | null>(null);
  const pinoConfirmadoCheckout = useRef<PinoConfirmadoCheckout | null>(null);
  const [comprovanteMapa, setComprovanteMapa] = useState<string | null>(null);
  const [cooperarComMapa, setCooperarComMapa] = useState(false);
  const [enderecoAberto, setEnderecoAberto] = useState(false);
  const enderecoIsolado = screen === "sc-delivery" && delType === "delivery";
  const pedeLocalizacao = !marcandoPinoEntrega && (!enderecoAberto || gpsEstrito && !gpsProva.current);
  const gpsPedido = useRef({ id: 0 });
  const tentativasMedicao = useRef<ReturnType<typeof criarMedicaoTentativasEntrega> | null>(null);
  const medicaoTentativas=useCallback(()=>tentativasMedicao.current??=criarMedicaoTentativasEntrega((...args)=>fetch(...args)),[]);
  const analyticsVisita = useRef<ReturnType<typeof criarMedicaoLocalizacao> | null>(null);
  const gpsSugestaoAplicada = useRef<{bairro:string; rua:string} | null>(null);
  const medirLocalizacao = useCallback((evento: EventoLocalizacaoCheckout) => {
    const atual = analyticsVisita.current ??= criarMedicaoLocalizacao((...args) => fetch(...args));
    void atual.enviar(evento);
  }, []);
  useEffect(() => {
    if (screen === "sc-delivery" && delType === "delivery") { medirLocalizacao("abriu"); if(gpsEstrito)void medicaoTentativas().enviar("abriu"); }
  }, [screen, delType, medirLocalizacao,gpsEstrito,medicaoTentativas]);

  useEffect(() => {
    if (screen !== "sc-delivery" || delType !== "delivery") return;
    const c = new AbortController();
    const pedido = gpsPedido.current;
    const tempo = setTimeout(() => { c.abort(); setGpsDisponivel(false); }, 5000);
    void fetch("/api/localizacao-endereco", { credentials: "omit", cache: "no-store", signal: c.signal })
      .then(r => { if (!c.signal.aborted) setGpsDisponivel(r.ok); })
      .catch(() => { if (!c.signal.aborted) setGpsDisponivel(false); })
      .finally(() => clearTimeout(tempo));
    return () => { clearTimeout(tempo); c.abort(); pedido.id++; setGpsDisponivel(null); setGpsEmBusca(false); setGpsNota(""); setMarcandoPinoEntrega(false); };
  }, [screen, delType]);

  // Combobox pesquisável de bairro (objetivo 7): `bairroQuery` é o texto
  // digitado/exibido no campo, `bairroDropdownOpen` controla a lista. A
  // regra de negócio não muda — `bairroIdx` continua sendo a única fonte de
  // verdade pra taxa/payload, só é setado quando o cliente escolhe uma
  // opção válida da lista (nunca por texto livre).
  const [bairroQuery, setBairroQuery] = useState("");
  const [bairroDropdownOpen, setBairroDropdownOpen] = useState(false);
  const [rua, setRua] = useState("");
  // Autocomplete de rua com memória universal (objetivo 8): sugestões vêm
  // de /api/enderecos/ruas (Redis, ver src/lib/ruasConhecidas.ts). Puramente
  // aditivo — se a busca falhar ou não haver sugestão, o campo segue como
  // digitação livre normal.
  const [ruaSugestoes, setRuaSugestoes] = useState<string[]>([]);
  const [ruaDropdownOpen, setRuaDropdownOpen] = useState(false);
  const ruaDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bairroInputRef = useRef<HTMLInputElement | null>(null);
  // `isCoarsePointer` restringe a busca de bairro ativando o modo mobile
  // (dock ausente + sticky) a telas de toque de verdade (matchMedia
  // pointer:coarse), nunca desktop com janela estreita.
  const [isCoarsePointer] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  const [viewportAlturaVisivel, setViewportAlturaVisivel] = useState<number | null>(null);
  // Altura real do stepper fixo (Itens/Sacola/Entrega/Pagar), medida via
  // ResizeObserver — usada como offset do buscador de bairro sticky (nunca
  // um número mágico fixo: a barra muda de altura por tema/fonte/idioma).
  // 46 é só o fallback inicial, igual ao padding-top já usado em `.wrap`.
  const stepsRef = useRef<HTMLDivElement | null>(null);
  const [stepsHeight, setStepsHeight] = useState(46);
  const [nome, setNome] = useState("");
  const [payment, setPayment] = useState<string | null>(null);
  const [troco, setTroco] = useState("");
  const [telefone, setTelefone] = useState("");
  // Vínculo com o WhatsApp via token do link (?t=): o navegador só conhece o
  // token opaco e os 4 últimos dígitos — o phone completo fica no servidor.
  const [waToken, setWaToken] = useState<string | null>(null);
  const [waFinal, setWaFinal] = useState("");
  // Vínculo automático do token é a fonte principal enquanto ativo — só deixa
  // de valer se o cliente pedir explicitamente para usar outro WhatsApp.
  const [usarOutroWhatsapp, setUsarOutroWhatsapp] = useState(false);
  const vinculoWhatsappAtivo = !!waFinal && !usarOutroWhatsapp;
  const [numero, setNumero] = useState("");
  const [referencia, setReferencia] = useState("");
  const [observacao, setObservacao] = useState("");
  const [toast, setToast] = useState("");
  const [pedidoConfirmado, setPedidoConfirmado] = useState<PedidoConfirmadoCliente | null>(null);
  const [conviteRankingPedido, setConviteRankingPedido] = useState(false);
  const conviteRankingPagamentoAvaliadoRef = useRef<string | null>(null);
  const [statusPedidoConfirmado, setStatusPedidoConfirmado] = useState<PedidoConfirmadoStatus>("novo");
  const [statusPixCliente, setStatusPixCliente] = useState<PagamentoPixClienteStatus>("aguardando_pix");
  // Prévias fictícias da tela final (?pixExemplo=1|pixpago|dinheiro|cartao|cartaopago|misto|mistopago|mistototal), mistototal = misto total pago (Pix + dinheiro), cartaopago = cartão confirmado/pago,
  // SÓ em desenvolvimento local: monta o bilhete com dados de exemplo, sem
  // enviar pedido, sem gravar nada e sem gerar cobrança. Em produção não existe.
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    let exemplo = "";
    try {
      exemplo = new URLSearchParams(window.location.search).get("pixExemplo") || "";
    } catch { return; }
    if (!["1", "pixpago", "dinheiro", "cartao", "cartaopago", "misto", "mistopago", "mistototal"].includes(exemplo)) return;
    // Prévia fictícia só de desenvolvimento: montar o exemplo de uma vez.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNome("Cliente Exemplo");
    setPayment(exemplo === "dinheiro" ? "Dinheiro" : exemplo === "cartao" || exemplo === "cartaopago" ? "Cartao" : exemplo === "misto" || exemplo === "mistopago" || exemplo === "mistototal" ? "Pix (R$ 55,00) + Dinheiro (R$ 50,00)" : "Pix");
    // Prévia de pagamento todo confirmado já nasce com o painel
    // tendo confirmado (em_preparo): libera Acompanhar/Ver pedido
    // (Lucas). As demais seguem "novo", sem botão.
    setStatusPedidoConfirmado(exemplo === "pixpago" || exemplo === "cartaopago" || exemplo === "mistototal" ? "em_preparo" : "novo");
    setStatusPixCliente(exemplo === "mistototal" ? "pago_total" : exemplo === "pixpago" || exemplo === "mistopago" || exemplo === "cartaopago" ? "pago" : exemplo === "dinheiro" || exemplo === "cartao" ? "nao_pix" : "aguardando_pix");
    setPedidoConfirmado({
      id: "exemplo-ficticio",
      numero: 9999,
      total: 105,
      // Todas as prévias mostram o voltar (decisão do Lucas).
      statusToken: "exemplo-ficticio",
      ...(exemplo === "dinheiro" || exemplo === "cartao" || exemplo === "cartaopago" ? {} : {
        pix: {
          provider: "manual",
          copiaECola: "00020101021226880014br.gov.bcb.pix2566pix-exemplo-ficticio-nao-pagar5204000053039865406105.005802BR5913CHEFE DA PIZZA6009SAO PAULO62070503***6304EXEMPLO",
          beneficiario: "Chefe da Pizza (exemplo fictício)",
          chavePix: "exemplo@ficticio.local",
        },
      }),
    });
    setScreen("sc-done");
  }, []);
  const [erroNome, setErroNome] = useState("");
  const [erroTelefone, setErroTelefone] = useState("");
  const [erroPagamento, setErroPagamento] = useState("");
  const [erroEntrega, setErroEntrega] = useState("");
  const [erroTroco, setErroTroco] = useState("");
  const [trocoOpcao, setTrocoOpcao] = useState<"nao" | "sim" | null>(null);

  const avaliarConviteRankingPosPedido = useCallback(async (pagamentoStatus: RankingProspeccaoStatusPagamento) => {
    let adiouNestaSessao = false;
    try { adiouNestaSessao = sessionStorage.getItem(RANKING_CONVITE_ADIADO_SESSION_KEY) === "1"; } catch {}

    let participaCampanha: boolean | null = null;
    try {
      const res = await fetch("/api/cliente/privacidade/ranking", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data?.rankingDesligado === true) return;
        participaCampanha = typeof data?.participaCampanha === "boolean" ? data.participaCampanha : null;
      }
    } catch {}

    if (deveMostrarConviteRankingPosPedido({ pedidoConcluido: true, participaCampanha, adiouNestaSessao, pagamentoStatus })) {
      setConviteRankingPedido(true);
    }
  }, []);

  const adiarConviteRankingNestaSessao = useCallback(() => {
    try { sessionStorage.setItem(RANKING_CONVITE_ADIADO_SESSION_KEY, "1"); } catch {}
    setConviteRankingPedido(false);
  }, []);
  // Pagamento misto Pix + Dinheiro: rascunho dos dois campos do modal antes de
  // confirmar. Reaproveita troco/trocoOpcao acima para a parte em dinheiro.
  const [mistoPixInput, setMistoPixInput] = useState("");
  const [mistoDinheiroInput, setMistoDinheiroInput] = useState("");
  const [erroMisto, setErroMisto] = useState("");
  const [miniPizzaMode, setMiniPizzaMode] = useState(false);
  // Calzone reaproveita o mesmo modal de sabores da pizza (ver flavorSections/
  // pickFlavor/flavorModalOpen abaixo), só que travado em exatamente 1 sabor.
  const [calzoneMode, setCalzoneMode] = useState(false);
  // Pastel de Forno/Pastel de Feira (sabor único, sem meio a meio) — mesmo
  // modal reaproveitado, mesma trava de 1 sabor do Calzone; `pastelPendente`
  // guarda qual dos dois produtos está sendo montado (nome/preço/sabores
  // vêm do catálogo oficial, nunca inventados aqui — ver pickPastel).
  const [pastelMode, setPastelMode] = useState(false);
  const [pastelPendente, setPastelPendente] = useState<{ name: string; price: number; flavors: string[] } | null>(null);
  const [paymentModal, setPaymentModal] = useState<string | null>(null);
  const [codigoCardapio, setCodigoCardapio] = useState<string | null>(null);
  const [agendadoParaISO, setAgendadoParaISO] = useState<string | null>(null);
  const [agendamentoAberto, setAgendamentoAberto] = useState(false);
  const [editandoIdentidade, setEditandoIdentidade] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const { pendente: pixPendente } = usePixPendente();
  const [restoredDraft, setRestoredDraft] = useState(false);
  // Promoções ativas vindas do servidor (substituem o antigo card fixo).
  const [promos, setPromos] = useState<PromocaoPublica[]>([]);
  const [promoSel, setPromoSel] = useState<PromocaoPublica | null>(null);
  const [promoSabor, setPromoSabor] = useState<string | null>(null);
  const promoScrollRef = useRef<HTMLDivElement>(null);
  const promoUserInteractRef = useRef(false);
  const pagamentoRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nomeRef = useRef<HTMLInputElement>(null);
  const telefoneRef = useRef<HTMLInputElement>(null);

  // Vínculo WhatsApp: valida o token do link (?t=) no servidor e guarda só na
  // sessão do navegador. Token inválido/expirado nunca quebra o fluxo — o
  // checkout volta a pedir o WhatsApp manualmente.
  useEffect(() => {
    let restauracaoTimer: ReturnType<typeof setTimeout> | null = null;
    let codigoTimer: ReturnType<typeof setTimeout> | null = null;
    const limparTimers = () => {
      if (restauracaoTimer) clearTimeout(restauracaoTimer);
      if (codigoTimer) clearTimeout(codigoTimer);
    };
    async function ativarVinculo(token: string) {
      try {
        const r = await fetch(`/api/cardapio-whatsapp-session?t=${encodeURIComponent(token)}`, { cache: "no-store" });
        const data = await r.json();
        if (data?.ok && data.phoneFinal) {
          trackBehavior("whatsapp_link_verified", { source: "cardapio", screen: "sc-start", referrerKind: "whatsapp_link" });
          setWaToken(token); setWaFinal(String(data.phoneFinal));
          try { sessionStorage.setItem("cf_wa_token", token); sessionStorage.setItem("cf_wa_final", String(data.phoneFinal)); } catch {}
        } else {
          try { sessionStorage.removeItem("cf_wa_token"); sessionStorage.removeItem("cf_wa_final"); } catch {}
        }
      } catch {}
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const codigoIrmao = params.get("c");
      if (codigoIrmao) {
        codigoTimer = setTimeout(() => setCodigoCardapio(codigoIrmao), 0);
        try { sessionStorage.setItem("cf_codigo_cardapio", codigoIrmao); } catch {}
        fetch(`/api/cardapio-whatsapp-session?c=${encodeURIComponent(codigoIrmao)}`, { cache: "no-store" }).catch(() => {});
        params.delete("c");
        const qsCodigo = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (qsCodigo ? `?${qsCodigo}` : ""));
      } else {
        try {
          const codigoSalvo = sessionStorage.getItem("cf_codigo_cardapio");
          if (codigoSalvo) codigoTimer = setTimeout(() => setCodigoCardapio(codigoSalvo), 0);
        } catch {}
      }
      const t = params.get("t");
      if (t) {
        // Remove o token da URL (evita vazar em prints/compartilhamentos).
        params.delete("t");
        const qs = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
        ativarVinculo(t);
        return limparTimers;
      }
      const salvo = sessionStorage.getItem("cf_wa_token");
      const salvoFinal = sessionStorage.getItem("cf_wa_final");
      if (salvo && salvoFinal) {
        restauracaoTimer = setTimeout(() => {
          setWaToken(salvo);
          setWaFinal(salvoFinal);
        }, 0);
      }
    } catch {}
    return limparTimers;
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const n = localStorage.getItem("cf_nome"); const t = localStorage.getItem("cf_tel");
        if (n) setNome(n); if (t) setTelefone(t);
        // Cliente vinculado ao WhatsApp (token do link) não precisa ter telefone
        // salvo no navegador para já ver o pedido identificado — lê a mesma
        // sessionStorage que a validação do token grava (evita depender da ordem
        // dos efeitos de montagem, já que o state de vínculo pode não estar
        // atualizado neste mesmo ciclo de render).
        const temVinculoWa = !!sessionStorage.getItem("cf_wa_final");
        const telValido = !!t && t.replace(/\D/g, "").length >= 10;
        if (n && n.trim() && (telValido || temVinculoWa)) setEditandoIdentidade(false);
        else setEditandoIdentidade(true);
      } catch { setEditandoIdentidade(true); }
      try {
        tentativaCheckout.current = lerTentativaCheckout(sessionStorage);
        setEnvioCheckoutIncerto(tentativaCheckout.current?.pendente === true);
        const chromeIos = chromeNoIOS(navigator.userAgent, navigator.maxTouchPoints);
        setGpsChromeIos(chromeIos);
        const raw = sessionStorage.getItem("cf_draft");
        if (raw) {
          const d = JSON.parse(raw);
          if (d.repetido === true && Array.isArray(d.cart)) {
            // Pedido repetido: preço de hoje, nunca o do pedido antigo.
            const repetido = atualizarItensRepetidos(d.cart as CartItem[], menu, (item) => cartItemEsgotadoAtual(item, menu));
            d.cart = repetido.cart;
            if (repetido.removidos > 0) showToast("Um item do pedido antigo saiu do cardápio e não entrou na sacola.");
          }
          if (Array.isArray(d.cart) && d.cart.length > 0) {
            setCart(d.cart);
            if (d.delType) setDelType(d.delType);
            // Reserva volta junto, mas só se ainda for futura — data passada não ressuscita.
            if (typeof d.agendadoParaISO === "string" && Date.parse(d.agendadoParaISO) > agoraEmMs()) setAgendadoParaISO(d.agendadoParaISO);
            if (d.delType === "delivery" && (d.enderecoAberto === true || d.screen === "sc-pay")) setEnderecoAberto(true);
            if (typeof d.bairroNome === "string") setBairroNome(d.bairroNome);
            else if (typeof d.pinoConfirmado?.bairro === "string") setBairroNome(d.pinoConfirmado.bairro);
            else if (typeof d.bairroIdx === "string") setBairroIdx(d.bairroIdx);
            if (d.rua) setRua(d.rua);
            if (d.numero) setNumero(d.numero);
            if (d.referencia) setReferencia(d.referencia);
            if (d.payment) setPayment(d.payment);
            if (d.trocoOpcao) setTrocoOpcao(d.trocoOpcao);
            if (d.troco) setTroco(d.troco);
            if (d.observacao) setObservacao(d.observacao);
            if (d.plan) setPlan(d.plan);
            const pino = d.delType === "delivery" && recuperarPinoConfirmadoCheckout(d.pinoConfirmado, {
              bairro: typeof d.pinoConfirmado?.bairro === "string" ? d.pinoConfirmado.bairro : "",
              rua: typeof d.rua === "string" ? d.rua : "",
              numero: typeof d.numero === "string" ? d.numero : "",
              referencia: typeof d.referencia === "string" ? d.referencia : "",
            }, agoraEmMs());
            if (pino) {
              pontoGpsEntrega.current = pino;
              pinoConfirmadoCheckout.current = pino;
              setMapaConfirmado(viewBoxLocalizacaoEntrega(pino.lat, pino.lng));
            }
            const safeScreens = ["sc-cart", "sc-delivery", "sc-pay"];
            setScreen(safeScreens.includes(d.screen) ? d.screen : "sc-cart");
            const retomarGps = gpsCheckoutObrigatorio() ? lerRetomadaGps(d.gpsRecuperacao) : null;
            if (retomarGps!==null && d.delType === "delivery" && d.screen === "sc-delivery" && !tentativaCheckout.current?.pendente) {
              setEnderecoAberto(false);
              setGpsModal(retomarGps.aviso);
              setGpsAvisoRepetido(retomarGps.aviso==="repetir");
              setGpsFalhou(true);
              setGpsRecuperacao(retomarGps);
              gpsRepeticoes.current=retomarGps.repeticoes;
              setOferecerPinoManual(retomarGps.repeticoes>=1);
            }
            setRestoredDraft(true);
          }
        }
      } catch {}
      // Veio da aba "Sacola" do menu inferior em /cliente ou /rastrear — abre a
      // sacola aqui, preservando o que já foi restaurado do rascunho acima.
      if (consumirFlagAbrirSacola(sessionStorage)) setScreen("sc-cart");
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydrated || tentativaCheckout.current?.pendente || !cart.some((item) => item.premioRanking)) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("resgatar-premio") !== "1") return;
    url.searchParams.delete("resgatar-premio");
    window.history.replaceState(window.history.state, "", url);
    // Nunca pula a conferência de uma sacola com itens cobrados.
    const destino = cart.length === 1 && cart[0].premioRanking && cart[0].price === 0 ? "sc-delivery" : "sc-cart";
    queueMicrotask(() => {
      setScreen(destino);
      if (conteudoRef.current) conteudoRef.current.scrollTop = 0;
    });
  }, [cart, hydrated]);

  // Autocomplete de rua (objetivo 8): busca sugestões da memória universal
  // com debounce, só quando o campo tem >=2 caracteres. Puramente aditivo —
  // erro de rede não bloqueia nada, só deixa a lista vazia.
  useEffect(() => {
    if (delType !== "delivery") return;
    if (ruaDebounceRef.current) clearTimeout(ruaDebounceRef.current);
    const termo = rua.trim();
    // O próprio setState (mesmo o de "limpar lista") sempre dentro do
    // timeout, nunca direto no corpo do efeito — evita disparar
    // set-state-in-effect à toa a cada tecla digitada.
    ruaDebounceRef.current = setTimeout(() => {
      if (termo.length < 2) { setRuaSugestoes([]); return; }
      fetch(`/api/enderecos/ruas?q=${encodeURIComponent(termo)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => { if (data?.ok && Array.isArray(data.ruas)) setRuaSugestoes(data.ruas); })
        .catch(() => {});
    }, 250);
    return () => { if (ruaDebounceRef.current) clearTimeout(ruaDebounceRef.current); };
  }, [rua, delType]);

  // `visualViewport.height` real (Safari/iOS e Chrome Android encolhem só o
  // visualViewport, nunca o innerHeight, quando o teclado abre) — usado
  // apenas para calcular a altura disponível da lista de bairros (nunca como
  // fonte de verdade para esconder o dock, ver `bairroSearchActive` abaixo).
  // Sem window.visualViewport (browser antigo): fallback seguro, sem quebra.
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const onVVResize = () => setViewportAlturaVisivel(vv.height);
    vv.addEventListener("resize", onVVResize);
    onVVResize();
    return () => vv.removeEventListener("resize", onVVResize);
  }, []);

  // Fonte de verdade para esconder o dock da Entrega durante a busca de
  // bairro no mobile: o próprio ato de focar o buscador (bairroDropdownOpen),
  // nunca a detecção do teclado — não espera animação/resize do Safari.
  // Reaproveita o mesmo estado que já fecha de forma segura ao selecionar uma
  // opção ou perder foco pra fora do combo (ver handleBairroFocus e o onBlur
  // do wrapper .combo mais abaixo) — sem duplicar uma segunda fonte de
  // verdade que precisaria ser sincronizada. Desktop nunca ativa (dock
  // sempre visível lá, comportamento já existente).
  const bairroSearchActive = isCoarsePointer && bairroDropdownOpen;

  useEffect(() => {
    const el = stepsRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const medir = () => setStepsHeight(el.offsetHeight);
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    medir();
    return () => ro.disconnect();
  }, [screen, enderecoIsolado]);

  // Ao focar "Buscar bairro": abre a lista (comportamento já existente) e
  // sobe o campo pro topo útil da tela — o pequeno atraso deixa a animação
  // do teclado iniciar antes do scroll, evita medir a viewport ainda no
  // tamanho antigo.
  function handleBairroFocus() {
    setBairroDropdownOpen(true);
    setBairroQuery("");
    setTimeout(() => { bairroInputRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, 80);
  }

  useEffect(() => {
    if (!hydrated) return;
    if (screen === "sc-done" || tentativaCheckout.current?.pendente) return;
    if (cart.length === 0) { try { sessionStorage.removeItem("cf_draft"); } catch {}; return; }
    try {
      const pinoConfirmado = delType === "delivery" && recuperarPinoConfirmadoCheckout(pinoConfirmadoCheckout.current, {
        bairro: bairroIdx === "" ? "" : menu.neighborhoods[+bairroIdx]?.name ?? "", rua, numero, referencia,
      }, agoraEmMs());
      sessionStorage.setItem("cf_draft", JSON.stringify({ cart, screen, delType, agendadoParaISO, enderecoAberto, bairroIdx, bairroNome, rua, numero, referencia, payment, trocoOpcao, troco, observacao, plan,
        ...(pinoConfirmado ? { pinoConfirmado } : {}),
        ...(screen==="sc-delivery" && delType==="delivery" && gpsRecuperacao ? { gpsRecuperacao } : {}),
      }));
    } catch {}

  }, [hydrated, cart, screen, delType, agendadoParaISO, enderecoAberto, bairroIdx, bairroNome, rua, numero, referencia, payment, trocoOpcao, troco, observacao, plan, menu.neighborhoods, gpsRecuperacao]);

  useEffect(() => {
    if (!restoredDraft) return;
    const t = setTimeout(() => setRestoredDraft(false), 5000);
    return () => clearTimeout(t);
  }, [restoredDraft]);

  useEffect(() => {
    const pedidoId = pedidoConfirmado?.id;
    const token = pedidoConfirmado?.statusToken;
    // Prévia fictícia local nunca consulta status de verdade.
    if (!pedidoId || !token || pedidoId === "exemplo-ficticio") return;
    const pedidoIdSeguro = pedidoId;
    const tokenSeguro = token;
    let active = true;
    let tentativas = 0;
    let consulta: AbortController | null = null;

    async function fetchStatusPedido() {
      if (!active || consulta || document.visibilityState === "hidden") return;
      const req = new AbortController();
      consulta = req;
      const prazo = setTimeout(() => req.abort(), 12_000);
      tentativas += 1;
      try {
        const params = new URLSearchParams({ id: pedidoIdSeguro, token: tokenSeguro });
        const res = await fetch(`/api/pedido-app/status?${params.toString()}`, { cache: "no-store", signal: req.signal });
        if (!res.ok || req.signal.aborted) return;
        const data = (await res.json()) as PedidoStatusCliente;
        if (req.signal.aborted || !active) return;
        if (active && data.status && data.status in STATUS_PEDIDO_LABEL) {
          setStatusPedidoConfirmado(data.status);
        }
        if (active && data.pagamentoStatus) {
          setStatusPixCliente(data.pagamentoStatus);
        }
        // Não para no "pago": o painel ainda precisa confirmar o
        // pedido (e, no misto, o dinheiro recebido vira
        // "pago_total") pra tela do cliente confirmar junto,
        // liberar Acompanhar e depois virar Ver pedido (Lucas).
        if (
          data.status === "cancelado" ||
          data.status === "entregue" ||
          tentativas >= 240
        ) {
          active = false;
          clearInterval(interval);
        }
      } catch {} finally {
        clearTimeout(prazo);
        if (consulta === req) consulta = null;
      }
    }

    const interval = setInterval(fetchStatusPedido, 5000);
    void fetchStatusPedido();
    return () => {
      active = false;
      consulta?.abort();
      clearInterval(interval);
    };
  }, [pedidoConfirmado?.id, pedidoConfirmado?.statusToken]);

  useEffect(() => {
    if (screen !== "sc-done" || !pedidoConfirmado?.id || pedidoConfirmado.id === "exemplo-ficticio" || (statusPixCliente !== "pago" && statusPixCliente !== "pago_total")) return;
    const pedidoId = String(pedidoConfirmado.id);
    if (conviteRankingPagamentoAvaliadoRef.current === pedidoId) return;
    conviteRankingPagamentoAvaliadoRef.current = pedidoId;
    void avaliarConviteRankingPosPedido("pago");
  }, [screen, pedidoConfirmado?.id, statusPixCliente, avaliarConviteRankingPosPedido]);

  function showToast(m: string) { setToast(m); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(""), 1700); }

  useEffect(() => {
    let alive = true;
    fetch("/api/promocoes-cardapio", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => { if (alive && Array.isArray(d)) setPromos(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Carrossel de promoções: avança sozinho a cada ~4,5s só quando há mais de
  // 1 promoção e o cliente está na tela inicial. Um toque/arraste do cliente
  // pausa apenas o próximo avanço automático, sem travar a rolagem manual.
  useEffect(() => {
    if (screen !== "sc-start" || promos.length < 2) return;
    const el = promoScrollRef.current;
    if (!el) return;
    const id = setInterval(() => {
      if (promoUserInteractRef.current) { promoUserInteractRef.current = false; return; }
      const card = el.children[0] as HTMLElement | undefined;
      const step = card ? card.offsetWidth + 12 : el.clientWidth;
      const max = el.scrollWidth - el.clientWidth;
      const next = el.scrollLeft + step >= max - 4 ? 0 : el.scrollLeft + step;
      el.scrollTo({ left: next, behavior: "smooth" });
    }, 4500);
    return () => clearInterval(id);
  }, [screen, promos.length]);

  function abrirPromocao(p: PromocaoPublica) { setPromoSel(p); setPromoSabor(null); go("sc-promo"); }
  function promoPrecisaSabor(p: PromocaoPublica) { return p.mainItems.some((m) => m.category === "pizza" && m.customerMustChooseFlavor !== false); }
  function promoInclusos(p: PromocaoPublica) {
    return p.freeItems.map((f) => `${f.quantity > 1 ? `${f.quantity}x ` : ""}${f.productName} grátis`).join(" + ");
  }
  function adicionarPromocao() {
    if (!promoSel || typeof promoSel.promotionalPrice !== "number") return;
    if (promoPrecisaSabor(promoSel) && !promoSabor) { showToast("Escolha o sabor da pizza primeiro."); return; }
    const limite = promoSel.maxUsesPerOrder;
    const jaNoCarrinho = cart.filter((c) => c.kind === "promo" && c.promoId === promoSel.id).length;
    if (limite && jaNoCarrinho >= limite) { showToast(`Essa promoção é limitada a ${limite} por pedido.`); return; }
    const inclusos = promoInclusos(promoSel);
    const detail = `${promoSabor ? `Sabor: ${promoSabor} · ` : ""}${inclusos ? `Inclui: ${inclusos} · ` : ""}Preço promocional: ${money(promoSel.promotionalPrice)}`;
    const keys = [promoSabor, ...promoSel.mainItems.filter((m) => m.category !== "pizza").map((m) => m.productName), ...promoSel.freeItems.map((f) => f.productName)].filter(Boolean) as string[];
    setCart([...cart, { emoji: "🏷️", kind: "promo", name: `Promoção: ${promoSel.title}`, detail, price: promoSel.promotionalPrice, qty: 1, keys, promoId: promoSel.id }]);
    showToast("Promoção adicionada! 🏷️");
    setPromoSel(null); setPromoSabor(null);
    go("sc-cart");
  }
  const safeCartReturnScreens = ["sc-start", "sc-build", "sc-border", "sc-addons", "sc-list", "sc-novidades", "sc-suco-leite", "sc-macarronada-size", "sc-macarronada-addon", "sc-delivery", "sc-pay", "sc-promo"];
  function go(s: string, voltando = false) {
    if(casaConferindo.current&&s!==screen){casaConferindo.current=false;gpsPedido.current.id++;setGpsEmBusca(false)}
    if (conteudoRef.current) rolagemPorTela.current[screen] = conteudoRef.current.scrollTop;
    if (s === "sc-cart" && screen !== "sc-cart" && safeCartReturnScreens.includes(screen)) {
      setPreviousStepBeforeCart(screen);
    }
    setScreen(s);
    // Voltar do navegador/celular volta tela, não sai do cardápio.
    if (!voltando && s !== screen) {
      try { window.history.pushState({ chefbotTela: s }, "", window.location.href); } catch {}
    }
    requestAnimationFrame(() => {
      if (conteudoRef.current) conteudoRef.current.scrollTop = rolagemPorTela.current[s] ?? 0;
    });
  }
  const telaTemDadosRef = useRef<(tela: string) => boolean>(() => true);
  useEffect(() => {
    telaTemDadosRef.current = (tela) => {
      switch (tela) {
        case "sc-cart": case "sc-delivery": return cart.length > 0;
        case "sc-pay": return cart.length > 0 && !!delType;
        case "sc-done": return !!pedidoConfirmado;
        case "sc-border": case "sc-addons": return !!size && !!f1;
        case "sc-promo": return !!promoSel;
        case "sc-suco-leite": return !!sucoPendente;
        case "sc-macarronada-size": return !!macarronadaPendente;
        case "sc-macarronada-addon": return !!macarronadaPendente && !!macarronadaSizeEscolhido;
        default: return true;
      }
    };
  });
  useEffect(() => {
    try {
      if (!window.history.state?.chefbotTela) window.history.replaceState({ ...window.history.state, chefbotTela: telaAtualRef.current }, "", window.location.href);
    } catch {}
    const aoVoltar = (e: PopStateEvent) => {
      const destino = (e.state as { chefbotTela?: string } | null)?.chefbotTela;
      if (!destino) return;
      const marcarInicio = () => { try { window.history.replaceState({ ...window.history.state, chefbotTela: "sc-start" }, "", window.location.href); } catch {} };
      // Pedido já feito: voltar começa de novo. Nunca reabre o mesmo
      // carrinho no pagamento (o cliente pediria duas vezes).
      if (telaAtualRef.current === "sc-done") { resetAll(true); marcarInicio(); return; }
      if (!telaTemDadosRef.current(destino)) {
        // A etapa ficou sem o que mostrar (sacola vazia, pizza já montada):
        // vai ao início; se já está nele, segue voltando no histórico.
        if (telaAtualRef.current === "sc-start") window.history.back();
        else { go("sc-start", true); marcarInicio(); }
        return;
      }
      setAgendamentoAberto(false); setPaymentModal(null); setFlavorModalOpen(false);
      if (destino !== telaAtualRef.current) go(destino, true);
    };
    window.addEventListener("popstate", aoVoltar);
    return () => window.removeEventListener("popstate", aoVoltar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);
  function irParaSacolaAposItem() {
    go("sc-cart");
    setPreviousStepBeforeCart("sc-start");
  }
  function backFromCart() {
    go(previousStepBeforeCart && safeCartReturnScreens.includes(previousStepBeforeCart) ? previousStepBeforeCart : "sc-start");
  }
  function formatTel(v: string) {
    const d = v.replace(/\D/g, "").slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return `(${d.slice(0,2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`;
    return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`;
  }
  function telefoneValido(t: string) { return t.replace(/\D/g, "").length >= 10; }

  const esgotados = menu.esgotados || [];
  // Mini-Pizza como produto simples NÃO existe mais no catálogo oficial 2026
  // (decisão comercial aprovada: MINI virou TAMANHO de pizza Tradicional/
  // Doce, nunca mais um produto à parte — ver PIZZA_SIZES em
  // @/lib/catalog/officialMenu2026). MINI agora é só mais uma opção no
  // seletor de tamanho normal da pizza (ver tamanhosCatalogo abaixo), com o
  // mesmo motor nativo (pizzaSelection por ID) das demais — nunca borda,
  // nunca adicional (ver isMiniSize). `menu.lanches` legado (compatibilidade,
  // resposta antiga em cache) ainda pode listar uma entrada "Mini-Pizza"
  // separada; com `menu.catalog` presente ela nunca resolve para IDs — em
  // vez de deixar um botão que sempre falha ao adicionar (fail-closed
  // silencioso), esse botão legado fica oculto (ver miniPizzaIndisponivel).
  const miniPizzaItem = (menu.lanches || []).find((it) => isMiniPizzaName(it.name) && Number.isFinite(it.price));
  const miniPizzaEsgotada = !!miniPizzaItem && esgotados.includes(miniPizzaItem.name);
  const miniPizzaIndisponivel = !!menu.catalog; // catálogo oficial presente = Mini-Pizza nunca resolve mais
  // Só chega a ser usada quando `miniPizzaIndisponivel` é false (catálogo
  // genuinamente ausente — resposta antiga em cache), então continua a
  // heurística legada de sempre (nunca uma segunda fonte de verdade contra
  // o catálogo oficial, que já não tem mais "Mini-Pizza").
  const miniPizzaFlavors = (menu.miniPizzaFlavors?.length ? menu.miniPizzaFlavors : [...(menu.saltyFlavors || []), ...(menu.sweetFlavors || [])]).filter(Boolean);
  const calzoneItem = (menu.lanches || []).find((it) => isCalzoneName(it.name) && Number.isFinite(it.price));
  const calzoneEsgotada = !!calzoneItem && esgotados.includes(calzoneItem.name);
  // Listas efetivas de cada categoria configurável do carrinho — com o
  // catálogo oficial presente (menu.catalog), SEMPRE a fonte oficial 2026
  // (nome/preço corretos, nunca os campos legados/desatualizados de
  // menu.lanches/menu.bebidas/menu.sucos); só quando o catálogo está
  // genuinamente ausente (resposta antiga em cache) os campos legados de
  // sempre entram. Calzone continua exibido dentro de "Lanches" (mesma UX
  // de sempre, nunca virou aba própria); Hambúrguer/Pastel de
  // Forno/Vitaminas são categorias novas sem equivalente legado — sem o
  // catálogo, ficam vazias (categoria não aparece), nunca quebram.
  const {
    lanchesEfetivos, macarronadasEfetivas, bebidasEfetivas, sucosEfetivos,
    hamburguesEfetivos, pastelFornoEfetivo, vitaminasEfetivas,
  } = useMemo(() => {
    const { catalog } = menu;
    return {
      lanchesEfetivos: catalog
        ? [...catalog.calzone.map(catalogParaListagem), ...catalog.lanches.map(catalogParaListagem)]
        : (menu.lanches || []).filter((it) => !isMacarronada(it)),
      macarronadasEfetivas: catalog ? catalog.macarronadas.map(catalogParaListagem) : (menu.lanches || []).filter(isMacarronada),
      bebidasEfetivas: catalog ? catalog.bebidas.map(catalogParaListagem) : (menu.bebidas || []),
      sucosEfetivos: catalog ? catalog.sucos.map(catalogParaListagem) : (menu.sucos || []),
      hamburguesEfetivos: catalog ? catalog.hamburgueres.map(catalogParaListagem) : [],
      pastelFornoEfetivo: catalog ? catalog.pastelForno.map(catalogParaListagem) : [],
      vitaminasEfetivas: catalog ? catalog.vitaminas.map(catalogParaListagem) : [],
    };
  }, [menu]);

  // ESC, armadilha de foco e devolução do foco nos dois modais do cliente —
  // antes só dava para sair clicando no × ou no fundo, e o Tab passeava pela
  // página atrás do backdrop.
  const flavorModalRef = useDialogA11y(flavorModalOpen, () => setFlavorModalOpen(false));
  const paymentModalRef = useDialogA11y(!!paymentModal && paymentModal !== "Misto", () => setPaymentModal(null));

  const [pizzaCategoryFilter, setPizzaCategoryFilter] = useState<"tradicional" | "especial" | "doce">("tradicional");
  const [noveltyActive, setNoveltyActive] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    const updateAndScheduleNovelty = () => {
      setNoveltyActive(isNoveltyPeriodActive());
      const remainingMs = noveltyExpiresAt().getTime() - Date.now();
      if (remainingMs > 0) {
        timer = window.setTimeout(updateAndScheduleNovelty, Math.min(remainingMs + 100, 2_147_483_647));
      }
    };
    timer = window.setTimeout(updateAndScheduleNovelty, 0);
    return () => { if (timer !== undefined) window.clearTimeout(timer); };
  }, []);
  // Novidades por categoria (objetivo 2 — selo no card da home) e a lista
  // agregada usada pela tela "Novidades" própria (objetivo 3). Puramente
  // derivado do catálogo já carregado — nunca uma segunda fonte de verdade,
  // só filtra por isNewCatalogItemId (a mesma checagem do selo individual).
  const pizzaFlavorsNovos = noveltyActive ? (menu.pizzaCatalog?.flavors || []).filter((f) => isNewCatalogItemId(f.id)) : [];
  const pizzaTradNovelty = pizzaFlavorsNovos.some((f) => f.category === "tradicional" || f.category === "doce");
  const pizzaEspecialNovelty = pizzaFlavorsNovos.some((f) => f.category === "especial");
  const catNovelty = (lista: { id?: string }[]) => noveltyActive && lista.some((it) => isNewCatalogItemId(it.id));
  const lancheNovelty = catNovelty(lanchesEfetivos as { id?: string }[]);
  const macarronadaNovelty = catNovelty(macarronadasEfetivas as { id?: string }[]);
  function imagemBebidaDaSacola(item: CartItem) {
    if (item.kind !== "simple") return undefined;
    const id = item.simpleSelection?.productId;
    const bebida = bebidasEfetivas.find(b => id ? "id" in b && id === b.id : item.name === b.name);
    return bebida ? imagemBebida("id" in bebida && typeof bebida.id === "string" ? bebida.id : undefined) : undefined;
  }
  const bebidaNovelty = catNovelty(bebidasEfetivas as { id?: string }[]);
  const sucoNovelty = catNovelty(sucosEfetivos as { id?: string }[]);
  const hamburguerNovelty = catNovelty(hamburguesEfetivos as { id?: string }[]);
  const pastelFornoNovelty = catNovelty(pastelFornoEfetivo as { id?: string }[]);
  const vitaminaNovelty = catNovelty(vitaminasEfetivas as { id?: string }[]);
  const algumaNovidade = pizzaTradNovelty || pizzaEspecialNovelty || lancheNovelty || macarronadaNovelty || bebidaNovelty || sucoNovelty || hamburguerNovelty || pastelFornoNovelty || vitaminaNovelty;
  // Seções agrupadas por categoria pra tela "Novidades" — só itens simples
  // (sabor único de pizza fica de fora daqui de propósito: escolher e
  // montar a pizza continua exigindo o fluxo normal de tamanho/sabor, então
  // pizza entra como um cartão de atalho separado, não uma linha "toque pra
  // adicionar").
  type NovidadeItem = { id?: string; name: string; price: number; available?: boolean; sizes?: { code: string; price: number }[]; flavors?: string[] };
  const novidadeSecoesSimples: { titulo: string; emoji: string; cat: "lanche" | "hamburguer" | "pastelForno" | "suco" | "bebida"; data: NovidadeItem[] }[] = [
    { titulo: "Lanches", emoji: "🍽️", cat: "lanche" as const, data: (lanchesEfetivos as NovidadeItem[]).filter((it) => isNewCatalogItemId(it.id)) },
    { titulo: "Hambúrguer", emoji: "🍔", cat: "hamburguer" as const, data: (hamburguesEfetivos as NovidadeItem[]).filter((it) => isNewCatalogItemId(it.id)) },
    { titulo: "Pastel de Forno", emoji: "🥟", cat: "pastelForno" as const, data: (pastelFornoEfetivo as NovidadeItem[]).filter((it) => isNewCatalogItemId(it.id)) },
    { titulo: "Sucos", emoji: ICONS.sucos, cat: "suco" as const, data: (sucosEfetivos as NovidadeItem[]).filter((it) => isNewCatalogItemId(it.id)) },
    { titulo: "Bebidas", emoji: ICONS.bebidas, cat: "bebida" as const, data: (bebidasEfetivas as NovidadeItem[]).filter((it) => isNewCatalogItemId(it.id)) },
  ].filter((s) => s.data.length > 0);
  function goNovidades() { go("sc-novidades"); }
  function resetBuild() { setSize(null); setSizePrice(0); setF1(null); setF2(null); setBorder(null); setBorderPrice(0); setAddOnIds([]); setMiniPizzaMode(false); setCalzoneMode(false); setPastelMode(false); setPastelPendente(null); setFlavorModalOpen(false); }
  function goPizza(category: "tradicional" | "especial" | "doce" = "tradicional", flavor = "") { setHomeFlavor(flavor); setPizzaCategoryFilter(category); setPlan({ total: 0, current: 1, openEnded: true }); resetBuild(); go("sc-build"); }
  function pizzasNoCarrinho() { return cart.filter((c) => c.kind === "pizza" || (c.kind === "simple" && isMiniPizzaName(c.name))).length; }
  // Tamanho: com o catálogo oficial presente, a fonte é sempre
  // `menu.pizzaCatalog.sizes` (inclui MINI como tamanho real — ver
  // isMiniSize abaixo); `sizePrice` some (0) porque o preço real por
  // tamanho depende do sabor escolhido (ver precoPizzaLocalCents), nunca
  // mais um preço fixo por tamanho. Só quando o catálogo está genuinamente
  // ausente (resposta antiga em cache) o seletor legado por `menu.sizes`
  // (preço fixo por tamanho) continua valendo. Trocar de tamanho sempre
  // reseta sabor/borda/adicionais — cada um só é válido para o tamanho em
  // que foi escolhido.
  function pickSize(code: string) {
    setMiniPizzaMode(false); setCalzoneMode(false); setPastelMode(false);
    if (menu.pizzaCatalog) {
      const s = menu.pizzaCatalog.sizes.find((x) => x.code === code);
      if (!s) return;
      setSize(code);
      setSizePrice(0);
    } else {
      const s = (menu.sizes || []).find((x) => x.code === code);
      if (!s) return;
      setSize(code);
      setSizePrice(s.price);
    }
    setF1(null); setF2(null); setBorder(null); setBorderPrice(0); setAddOnIds([]);
    if (homeFlavor) setFlavorSearchQuery(homeFlavor);
    setFlavorModalOpen(true);
  }
  function pickMiniPizza() { if (!miniPizzaItem || miniPizzaEsgotada || miniPizzaIndisponivel) return; setMiniPizzaMode(true); setCalzoneMode(false); setPastelMode(false); setSize("MINI"); setSizePrice(miniPizzaItem.price); setF2(null); setFlavorModalOpen(true); }
  // Calzone abre o mesmo modal de sabores da pizza (sem sair da lista de
  // Lanches): trava em 1 sabor só, sem meio a meio. Ver pickFlavor abaixo.
  function pickCalzone() {
    if (!calzoneItem || calzoneEsgotada) return;
    setMiniPizzaMode(false);
    setCalzoneMode(true);
    setPastelMode(false);
    setSize("CALZONE");
    setSizePrice(calzoneItem.price);
    setF1(null);
    setF2(null);
    setFlavorModalOpen(true);
    const productId = menu.catalog?.calzone.find((produto) => produto.name === calzoneItem.name)?.id;
    trackBehavior("product_view", { source: "cardapio", screen: "sc-list", categoryId: "lanche", ...(productId ? { productId } : {}) });
  }
  // Pastel de Forno / Pastel de Feira — mesmo modal de sabores, trava em 1
  // sabor só (nunca meio a meio), mesma ideia de pickCalzone acima.
  function pickPastel(item: { name: string; price: number; flavors?: string[]; available?: boolean }) {
    if (!item.flavors || item.flavors.length === 0) return;
    if (itemEsgotadoAtual(item, esgotados)) return;
    setPastelPendente({ name: item.name, price: item.price, flavors: item.flavors });
    setMiniPizzaMode(false);
    setCalzoneMode(false);
    setPastelMode(true);
    setSize("PASTEL");
    setSizePrice(item.price);
    setF1(null);
    setF2(null);
    setFlavorModalOpen(true);
  }
  // Toque direto em até 2 sabores: o 1º sabor já forma uma pizza normal, o 2º
  // vira meio a meio automaticamente (sem etapa de escolher o "modo" antes).
  // Mini-pizza, calzone e pastel são produtos de 1 sabor só: qualquer toque
  // em outro sabor troca a escolha em vez de somar um 2º (nunca formam meio
  // a meio), mesmo chamando pickFlavor várias vezes seguidas — ver
  // nextFlavorSelection.
  // MINI como tamanho real de pizza (fluxo novo, distinto do produto
  // legado "Mini-pizza" de `pickMiniPizza`/`miniPizzaMode` acima): trava em
  // 1 sabor só (nunca meio a meio), nunca borda, nunca adicional — ver
  // pickFlavor/continueBuild abaixo.
  const isMiniSize = size === "MINI" && !miniPizzaMode;
  function pickFlavor(f: string) {
    const flavorId = menu.pizzaCatalog?.flavors.find((flavor) => flavor.name === f)?.id
      ?? (menu.catalog ? todosOsProdutos(menu.catalog).flatMap((produto) => produto.flavors ?? []).find((flavor) => flavor.name === f)?.id : undefined);
    trackBehavior("product_view", { source: "cardapio", screen: "flavor-modal", ...(flavorId ? { productId: flavorId } : {}) });
    const atual = { f1, f2 };
    const next = nextFlavorSelection(atual, f, miniPizzaMode || calzoneMode || pastelMode || isMiniSize);
    // Limite de 2 sabores atingido: nextFlavorSelection recusa o toque
    // devolvendo a MESMA seleção (nenhum sabor é substituído em silêncio).
    // Sem aviso, o toque vira um clique morto — o cliente acha que a tela
    // travou. Diz o que fazer para trocar, sem mexer na escolha atual.
    if (next === atual) {
      showToast("Máximo de 2 sabores. Toque em um sabor já escolhido para trocar.");
      return;
    }
    setF1(next.f1);
    setF2(next.f2);
  }
  const mam = !!(f1 && f2);
  const flavorOk = !!f1;
  const buildOk = !!size && flavorOk && !(miniPizzaMode && miniPizzaEsgotada) && !(calzoneMode && calzoneEsgotada);
  // Preço real em tempo de montagem — só para exibição (o servidor sempre
  // recalcula, ver finalizarPizza). undefined enquanto o catálogo não
  // resolve (sabor ainda não escolhido, ausência de menu.pizzaCatalog etc.).
  function pizzaPrecoPreview(borderLabel: string | null, addOnLabels: readonly string[]): number | undefined {
    if (!size || !f1) return undefined;
    const cents = precoPizzaLocalCents(menu.pizzaCatalog, size, f1, mam ? f2 : null, borderLabel, addOnLabels);
    return cents === undefined ? undefined : cents / 100;
  }
  const precoPizzaBaseReais = pizzaPrecoPreview(null, []);
  const CATEGORIA_PIZZA_LABEL: Record<string, string> = { tradicional: "Tradicionais", especial: "Especiais", doce: "Doces" };
  // Fonte efetiva de sabores do fluxo de pizza normal (inclui MINI, que usa
  // o mesmo seletor): com o catálogo oficial presente, monta as 3
  // categorias reais (Tradicionais/Especiais/Doces), cada uma filtrada
  // pelos sabores que têm preço definido para o tamanho atual
  // (`pricesBySizeCode[size]`) — esse filtro sozinho já exclui Especiais do
  // MINI (nenhum sabor Especial tem chave "MINI"), sem precisar de uma
  // lista paralela de "tamanhos permitidos". Esgotado continua aparecendo
  // (cinza, "Esgotado" — ver `esg` no JSX), nunca some da lista: a
  // disponibilidade não filtra aqui. Só quando o catálogo está
  // genuinamente ausente (resposta antiga em cache) cai para as 2 seções
  // legadas (Salgadas/Doces, sem preço por sabor).
  const pizzaFlavorSections = menu.pizzaCatalog && size
    ? ([pizzaCategoryFilter] as const)
        .map((cat) => ({
          title: CATEGORIA_PIZZA_LABEL[cat],
          flavors: menu.pizzaCatalog!.flavors
            .filter((f) => f.available && f.category === cat && f.pricesBySizeCode[size as "P" | "M" | "G" | "F" | "MINI"] !== undefined)
            .map((f) => f.name),
        }))
        .filter((section) => section.flavors.length > 0)
    : [{ title: "Salgadas", flavors: menu.saltyFlavors || [] }, { title: "Doces", flavors: menu.sweetFlavors || [] }];
  // Lista efetiva de sabores do Calzone: com o catálogo oficial presente, é
  // SEMPRE a lista OFICIAL e fixa do Calzone (`menu.catalog.calzone[0].flavors`
  // — cada sabor com preço próprio, decisão comercial aprovada) — nunca mais
  // reaproveita a lista de sabores da Pizza nem uma configuração dinâmica
  // (`flavorsMode`/`calzoneFlavors` do Menu legado, removida). Só quando o
  // catálogo está genuinamente ausente (`menu.catalog`, resposta antiga em
  // cache) o seletor cai para a lista cheia de sabores da pizza, mesma regra
  // de sempre.
  const calzoneFlavorNames = menu.catalog
    ? menu.catalog.calzone.find((l) => l.name === calzoneItem?.name)?.flavors?.filter((f) => f.available).map((f) => f.name) ?? []
    : [...(menu.saltyFlavors || []), ...(menu.sweetFlavors || [])];
  const flavorSectionsSemBusca = miniPizzaMode
    ? [{ title: "Sabores da mini-pizza", flavors: miniPizzaFlavors }]
    : calzoneMode
      ? [{ title: "Sabores do calzone", flavors: calzoneFlavorNames }]
      : pastelMode
        ? [{ title: "Sabores", flavors: pastelPendente?.flavors || [] }]
        : pizzaFlavorSections;
  // Busca do modal de sabores: filtra por nome OU ingredientes, sem tocar em
  // quais sabores existem (flavorSectionsSemBusca continua a única fonte de
  // verdade da lista) — limpar o campo sempre devolve a lista original.
  const flavorSearchNorm = norm(flavorSearchQuery.trim());
  const flavorSections = flavorSearchNorm
    ? flavorSectionsSemBusca
        .map((section) => ({
          ...section,
          flavors: section.flavors.filter((f) => {
            if (homeFlavor && flavorSearchQuery === homeFlavor && !calzoneMode && !pastelMode) return f === homeFlavor;
            if (norm(f).includes(flavorSearchNorm)) return true;
            const ingredientes = ingredientesDoSabor(f);
            return !!ingredientes && norm(ingredientes).includes(flavorSearchNorm);
          }),
        }))
        .filter((section) => section.flavors.length > 0)
    : flavorSectionsSemBusca;
  const showFlavorSearch = flavorSectionsSemBusca.reduce((n, s) => n + s.flavors.length, 0) > 5;
  const catalogSizeLabel = menu.pizzaCatalog?.sizes.find((s) => s.code === size)?.label;
  const selectedSizeLabel = miniPizzaMode && miniPizzaItem ? miniPizzaItem.name : pastelMode && pastelPendente ? pastelPendente.name : size ? (catalogSizeLabel || (menu.sizes || []).find((s) => s.code === size)?.label || size) : "";
  const buildActionLabel = miniPizzaMode ? "Adicionar mini-pizza" : calzoneMode ? "Adicionar calzone" : pastelMode ? "Adicionar" : isMiniSize ? "Adicionar mini" : "Confirmar pizza";
  const flavorModalTitle = miniPizzaMode ? (miniPizzaItem?.name || "Mini-pizza") : calzoneMode ? (calzoneItem?.name || "Calzone") : pastelMode ? (pastelPendente?.name || "Sabor") : `Pizza ${selectedSizeLabel}`;
  // UMA linha de instrução, a que responde "o que eu faço aqui?". Antes eram
  // duas (mensagem + hint) dizendo a mesma coisa com palavras diferentes,
  // mais os dots de progresso — três blocos de texto empurrando a lista de
  // sabores para fora da primeira tela. A partir do 1º sabor escolhido a
  // linha some: quem informa o estado dali em diante são os chips.
  const flavorModalMessage = miniPizzaMode
    ? "Escolha o sabor da sua mini-pizza."
    : calzoneMode
      ? "Escolha o sabor do seu calzone."
      : pastelMode
        ? "Escolha o sabor."
        : isMiniSize
          ? "Escolha 1 sabor — a Mini não é meio a meio."
          : "Escolha 1 ou 2 sabores — pode misturar categorias.";
  // Preço real da pizza em montagem (mesma fonte que finalizarPizza cobra,
  // antes de borda/adicionais). Fica no CTA porque, com o modal aberto, o
  // rodapé que mostrava o valor fica escondido atrás do backdrop — o cliente
  // escolhia sabor sem ver o preço em momento nenhum.
  const precoCtaSufixo = !miniPizzaMode && !calzoneMode && !pastelMode && precoPizzaBaseReais !== undefined
    ? ` · ${money(precoPizzaBaseReais)}`
    : "";
  // Sabores escolhidos como CHIPS compactos, não como cards.
  //
  // Antes existia uma seção "Escolhidos" com os mesmos cards grandes da lista
  // (~70px de altura cada) só para repetir um nome que cabe em duas palavras
  // — empurrava a lista para baixo e competia visualmente com a decisão. Os
  // chips dizem a mesma coisa em uma linha, mostram os dois slots de uma vez
  // (inclusive quando cada sabor veio de uma aba diferente, que é o caso do
  // meio a meio) e trazem o × para remover no próprio lugar onde o cliente
  // está olhando — sem precisar caçar o sabor na aba de origem.
  // Preço do sabor no tamanho atual — mesma leitura que já filtra a lista
  // (`pricesBySizeCode[size]`), agora também exibida. Sem preço na linha o
  // cliente não tinha como comparar sabores (variam de R$40 a R$62) e só
  // descobria o valor depois de confirmar. O total real do meio a meio (o
  // MAIOR dos dois, regra existente) continua sendo o do CTA.
  function precoSaborReais(nome: string): number | undefined {
    if (!menu.pizzaCatalog || !size) return undefined;
    const cents = menu.pizzaCatalog.flavors.find((f) => f.name === nome)?.pricesBySizeCode[size as "P" | "M" | "G" | "F" | "MINI"];
    return cents === undefined ? undefined : cents / 100;
  }
  // Ingredientes do sabor, direto da fonte de verdade do catálogo (nunca
  // inventados aqui) — usados como referência visual (linha secundária) e
  // como campo de busca do modal. Cada modo de montagem tem sua própria
  // lista de sabores/produto de origem, então a busca segue a mesma ordem
  // de prioridade que já decide quais sabores aparecem (calzone > pastel >
  // pizza/mini, ver flavorSections acima).
  function saborNoCatalogo(nome: string) {
    if (calzoneMode) {
      return menu.catalog?.calzone.find((l) => l.name === (calzoneItem?.name ?? "Calzone"))?.flavors?.find((f) => f.name === nome);
    }
    if (pastelMode && pastelPendente) {
      const produtos = [...(menu.catalog?.pastelForno ?? []), ...(menu.catalog?.lanches ?? [])];
      return produtos.find((l) => l.name === pastelPendente.name)?.flavors?.find((f) => f.name === nome);
    }
    if (miniPizzaMode) return undefined;
    return menu.pizzaCatalog?.flavors.find((f) => f.name === nome);
  }
  function ingredientesDoSabor(nome: string): string | undefined { return saborNoCatalogo(nome)?.ingredients; }
  const saborEsgotado = (nome: string) => itemEsgotadoAtual({ name: nome, available: saborNoCatalogo(nome)?.available }, esgotados);
  const bordaEsgotada = (nome: string) => itemEsgotadoAtual({ name: nome, available: menu.pizzaCatalog?.borders.find(b => b.label === nome)?.available }, esgotados);
  // Linha de sabor: nome (+ selos) → preço → estado. Sem o 🍕 repetido em
  // toda linha (não distingue nada entre sabores de pizza) e mais baixa, para
  // caber mais opção por tela sem apertar o alvo de toque.
  const renderFlavorRow = (f: string, section: { title: string }, keyPrefix: string) => {
    const especial = section.title === "Especiais";
    const esg = saborEsgotado(f);
    const precoReais = precoSaborReais(f);
    const novidade = noveltyActive && isNewCatalogItemId(menu.pizzaCatalog?.flavors.find((flavor) => flavor.name === f)?.id);
    const ingredientes = ingredientesDoSabor(f);
    const illustrationId = calzoneMode || pastelMode ? undefined : menu.pizzaCatalog?.flavors.find((flavor) => flavor.name === f)?.id;
    return (
      <div
        key={`${keyPrefix}-${section.title}-${f}`}
        className={`opt flavor-opt ${especial ? "flavor-opt-especial" : ""} ${f === f1 || f === f2 ? "sel" : ""} ${esg ? "esg" : ""}`}
        onClick={() => !esg && pickFlavor(f)}
        style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }}
        {...optA11yAttrs(esg)}
        onKeyDown={(e) => { if (!esg && isActivateKey(e)) { e.preventDefault(); pickFlavor(f); } }}
      >
        <MenuIllustration id={illustrationId} />
        <div className="opt-body">
          <div className="opt-title opt-title-with-badge">{f}{novidade && <NoveltyBadge />}</div>
          {esg ? (
            <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div>
          ) : ingredientes ? (
            <div className="opt-desc opt-desc-ingredients">{ingredientes}</div>
          ) : null}
        </div>
        {!esg && precoReais !== undefined && <div className="opt-price flavor-opt-price">{money(precoReais)}</div>}
        <div className="opt-check" />
      </div>
    );
  };
  const saboresEscolhidos = [f1, f2].filter((s): s is string => !!s);
  const limiteSabores = miniPizzaMode || calzoneMode || pastelMode || isMiniSize ? 1 : 2;
  const renderFlavorChips = () => saboresEscolhidos.length > 0 && (
    <div className="sabor-chips pilot-sabor-chips" data-flavor-slots={limiteSabores} aria-label="Sabores escolhidos">
      {saboresEscolhidos.map((sabor, i) => (
        <button
          key={`chip-${sabor}`}
          type="button"
          className="sabor-chip" data-long={sabor.length > 22 ? "true" : undefined}
          onClick={() => pickFlavor(sabor)}
          aria-label={`Remover ${sabor}`}
        >
          <span className="pilot-sabor-chip-copy"><span className="pilot-sabor-chip-label">{limiteSabores === 2 ? `Sabor ${i + 1}` : "Sabor"}</span><span className="sabor-chip-nome">{sabor}</span></span>
          <span className="sabor-chip-x" aria-hidden="true">×</span>
        </button>
      ))}
      {limiteSabores === 2 && saboresEscolhidos.length === 1 && (
        <span className="sabor-chip-vazio pilot-sabor-chip-copy"><span className="pilot-sabor-chip-label">Sabor 2</span><span>Opcional</span></span>
      )}
    </div>
  );
  // Fecha a pizza (com borda e adicionais já escolhidos, ambos opcionais —
  // MINI nunca chega aqui com nenhum dos dois, ver continueBuild). Preço:
  // com o catálogo oficial presente, SEMPRE o valor real calculado por
  // sabor/tamanho/borda/adicionais (precoPizzaLocalCents) — nunca o preço
  // fixo antigo por tamanho. Fail-closed: se o catálogo está presente mas a
  // combinação escolhida não resolve preço (não deveria acontecer, a UI só
  // oferece opções válidas), a pizza NÃO entra na sacola — evita cobrar
  // errado. Só a ausência genuína de `menu.pizzaCatalog` (resposta antiga
  // em cache) autoriza o fallback legado (`sizePrice + chosenBorderPrice`).
  function finalizarPizza(chosenBorder: string | null, chosenBorderPrice: number, addOnIdsFinal: string[]) {
    const flavor = mam ? `${f1} / ${f2}` : f1;
    const addOnLabels = addOnIdsFinal
      .map((id) => menu.pizzaCatalog?.addOns.find((a) => a.id === id)?.label)
      .filter((l): l is string => !!l);
    const precoCatalogo = f1 && size ? precoPizzaLocalCents(menu.pizzaCatalog, size, f1, mam ? f2 : null, chosenBorder, addOnLabels) : undefined;
    if (menu.pizzaCatalog && precoCatalogo === undefined) {
      showToast("Não foi possível confirmar o preço desta pizza. Tente novamente.");
      return;
    }
    const price = precoCatalogo !== undefined ? precoCatalogo / 100 : sizePrice + chosenBorderPrice;
    const keys = [f1, mam ? f2 : null, chosenBorder, ...addOnLabels].filter(Boolean) as string[];
    // IDs estáveis do catálogo oficial (Fase 2+) — undefined quando o
    // catálogo não carregou; nesse caso o item segue 100% legado
    // (name/detail), sem bloquear a sacola.
    const pizzaSelection = resolverPizzaSelectionIds(menu.pizzaCatalog, size!, f1!, mam ? f2 : null, chosenBorder, addOnLabels);
    const detail = `${flavor}${chosenBorder ? ` · borda ${chosenBorder}` : ""}${addOnLabels.length > 0 ? ` · adicional ${addOnLabels.join(", ")}` : ""}`;
    const newItem: CartItem = { emoji: "🍕", kind: "pizza", name: `Pizza ${size}${mam ? " (meio a meio)" : ""}`, detail, price, qty: 1, keys, ...(pizzaSelection ? { pizzaSelection } : {}) };
    const newCart = [...cart, newItem];
    setCart(newCart);
    const flavorId = menu.pizzaCatalog?.flavors.find((flavor) => flavor.name === f1)?.id;
    trackBehavior("cart_add", { source: "cardapio", screen, target: "cart", ...(flavorId ? { productId: flavorId } : {}), cartItems: cartCount + 1, cartDistinctItems: cart.length + 1 });
    if (!plan.openEnded && plan.current < plan.total) { setPlan({ ...plan, current: plan.current + 1 }); showToast(`Pizza pronta! 🍕`); resetBuild(); go("sc-build"); }
    else if (plan.openEnded) { showToast("Pizza adicionada! 🍕"); irParaSacolaAposItem(); }
    else { showToast("Tudo pronto! 🍕"); irParaSacolaAposItem(); }
  }
  // Borda escolhida: se há algum adicional disponível no catálogo, segue
  // para a etapa de adicionais (sc-addons); senão finaliza direto — nunca
  // oferece uma etapa vazia. MINI nunca chega aqui (ver continueBuild).
  function chooseBorder(chosenBorder: string | null, chosenBorderPrice: number) {
    setBorder(chosenBorder);
    setBorderPrice(chosenBorderPrice);
    const temAdicionalDisponivel = !!menu.pizzaCatalog && menu.pizzaCatalog.addOns.some((a) => a.available);
    if (temAdicionalDisponivel) go("sc-addons");
    else finalizarPizza(chosenBorder, chosenBorderPrice, []);
  }
  // Multi-seleção por ID: nunca permite o mesmo adicional duas vezes (é uma
  // lista de IDs únicos por construção — toggle nunca duplica uma entrada
  // já presente).
  function toggleAddOn(id: string) {
    setAddOnIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function addMiniPizza() {
    if (!miniPizzaItem || !f1) return;
    const detail = `Sabor: ${f1}`;
    const simpleSelection = resolverSimpleSelectionIds(menu.catalog, miniPizzaItem.name, { flavorName: f1 });
    // Fail-closed: com o catálogo oficial presente, uma seleção que não
    // resolve para ID (ex.: sabor fora da lista efetiva) nunca cai
    // silenciosamente pro legado — só a ausência genuína de `menu.catalog`
    // autoriza isso (resposta antiga em cache).
    if (!simpleSelection && menu.catalog) {
      showToast("Não foi possível confirmar esse sabor. Escolha outro.");
      return;
    }
    const ex = cart.find((c) => c.kind === "simple" && isMiniPizzaName(c.name) && c.detail === detail);
    if (ex) setCart(cart.map((c) => (c === ex ? { ...c, qty: c.qty + 1 } : c)));
    else setCart([...cart, { emoji: "🍕", kind: "simple", name: miniPizzaItem.name, detail, price: miniPizzaItem.price, qty: 1, keys: [miniPizzaItem.name, f1], ...(simpleSelection ? { simpleSelection } : {}) }]);
    if (!plan.openEnded && plan.current < plan.total) { setPlan({ ...plan, current: plan.current + 1 }); showToast("Mini-pizza adicionada!"); resetBuild(); go("sc-build"); }
    else if (plan.openEnded) { showToast("Mini-pizza adicionada!"); irParaSacolaAposItem(); }
    else { showToast("Tudo pronto!"); irParaSacolaAposItem(); }
  }
  function addCalzone() {
    if (!calzoneItem || !f1) return;
    const detail = `Sabor: ${f1}`;
    const simpleSelection = resolverSimpleSelectionIds(menu.catalog, calzoneItem.name, { flavorName: f1 });
    // Fail-closed (mesma regra de addMiniPizza acima): com o catálogo
    // presente, a lista OFICIAL e fixa de sabores do Calzone (decisão
    // comercial aprovada — cardápio oficial 2026) nunca é contornada por um
    // sabor que não resolve para ID.
    if (!simpleSelection && menu.catalog) {
      showToast("Não foi possível confirmar esse sabor. Escolha outro.");
      return;
    }
    const ex = cart.find((c) => c.kind === "simple" && isCalzoneName(c.name) && c.detail === detail);
    if (ex) setCart(cart.map((c) => (c === ex ? { ...c, qty: c.qty + 1 } : c)));
    else setCart([...cart, { emoji: "🍽️", kind: "simple", name: calzoneItem.name, detail, price: calzoneItem.price, qty: 1, keys: [calzoneItem.name, f1], ...(simpleSelection ? { simpleSelection } : {}) }]);
    showToast(`${calzoneItem.name} adicionado!`);
    resetBuild();
    irParaSacolaAposItem();
  }
  // Pastel de Forno / Pastel de Feira — mesmo padrão de addCalzone acima.
  function addPastel() {
    if (!pastelPendente || !f1) return;
    const detail = `Sabor: ${f1}`;
    const simpleSelection = resolverSimpleSelectionIds(menu.catalog, pastelPendente.name, { flavorName: f1 });
    // Fail-closed (mesma regra de addCalzone acima): com o catálogo oficial
    // presente, uma seleção que não resolve para ID nunca cai
    // silenciosamente pro legado — só a ausência genuína de `menu.catalog`
    // autoriza isso (resposta antiga em cache).
    if (!simpleSelection && menu.catalog) {
      showToast("Não foi possível confirmar esse sabor. Escolha outro.");
      return;
    }
    const ex = cart.find((c) => c.kind === "simple" && c.name === pastelPendente.name && c.detail === detail);
    if (ex) setCart(cart.map((c) => (c === ex ? { ...c, qty: c.qty + 1 } : c)));
    else setCart([...cart, { emoji: "🥟", kind: "simple", name: pastelPendente.name, detail, price: pastelPendente.price, qty: 1, keys: [pastelPendente.name, f1], ...(simpleSelection ? { simpleSelection } : {}) }]);
    showToast(`${pastelPendente.name} adicionado!`);
    resetBuild();
    irParaSacolaAposItem();
  }
  function continueBuild() { if (!buildOk) return; if (miniPizzaMode) addMiniPizza(); else if (calzoneMode) addCalzone(); else if (pastelMode) addPastel(); else if (isMiniSize) finalizarPizza(null, 0, []); else go("sc-border"); }
  function confirmFromModal() { if (!buildOk) return; setFlavorModalOpen(false); continueBuild(); }
  function goCat(cat: "lanche" | "macarronada" | "bebida" | "suco" | "hamburguer" | "pastelForno" | "vitamina", initialQuery = "") {
    trackBehavior("category_view", { source: "cardapio", screen: "sc-list", categoryId: cat });
    setListCat(cat);
    setHomeListName(initialQuery);
    setListSearchQuery(initialQuery);
    go("sc-list");
  }
  function isMacarronada(it: { name: string; sizes?: { code: string; price: number }[] }) {
    return it.name.toLowerCase().includes("macarronada") && Array.isArray(it.sizes) && it.sizes.length > 0;
  }
  function simplePriceLabel(it: { price: number; sizes?: { code: string; price: number }[] }) {
    if (Array.isArray(it.sizes) && it.sizes.length > 0) return `A partir de ${money(Math.min(...it.sizes.map((s) => s.price)))}`;
    return money(it.price);
  }
  function addSimple(it: { name: string; price: number; available?: boolean; sizes?: { code: string; price: number }[]; flavors?: string[] }, emoji: string) {
    if (it.available === false) return;
    const behaviorProductId = menu.catalog ? todosOsProdutos(menu.catalog).find((produto) => produto.name === it.name)?.id : undefined;
    trackBehavior("product_view", { source: "cardapio", screen: "sc-list", categoryId: listCat, ...(behaviorProductId ? { productId: behaviorProductId } : {}) });
    if (isCalzoneName(it.name)) { pickCalzone(); return; }
    // Produtos de sabor único do catálogo oficial fora do Calzone (Pastel de
    // Forno, Pastel de Feira) — exigem 1 sabor antes de ir pra sacola, mesmo
    // fluxo do Calzone acima, nunca adicionados direto.
    if (it.flavors && it.flavors.length > 0) { pickPastel(it as { name: string; price: number; flavors: string[] }); return; }
    if (isMacarronada(it)) { setMacarronadaPendente(it); go("sc-macarronada-size"); return; }
    if (listCat === "suco") { setSucoPendente(it); go("sc-suco-leite"); return; }
    const simpleSelection = resolverSimpleSelectionIds(menu.catalog, it.name, {});
    if (!simpleSelection && menu.catalog) {
      showToast("Não foi possível confirmar esse produto. Tente novamente.");
      return;
    }
    const identidade = { id: simpleSelection?.productId, name: it.name };
    const ex = cart[indiceContador(identidade)];
    if (ex) { setCart(cart.map((c) => (c === ex ? { ...c, qty: c.qty + 1 } : c))); }
    else { setCart([...cart, { emoji, kind: "simple", name: it.name, detail: "", price: it.price, qty: 1, keys: [it.name], ...(simpleSelection ? { simpleSelection } : {}) }]); }
    trackBehavior("cart_add", { source: "cardapio", screen: "sc-list", target: "cart", ...(behaviorProductId ? { productId: behaviorProductId } : {}), cartItems: cartCount + 1, cartDistinctItems: ex ? cart.length : cart.length + 1 });
    showToast(`${it.name} adicionado!`);
  }
  // Toque num item da tela "Novidades" (objetivo 3). Sucos sempre exigem a
  // etapa extra "com/sem leite" (que só funciona corretamente com
  // `listCat === "suco"`, ver addSimple acima) — pra não duplicar essa
  // regra aqui, esse caso navega pra lista normal da categoria (ainda um
  // atalho curto, 1 toque) em vez de tentar adicionar direto. Os demais
  // (lanche, hambúrguer, bebida) não dependem de `listCat` dentro de
  // addSimple e podem ser adicionados direto da própria linha.
  function addNovidadeItem(it: { name: string; price: number; available?: boolean; flavors?: string[] }, emoji: string, cat: "lanche" | "hamburguer" | "pastelForno" | "suco" | "bebida") {
    if (cat === "suco" || cat === "pastelForno") { goCat(cat); return; }
    addSimple(it, emoji);
  }
  function addSucoLeite(comLeite: boolean) {
    if (!sucoPendente) return;
    const detail = comLeite ? "Com leite" : "Sem leite";
    const price = sucoPendente.price + (comLeite ? 1 : 0);
    const simpleSelection = resolverSimpleSelectionIds(menu.catalog, sucoPendente.name, { milk: comLeite ? "com" : "sem" });
    // Fail-closed: mesma regra de addCalzone/addMiniPizza acima.
    if (!simpleSelection && menu.catalog) {
      showToast("Não foi possível confirmar esse suco. Tente novamente.");
      return;
    }
    const ex = cart.find((c) => c.kind === "simple" && c.name === sucoPendente.name && c.detail === detail);
    if (ex) setCart(cart.map((c) => (c === ex ? { ...c, qty: c.qty + 1 } : c)));
    else setCart([...cart, { emoji: "S", kind: "simple", name: sucoPendente.name, detail, price, qty: 1, keys: [sucoPendente.name], ...(simpleSelection ? { simpleSelection } : {}) }]);
    showToast(`${sucoPendente.name} ${detail.toLowerCase()} adicionado!`);
    setSucoPendente(null);
    go("sc-cart");
  }
  // Tamanho escolhido: se há Bacon OU Ovo disponível (nunca os dois — ver
  // addOnGroup), abre a etapa opcional antes da sacola; senão finaliza
  // direto (nenhuma etapa vazia).
  function addMacarronadaSize(code: string) {
    if (!macarronadaPendente) return;
    const sizeOption = macarronadaPendente.sizes?.find((s) => s.code === code);
    if (!sizeOption) return;
    const temOpcaoDisponivel = !!macarronadaPendente.addOnGroup?.options.some((o) => o.available);
    if (temOpcaoDisponivel) {
      setMacarronadaSizeEscolhido(sizeOption);
      go("sc-macarronada-addon");
      return;
    }
    finalizarMacarronada(sizeOption, undefined);
  }
  // Fecha a macarronada — `addOnLabel` undefined = "Nenhum" (Bacon e Ovo são
  // sempre opcionais, nunca os dois juntos — ver MACARRONADA_ADICIONAL_GRUPO).
  function finalizarMacarronada(sizeOption: { code: string; price: number }, addOnLabel: string | undefined) {
    if (!macarronadaPendente) return;
    const detail = `Tamanho ${sizeOption.code}${addOnLabel ? ` · ${addOnLabel}` : ""}`;
    const simpleSelection = resolverSimpleSelectionIds(menu.catalog, macarronadaPendente.name, { sizeCode: sizeOption.code, ...(addOnLabel !== undefined ? { addOnLabel } : {}) });
    // Fail-closed: mesma regra de addCalzone/addMiniPizza acima.
    if (!simpleSelection && menu.catalog) {
      showToast("Não foi possível confirmar essa escolha. Tente novamente.");
      return;
    }
    const addOnOption = addOnLabel ? macarronadaPendente.addOnGroup?.options.find((o) => o.label === addOnLabel) : undefined;
    const price = sizeOption.price + (addOnOption?.price || 0);
    const ex = cart.find((c) => c.kind === "simple" && c.name === macarronadaPendente.name && c.detail === detail);
    if (ex) setCart(cart.map((c) => (c === ex ? { ...c, qty: c.qty + 1 } : c)));
    else setCart([...cart, { emoji: "🍽️", kind: "simple", name: macarronadaPendente.name, detail, price, qty: 1, keys: [macarronadaPendente.name], ...(simpleSelection ? { simpleSelection } : {}) }]);
    showToast(`${macarronadaPendente.name} ${sizeOption.code} adicionada!`);
    setMacarronadaPendente(null);
    setMacarronadaSizeEscolhido(null);
    irParaSacolaAposItem();
  }
  const cartTotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);

  useEffect(() => {
    trackBehavior("app_open", { source: "cardapio", screen: "sc-start" });
    return installBehaviorPageExitTracking("cardapio");
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    trackBehavior("screen_view", { source: "cardapio", screen });
    if (screen === "sc-delivery") {
      trackBehavior("checkout_start", { source: "checkout", screen, target: "checkout" });
      trackBehavior("delivery_step_view", { source: "checkout", screen, target: "checkout" });
    } else if (screen === "sc-pay") {
      trackBehavior("payment_step_view", { source: "checkout", screen, target: "checkout" });
    }
  }, [screen, hydrated]);
  const cartBehaviorSignature = `${cartCount}:${cart.length}:${cart.map((item) => String(item.kind) + ":" + String(item.qty)).join("|")}`;
  useEffect(() => {
    if (!hydrated) return;
    const [items, distinct] = cartBehaviorSignature.split(":", 3);
    trackBehavior("cart_state", { source: "cardapio", target: "cart", cartItems: Number(items) || 0, cartDistinctItems: Number(distinct) || 0 });
  }, [cartBehaviorSignature, hydrated]);
  function chQty(idx: number, d: number) {
    const linha = cart[idx];
    if (!linha || !linhaContavel(linha)) return;
    const quantidade = linha.qty + d;
    if (quantidade <= 0) {
      // Só linhas comuns chegam aqui; recompensas continuam no fluxo próprio do botão Remover.
      trackBehavior("cart_remove", { source: "cardapio", screen, target: "cart", cartItems: Math.max(0, cartCount - linha.qty), cartDistinctItems: Math.max(0, cart.length - 1) });
      setCart(cart.filter((_, i) => i !== idx));
      return;
    }
    trackBehavior("cart_quantity_change", { source: "cardapio", screen, target: "cart", cartItems: cartCount, cartDistinctItems: cart.length });
    setCart(cart.map((c, i) => (i === idx ? { ...c, qty: quantidade } : c)));
  }
  function rmItem(idx: number) {
    const removido = cart[idx];
    if (removido?.premioRanking) localStorage.removeItem(PREMIO_CARRINHO);
    trackBehavior("cart_remove", { source: "cardapio", screen, target: "cart", cartItems: Math.max(0, cartCount - (removido?.qty ?? 0)), cartDistinctItems: Math.max(0, cart.length - 1) });
    // Remover o presente da Jornada do Chef do carrinho NUNCA perde o prêmio —
    // só libera a reserva no servidor (volta a ficar "disponivel" no perfil)
    // e limpa a referência local (sem isso, a injeção validada reporia o item
    // na próxima carga enquanto a reserva existisse).
    // Melhor esforço: falha aqui não trava a remoção do item do carrinho.
    if (removido?.recompensaJornadaId) {
      limparReferenciaRecompensa(localStorage);
      fetchCliente("/api/cliente/jornada-chef/cancelar-reserva", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recompensaId: removido.recompensaJornadaId }),
      }).catch(() => {});
    }
    const nc = cart.filter((_, i) => i !== idx);
    setCart(nc);
    if (nc.length === 0) go("sc-start");
  }
  const fee = delType === "delivery" && bairroIdx !== "" ? ((menu.neighborhoods || [])[+bairroIdx]?.fee ?? 0) : 0;
  // Desconto de fidelidade nunca ultrapassa o valor-base da reserva nem o
  // subtotal — mesma regra aplicada no servidor (POST /api/pedido-app), que
  // é quem de fato calcula e cobra o valor final.
  const descontoResgate = resgatePontos && !cart.some((item) => item.premioRanking) ? Math.max(0, Math.min(resgatePontos.valorDescontoMaximo, cartTotal)) : 0;
  const finalTotal = Math.max(0, cartTotal - descontoResgate) + fee;
  const premioSemCobranca = cart.some((item) => item.premioRanking) && finalTotal === 0;
  // Pagamento misto confirmado: re-parseado do próprio `payment` (fonte única
  // de verdade), então some sozinho se o cliente trocar para outro método.
  const hibridoAtual = extrairPagamentoComposto(payment);
  const isHibrido = !!hibridoAtual;
  const hibridoSomaValida = !hibridoAtual || Math.abs(hibridoAtual.pix + hibridoAtual.dinheiro - finalTotal) <= 0.01;
  const hibridoTrocoValido = !hibridoAtual || hibridoAtual.dinheiro <= 0 || (
    trocoOpcao === "nao" || (trocoOpcao === "sim" && !isNaN(parseValorInput(troco)) && parseValorInput(troco) > hibridoAtual.dinheiro)
  );
  const hibridoBloqueado = !premioSemCobranca && isHibrido && (!hibridoSomaValida || !hibridoTrocoValido);
  const bairroSelecionado = bairroIdx !== "" ? (menu.neighborhoods || [])[+bairroIdx] : undefined;
  const bairrosFiltrados = filtrarBairros(menu.neighborhoods || [], bairroQuery);
  const ruaOk = rua.trim().length > 0;
  const numeroOk = numero.trim().length > 0;
  const delOk = delType === "retirada" || delType === "dine_in" || (delType === "delivery" && bairroIdx !== "" && ruaOk && numeroOk);
  const enderecoErroAtivo = delType === "delivery" && (!!erroEntrega || validandoCamposCasa);
  const pontoCasaAtual = pontoGpsEntrega.current;
  const casaJaSalva = !!(casaEntrega && pontoCasaAtual &&
    casaEntrega.lat===pontoCasaAtual.lat && casaEntrega.lng===pontoCasaAtual.lng &&
    casaEntrega.bairro===bairroSelecionado?.name && casaEntrega.rua===rua.trim() &&
    casaEntrega.numero===numero.trim() && casaEntrega.referencia===referencia.trim());
  const tituloMinhaCasa=nomeMinhaCasa??(casaJaSalva&&ultimoEhCasa);
  useEffect(()=>{
    if(!enderecoIsolado||!enderecoAberto)return;
    const form=document.getElementById("endereco-entrega"),vv=window.visualViewport;
    if(!form||!vv)return;
    const ajustar=()=>{
      const altura=Math.max(0,window.innerHeight-vv.height-vv.offsetTop);
      form.style.setProperty("--casa-teclado",altura+"px");
      const foco=document.activeElement;
      if(foco instanceof HTMLInputElement&&form.contains(foco)&&altura>0&&foco.getBoundingClientRect().bottom>vv.height+vv.offsetTop-20){
        foco.scrollIntoView?.({block:"center",behavior:"instant"});
      }
    };
    vv.addEventListener("resize",ajustar);ajustar();
    return()=>{vv.removeEventListener("resize",ajustar);form.style.removeProperty("--casa-teclado")};
  },[enderecoIsolado,enderecoAberto]);
  function focarCampoEndereco(){
    const id=!bairroSelecionado?"bairro":!ruaOk?"rua":!numeroOk?"numero":null;
    const campo=id?document.querySelector<HTMLInputElement>(`[data-casa-campo="${id}"]`):null;
    if(!campo)return;
    campo.focus({preventScroll:true});
    requestAnimationFrame(()=>campo.scrollIntoView?.({block:"center",behavior:"instant"}));
  }
  async function irParaPagamentoComCasa() {
    const casa=casaEscolha;
    if(!casa||!mesmaCasa(casa,casaEntrega)||!gpsEstrito){go("sc-delivery");return}
    if(casaConferindo.current||gpsEmBusca||cartEsgotado)return;
    const id=++gpsPedido.current.id;
    const revisao=casaRevisao.current;
    casaConferindo.current=true;
    setGpsEmBusca(true);
    try {
      const conta=await fetchCliente("/api/cliente/ultimo-endereco",{cache:"no-store",signal:AbortSignal.timeout(5000)});
      const memoria=conta.ok?validarUltimoEndereco((await conta.json()).ultimo):conta.status===401&&memoriaEnderecoTipo==="dispositivo"?ultimoEnderecoDispositivo(localStorage):null;
      const salva=memoria?.endereco??null;
      if(id!==gpsPedido.current.id)return;
      if(!mesmaCasa(casa,salva))throw Error();
      const resposta=await fetch("/api/localizacao-endereco",{
        method:"POST",credentials:"omit",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({lat:casa.lat,lon:casa.lng,origem:"mapa"}),signal:AbortSignal.timeout(5000),
      });
      const q=resposta.ok?await resposta.json():null;
      if(id!==gpsPedido.current.id)return;
      const idx=menu.neighborhoods.findIndex(b=>b.name===casa.bairro);
      if(idx<0||casaRevisao.current!==revisao||q?.bairro!==casa.bairro||typeof q.gpsConfirmacao!=="string"||!/^\d{13}\.[a-f0-9]{64}$/.test(q.gpsConfirmacao)||typeof q.gpsValidoAte!=="number"||q.gpsValidoAte<=Date.now())throw Error();
      const ponto:PinoCheckout={lat:casa.lat,lng:casa.lng,origem:"mapa",bairro:casa.bairro,ruaSugerida:casa.rua,medidoEm:agoraEmMs()};
      const pino=criarConfirmacaoPinoCheckout(ponto,casa,agoraEmMs(),gpsObrigatorio);
      if(!pino)throw Error();
      gpsProva.current={token:q.gpsConfirmacao,validade:q.gpsValidoAte,bairro:casa.bairro};
      pontoGpsEntrega.current=ponto;pinoConfirmadoCheckout.current=pino;gpsSugestaoAplicada.current=null;
      setNomeMinhaCasa(memoria?.minhaCasa??false);setBairroIdx(String(idx));setRua(casa.rua);setNumero(numeroCasaPadrao(casa.numero));setReferencia(casa.referencia);
      setDelType("delivery");setEnderecoAberto(true);setMarcandoPinoEntrega(false);setGpsModal("fechado");
      setMapaConfirmado(viewBoxLocalizacaoEntrega(casa.lat,casa.lng));setBairroGpsConfirmado(false);setComprovanteMapa(null);setCooperarComMapa(false);
      setErroEntrega("");setGpsNota("");casaConferindo.current=false;go("sc-pay");
    }catch{
      if(id===gpsPedido.current.id){casaConferindo.current=false;setCasaEscolha(false);selecionarDelivery();setGpsNota("Não deu para confirmar a casa salva. Informe o endereço para continuar.");go("sc-delivery");setGpsEmBusca(false)}
    }finally{if(id===gpsPedido.current.id){casaConferindo.current=false;setGpsEmBusca(false)}}
  }
  function trocarEnderecoNoResumo(){
    if(sending||delType!=="delivery")return;
    gpsPedido.current.id++;
    medicaoTentativas().limpar();
    setCasaEscolha(false);setNomeMinhaCasa(null);setBairroIdx("");setRua("");setNumero("");setReferencia("");
    pontoGpsEntrega.current=null;pinoConfirmadoCheckout.current=null;gpsSugestaoAplicada.current=null;
    setMapaConfirmado(null);setBairroGpsConfirmado(false);setMarcandoPinoEntrega(false);setComprovanteMapa(null);setCooperarComMapa(false);
    selecionarDelivery();go("sc-delivery");
  }
  function selecionarDelivery() {
    setNomeMinhaCasa(null);
    setValidandoCamposCasa(false);
    if (gpsEstrito) {
      gpsRepeticoes.current=0;
      setGpsFalhou(false);
      setGpsRecuperacao(null);
      gpsProva.current=null;
      setGpsModal("fechado");
      setGpsTremida(0);
      setGpsAvisoRepetido(false);
    }
    setOferecerPinoManual(false);
    setEnderecoAberto(false);
    setDelType("delivery");
    setGpsNota("");
    setErroEntrega("");
    if (conteudoRef.current) conteudoRef.current.scrollTop = 0;
  }
  function escolherReceber(tipo: "delivery" | "retirada" | "dine_in") {
    if (tipo === "delivery") { selecionarDelivery(); return; }
    setDelType(tipo); setBairroIdx(""); setErroEntrega("");
  }
  // Só no agendamento (Lucas, 2027-01-01): dentro do mesmo modal, clicou
  // numa das três opções, já vai — buscar/consumo direto ao pagamento;
  // entrega passa antes pelo endereço, como sempre. Fora daqui, nada muda.
  function escolherReceberNoModal(tipo: "delivery" | "retirada" | "dine_in") {
    setAgendamentoAberto(false);
    if (tipo === "delivery") { selecionarDelivery(); return; }
    setDelType(tipo); setBairroIdx(""); setErroEntrega("");
    go("sc-pay");
  }
  function fecharModalGps() {
    gpsPedido.current.id++;
    gpsProva.current=null;
    setGpsEmBusca(false);
    setGpsTremida(0);
    setGpsAvisoRepetido(false);
    setGpsModal("fechado");
  }
  function voltarEndereco() {
    setValidandoCamposCasa(false);
    if (gpsEstrito) { fecharModalGps(); gpsRepeticoes.current=0; setGpsFalhou(false); setGpsRecuperacao(null); }
    gpsPedido.current.id++;
    setOferecerPinoManual(false);
    setGpsEmBusca(false);
    setGpsNota("");
    setBairroGpsConfirmado(false);
    setMapaConfirmado(null);
    setMarcandoPinoEntrega(false);
    pontoGpsEntrega.current = null;
    pinoConfirmadoCheckout.current = null;
    gpsSugestaoAplicada.current = null;
    setComprovanteMapa(null);
    setCooperarComMapa(false);
    setBairroDropdownOpen(false);
    setRuaDropdownOpen(false);
    setErroEntrega("");
    if (enderecoAberto) setEnderecoAberto(false);
    else setDelType(null);
    if (conteudoRef.current) conteudoRef.current.scrollTop = 0;
  }
  function buscarLocalizacao() {
    if (gpsEmBusca || gpsModal==="confirmado" || delType !== "delivery") return;
    if(gpsEstrito){gpsProva.current=null;setGpsTremida(0)}
    const modalAoTentar = gpsModal;
    const clicouTentarDeNovo = gpsEstrito && (gpsModal==="repetir" || gpsModal==="fechado" && gpsTentativaFalhou);
    const tentativa = ++gpsPedido.current.id;
    const iniciou = agoraEmMs();
    medirLocalizacao("tentou");
    const cliqueMedido=gpsEstrito?medicaoTentativas().clique("gps"):Promise.resolve(null);
    let motivoMedido:EventoLocalizacaoCliente|undefined;
    let respostaManual=false;
    setGpsEmBusca(true);
    setGpsNota("");
    setBairroGpsConfirmado(false);
    setMapaConfirmado(null);
    setMarcandoPinoEntrega(false);
    pontoGpsEntrega.current = null;
    pinoConfirmadoCheckout.current = null;
    setComprovanteMapa(null);
    setCooperarComMapa(false);
    gpsSugestaoAplicada.current = null;
    // Com um ponto conhecido (divisa ou leitura aproximada), o mapa já abre nele.
    const informarGpsEstrito=(evento:EventoLocalizacaoCheckout, nota:string, perto?:{lat:number;lng:number;aproximado?:boolean})=> {
      if(gpsPedido.current.id!==tentativa)return;
      medirLocalizacao(evento);
      if(!respostaManual){
        const motivo=motivoMedido??(evento==="negou"?"gps_negado":evento==="gps_impreciso"?"gps_impreciso":evento==="falhou"?"gps_indisponivel":"gps_erro");
        void cliqueMedido.then(m=>m&&medicaoTentativas().enviar(motivo,{...m,tempo:Math.max(0,Math.min(60000,Math.round(agoraEmMs()-iniciou)))}));
      }
      setGpsEmBusca(false);
      setEnderecoAberto(false);
      setGpsFalhou(true);
      gpsRepeticoes.current=Math.min(3,gpsRepeticoes.current+1);
      // Os dados da loja: quem falha no 1º toque raramente acerta nos próximos.
      setOferecerPinoManual(true);
      const aviso = evento!=="negou" ? "fechado" : modalAoTentar==="fechado" && !clicouTentarDeNovo ? "bloqueado" : "repetir";
      setGpsRecuperacao({em:Date.now(),repeticoes:gpsRepeticoes.current,aviso});
      setGpsNota(nota);
      if(evento==="negou"){
        if(modalAoTentar==="repetir")setGpsTremida(tentativa);
        setGpsAvisoRepetido(aviso==="repetir");
        setGpsModal(aviso);
      }else setGpsModal("fechado");
      if(perto){abrirMapaEntrega(perto,perto.aproximado===true);setGpsNota(nota);}
    };
    const informarBloqueioGps = (evento: EventoLocalizacaoCheckout, nota: string) => {
      if (gpsPedido.current.id !== tentativa) return;
      medirLocalizacao(evento);
      setOferecerPinoManual(true);
      setEnderecoAberto(false);
      setGpsNota(nota);
      setGpsEmBusca(false);
    };
    const abrirManual = (evento: EventoLocalizacaoCheckout, nota: string, mostrarMapa = false, aproximacao?: { lat: number; lng: number }) => {
      if (gpsPedido.current.id !== tentativa) return;
      if(gpsEstrito){
        informarGpsEstrito(evento,aproximacao?"O GPS achou só a região. Arraste o mapa até a sua casa.":"O GPS não achou o lugar certo. Marque no mapa ou tente de novo.",aproximacao?{...aproximacao,aproximado:true}:undefined);
        return;
      }
      medirLocalizacao(evento);
      if (gpsObrigatorio) {
        // Uma aproximação só orienta o mapa depois de o cliente escolher ajustar.
        // Não preenche o endereço nem vira pino confirmado.
        setCentroPinoManual(aproximacao ?? null);
        setGpsNota("Preencha o endereço. Antes de continuar, use “Ajustar ponto no mapa” para marcar o local exato.");
      } else {
        if (mostrarMapa) abrirMapaEntrega();
        setGpsNota(nota);
      }
      setGpsEmBusca(false);
      setEnderecoAberto(true);
      if (conteudoRef.current) conteudoRef.current.scrollTop = 0;
    };
    function fixarGpsSemEndereco(achou: { lat: number; lng: number }, precisao: number) {
      if (!pontoNaJanelaEndereco(achou)) {
        abrirManual("sem_sugestao", "", false, achou);
        return;
      }
      // Coordenadas confiáveis não dependem do mapa saber o nome da rua ou bairro.
      // O pino permanece fixo; só o cliente preenche o texto que faltar.
      pontoGpsEntrega.current = { ...achou, precisao, bairro: "", ruaSugerida: "", medidoEm: agoraEmMs() };
      setMapaConfirmado(viewBoxLocalizacaoEntrega(achou.lat, achou.lng));
      setGpsNota("Ponto marcado. Preencha o bairro, a rua e o número.");
      setGpsEmBusca(false);
      setEnderecoAberto(true);
      setErroEntrega("");
      if (conteudoRef.current) conteudoRef.current.scrollTop = 0;
    }
    if (!navigator.geolocation) {
      if(gpsEstrito){informarGpsEstrito("falhou","Este navegador não tem GPS. Marque no mapa.");return}
      if (gpsObrigatorio) {
        informarBloqueioGps("falhou", "O GPS não está disponível neste navegador. Marque o ponto no mapa.");
        return;
      }
      abrirManual("falhou", "Sem GPS. Arraste o mapa até o endereço da entrega.", true);
      return;
    }
    function gpsFalhou(evento: EventoLocalizacaoCheckout, nota: string) {
      // Negação, tempo esgotado ou GPS indisponível não dispensam o pino.
      // O ponto pode ser escolhido no mapa sem pedir a permissão outra vez.
      if(gpsEstrito){informarGpsEstrito(evento,evento==="negou"?"":"O GPS do celular não respondeu. Marque no mapa ou tente de novo.");return}
      if (gpsObrigatorio) informarBloqueioGps(evento, nota);
      else abrirManual(evento, nota, true);
    }
    try {
      lerLocalizacao(navigator.geolocation, async coords => {
        if (gpsPedido.current.id !== tentativa) return;
        const achou = pontoDoDispositivo(coords);
        if (!achou) {
          abrirManual("gps_impreciso", "Localização imprecisa. Arraste o mapa até o endereço da entrega.", true);
          return;
        }
        if (achou.aproximado) {
          if (gpsObrigatorio) {
            abrirManual("gps_impreciso", "", false, achou);
            return;
          }
          medirLocalizacao("gps_impreciso");
          abrirMapaEntrega(achou, true);
          setGpsEmBusca(false);
          setGpsNota("Localização aproximada. Mova o mapa até o endereço da entrega.");
          return;
        }
        medirLocalizacao(agoraEmMs() - iniciou <= 3000 ? "gps_ate_3s" : "gps_acima_3s");
        try {
          const m=await aguardarMedicao(cliqueMedido);
          if(gpsPedido.current.id!==tentativa)return;
          const r = await fetch("/api/localizacao-endereco", {
            method: "POST", credentials: "omit", headers: {"Content-Type":"application/json"},
            body: JSON.stringify({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy,medicao:m?{...m,tempo:Math.max(0,Math.min(60000,Math.round(agoraEmMs()-iniciou)))}:undefined }),
            signal: AbortSignal.timeout?.(5000),
          });
          const q = r.ok ? await r.json() : null;
          if (gpsPedido.current.id !== tentativa) return;
          respostaManual=q?.status==="manual"&&!!m;
          const ajuste = preencherEnderecoGps(gpsObrigatorio ? { rua: "" } : { bairro: bairroSelecionado?.name, rua }, q, menu.neighborhoods);
          if(gpsEstrito){
            const token=q?.gpsConfirmacao, validade=q?.gpsValidoAte;
            if(!ajuste||typeof token!=="string"||!/^\d{13}\.[a-f0-9]{64}$/.test(token)||typeof validade!=="number"||validade<=Date.now()){
              if(q?.motivo==="divisa")informarGpsEstrito("sem_sugestao","Você está perto da divisa de dois bairros. Deixe o pino em cima da sua casa e toque em Usar este ponto.",achou);
              else informarGpsEstrito("sem_sugestao",q?.motivo==="fora"?"Este lugar fica fora dos bairros onde entregamos. Se a entrega é em outro lugar, marque no mapa.":"Não conseguimos conferir o lugar agora. Marque no mapa ou tente de novo.");
              return;
            }
            const prova={token,validade,bairro:ajuste.sugestao.bairro};
            if(modalAoTentar!=="fechado"){
              setGpsModal("confirmado");
              await new Promise(resolve=>setTimeout(resolve,window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches?650:1250));
              if(gpsPedido.current.id!==tentativa)return;
              if(validade<=Date.now()){informarGpsEstrito("sem_sugestao",GPS_CHECKOUT_REPETIR);return}
              setGpsModal("fechado");
            }
            gpsProva.current=prova;
            setOferecerPinoManual(false);
            setGpsFalhou(false);
            gpsRepeticoes.current=0;
            setGpsRecuperacao(null);
          }
          if (!ajuste) {
            if (gpsObrigatorio) {
              fixarGpsSemEndereco(achou, coords.accuracy);
              return;
            }
            abrirMapaEntrega(achou, true);
            medirLocalizacao("sem_sugestao");
            setGpsNota("O endereço não foi reconhecido. Confira o ponto no mapa.");
            return;
          }
          medirLocalizacao("endereco_sugerido");
          gpsSugestaoAplicada.current = ajuste.sugestao;
          setBairroIdx(ajuste.indice);
          setBairroDropdownOpen(false);
          setBairroGpsConfirmado(true);
          setMapaConfirmado(viewBoxLocalizacaoEntrega(coords.latitude, coords.longitude));
          pontoGpsEntrega.current = { lat: coords.latitude, lng: coords.longitude, precisao: coords.accuracy, bairro: ajuste.sugestao.bairro, ruaSugerida: ajuste.sugestao.rua, medidoEm: agoraEmMs() };
          setComprovanteMapa(typeof q?.mapaColaborativo === "string" ? q.mapaColaborativo : null);
          if (ajuste.preencherRua && (!gpsObrigatorio || !rua.trim())) setRua(ajuste.preencherRua);
          setEnderecoAberto(true);
          if (conteudoRef.current) conteudoRef.current.scrollTop = 0;
          setGpsNota(ajuste.sugestao.rua ? "Confira a rua e informe o número." : "Bairro encontrado. Digite a rua e o número.");
          setErroEntrega("");
        } catch {
          if (gpsPedido.current.id !== tentativa) return;
          if(gpsEstrito)informarGpsEstrito("sem_sugestao","A internet falhou ao conferir o lugar. Tente de novo ou marque no mapa.");
          else if (gpsObrigatorio) fixarGpsSemEndereco(achou, coords.accuracy);
          else abrirManual("sem_sugestao", "Não conseguimos confirmar seu endereço. Preencha abaixo.");
        } finally {
          if (gpsPedido.current.id === tentativa) setGpsEmBusca(false);
        }
      }, codigo => {
        if (gpsPedido.current.id !== tentativa) return;
        if(codigo===3)motivoMedido="gps_tempo";
        gpsFalhou(codigo === 1 ? "negou" : "falhou",
          codigo === 1 ? "Você pode marcar o ponto sem permitir o GPS." : "Não conseguimos usar o GPS. Arraste o mapa até o endereço da entrega.");
      });
    } catch {
      if (gpsPedido.current.id === tentativa) gpsFalhou("falhou", "Não conseguimos usar o GPS. Arraste o mapa até o endereço da entrega.");
    }
  }

  function abrirMapaAposFalha() {
    if(!oferecerPinoManual || gpsEmBusca || gpsModal==="confirmado")return;
    if(gpsEstrito)fecharModalGps();
    abrirMapaEntrega(null,true);
    setGpsNota("Arraste o mapa até o pino ficar em cima da sua casa.");
  }

  function abrirMapaEntrega(ponto?: { lat: number; lng: number } | null, aproximado = false) {
    if(gpsEstrito)void medicaoTentativas().enviar("mapa_abriu");
    setEnderecoAberto(true);
    setGpsNota("");
    setMapaSemArea(false);
    setPinoInicialAproximado(aproximado);
    setCentroPinoManual(ponto ? { lat: ponto.lat, lng: ponto.lng } : null);
    setMarcandoPinoEntrega(true);
  }

  function usarCasaEntrega() {
    if (!casaEntrega || gpsEmBusca) return;
    abrirMapaEntrega(casaEntrega);
    void usarPontoDoMapa(casaEntrega, casaEntrega);
  }

  function marcarCasaEntrega() {
    // A loja com GPS estrito já não salva por botão. Mantém o caminho
    // legado onde o GPS opcional e o antigo endereço local seguem ativos.
    if(gpsEstrito)return;
    const pino=pontoGpsEntrega.current;
    if(!delOk){
      setValidandoCamposCasa(true);setGpsNota("");setErroEntrega("");focarCampoEndereco();return;
    }
    if(!pino||!bairroSelecionado)return;
    const confirmado=criarConfirmacaoPinoCheckout(pino,{bairro:bairroSelecionado.name,rua,numero,referencia},agoraEmMs(),gpsObrigatorio);
    if(!confirmado){setGpsNota("Confira o ponto no mapa antes de salvar como Casa.");return}
    const salva=salvarCasaEntrega(window.localStorage,{bairro:bairroSelecionado.name,rua,numero,referencia,lat:pino.lat,lng:pino.lng});
    if(salva){setCasaEntrega(salva);setGpsNota("Minha casa salva neste navegador.");}
    else setGpsNota("Não conseguimos salvar a Casa neste navegador.");
  }
  async function esquecerCasaEntrega(){
    if(casaOcupada)return;
    if(!gpsEstrito){
      if(removerCasaEntrega(localStorage)){setCasaEntrega(null);setGpsNota("Minha casa removida deste navegador.");}
      return;
    }
    casaRevisao.current++;
    setCasaOcupada(true);
    try{
      const ok=memoriaEnderecoTipo==="conta"
        ? (await fetchCliente("/api/cliente/ultimo-endereco",{method:"DELETE"})).ok
        : memoriaEnderecoTipo==="dispositivo"&&esquecerUltimoEnderecoDispositivo(localStorage);
      if(!ok){setGpsNota("Não conseguimos esquecer o endereço. Tente novamente.");return}
      setCasaEntrega(null);setUltimoEhCasa(false);setCasaEscolha(false);setNomeMinhaCasa(null);
      setGpsNota("O endereço foi removido dos próximos pedidos.");
    }catch{setGpsNota("Não conseguimos esquecer o endereço. Tente novamente.");}
    finally{setCasaOcupada(false)}
  }

  async function usarPontoDoMapa(ponto: { lat: number; lng: number }, casa?: CasaEntrega,arrastou=false) {
    if (gpsEmBusca || delType !== "delivery") return;
    const tentativa = ++gpsPedido.current.id;
    setGpsEmBusca(true);
    setGpsNota("");
    setMapaSemArea(false);
    try {
      const m=gpsEstrito&&!casa?await aguardarMedicao(medicaoTentativas().clique("mapa",arrastou)):null;
      if(gpsPedido.current.id!==tentativa)return;
      const r = await fetch("/api/localizacao-endereco", {
        method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: ponto.lat, lon: ponto.lng, origem: "mapa",medicao:m??undefined }),
        signal: AbortSignal.timeout?.(5000),
      });
      const q = r.ok ? await r.json() : null;
      if (gpsPedido.current.id !== tentativa) return;
      const ajuste = preencherEnderecoGps({ rua: "" }, q, menu.neighborhoods);
      if(gpsEstrito){
        const token=q?.gpsConfirmacao, validade=q?.gpsValidoAte;
        if(!ajuste||typeof token!=="string"||!/^\d{13}\.[a-f0-9]{64}$/.test(token)||typeof validade!=="number"||validade<=Date.now()){
          setMapaSemArea(true);
          setGpsNota(q?.motivo==="fora"?"Este ponto fica fora dos bairros onde entregamos. Arraste o mapa até a casa.":"Não conseguimos conferir este ponto agora. Tente de novo.");
          return;
        }
        if (!casa || casa.bairro === ajuste.sugestao.bairro) {
          gpsProva.current={token,validade,bairro:ajuste.sugestao.bairro};
        }
      }
      if (!ajuste) {
        if (gpsObrigatorio && !casa && pontoNaJanelaEndereco(ponto)) {
          pontoGpsEntrega.current = { ...ponto, origem: "mapa", bairro: "", ruaSugerida: "", medidoEm: agoraEmMs() };
          pinoConfirmadoCheckout.current = null;
          setMapaConfirmado(viewBoxLocalizacaoEntrega(ponto.lat, ponto.lng));
          setBairroGpsConfirmado(false);
          setComprovanteMapa(null);
          setCooperarComMapa(false);
          setMarcandoPinoEntrega(false);
          setGpsNota("Ponto marcado. Confira o endereço que você digitou.");
          setErroEntrega("");
          return;
        }
        setMapaSemArea(true);
        setGpsNota("O mapa não confirmou este ponto. Ajuste o pino ou digite o endereço para continuar.");
        return;
      }
      if (casa && casa.bairro !== ajuste.sugestao.bairro) {
        setGpsNota("O bairro da Casa salva mudou no mapa. Confira o pino e confirme o endereço novamente.");
        return;
      }
      const bairroMudou = !!bairroSelecionado && bairroSelecionado.name !== ajuste.sugestao.bairro;
      const anterior = pontoGpsEntrega.current?.ruaSugerida;
      const ruaNova = casa?.rua ?? (bairroMudou ? ajuste.sugestao.rua : ruaDepoisDeAjustarPino(rua, anterior, ajuste.sugestao.rua));
      if (ruaNova !== null) setRua(ruaNova);
      if (casa || bairroMudou) {
        setNumero(casa?.numero ?? "");
        setReferencia(casa?.referencia ?? "");
      }
      pontoGpsEntrega.current = { ...ponto, origem: "mapa", bairro: ajuste.sugestao.bairro, ruaSugerida: ruaNova ?? "", medidoEm: agoraEmMs() };
      pinoConfirmadoCheckout.current = null;
      setBairroIdx(ajuste.indice);
      setBairroDropdownOpen(false);
      setBairroGpsConfirmado(false);
      setMapaConfirmado(viewBoxLocalizacaoEntrega(ponto.lat, ponto.lng));
      setComprovanteMapa(null);
      setCooperarComMapa(false);
      gpsSugestaoAplicada.current = null;
      setMarcandoPinoEntrega(false);
      const destino = menu.neighborhoods[Number(ajuste.indice)];
      if (gpsEstrito && casa) {
            gpsRepeticoes.current=0;
        setGpsFalhou(false);
        setGpsRecuperacao(null);
      }
      setGpsNota(gpsEstrito ? "" : destino
        ? `${casa ? "Casa selecionada" : "Ponto marcado"}: ${destino.name} · entrega ${money(destino.fee)}. Confira o endereço.`
        : "Ponto atualizado. Confira a rua e o número.");
      setErroEntrega("");
    } catch {
      if (gpsPedido.current.id === tentativa) setGpsNota("Não conseguimos conferir esse ponto. Tente novamente ou volte ao endereço.");
    } finally {
      if (gpsPedido.current.id === tentativa) setGpsEmBusca(false);
    }
  }

  const bairroErro = enderecoErroAtivo && bairroIdx === "";
  const ruaErro = enderecoErroAtivo && !ruaOk;
  const numeroErro = enderecoErroAtivo && !numeroOk;
  const enderecoErroStyle = { borderColor: "var(--danger)", background: "color-mix(in srgb, var(--danger) 8%, transparent)", boxShadow: "0 0 0 1px color-mix(in srgb, var(--danger) 18%, transparent)" };
  const payOk = !!nome.trim() && (telefoneValido(telefone) || vinculoWhatsappAtivo) && (!!payment || premioSemCobranca);

  const primeiraEsgotada = !!f1 && saborEsgotado(f1);
  const segundaEsgotada = !!f2 && saborEsgotado(f2);
  const bordaSelecionadaEsgotada = !!border && bordaEsgotada(border);
  const cartEsgotado = cart.some((c) => cartItemEsgotadoAtual(c, menu));

  // Reage ao cardápio atualizado pelo polling: se o sabor/borda que o cliente
  // está montando ficou esgotado, limpa só essa seleção (buildOk volta a ser
  // falso e ele não consegue continuar). Não mexe no carrinho.
  useEffect(() => {
    queueMicrotask(() => {
      if (f1 && primeiraEsgotada) {
        setF1(f2 && !segundaEsgotada ? f2 : null);
        setF2(null);
        showToast("Um sabor que você escolheu ficou esgotado.");
      } else if (f2 && segundaEsgotada) {
        setF2(null);
        showToast("Um sabor que você escolheu ficou esgotado.");
      }
      if (border && bordaSelecionadaEsgotada) {
        setBorder(null);
        setBorderPrice(0);
        showToast("A borda que você escolheu ficou esgotada.");
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f1, f2, border, primeiraEsgotada, segundaEsgotada, bordaSelecionadaEsgotada]);

  function getEnderecoErro() {
    const faltando = [bairroIdx === "" ? "bairro" : "", !ruaOk ? "rua" : "", !numeroOk ? "numero" : ""].filter(Boolean);
    if (faltando.length === 0) return "";
    if (faltando.length === 1) {
      if (faltando[0] === "bairro") return "Selecione o bairro";
      if (faltando[0] === "rua") return "Preencha a rua";
      return "Preencha o número";
    }
    const lista = faltando.length === 2 ? faltando.join(" e ") : faltando.slice(0, -1).join(", ") + " e " + faltando[faltando.length - 1];
    return "Falta preencher: " + lista;
  }

  function pedirGpsNovamente() {
    gpsProva.current=null;
    pontoGpsEntrega.current=null;
    pinoConfirmadoCheckout.current=null;
    setGpsModal("fechado");
    setGpsAvisoRepetido(false);
    setEnderecoAberto(false);
    setGpsNota(GPS_CHECKOUT_REPETIR);
    go("sc-delivery");
  }
  function continueToPayment() {
    if (gpsEstrito && delType==="delivery" && mapaConfirmado && bairroSelecionado &&
        pontoGpsEntrega.current?.bairro && pontoGpsEntrega.current.bairro!==bairroSelecionado.name) {
      setGpsNota("O bairro mudou. Confira o ponto no mapa antes de continuar.");
      return;
    }
    if(gpsEstrito&&delType==="delivery"&&!gpsAindaValido(bairroSelecionado?.name??"")){pedirGpsNovamente();return}
    if (!delOk) {
      setErroEntrega(getEnderecoErro());
      focarCampoEndereco();
      return;
    }
    setErroEntrega("");
    pinoConfirmadoCheckout.current = criarConfirmacaoPinoCheckout(
      delType === "delivery" ? pontoGpsEntrega.current : null,
      { bairro: bairroSelecionado?.name ?? "", rua, numero, referencia },
      agoraEmMs(),
      gpsObrigatorio,
    );
    if (delType === "delivery" && gpsObrigatorio && !pinoConfirmadoCheckout.current) {
      const ponto = pontoGpsEntrega.current;
      setGpsNota(ponto?.bairro && ponto.bairro !== bairroSelecionado?.name
        ? "O bairro escolhido é diferente do bairro do pino. Confira o bairro ou toque em “Ajustar ponto no mapa”."
        : "Toque em “Ajustar ponto no mapa” para conferir e confirmar o ponto antes de continuar.");
      return;
    }
    if (delType === "delivery") {
      const medicao = medirConfirmacaoEndereco(pinoConfirmadoCheckout.current, gpsSugestaoAplicada.current, {
        bairro: bairroSelecionado?.name ?? "", rua,
      });
      if (medicao.alterouSugestao) medirLocalizacao("alterou_sugestao");
      medirLocalizacao(medicao.evento);
      medirLocalizacao("avancou_pagamento");
      if(gpsEstrito)void medicaoTentativas().enviar("avancou");
      if (bairroGpsConfirmado && cooperarComMapa && comprovanteMapa &&
        pinoConfirmadoCheckout.current && pinoConfirmadoCheckout.current.origem !== "mapa") {
        try {
          const key="cf_mapa_colaborador";
          const atual=JSON.parse(localStorage.getItem(key) ?? "null") as { id?:string; vence?:number } | null;
          const agora=agoraEmMs();
          const valido=atual?.id && (atual.vence ?? 0)>agora;
          const colaborador=valido ? atual.id! : crypto.randomUUID();
          if(!valido) localStorage.setItem(key,JSON.stringify({id:colaborador,vence:agora+30*86400000}));
          void enviarComNovaTentativa((...args)=>fetch(...args), "/api/mapa-colaborativo", { method:"POST",credentials:"omit",keepalive:true,headers:{"Content-Type":"application/json"},body:JSON.stringify({comprovante:comprovanteMapa,rua,colaborador}) });
        } catch { /* Sem identificador anônimo, a contribuição é ignorada. */ }
        setCooperarComMapa(false);
        setComprovanteMapa(null);
      }
    }
    go("sc-pay");
  }

  function paymentFamilyBehavior(value: string | null): "pix" | "dinheiro" | "cartao" | "misto" | "unknown" {
    if (!value) return "unknown";
    const normalizado = value.toLowerCase();
    if (normalizado.includes("misto")) return "misto";
    if (normalizado.includes("pix")) return "pix";
    if (normalizado.includes("dinheiro")) return "dinheiro";
    if (normalizado.includes("cart")) return "cartao";
    return "unknown";
  }
  function paymentLabel(value: string) { return value === "Cartao" ? "Cartão" : value === "Misto" ? "Pagamento misto" : value; }
  function paymentIcon(value: string) { if (value === "Misto") return <span className="payment-icon-misto"><IconePix size={16} /><IconeDinheiro size={17} /></span>; const Icon = ({ Pix: IconePix, Dinheiro: IconeDinheiro, Cartao: IconeCartao } as Record<string, typeof IconePix>)[value]; return Icon ? <Icon size={22} /> : <Wallet size={20} aria-hidden="true" />; }
  function paymentHint(value: string) {
    return ({ Pix: "A loja confirma o Pix.", Dinheiro: "Escolha se precisa de troco.", Cartao: "Pague na maquininha.", Misto: "Parte no Pix, parte em dinheiro." } as Record<string, string>)[value] || "Forma de pagamento";
  }
  function paymentSummary(value: string) {
    if (value === "Misto") {
      if (!hibridoAtual) return paymentHint(value);
      const linhaTroco = trocoOpcao === "nao" ? "Sem troco" : trocoOpcao === "sim" && troco.trim() ? `Troco para ${troco}` : null;
      return (
        <>
          {`Pix ${money(hibridoAtual.pix)} + Dinheiro ${money(hibridoAtual.dinheiro)}`}
          {linhaTroco && <><br />{linhaTroco}</>}
        </>
      );
    }
    if (value !== payment) return paymentHint(value);
    if (value === "Dinheiro") {
      if (trocoOpcao === "nao") return "Sem troco";
      if (trocoOpcao === "sim" && troco.trim()) return `Troco para ${troco}`;
      return "Troco pendente";
    }
    // Selecionado já se vê no card forte; a linha curta continua explicando.
    return paymentHint(value);
  }
  function focarDadosAposPagamento() {
    requestAnimationFrame(() => {
      const blocoDados = document.getElementById("pilot-pay-personal");
      if (!blocoDados) return;
      blocoDados.focus({ preventScroll: true });
      blocoDados.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
    });
  }
  function openPaymentConfig(value: string) {
    setErroPagamento("");
    // Selecionar não envia pedido nem gera cobrança. finish() segue sendo a única confirmação.
    if (value === "Pix" || value === "Cartao") {
      // Tocar de novo no já selecionado mantém: não desseleciona nem pula a tela.
      // Trocar é tocar em outra opção. Dinheiro/misto reabrem pra ajustar.
      if (payment === value) return;
      setPayment(value);
      setTroco(""); setTrocoOpcao(null); setErroTroco("");
      setMistoPixInput(""); setMistoDinheiroInput(""); setErroMisto("");
      setPaymentModal(null);
      focarDadosAposPagamento();
      return;
    }
    if (value !== "Dinheiro" && value !== "Misto") setErroTroco("");
    if (value === "Misto") {
      setErroMisto("");
      // Reabrir com os valores já confirmados (se houver) para o cliente ajustar.
      if (hibridoAtual) {
        setMistoPixInput(hibridoAtual.pix.toFixed(2).replace(".", ","));
        setMistoDinheiroInput(hibridoAtual.dinheiro.toFixed(2).replace(".", ","));
      } else {
        setMistoPixInput("");
        setMistoDinheiroInput("");
        setTrocoOpcao(null);
        setTroco("");
        setErroTroco("");
      }
    }
    setPaymentModal(value);
  }
  function confirmDinheiroSemTroco() {
    setPayment("Dinheiro");
    setTrocoOpcao("nao");
    setTroco("");
    setErroTroco("");
    setErroPagamento("");
    setPaymentModal(null);
    focarDadosAposPagamento();
  }
  function onChangeMistoPix(v: string) {
    setMistoPixInput(v);
    if (erroMisto) setErroMisto("");
    const num = parseValorInput(v);
    if (!isNaN(num) && num >= 0 && num <= finalTotal + 0.001) {
      setMistoDinheiroInput(Math.max(0, finalTotal - num).toFixed(2).replace(".", ","));
    }
  }
  function onChangeMistoDinheiro(v: string) {
    setMistoDinheiroInput(v);
    if (erroMisto) setErroMisto("");
    const num = parseValorInput(v);
    if (!isNaN(num) && num >= 0 && num <= finalTotal + 0.001) {
      setMistoPixInput(Math.max(0, finalTotal - num).toFixed(2).replace(".", ","));
    }
  }
  function confirmMistoPagamento() {
    // A validação da soma e a forma canônica da string vêm do módulo puro
    // (src/lib/pagamentoComposto.ts), compartilhado com a edição do pedido e
    // com o servidor: a tela nunca monta a string de pagamento por conta
    // própria, o que garante que o formato gravado seja sempre parseável.
    const composto = montarPagamentoComposto(mistoPixInput, mistoDinheiroInput, finalTotal);
    if (!composto.ok) { setErroMisto(composto.erro); return; }
    const dinheiroNum = parseValorInput(mistoDinheiroInput);
    if (!trocoOpcao) { setErroTroco("Escolha se você precisa de troco."); return; }
    if (trocoOpcao === "sim" && !troco.trim()) { setErroTroco("Informe para quanto precisa de troco."); return; }
    if (trocoOpcao === "sim") {
      const trocoNum = parseValorInput(troco);
      if (isNaN(trocoNum) || trocoNum <= dinheiroNum) { setErroTroco(`O troco é sobre a parte em dinheiro — informe um valor maior que ${money(dinheiroNum)}.`); return; }
    }
    setPayment(composto.valor);
    setErroPagamento("");
    setErroMisto("");
    setPaymentModal(null);
    focarDadosAposPagamento();
  }
  function confirmPaymentConfig() {
    if (!paymentModal) return;
    if (paymentModal === "Misto") { confirmMistoPagamento(); return; }
    if (paymentModal === "Dinheiro") {
      if (!trocoOpcao) { setErroTroco("Escolha se você precisa de troco."); return; }
      if (trocoOpcao === "sim" && !troco.trim()) { setErroTroco("Informe para quanto precisa de troco."); return; }
      if (trocoOpcao === "sim") {
        const trocoNum = parseFloat(troco.replace(",", ".").replace(/[^\d.]/g, ""));
        if (isNaN(trocoNum) || trocoNum <= cartTotal + fee) { setErroTroco("O valor do troco precisa ser maior que o total do pedido."); return; }
      }
    }
    setPayment(paymentModal);
    setErroPagamento("");
    if (paymentModal !== "Dinheiro") { setTroco(""); setTrocoOpcao(null); setErroTroco(""); }
    // Trocar para um método puro descarta qualquer rascunho de pagamento misto,
    // pra nunca deixar um payload híbrido antigo escapar no envio do pedido.
    setMistoPixInput("");
    setMistoDinheiroInput("");
    setErroMisto("");
    setPaymentModal(null);
    focarDadosAposPagamento();
  }

  async function finish() {
    if (envioEmCurso.current) return;
    try {
      if (localStorage.getItem(PREMIO_CARRINHO) && !cart.some((item) => item.premioRanking)) {
        showToast("Seu prêmio ainda não foi carregado. Volte a Meus prêmios e tente novamente; seu direito está preservado.");
        return;
      }
    } catch { /* Storage indisponível não interfere no checkout sem prêmio. */ }
    if (cartEsgotado && !envioCheckoutIncerto) { showToast("Um item do seu pedido ficou esgotado. Remova para continuar."); return; }
    if(gpsEstrito&&delType==="delivery"&&!envioCheckoutIncerto&&!gpsAindaValido(bairroSelecionado?.name??"")){pedirGpsNovamente();return}
    if (delType === "delivery" && !delOk) { setEnderecoAberto(true); setErroEntrega(getEnderecoErro()); go("sc-delivery"); return; }
    if (delType === "delivery" && gpsObrigatorio) {
      const endereco = { bairro: bairroSelecionado?.name ?? "", rua, numero, referencia };
      const confirmado = recuperarPinoConfirmadoCheckout(pinoConfirmadoCheckout.current, endereco, agoraEmMs())
        ?? criarConfirmacaoPinoCheckout(pontoGpsEntrega.current, endereco, agoraEmMs(), true);
      if (!confirmado) {
        go("sc-delivery");
        setEnderecoAberto(true);
        const ponto = pontoGpsEntrega.current;
        setGpsNota(ponto?.bairro && ponto.bairro !== bairroSelecionado?.name
          ? "O bairro escolhido é diferente do bairro do pino. Confira o bairro ou toque em “Ajustar ponto no mapa”."
          : "Toque em “Ajustar ponto no mapa” para confirmar o ponto antes de concluir o pedido.");
        return;
      }
      pinoConfirmadoCheckout.current = confirmado;
    }
    let hasError = false;
    if (!nome.trim()) { setErroNome("Me diz seu nome pra gente identificar o pedido."); setEditandoIdentidade(true); nomeRef.current?.focus(); hasError = true; }
    else { setErroNome(""); }
    if (!telefoneValido(telefone) && !vinculoWhatsappAtivo) { setErroTelefone("Coloca um WhatsApp válido pra pizzaria falar com você se precisar."); setEditandoIdentidade(true); if (!hasError) telefoneRef.current?.focus(); hasError = true; }
    else { setErroTelefone(""); }
    if (!payment && !premioSemCobranca) { setErroPagamento("pagamento"); if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); hasError = true; }
    else { setErroPagamento(""); }
    if (payment === "Dinheiro" && !premioSemCobranca) {
      if (!trocoOpcao) {
        setErroTroco("Escolha se você precisa de troco.");
        if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        hasError = true;
      } else if (trocoOpcao === "sim" && !troco.trim()) {
        setErroTroco("Informe para quanto precisa de troco.");
        if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        hasError = true;
      } else if (trocoOpcao === "sim") {
        const trocoNum = parseFloat(troco.replace(",", ".").replace(/[^\d.]/g, ""));
        if (isNaN(trocoNum) || trocoNum <= cartTotal + fee) { setErroTroco("O valor do troco precisa ser maior que o total do pedido."); if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); hasError = true; }
        else { setErroTroco(""); }
      } else { setErroTroco(""); }
    } else if (isHibrido && hibridoAtual && !premioSemCobranca) {
      // Rechecagem defensiva: o carrinho pode ter mudado depois do modal confirmar o misto.
      if (!hibridoSomaValida) {
        setErroPagamento("A divisão do pagamento misto não bate mais com o total. Ajuste os valores.");
        if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        hasError = true;
      } else if (hibridoAtual.dinheiro > 0) {
        if (!trocoOpcao) {
          setErroTroco("Escolha se você precisa de troco.");
          if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          hasError = true;
        } else if (trocoOpcao === "sim" && !troco.trim()) {
          setErroTroco("Informe para quanto precisa de troco.");
          if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          hasError = true;
        } else if (trocoOpcao === "sim") {
          const trocoNum = parseValorInput(troco);
          if (isNaN(trocoNum) || trocoNum <= hibridoAtual.dinheiro) { setErroTroco(`O troco é sobre a parte em dinheiro — informe um valor maior que ${money(hibridoAtual.dinheiro)}.`); if (!hasError) pagamentoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); hasError = true; }
          else { setErroTroco(""); }
        } else { setErroTroco(""); }
      } else { setErroTroco(""); }
    } else { setErroTroco(""); }
    if (hasError) return;
    trackBehavior("order_submit_attempt", { source: "checkout", screen: "sc-pay", target: "checkout", cartItems: cartCount, cartDistinctItems: cart.length, deliveryType: delType || "unknown", paymentFamily: paymentFamilyBehavior(payment) });
    envioEmCurso.current = true;
    setSending(true);
    // Presente da Jornada do Chef: campo dedicado, nunca um item do carrinho.
    // O servidor reconstrói produto/preço/quantidade a partir do snapshot da
    // própria recompensa — o cliente só informa QUAL recompensa reservada
    // usar e (pizza) o sabor escolhido.
    const itemRecompensaJornada = cart.find((c) => c.recompensaJornadaId);
    const itemPremioRanking = cart.find((c) => c.premioRanking);
    const itensSemRecompensa = cart.filter((c) => !c.recompensaJornadaId && !c.premioRanking);
    const pinoParaEnvio = gpsObrigatorio && delType === "delivery" ? pinoConfirmadoCheckout.current : null;
    const payload = { ...(pinoParaEnvio ? { pinoCheckout: {
      lat: pinoParaEnvio.lat, lng: pinoParaEnvio.lng, confirmado: true as const,
      ...(pinoParaEnvio.origem === "mapa" ? { origem: "mapa" as const } : { precisao: pinoParaEnvio.precisao }),
    } } : {}), cliente: nome.trim(), telefone: telefone.trim() || undefined, whatsappToken: waToken || undefined, codigoCardapio: codigoCardapio || undefined, agendadoParaISO: agendadoParaISO || undefined, usarOutroWhatsapp: usarOutroWhatsapp || undefined, behaviorSessionId: getBehaviorSessionId() || undefined, itens: itensSemRecompensa.map((c) => ({ kind: c.kind, name: c.name, detail: c.detail, price: c.price, qty: c.qty, ...(c.promoId ? { promoId: c.promoId } : {}), ...(c.pizzaSelection ? { pizzaSelection: c.pizzaSelection } : {}), ...(c.simpleSelection ? { simpleSelection: c.simpleSelection } : {}) })), ...(itemRecompensaJornada ? { recompensaJornada: { recompensaId: itemRecompensaJornada.recompensaJornadaId, ...(itemRecompensaJornada.recompensaEscolha ? { escolha: itemRecompensaJornada.recompensaEscolha } : {}) } } : {}), tipoEntrega: delType, bairro: delType === "delivery" ? menu.neighborhoods[+bairroIdx].name : undefined, rua: delType === "delivery" ? rua : undefined, numero: delType === "delivery" && numero.trim() ? numero.trim() : undefined, referencia: delType === "delivery" && referencia.trim() ? referencia.trim() : undefined, observacao: observacao.trim() || undefined, taxaEntrega: fee, pagamento: payment, troco: (payment === "Dinheiro" || isHibrido) ? (trocoOpcao === "nao" ? "Sem troco" : troco.trim()) : undefined, resgateId: resgatePontos && new Date(resgatePontos.expiraEm).getTime() > agoraEmMs() ? resgatePontos.resgateId : undefined };
    let iniciouEnvio = false;
    try {
      const storage = (() => { try { return sessionStorage; } catch { return null; } })();
      const payloadSemId = itemPremioRanking?.premioRanking
        ? { ...payload, pagamento: premioSemCobranca ? "Prêmio (sem cobrança)" : payload.pagamento,
            premioRanking: { id: itemPremioRanking.premioRanking.id, selecao: itemPremioRanking.premioRanking.selecao },
            whatsappToken: undefined, resgateId: undefined }
        : payload;
      const tentativa = await identificarTentativa(
        { ...payloadSemId, behaviorSessionId: undefined, premioRequestId: itemPremioRanking?.premioRanking?.clientRequestId },
        tentativaCheckout.current, storage,
      );
      tentativaCheckout.current = guardarEstadoTentativa(tentativa, true, storage);
      iniciouEnvio = true;
      const { resposta: r, dados: data } = await enviarCheckout<PixClientePedido>(itemPremioRanking || (gpsEstrito&&delType==="delivery") ? fetchCliente : fetch,
        { ...payloadSemId, ...(delType === "delivery" ? { taxaEntregaVista: fee, ...(gpsEstrito?{gpsConfirmacao:gpsProva.current?.token,nomearMinhaCasa:tituloMinhaCasa}:{}) } : {}), clientRequestId: itemPremioRanking?.premioRanking?.clientRequestId ?? tentativa.id });
      if (!data.ok && data.code==="gps_obrigatorio") {
        tentativaCheckout.current=guardarEstadoTentativa(tentativa,false,storage);
        setEnvioCheckoutIncerto(false);
        pedirGpsNovamente();
        return;
      }
      if (!data.ok && (data.code === "taxa_entrega_mudou" || data.code === "mapa_entrega_indisponivel")) {
        tentativaCheckout.current = guardarEstadoTentativa(tentativa, false, storage);
        setEnvioCheckoutIncerto(false);
        if (data.code === "taxa_entrega_mudou") atualizarMenu?.();
        showToast(typeof data.error === "string" ? data.error : "Confira a taxa antes de tentar novamente.");
        return;
      }
      if (!data.ok && (data.unresolved === true || r.status >= 500 || r.status === 408)) {
        setEnvioCheckoutIncerto(true);
        showToast("Ainda não sabemos se o pedido entrou. Confira o mesmo pedido, sem enviá-lo com mudanças.");
        return;
      }
      tentativaCheckout.current = guardarEstadoTentativa(tentativa, false, storage);
      setEnvioCheckoutIncerto(false);
      if (data.ok && itemPremioRanking) { try { localStorage.removeItem(PREMIO_CARRINHO); } catch { /* O pedido já foi aceito. */ } }
      const confirmarPino = delType === "delivery" ? pinoConfirmadoCheckout.current : null;
      const salvouPino = !!pinoParaEnvio || !confirmarPino || !data.ok || await salvarPinoDoCheckout(
        confirmarPino, { bairro: bairroSelecionado?.name ?? "", rua, numero, referencia },
        { id: data.pedidoId, token: data.statusToken }, agoraEmMs(),
      );
      if(data.ok && gpsEstrito && delType==="delivery" && pinoParaEnvio && data.memoriaEndereco){
        const endereco=validarCasaEntrega({bairro:payloadSemId.bairro,rua:payloadSemId.rua,numero:payloadSemId.numero,referencia:payloadSemId.referencia??"",lat:pinoParaEnvio.lat,lng:pinoParaEnvio.lng});
        const {tipo,ordem}=data.memoriaEndereco;
        try{
          if(endereco&&tipo==="dispositivo"&&guardarUltimoEnderecoDispositivo(localStorage,{endereco,ordem,minhaCasa:tituloMinhaCasa})){
            setCasaEntrega(endereco);setUltimoEhCasa(tituloMinhaCasa);setMemoriaEnderecoTipo("dispositivo");
          }
        }catch{/* Armazenamento desativado não transforma pedido aceito em erro. */}
      }
      if (data.ok) {
        pontoGpsEntrega.current = null;
        pinoConfirmadoCheckout.current = null;
        setMapaConfirmado(null);
        setBairroGpsConfirmado(false);
      }
      const pedidoConfirmadoFoiPix = !premioSemCobranca && !!payment?.toLowerCase().includes("pix");
      if (data.ok) { tentativaCheckout.current = null; try { sessionStorage.removeItem(CHAVE_TENTATIVA); } catch {} analyticsVisita.current = null; gpsSugestaoAplicada.current = null; trackBehavior("action_result", { source: "checkout", screen: "sc-pay", target: "checkout", action: "checkout_submit", outcome: "success" }); try { localStorage.setItem("cf_nome", nome.trim()); if (telefone.trim()) localStorage.setItem("cf_tel", telefone.trim()); } catch {} try { sessionStorage.removeItem("cf_draft"); } catch {} if (itemRecompensaJornada) limparReferenciaRecompensa(localStorage); try { sessionStorage.removeItem("cf_resgate_pontos"); } catch {} setResgatePontos(null); try { const resumo = { id: String(data.pedidoId), numero: typeof data.numero === "number" ? data.numero : undefined, ts: agoraEmMs(), statusToken: typeof data.statusToken === "string" ? data.statusToken : undefined }; localStorage.setItem("cf_ultimo_pedido", JSON.stringify(resumo)); } catch {} setStatusPedidoConfirmado("novo"); setStatusPixCliente(pedidoConfirmadoFoiPix ? "aguardando_pix" : "nao_pix"); setPedidoConfirmado({ id: data.pedidoId, numero: data.numero, total: data.total, ...(typeof data.statusToken === "string" ? { statusToken: data.statusToken } : {}), ...(data.pix ? { pix: data.pix } : {}) }); if (pedidoConfirmadoFoiPix && typeof data.statusToken === "string") { salvarReferenciaPixPendente(localStorage, { pedidoId: String(data.pedidoId), statusToken: data.statusToken, numero: typeof data.numero === "number" ? data.numero : undefined }); } const pagamentoRanking: RankingProspeccaoStatusPagamento = pedidoConfirmadoFoiPix ? "aguardando_pix" : "nao_pix"; setConviteRankingPedido(false); go("sc-done"); if (!salvouPino) showToast("Pedido registrado. Não conseguimos salvar o ponto; confira no acompanhamento.") ; if (pagamentoRanking === "nao_pix") void avaliarConviteRankingPosPedido(pagamentoRanking); } else { trackBehavior("action_result", { source: "checkout", screen: "sc-pay", target: "checkout", action: "checkout_submit", outcome: "failure", failureCode: r.status >= 500 ? "service_unavailable" : "request_rejected" }); if (resgatePontos && typeof data.error === "string" && /resgate/i.test(data.error)) { try { sessionStorage.removeItem("cf_resgate_pontos"); } catch {} setResgatePontos(null); } showToast(typeof data.error === "string" ? data.error : "Erro ao enviar. Tente de novo."); }
    } catch (error) {
      if (iniciouEnvio || error instanceof TentativaPendente) setEnvioCheckoutIncerto(true);
      trackBehavior("action_result", { source: "checkout", screen: "sc-pay", target: "checkout", action: "checkout_submit", outcome: "failure", failureCode: "network_error" });
      showToast(error instanceof TentativaPendente ? error.message : iniciouEnvio
        ? "Ainda não sabemos se o pedido entrou. Confira o mesmo pedido, sem enviá-lo com mudanças."
        : "Não foi possível preparar o pedido. Tente de novo.");
    } finally { envioEmCurso.current = false; setSending(false); }
  }
  function resetAll(voltando = false) { setAgendadoParaISO(null); setAgendamentoAberto(false); gpsRepeticoes.current=0; setGpsRecuperacao(null); setGpsFalhou(false); setOferecerPinoManual(false); conviteRankingPagamentoAvaliadoRef.current = null; medicaoTentativas().limpar(); setNomeMinhaCasa(null); if(gpsEstrito){setCasaEntrega(null);setUltimoEhCasa(false)} setCasaEscolha(null); setCart([]); resetBuild(); setDelType(null); setEnderecoAberto(false); setBairroIdx(""); setBairroQuery(""); setBairroDropdownOpen(false); setRua(""); setRuaSugestoes([]); setRuaDropdownOpen(false); setNumero(""); setReferencia(""); setPayment(null); setTroco(""); setTrocoOpcao(null); setPaymentModal(null); setMistoPixInput(""); setMistoDinheiroInput(""); setErroMisto(""); setObservacao(""); setErroNome(""); setErroTelefone(""); setErroPagamento(""); setErroEntrega(""); setErroTroco(""); setPedidoConfirmado(null); setConviteRankingPedido(false); setStatusPedidoConfirmado("novo"); setStatusPixCliente("aguardando_pix"); setRestoredDraft(false); setEditandoIdentidade(false); try { sessionStorage.removeItem("cf_draft"); } catch {} go("sc-start", voltando); }

  const stepMap: Record<string, number> = { "sc-start": 0, "sc-build": 0, "sc-border": 0, "sc-addons": 0, "sc-list": 0, "sc-novidades": 0, "sc-suco-leite": 0, "sc-macarronada-size": 0, "sc-macarronada-addon": 0, "sc-promo": 0, "sc-cart": 1, "sc-delivery": 2, "sc-pay": 3, "sc-done": 3 };
  const stepIdx = stepMap[screen] ?? 0;
  const STEPS = ["Itens", "Sacola", "Entrega", "Pagar"];
  const showStrongCartCta = cartCount > 0 && ["sc-list", "sc-novidades", "sc-suco-leite", "sc-macarronada-size", "sc-promo"].includes(screen);
  // Bottom nav só nas telas de navegação/exploração — some nas telas de
  // escolha/foco (tamanho, sabor, borda, com/sem leite, entrega, pagamento
  // etc.) pra não competir com o CTA principal daquela etapa.
  const showBottomNav = ["sc-start", "sc-list", "sc-cart", "sc-done"].includes(screen);
  // Único ponto que decide se a PixPendenteBar está de fato visível nesta
  // tela (mesma condição usada para renderizá-la, linha ~2039) — usado só
  // para calcular o deslocamento que os painéis fixos de ação (ex.:
  // .delivery-cta-bar.stacked) somam ao próprio `bottom`, via a variável
  // CSS compartilhada --pix-pendente-fixed-offset. Nunca duplica a altura
  // como número mágico: reaproveita PIX_PENDENTE_BAR_HEIGHT_PX.
  const pixBarVisivel = showBottomNav && screen !== "sc-done" && !!pixPendente;
  const feitas = pizzasNoCarrinho();
  let ctxBadge = "", ctxTxt = "";
  const ctxDots: { cls: string }[] = [];
  if (plan.openEnded) { ctxBadge = `Pizza ${feitas + 1}`; ctxTxt = feitas === 0 ? "Sua 1ª pizza" : `${feitas} já no carrinho`; }
  else if (plan.total > 0) { ctxBadge = `Pizza ${plan.current} de ${plan.total}`; ctxTxt = `Montando a pizza ${plan.current}`; for (let i = 1; i <= plan.total; i++) ctxDots.push({ cls: i < plan.current ? "done" : i === plan.current ? "cur" : "" }); }

  const pixPedido = pedidoConfirmado?.pix;
  const isPagamentoPix = !premioSemCobranca && ((!!payment && payment.toLowerCase().includes("pix")) || !!pixPedido);
  // Forma do bilhete da tela final. Dinheiro e cartão ao receber
  // confirmam na hora; Pix puro e misto faltando a parte Pix só
  // confirmam depois que o Pix cair (Lucas, 2027-01-01).
  const formaPagamentoBilhete = isHibrido ? "misto" : payment === "Dinheiro" ? "dinheiro" : payment === "Cartao" ? "cartao" : "pix";
  // Editar continua escondido enquanto qualquer Pix gerado não foi pago
  // (puro ou parte do misto): editar mudaria o valor já gerado.
  const pixNaoPago = isPagamentoPix && statusPixCliente !== "pago" && statusPixCliente !== "pago_total";
  // Botão embaixo do bilhete (Lucas, 2027-01-01): só depois que o
  // atendente confirma no painel (em_preparo/saiu_entrega/entregue
  // — "novo" ainda não confirmou lá, então aqui também não) E o
  // pagamento liberou a cozinha: Pix puro só pago; misto só com a
  // parte Pix paga; dinheiro/cartão ao receber liberam na hora.
  // Pix pendente, misto faltando Pix, revisão, conferência e
  // cancelado nunca mostram: foco no pagamento.
  // Nome do botão: enquanto prepara/saiu, "Acompanhar pedido".
  // Dinheiro/cartão recebidos (ou misto total pago) só acontecem
  // na entrega, e entregue também: aí acompanhar não faz mais
  // sentido, vira "Ver pedido" (detalhe do pedido).
  const pagamentoTodoConfirmado = premioSemCobranca || (formaPagamentoBilhete === "misto" ? statusPixCliente === "pago_total" : statusPixCliente === "pago" || statusPixCliente === "pago_total");
  const pagamentoLiberouCozinha = premioSemCobranca || formaPagamentoBilhete === "dinheiro" || formaPagamentoBilhete === "cartao" || statusPixCliente === "pago" || statusPixCliente === "pago_total";
  const pedidoConfirmadoNoPainel = statusPedidoConfirmado === "em_preparo" || statusPedidoConfirmado === "saiu_entrega" || statusPedidoConfirmado === "entregue";
  const acompanharPedidoVisivel = pagamentoLiberouCozinha && pedidoConfirmadoNoPainel;
  const verPedido = statusPedidoConfirmado === "entregue" || (pagamentoTodoConfirmado && !premioSemCobranca && formaPagamentoBilhete !== "pix");
  const pixCodigoCopiaECola = (pixPedido?.copiaECola || pixPedido?.qrCode || "").trim();
  const temPixCopiaECola = pixCodigoCopiaECola.length > 0;
  // Resumo da tela final (sc-done): reaproveita os mesmos estados/helpers já
  // usados na etapa de pagamento (payment, hibridoAtual, trocoOpcao/troco) —
  // nenhum recalculo novo, só apresentação. Só mostra troco quando a escolha
  // já foi confirmada (trocoOpcao setado); nunca inventa valor.
  const isDinheiroPuro = payment === "Dinheiro";
  const isCartaoPuro = payment === "Cartao";
  const trocoConfirmadoTexto = trocoOpcao === "nao" ? "Sem troco" : trocoOpcao === "sim" && troco.trim() ? `Troco para ${troco}` : null;

  return (
    <>
      <style>{CSS}</style>
      <LayoutDebugPanel />
      <div className={`wrap wrap-cliente-visual ${screen === "sc-start" ? "wrap-start" : ""} ${enderecoIsolado ? "wrap-endereco-isolado" : ""}`} style={{ "--steps-h": enderecoIsolado ? "0px" : `${stepsHeight}px` } as CSSProperties}>
        {screen !== "sc-start" && !enderecoIsolado && !(screen === "sc-cart" && cart.length === 0) && (
          <div className="steps" ref={stepsRef}>
            {STEPS.map((s, i) => (
              <span key={s} style={{ display: "contents" }}>
                <div className={`step-chip ${i === stepIdx ? "active" : i < stepIdx ? "done" : ""}`}><span className="num">{i < stepIdx ? ICONS.check : i + 1}</span>{s}</div>
                {i < STEPS.length - 1 && <div className={`step-line ${i < stepIdx ? "done" : ""}`} />}
              </span>
            ))}
          </div>
        )}
        {/* Informações da pizzaria: só na tela inicial e de forma discreta.
            Nas etapas internas o topo é apenas voltar + nome da etapa. */}
        {screen === "sc-start" && (
          <header className="header-min">
            <div className="head-row">
              <div className="logo"><div className="logo-mark">🍕</div><div><h1>CHEFE DA PIZZA</h1><p>Alto Alegre do Maranhão</p></div></div>
              <TrabalheConoscoCardapio />
              <button className="theme-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Trocar tema">{theme === "dark" ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}</button>
            </div>
            {/* Colado na barra superior, sem espaço (Lucas, 2027-01-01):
                "Aberto agora · Entrega" vive DENTRO do topo sólido,
                uma peça só — nada de cardzinho separado atrás do texto. */}
            <div className="pilot-shop-status-row" role="status">
              <span className="pilot-shop-status" data-state={menu.horario?.aberto === true ? "open" : menu.horario?.aberto === false ? "closed" : "unknown"}>
                {menu.horario?.aberto === true ? "Aberto agora" : menu.horario?.aberto === false ? "Fechado no momento" : "Horário não confirmado"}
              </span>
              {menu.horario?.aberto === true && <span className="pilot-shop-eta">Entrega: <strong>40 a 60 min</strong></span>}
            </div>
          </header>
        )}
        <main ref={conteudoRef}>
          {screen === "sc-start" && (
            <section className="screen active home-screen">
              {gpsEstrito&&casaEntrega&&casaEscolha===null&&<CasaEntregaConvite casa={casaEntrega} minhaCasa={ultimoEhCasa} onEscolher={sim=>setCasaEscolha(sim?casaEntrega:false)}/>}
              {/* Home limpa (Etapa 2): nenhum card de estado operacional aqui —
                  acompanhamento de pedido e Pix pendente vivem na barra
                  global (PixPendenteBar) e no indicador da aba Pedido, nunca
                  dentro do conteúdo rolável da home. O convite de login por
                  WhatsApp (/cliente) foi removido como ponto de entrada
                  visual da home — a rota, o login e a fidelidade continuam
                  intactos, só não têm mais este card aqui. Promoção ativa
                  segue normalmente.
                  A edição de pedido (main) não depende deste banner: usa
                  pedidoConfirmado.statusToken na própria tela sc-done. */}
              {promos.length > 0 && (
                <div
                  className="promo-scroll"
                  ref={promoScrollRef}
                  onPointerDown={() => { promoUserInteractRef.current = true; }}
                >
                  {promos.map((p) => (
                    <div className="promo-card" key={p.id} style={promos.length === 1 ? { flex: "0 0 100%" } : undefined}>
                      <div className="promo-label">{p.badge || "PROMO DE HOJE"}</div>
                      <h2>{p.title}</h2>
                      <p>{p.description}</p>
                      <button className="promo-btn" onClick={() => abrirPromocao(p)}>{p.buttonText || "Pedir essa promoção →"}</button>
                    </div>
                  ))}
                </div>
              )}
              {algumaNovidade && (
                // Ponto de entrada PRÓPRIO de Novidades (objetivo 3): abre
                // sc-novidades, uma lista filtrada SÓ com itens marcados
                // como novos — nunca mais aponta pro card "Pizzas
                // Especiais", que continua sendo uma categoria real à
                // parte (goPizza("especial") abaixo, intocado).
                <button className="home-novidades-card" onClick={goNovidades}>
                  <PartyPopper size={22} aria-hidden="true" />
                  <span className="home-novidades-body">
                    <strong>Novidades</strong>
                    <span>Acabou de chegar — confira os lançamentos</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              )}
              <HomeMenuSearch groups={[
                ["lanche", "Lanches e porções", lanchesEfetivos], ["macarronada", "Macarronada", macarronadasEfetivas],
                ["bebida", "Bebidas", bebidasEfetivas], ["suco", "Sucos", sucosEfetivos],
                ["hamburguer", "Hambúrguer", hamburguesEfetivos], ["pastelForno", "Pastel de Forno", pastelFornoEfetivo],
                ["vitamina", "Vitaminas", vitaminasEfetivas],
              ]} pizzas={menu.pizzaCatalog?.flavors ?? []} promos={promos} soldOut={esgotados} onPick={(item: SearchItem<PromocaoPublica>) => {
                if (item.kind === "promo") { if (item.promo) abrirPromocao(item.promo); }
                else if (item.kind === "tradicional" || item.kind === "especial" || item.kind === "doce") goPizza(item.kind, item.name);
                else goCat(item.kind, item.name);
              }} />
              <div className="home-copy">
                <h2>O que você vai pedir hoje?</h2>
                <p>Escolha uma categoria pra começar do seu jeito.</p>
              </div>
              <div className="home-grid">
                <button className="home-cat" onClick={() => goPizza("tradicional")}>
                  <div className="home-cat-top">
                    <CategoryFigure food="pizza"><CATEGORIA_ICON.pizza size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                    {pizzaTradNovelty && <NoveltyBadge className="home-novelty" />}
                  </div>
                  <strong>Pizzas</strong>
                </button>
                <button className="home-cat home-cat-special" onClick={() => goPizza("especial")}>
                  <div className="home-cat-top">
                    <CategoryFigure food="especial"><Sparkles size={26} color="#a78bfa" aria-hidden="true" /></CategoryFigure>
                    {pizzaEspecialNovelty && <NoveltyBadge className="home-novelty" />}
                  </div>
                  <strong>Pizzas Especiais</strong>
                </button>
                <button className="home-cat" onClick={() => goCat("lanche")}>
                  <div className="home-cat-top">
                    <CategoryFigure food="lanche"><CATEGORIA_ICON.lanche size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                    {lancheNovelty && <NoveltyBadge className="home-novelty" />}
                  </div>
                  <strong>Lanches</strong>
                </button>
                <button className="home-cat" onClick={() => goCat("macarronada")}>
                  <div className="home-cat-top">
                    <CategoryFigure food="macarronada"><CATEGORIA_ICON.macarronada size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                    {macarronadaNovelty && <NoveltyBadge className="home-novelty" />}
                  </div>
                  <strong>Macarronada</strong>
                </button>
                <button className="home-cat" onClick={() => goCat("bebida")}>
                  <div className="home-cat-top">
                    <CategoryFigure food="bebida"><CATEGORIA_ICON.bebidas size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                    {bebidaNovelty && <NoveltyBadge className="home-novelty" />}
                  </div>
                  <strong>Bebidas</strong>
                </button>
                {sucosEfetivos.length > 0 && (
                  <button className="home-cat" onClick={() => goCat("suco")}>
                    <div className="home-cat-top">
                      <CategoryFigure food="suco"><CATEGORIA_ICON.sucos size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                      {sucoNovelty && <NoveltyBadge className="home-novelty" />}
                    </div>
                    <strong>Sucos</strong>
                  </button>
                )}
                {hamburguesEfetivos.length > 0 && (
                  <button className="home-cat" onClick={() => goCat("hamburguer")}>
                    <div className="home-cat-top">
                      <CategoryFigure food="hamburguer"><CATEGORIA_ICON.hamburguer size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                      {hamburguerNovelty && <NoveltyBadge className="home-novelty" />}
                    </div>
                    <strong>Hambúrguer</strong>
                  </button>
                )}
                {pastelFornoEfetivo.length > 0 && (
                  <button className="home-cat" onClick={() => goCat("pastelForno")}>
                    <div className="home-cat-top">
                      <CategoryFigure food="pastel-forno"><CATEGORIA_ICON.pastelForno size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                      {pastelFornoNovelty && <NoveltyBadge className="home-novelty" />}
                    </div>
                    <strong>Pastel de Forno</strong>
                  </button>
                )}
                {vitaminasEfetivas.length > 0 && (
                  <button className="home-cat" onClick={() => goCat("vitamina")}>
                    <div className="home-cat-top">
                      <CategoryFigure food="vitamina"><CATEGORIA_ICON.vitamina size={26} color="var(--gold)" aria-hidden="true" /></CategoryFigure>
                      {vitaminaNovelty && <NoveltyBadge className="home-novelty" />}
                    </div>
                    <strong>Vitaminas</strong>
                  </button>
                )}
              </div>
            </section>
          )}
          {screen === "sc-build" && (
            <section className="screen active sc-build-screen pilot-category-screen" inert={flavorModalOpen || undefined}>
              <TopBack onClick={() => go("sc-start")} title={ctxBadge || "Pizza"} />
              <div className="screen-head"><h2>Escolha o tamanho</h2><p>O tamanho define quais sabores você pode escolher.</p></div>
              <div className="choice-block size-choice">
                <div className="section-label">Tamanho</div>
                <div className={`choice-nudge ${size ? "ok" : ""}`}>{size ? `Selecionado: ${selectedSizeLabel}` : "Escolha uma opcao antes de avancar."}</div>
                <div className="grid2 size-grid">
                  {menu.pizzaCatalog
                    ? menu.pizzaCatalog.sizes.map((s) => {
                        const precoMinCents = precoMinimoPorTamanho(menu.pizzaCatalog, s.code);
                        return (
                          <div key={s.code} className={`opt ${!miniPizzaMode && size === s.code ? "sel" : ""}`} onClick={() => pickSize(s.code)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); pickSize(s.code); } }}>
                            <div className="opt-check" />
                            <Image className="pilot-size-art" src={pizzaCategoryFilter === "doce" ? "/cardapio/ilustracoes/home/pizza-doce-inteira.svg" : "/cardapio/ilustracoes/home/especial.webp"} width={42} height={42} alt="" loading="lazy" decoding="async" unoptimized />
                            <div className="opt-body"><div className="opt-title">{s.label}</div><div className="opt-desc">{precoMinCents !== undefined ? `A partir de ${money(precoMinCents / 100)}` : ""}</div></div>
                          </div>
                        );
                      })
                    : (menu.sizes || []).map((s) => (
                        <div key={s.code} className={`opt ${!miniPizzaMode && size === s.code ? "sel" : ""}`} onClick={() => pickSize(s.code)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); pickSize(s.code); } }}>
                          <div className="opt-check" />
                          <Image className="pilot-size-art" src={pizzaCategoryFilter === "doce" ? "/cardapio/ilustracoes/home/pizza-doce-inteira.svg" : "/cardapio/ilustracoes/home/especial.webp"} width={42} height={42} alt="" loading="lazy" decoding="async" unoptimized />
                          <div className="opt-body"><div className="opt-title">{s.label}</div><div className="opt-desc">{money(s.price)}</div></div>
                        </div>
                      ))}
                  {miniPizzaItem && !miniPizzaIndisponivel && (
                    <div className={`opt mini-size-opt ${miniPizzaMode ? "sel" : ""}`} onClick={pickMiniPizza} style={{ opacity: miniPizzaEsgotada ? 0.5 : 1, cursor: miniPizzaEsgotada ? "not-allowed" : "pointer" }} {...optA11yAttrs(miniPizzaEsgotada)} onKeyDown={(e) => { if (!miniPizzaEsgotada && isActivateKey(e)) { e.preventDefault(); pickMiniPizza(); } }}>
                      <div className="opt-check" />
                      <Image className="pilot-size-art" src={pizzaCategoryFilter === "doce" ? "/cardapio/ilustracoes/home/pizza-doce-inteira.svg" : "/cardapio/ilustracoes/home/especial.webp"} width={42} height={42} alt="" loading="lazy" decoding="async" unoptimized />
                      <div className="opt-body"><div className="opt-title">Mini-pizza</div><div className="opt-desc" style={miniPizzaEsgotada ? { color: "var(--danger)" } : undefined}>{miniPizzaEsgotada ? "Esgotado" : "Produto do cardapio"}</div></div>
                      <div className="opt-price">{miniPizzaEsgotada ? "" : money(miniPizzaItem.price)}</div>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
          {screen === "sc-border" && (
            <section className="screen active pilot-category-screen pilot-border-screen">
              <TopBack onClick={() => { go("sc-build"); setFlavorModalOpen(true); }} title="Borda" />
              <PizzaCtx badge={ctxBadge} txt={ctxTxt} dots={ctxDots} />
              <div className="screen-head"><h2>Quer borda recheada?</h2><p>Escolha um recheio ou siga sem borda.</p></div>
              <h3 className="pilot-border-label">Bordas recheadas</h3>
              {menu.pizzaCatalog
                ? menu.pizzaCatalog.borders.map((b) => {
                    const p = b.pricesBySizeCode[size as "P" | "M" | "G" | "F"];
                    if (p === undefined) return null;
                    const esg = !b.available;
                    const precoReais = p / 100;
                    return (
                      <div key={b.id} className={`opt pilot-border-option ${border === b.label ? "sel" : ""}`} onClick={() => !esg && chooseBorder(b.label, precoReais)} style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }} {...optA11yAttrs(esg)} onKeyDown={(e) => { if (!esg && isActivateKey(e)) { e.preventDefault(); chooseBorder(b.label, precoReais); } }}>
                        <MenuIllustration id={b.id} extra fallback="🧀" /><div className="opt-body"><div className="opt-title">{b.label}</div>{esg && <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div>}</div><div className="opt-price">{esg ? "" : `+${money(precoReais)}`}</div><ChevronRight size={17} className="pilot-border-next" aria-hidden="true" />
                      </div>
                    );
                  })
                : (menu.borders || []).map((b, i) => { const p = bigBorder(size!) ? b.priceLarge : b.priceSmall; const esg = esgotados.includes(b.label); return (<div key={i} className={`opt pilot-border-option ${border === b.label ? "sel" : ""}`} onClick={() => !esg && chooseBorder(b.label, p)} style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }} {...optA11yAttrs(esg)} onKeyDown={(e) => { if (!esg && isActivateKey(e)) { e.preventDefault(); chooseBorder(b.label, p); } }}><div className="opt-emoji">🧀</div><div className="opt-body"><div className="opt-title">{b.label}</div>{esg && <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div>}</div><div className="opt-price">{esg ? "" : `+${money(p)}`}</div><ChevronRight size={17} className="pilot-border-next" aria-hidden="true" /></div>); })}
              <div className="pilot-pizza-dock">
                <button type="button" className="btn pilot-dock-action" onClick={() => chooseBorder(null, 0)}>
                  <span>Sem borda</span><ChevronRight size={20} aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
          {screen === "sc-addons" && (
            <section className="screen active pilot-category-screen pilot-border-screen pilot-addons-screen">
              <TopBack onClick={() => go("sc-border")} title="Adicionais" />
              <PizzaCtx badge={ctxBadge} txt={ctxTxt} dots={ctxDots} />
              <div className="screen-head pilot-addons-intro">
                <span className="pilot-addon-mark" aria-hidden="true"><Plus size={20} strokeWidth={2.2} /></span>
                <h2>Quer algum adicional?</h2><p>Escolha quantos quiser. É opcional.</p>
              </div>
              <h3 className="pilot-border-label">Adicionais disponíveis</h3>
              {(menu.pizzaCatalog?.addOns || []).map((a) => {
                const p = a.pricesBySizeCode[size as "P" | "M" | "G" | "F"];
                if (p === undefined) return null;
                const esg = !a.available;
                const sel = addOnIds.includes(a.id);
                return (
                  <div key={a.id} className={`opt pilot-border-option pilot-addon-option ${sel ? "sel" : ""}`} aria-pressed={sel} onClick={() => !esg && toggleAddOn(a.id)} style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }} {...optA11yAttrs(esg)} onKeyDown={(e) => { if (!esg && isActivateKey(e)) { e.preventDefault(); toggleAddOn(a.id); } }}>
                    <MenuIllustration id={a.id} extra fallback="➕" /><div className="opt-body"><div className="opt-title">{a.label}</div>{esg && <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div>}</div><div className="opt-price">{esg ? "" : `+${money(p / 100)}`}</div><div className="opt-check" />
                  </div>
                );
              })}
              <div className="pilot-pizza-dock">
                {addOnIds.length > 0 && <button type="button" className="btn pilot-dock-action" onClick={() => finalizarPizza(border, borderPrice, addOnIds)}>
                  <span>Adicionar à sacola{(() => {
                    const labels = addOnIds.map((id) => menu.pizzaCatalog?.addOns.find((a) => a.id === id)?.label).filter((l): l is string => !!l);
                    const total = pizzaPrecoPreview(border, labels);
                    return total !== undefined ? ` · ${money(total)}` : "";
                  })()}</span><ChevronRight size={20} aria-hidden="true" />
                </button>}
                <button type="button" className={`btn pilot-dock-action ${addOnIds.length ? "pilot-dock-secondary" : ""}`} onClick={() => { setAddOnIds([]); finalizarPizza(border, borderPrice, []); }}>
                  <span>Sem adicionais</span><ChevronRight size={20} aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
          {screen === "sc-promo" && promoSel && (
            <section className="screen active">
              <TopBack onClick={() => { setPromoSel(null); go("sc-start"); }} title="Promoção" />
              <div className="screen-head">{promoSel.badge && promoSel.badge !== "PROMOÇÃO" && <div className="eyebrow">{promoSel.badge}</div>}<h2>{promoSel.title}</h2><p>{promoSel.description}</p></div>
              <div style={{ background: "var(--card)", borderRadius: 10, padding: "12px 14px", marginBottom: 16 }}>
                <div style={{ fontSize: 12, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 8 }}>O que vem na promoção</div>
                {promoSel.mainItems.map((m, i) => (
                  <div key={`m${i}`} style={{ fontSize: 14, color: "var(--fg)", fontWeight: 600, marginBottom: 4 }}>{m.quantity > 1 ? `${m.quantity}x ` : ""}{m.productName}</div>
                ))}
                {promoSel.freeItems.map((f, i) => (
                  <div key={`f${i}`} style={{ fontSize: 14, color: "var(--success)", fontWeight: 700, marginBottom: 4 }}>+ {f.quantity > 1 ? `${f.quantity}x ` : ""}{f.productName} grátis (R$ 0,00)</div>
                ))}
                {promoSel.includedText && <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 6 }}>{promoSel.includedText}</div>}
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16, fontWeight: 800, paddingTop: 10, marginTop: 8, borderTop: "1px solid var(--border)" }}>
                  <span>Preço promocional</span><span style={{ color: "var(--brand-text)" }}>{typeof promoSel.promotionalPrice === "number" ? money(promoSel.promotionalPrice) : "—"}</span>
                </div>
              </div>
              {promoPrecisaSabor(promoSel) && (
                <>
                  <div className="section-label">Escolha o sabor da pizza</div>
                  {[...(menu.saltyFlavors || []), ...(menu.sweetFlavors || [])].map((f) => {
                    const esg = esgotados.includes(f);
                    return (
                      <div key={f} className={`opt ${promoSabor === f ? "sel" : ""}`} onClick={() => !esg && setPromoSabor(f)} style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }} {...optA11yAttrs(esg)} onKeyDown={(e) => { if (!esg && isActivateKey(e)) { e.preventDefault(); setPromoSabor(f); } }}>
                        <div className="opt-emoji">🍕</div><div className="opt-body"><div className="opt-title">{f}</div>{esg && <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div>}</div><div className="opt-check" />
                      </div>
                    );
                  })}
                </>
              )}
              <button className="btn" style={{ marginTop: 16 }} disabled={promoPrecisaSabor(promoSel) && !promoSabor} onClick={adicionarPromocao}>Adicionar promoção ao carrinho</button>
            </section>
          )}
          {screen === "sc-list" && listCat === "bebida" && (
            <DrinkSelection
              items={bebidasEfetivas}
              soldOut={esgotados}
              exactName={listSearchQuery === homeListName ? homeListName : ""}
              onReset={() => { setHomeListName(""); setListSearchQuery(""); }}
              onBack={() => go("sc-start")}
              price={simplePriceLabel}
              quantity={quantidadeContador}
              onAdd={(item) => addSimple(item, ICONS.bebidas)}
              onRemove={(item) => chQty(indiceContador(item), -1)}
            />
          )}
          {screen === "sc-list" && listCat !== "bebida" && (
            <section className="screen active list-screen pilot-category-screen">
              <TopBack onClick={() => go("sc-start")} title={({ lanche: "Lanches", macarronada: "Macarronada", bebida: "Bebidas", suco: "Sucos", hamburguer: "Hambúrguer", pastelForno: "Pastel de Forno", vitamina: "Vitaminas" } as Record<string, string>)[listCat] || "Escolha o produto"} />
              {(() => {
                const cfg = {
                  lanche: { eb: "", t: "Escolha seu lanche", data: lanchesEfetivos, emoji: "🍽️" },
                  macarronada: { eb: "", t: "Escolha sua macarronada", data: macarronadasEfetivas, emoji: ICONS.macarronada },
                  bebida: { eb: "", t: "Escolha sua bebida", data: bebidasEfetivas, emoji: ICONS.bebidas },
                  suco: { eb: "", t: "Escolha seu suco", data: sucosEfetivos, emoji: ICONS.sucos },
                  hamburguer: { eb: "", t: "Escolha seu hambúrguer", data: hamburguesEfetivos, emoji: "🍔" },
                  pastelForno: { eb: "", t: "Escolha o sabor", data: pastelFornoEfetivo, emoji: "🥟" },
                  vitamina: { eb: "", t: "Escolha sua vitamina", data: vitaminasEfetivas, emoji: "🥛" },
                }[listCat];
                const mostrarBuscaLista = cfg.data.length > 6 || Boolean(listSearchQuery.trim());
                const termoListaNorm = norm(listSearchQuery.trim());
                const matches = (it: { name: string }) => homeListName && listSearchQuery === homeListName ? it.name === homeListName : itemBateBusca(it, termoListaNorm);
                const algumResultado = cfg.data.some(matches);
                return (<>
                  <div className="screen-head">{cfg.eb && <div className="eyebrow">{cfg.eb}</div>}<h2>{cfg.t}</h2><p>Toque para adicionar.</p></div>
                  {mostrarBuscaLista && (
                    <div className="flavor-search has-icon">
                      <Search size={16} className="flavor-search-icon" aria-hidden="true" />
                      <input
                        type="search"
                        inputMode="search"
                        className="flavor-search-input"
                        placeholder="Buscar produto..."
                        aria-label="Buscar produto"
                        value={listSearchQuery}
                        onChange={(e) => setListSearchQuery(e.target.value)}
                      />
                    </div>
                  )}
                  {cfg.data.length === 0 ? (
                    <CardapioIllustration {...CARDAPIO_ILLUSTRATIONS.semResultado} />
                  ) : mostrarBuscaLista && !algumResultado ? (
                    <div className="flavor-search-empty">Nenhum produto encontrado para &quot;{listSearchQuery.trim()}&quot;.</div>
                  ) : cfg.data.map((it, i) => {
                      if (!matches(it)) return null;
                      const esg = itemEsgotadoAtual(it, esgotados); const ing = ingredientesDoItem(it);
                      // Stepper de quantidade (objetivo 6): só para SKU único
                      // de verdade — sem sabores/tamanhos pra escolher e sem
                      // a etapa extra do suco (com/sem leite). Calzone e
                      // demais produtos com `flavors` já caem fora por não
                      // baterem essa condição, então continuam abrindo o
                      // fluxo de escolha de sabor normalmente.
                      const semConfig = !("flavors" in it && it.flavors && it.flavors.length > 0) && !("sizes" in it && it.sizes && it.sizes.length > 0) && listCat !== "suco";
                      const cartIdx = semConfig ? indiceContador(it) : -1;
                      const cartQty = cartIdx >= 0 ? cart[cartIdx].qty : 0;
                      return (<div key={"id" in it ? it.id : i} className="opt" onClick={() => !esg && addSimple(it, cfg.emoji)} style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }} {...optA11yAttrs(esg)} onKeyDown={(e) => { if (e.target === e.currentTarget && !esg && isActivateKey(e)) { e.preventDefault(); addSimple(it, cfg.emoji); } }}><MenuIllustration id={"id" in it && typeof it.id === "string" ? it.id : undefined} extra fallback={cfg.emoji} /><div className="opt-body"><div className="opt-title opt-title-with-badge">{it.name}{noveltyActive && isNewCatalogItemId("id" in it ? it.id : undefined) && <NoveltyBadge />}</div>{esg ? <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div> : ing ? <div className="opt-desc opt-desc-ingredients">{ing}</div> : null}</div>{!esg && semConfig && cartQty > 0 ? (
                        <div className="qty-pill qty-pill-sm" onClick={(e) => e.stopPropagation()}>
                          <button type="button" aria-label={`Diminuir quantidade de ${it.name}`} onClick={() => chQty(cartIdx, -1)}><Minus size={13} aria-hidden="true" /></button>
                          <span>{cartQty}</span>
                          <button type="button" aria-label={`Aumentar quantidade de ${it.name}`} onClick={() => addSimple(it, cfg.emoji)}><Plus size={13} aria-hidden="true" /></button>
                        </div>
                      ) : <div className="opt-price">{simplePriceLabel(it)}</div>}</div>); })}
                </>);
              })()}
            </section>
          )}
          {screen === "sc-novidades" && (
            <section className="screen active list-screen pilot-category-screen">
              <TopBack onClick={() => go("sc-start")} />
              <div className="screen-head"><div className="eyebrow">Acabou de chegar</div><h2>Novidades</h2><p>Só os itens mais novos do cardápio, por categoria.</p></div>
              {pizzaFlavorsNovos.length > 0 && (
                <div className="novidade-secao">
                  <div className="section-label">Pizzas</div>
                  {(["tradicional", "especial", "doce"] as const).map((cat) => {
                    const doCat = pizzaFlavorsNovos.filter((f) => f.category === cat);
                    if (doCat.length === 0) return null;
                    return (
                      <div key={cat} className="opt" onClick={() => goPizza(cat)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); goPizza(cat); } }}>
                        <div className="opt-emoji">🍕</div>
                        <div className="opt-body">
                          <div className="opt-title">{CATEGORIA_PIZZA_LABEL[cat]}</div>
                          <div className="opt-desc opt-desc-ingredients">{doCat.map((f) => f.name).join(", ")}</div>
                        </div>
                        <ChevronRight size={18} color="var(--text-sub)" aria-hidden="true" />
                      </div>
                    );
                  })}
                </div>
              )}
              {novidadeSecoesSimples.map((secao) => (
                <div key={secao.titulo} className="novidade-secao">
                  <div className="section-label">{secao.titulo}</div>
                  {secao.data.map((it) => {
                    const esg = itemEsgotadoAtual(it, esgotados);
                    const ing = ingredientesDoItem(it);
                    return (
                      <div key={it.id || it.name} className="opt" onClick={() => !esg && addNovidadeItem(it, secao.emoji, secao.cat)} style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }} {...optA11yAttrs(esg)} onKeyDown={(e) => { if (!esg && isActivateKey(e)) { e.preventDefault(); addNovidadeItem(it, secao.emoji, secao.cat); } }}>
                        <MenuIllustration id={it.id} extra fallback={secao.emoji} />
                        <div className="opt-body">
                          <div className="opt-title opt-title-with-badge">{it.name}<NoveltyBadge /></div>
                          {esg ? <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div> : ing ? <div className="opt-desc opt-desc-ingredients">{ing}</div> : null}
                        </div>
                        <div className="opt-price">{simplePriceLabel(it)}</div>
                      </div>
                    );
                  })}
                </div>
              ))}
              {pizzaFlavorsNovos.length === 0 && novidadeSecoesSimples.length === 0 && (
                <CardapioIllustration {...CARDAPIO_ILLUSTRATIONS.semResultado} />
              )}
            </section>
          )}
          {screen === "sc-suco-leite" && sucoPendente && (
            <section className="screen active">
              <TopBack onClick={() => { setSucoPendente(null); go("sc-list"); }} title="Suco" />
              <div className="screen-head"><h2>Com leite?</h2><p>{sucoPendente.name}</p></div>
              <div className="opt" onClick={() => addSucoLeite(false)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); addSucoLeite(false); } }}><div className="opt-emoji">S</div><div className="opt-body"><div className="opt-title">Sem leite</div></div></div>
              <div className="opt" onClick={() => addSucoLeite(true)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); addSucoLeite(true); } }}><div className="opt-emoji">+1</div><div className="opt-body"><div className="opt-title">Com leite</div></div><div className="opt-price">+{money(1)}</div></div>
            </section>
          )}          {screen === "sc-macarronada-size" && macarronadaPendente && (
            <section className="screen active">
              <TopBack onClick={() => { setMacarronadaPendente(null); go("sc-list"); }} title={macarronadaPendente.name} />
              <div className="screen-head"><h2>Escolha o tamanho</h2></div>
              {(macarronadaPendente.sizes || []).map((s) => (
                <div key={s.code} className="opt" onClick={() => addMacarronadaSize(s.code)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); addMacarronadaSize(s.code); } }}><div className="opt-emoji">🍽️</div><div className="opt-body"><div className="opt-title">Tamanho {s.code}</div></div><div className="opt-price">{money(s.price)}</div></div>
              ))}
            </section>
          )}
          {screen === "sc-macarronada-addon" && macarronadaPendente && macarronadaSizeEscolhido && (
            <section className="screen active">
              <TopBack onClick={() => { setMacarronadaSizeEscolhido(null); go("sc-macarronada-size"); }} title={macarronadaPendente.name} />
              <div className="screen-head"><h2>Bacon ou ovo?</h2><p>Opcional — escolha no máximo 1.</p></div>
              <div className="opt" onClick={() => finalizarMacarronada(macarronadaSizeEscolhido, undefined)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); finalizarMacarronada(macarronadaSizeEscolhido, undefined); } }}><div className="opt-emoji">🚫</div><div className="opt-body"><div className="opt-title">Nenhum</div></div><div className="opt-check" /></div>
              {(macarronadaPendente.addOnGroup?.options || []).map((o) => {
                const esg = !o.available;
                return (
                  <div key={o.id} className="opt" onClick={() => !esg && finalizarMacarronada(macarronadaSizeEscolhido, o.label)} style={{ opacity: esg ? 0.5 : 1, cursor: esg ? "not-allowed" : "pointer" }} {...optA11yAttrs(esg)} onKeyDown={(e) => { if (!esg && isActivateKey(e)) { e.preventDefault(); finalizarMacarronada(macarronadaSizeEscolhido, o.label); } }}>
                    <div className="opt-emoji">➕</div><div className="opt-body"><div className="opt-title">{o.label}</div>{esg && <div className="opt-desc" style={{ color: "var(--danger)" }}>Esgotado</div>}</div><div className="opt-price">{esg ? "" : `+${money(o.price)}`}</div><div className="opt-check" />
                  </div>
                );
              })}
            </section>
          )}
          {screen === "sc-cart" && (
            <section className="screen active cart-screen pilot-cart-screen">
              <TopBack onClick={backFromCart} />
              {cart.length > 0 && <div className="screen-head"><h2>Sacola</h2></div>}
              {restoredDraft && (
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10, background: "var(--brand-soft)", border: "1px solid var(--brand)", borderRadius: 14, padding: "12px 14px", marginBottom: 14 }}>
                  <span style={{ fontSize: 20, flexShrink: 0 }}>🍕</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>Seu pedido continua aqui</div>
                    <div style={{ fontSize: 13, color: "var(--text-sub)", marginTop: 2 }}>Restauramos o que você já tinha escolhido.</div>
                  </div>
                  <button onClick={() => setRestoredDraft(false)} style={{ background: "none", border: "none", color: "var(--text-faint)", fontSize: 18, cursor: "pointer", padding: "0 2px", lineHeight: 1 }}>×</button>
                </div>
              )}
              {cart.length === 0 ? (
                <div className="pilot-cart-empty">
                  <Image className="pilot-cart-empty-art" src="/cardapio/ilustracoes/sacola/carrinho-vazio-3d.webp" alt="" width={160} height={132} decoding="async" unoptimized />
                  <h2>Sua sacola está vazia</h2><p>Adicione um item do cardápio para começar.</p>
                </div>
              ) : (
                <><div className="pilot-cart-list" role="list">{cart.map((it, i) => { let tag = null; if (it.recompensaJornadaId) { tag = <span className="ci-tag" style={{ background: "var(--secondary)", color: "var(--secondary-foreground)" }}>Presente da Jornada do Chef</span>; } const nm = it.kind === "pizza" ? it.name.replace(/^Pizza\s+([FMGP])(?=\s|$)/, (_, code: string) => "Pizza " + ({ F: "Família", G: "Grande", M: "Média", P: "Pequena" }[code] ?? code)) : it.name; const itemEsg = cartItemEsgotadoAtual(it, menu); const temContador = linhaContavel(it); const foto = imagemBebidaDaSacola(it); return (<div key={i} className="cart-item" role="listitem"><div className="ci-emoji" aria-hidden="true">{foto ? <Image className="pilot-cart-drink-art" src={foto} alt="" width={40} height={40} loading="lazy" decoding="async" unoptimized /> : it.kind === "pizza" ? <Image src="/cardapio/ilustracoes/sacola/pizza.webp" alt="" width={40} height={40} loading="lazy" decoding="async" unoptimized /> : it.emoji}</div><div className="ci-body"><div className="ci-name">{tag}{nm}{it.qty > 1 && !temContador ? ` ×${it.qty}` : ""}{itemEsg && <span style={{ color: "var(--danger-text)", fontWeight: 800, marginLeft: 6 }}>· Esgotado</span>}</div>{it.detail && <div className="ci-detail">{it.detail}</div>}<div className="ci-price">{it.recompensaJornadaId ? <span style={{ color: "var(--success-text)", fontWeight: 800 }}>Grátis</span> : money(it.price * it.qty)}</div>{temContador && (<div className="qty-pill"><button type="button" aria-label={`Diminuir quantidade de ${nm}`} onClick={() => chQty(i, -1)}>−</button><span>{it.qty}</span><button type="button" aria-label={`Aumentar quantidade de ${nm}`} onClick={() => chQty(i, 1)}>+</button></div>)}</div><button className="ci-remove" type="button" aria-label={`Remover ${nm}`} onClick={() => rmItem(i)}>{ICONS.remover}</button></div>); })}</div>{descontoResgate > 0 && (<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 4px 0", fontWeight: 700, fontSize: 14, color: "var(--success-text)" }}><span>Desconto fidelidade</span><span>−{money(descontoResgate)}</span></div>)}</>
              )}
              <button type="button" className={cart.length ? "btn pilot-cart-add" : "btn pilot-cart-empty-action"} onClick={() => go("sc-start")}>{cart.length ? "+ Adicionar mais itens" : "Ver cardápio"}</button>
              {cartEsgotado && <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 10, background: "color-mix(in srgb, var(--danger) 10%, transparent)", color: "var(--danger)", fontSize: 13, fontWeight: 700 }}>{ICONS.alerta} Um item do seu pedido ficou esgotado. Remova para continuar.</div>}
            </section>
          )}
          {screen === "sc-delivery" && (
            <section className={`screen active delivery-screen ${enderecoIsolado ? "delivery-screen--isolado" : ""} ${enderecoIsolado && pedeLocalizacao ? "delivery-screen--mapa-tela-inteira" : ""}`}>
              {!enderecoIsolado ? <>
              <TopBack onClick={() => go("sc-cart")} />
              {/* Agendar por último (Lucas, 2027-01-01): primeiro COMO RECEBER nas três opções, agendar é só dia/hora no fim, tracejado, sem check, com resumo curto dentro. */}
              <div className="screen-head"><h2>Como prefere receber?</h2></div>
              <div className={`opt ${delType === "delivery" ? "sel" : ""}`} onClick={() => escolherReceber("delivery")} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); escolherReceber("delivery"); } }}><div className="opt-emoji"><Bike size={22} aria-hidden="true" /></div><div className="opt-body"><div className="opt-title">Entrega (delivery)</div><div className="opt-desc">Levamos até você</div></div><div className="opt-check" /></div>
              <div className={`opt ${delType === "retirada" ? "sel" : ""}`} onClick={() => escolherReceber("retirada")} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); escolherReceber("retirada"); } }}><div className="opt-emoji"><Store size={22} aria-hidden="true" /></div><div className="opt-body"><div className="opt-title">Buscar na loja</div><div className="opt-desc">Sem taxa de entrega</div></div><div className="opt-check" /></div>
              <div className={`opt ${delType === "dine_in" ? "sel" : ""}`} onClick={() => escolherReceber("dine_in")} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); escolherReceber("dine_in"); } }}><div className="opt-emoji"><UtensilsCrossed size={22} aria-hidden="true" /></div><div className="opt-body"><div className="opt-title">Consumo no local</div><div className="opt-desc">Comer aqui na pizzaria</div></div><div className="opt-check" /></div>
              <div className={`opt opt-agendar-opcional ${agendadoParaISO ? "com-reserva" : ""}`} onClick={() => setAgendamentoAberto(true)} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); setAgendamentoAberto(true); } }} aria-haspopup="dialog" aria-expanded={agendamentoAberto} aria-label={agendadoParaISO ? `Agendado para ${rotuloDataHora(Date.parse(agendadoParaISO))} — toque para trocar ou cancelar` : "Agendar para outro dia — sem agendar, é para hoje"}><div className="opt-emoji"><CalendarClock size={22} aria-hidden="true" /></div><div className="opt-body"><div className="opt-title">Agendar para outro dia</div><div className="opt-desc">{agendadoParaISO ? `${rotuloDataHora(Date.parse(agendadoParaISO))} · toque para trocar` : "Sem agendar, é para hoje"}</div></div><span className="opt-agendar-seta" aria-hidden="true"><ChevronRight size={19} /></span></div>
              {agendamentoAberto && <AgendamentoCheckout onEscolher={(iso) => { setAgendadoParaISO(iso); if (iso) setDelType(null); else setAgendamentoAberto(false); }} onFechar={() => setAgendamentoAberto(false)} resumoAbaixo={false} valor={agendadoParaISO} horario={menu.horario} abertoInicial aposConfirmar={(iso) => (<>
                <h2 style={{ color: "var(--text, #332e29)", fontFamily: "var(--font-ui)", fontSize: 25, lineHeight: 1.12, letterSpacing: "-.03em", margin: "0 44px 5px 0", fontWeight: 650 }}>Como prefere receber?</h2>
                <p style={{ color: "var(--text-sub, #7d7264)", fontSize: 14.5, lineHeight: 1.4, margin: "0 0 20px" }}>Reserva guardada — {rotuloDataHora(Date.parse(iso))}</p>
                <div className="opt" onClick={() => escolherReceberNoModal("delivery")} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); escolherReceberNoModal("delivery"); } }}><div className="opt-emoji"><Bike size={22} aria-hidden="true" /></div><div className="opt-body"><div className="opt-title">Entrega (delivery)</div><div className="opt-desc">Levamos até você</div></div><div className="opt-check" /></div>
                <div className="opt" onClick={() => escolherReceberNoModal("retirada")} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); escolherReceberNoModal("retirada"); } }}><div className="opt-emoji"><Store size={22} aria-hidden="true" /></div><div className="opt-body"><div className="opt-title">Buscar na loja</div><div className="opt-desc">Sem taxa de entrega</div></div><div className="opt-check" /></div>
                <div className="opt" onClick={() => escolherReceberNoModal("dine_in")} {...optA11yAttrs()} onKeyDown={(e) => { if (isActivateKey(e)) { e.preventDefault(); escolherReceberNoModal("dine_in"); } }}><div className="opt-emoji"><UtensilsCrossed size={22} aria-hidden="true" /></div><div className="opt-body"><div className="opt-title">Consumo no local</div><div className="opt-desc">Comer aqui na pizzaria</div></div><div className="opt-check" /></div>
              </>)} />}
              </> : <>
                <button type="button" className="checkout-endereco-voltar" onClick={voltarEndereco} aria-label="Voltar"><ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></button>
                {pedeLocalizacao ? (
                  <div className="checkout-localizacao checkout-localizacao--mapa" aria-label="Escolher endereço de entrega">
                    {gpsEstrito&&<p className="checkout-localizacao__selo">Ajude o motoboy a chegar mais rápido.</p>}
                    {gpsEstrito&&gpsModal!=="fechado"&&<GpsConfirmacao estado={gpsModal} tentar={buscarLocalizacao} voltar={fecharModalGps} buscando={gpsEmBusca} tentativa={gpsTremida} repeticoes={gpsRecuperacao?.repeticoes??0} avisoRepetido={gpsAvisoRepetido} chromeIos={gpsChromeIos} marcarMapa={oferecerPinoManual?abrirMapaAposFalha:undefined}/>}
                    <div className="checkout-localizacao__cartao">
                      <h2>Localização da entrega</h2>
                      {gpsEstrito ? (gpsModal==="fechado"&&(!oferecerPinoManual||!!gpsNota)&&<p role="status">{gpsNota||"Permita o uso da sua localização para continuar."}</p>) :
                        <p>{gpsObrigatorio ? "Use o GPS para marcar onde quer receber." : gpsDisponivel === false ? "Digite o endereço onde quer receber." : "Se o GPS não funcionar, você pode marcar o ponto no mapa."}</p>}
                      {gpsEstrito && oferecerPinoManual && gpsModal==="fechado" && <button type="button" className="btn checkout-localizacao__acao checkout-localizacao__acao--fosca" disabled={gpsEmBusca} onClick={abrirMapaAposFalha}>
                        <MapPin aria-hidden="true" size={17} /> Marcar no mapa
                      </button>}
                      {(!gpsEstrito||!oferecerPinoManual||(gpsRecuperacao?.repeticoes??0)<3)&&<button type="button" className={gpsEstrito&&oferecerPinoManual?"checkout-localizacao__manual checkout-localizacao__alternativa":`btn checkout-localizacao__acao ${gpsEstrito?"checkout-localizacao__acao--fosca":"checkout-localizacao__acao--guiada"}`} disabled={gpsEmBusca} onClick={buscarLocalizacao}>
                        {!(gpsEstrito&&oferecerPinoManual)&&<MapPin aria-hidden="true" size={20} />} {gpsEmBusca ? "Buscando localização…" : gpsEstrito&&gpsTentativaFalhou&&gpsModal==="fechado" ? "Tentar de novo" : "Usar minha localização"}
                      </button>}
                      {!gpsEstrito && gpsNota && <p role="status">{gpsNota}</p>}
                      {!gpsEstrito && oferecerPinoManual && gpsModal==="fechado" && <button type="button" className="checkout-localizacao__manual checkout-localizacao__alternativa" disabled={gpsEmBusca} onClick={abrirMapaAposFalha}>
                        <MapPin aria-hidden="true" size={17} /> Marcar no mapa
                      </button>}
                    </div>
                    <small className="checkout-localizacao__creditos"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></small>
                  </div>
                ) : (
                  <div id="endereco-entrega" className="checkout-localizacao checkout-localizacao--formulario" aria-label="Endereço de entrega">
                    {marcandoPinoEntrega && (
                      <SeletorPinoEntrega inicial={centroPinoManual} inicialAproximado={pinoInicialAproximado} ocupado={gpsEmBusca} onUsar={(ponto,arrastou)=>void usarPontoDoMapa(ponto,undefined,arrastou)} onArrastar={()=>{if(gpsEstrito)void medicaoTentativas().enviar("mapa_arrastou")}}
                        endereco={[rua.trim(), numero.trim(), bairroSelecionado?.name].filter(Boolean).join(" · ")} aviso={gpsNota}
                        onVoltar={() => {
                          setMarcandoPinoEntrega(false);
                          setGpsNota("");
                          if (oferecerPinoManual && !pontoGpsEntrega.current) setEnderecoAberto(false);
                        }}
                        onDigitar={mapaSemArea && !gpsObrigatorio ? () => {
                          pontoGpsEntrega.current = null;
                          pinoConfirmadoCheckout.current = null;
                          gpsSugestaoAplicada.current = null;
                          setMapaConfirmado(null);
                          setBairroGpsConfirmado(false);
                          setComprovanteMapa(null);
                          setCooperarComMapa(false);
                          setMarcandoPinoEntrega(false);
                          setGpsNota("Escolha seu bairro, digite a rua e o número. A entrega vai usar o endereço escrito.");
                        } : undefined} />
                    )}
                    {mapaConfirmado && (
                      <div className="checkout-mapa-confirmado" role="group" aria-label="Ponto selecionado para a entrega">
                        <svg viewBox={mapaConfirmado} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                          <image href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} />
                        </svg>
                        <span className="checkout-mapa-confirmado__selo">{bairroGpsConfirmado ? "Localização encontrada" : "Ponto marcado"}</span>
                        <MapPin className="checkout-mapa-confirmado__ponto" aria-hidden="true" size={36} />
                        <small className="checkout-localizacao__creditos"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></small>
                      </div>
                    )}
                    <h2>Endereço de entrega</h2>
                    {gpsEstrito && mapaConfirmado && !marcandoPinoEntrega && <div className="casa-form-acao">
                      <button type="button" aria-pressed={tituloMinhaCasa} className={`casa-form-acao__botao${tituloMinhaCasa ? " casa-form-acao__botao--salvo" : ""}`} disabled={gpsEmBusca||casaOcupada} onClick={()=>setNomeMinhaCasa(!tituloMinhaCasa)}>
                        {tituloMinhaCasa ? <Check size={19} aria-hidden="true" /> : <House size={19} aria-hidden="true" />} {tituloMinhaCasa?"Minha casa":"Chamar de Minha casa"}
                      </button>
                      {tituloMinhaCasa&&<p className="casa-form-acao__nota casa-form-acao__destino">{[rua.trim(),numeroCasaPadrao(numero),bairroSelecionado?.name,referencia.trim()].filter(Boolean).join(" · ")}</p>}
                      <small className="casa-form-acao__nota">Depois do pedido, este endereço fica salvo para a próxima entrega.</small>
                      {casaEntrega&&<button type="button" className="casa-form-acao__remover" onClick={esquecerCasaEntrega} disabled={gpsEmBusca||casaOcupada}>Esquecer endereço salvo</button>}
                    </div>}
                    {(!gpsEstrito && (gpsObrigatorio || gpsDisponivel === true) || gpsEstrito && !!mapaConfirmado) && <button type="button" className="checkout-localizacao__manual checkout-pino-ajustar" disabled={gpsEmBusca} onClick={() => abrirMapaEntrega(pontoGpsEntrega.current ?? (gpsObrigatorio ? centroPinoManual : null), gpsObrigatorio && !pontoGpsEntrega.current)}><MapPin size={17} aria-hidden="true" />{gpsObrigatorio || mapaConfirmado ? "Ajustar ponto no mapa" : "Marcar no mapa"}</button>}
                    {!gpsObrigatorio && casaEntrega && gpsDisponivel === true && <button type="button" className="checkout-localizacao__manual checkout-pino-ajustar" disabled={gpsEmBusca} onClick={usarCasaEntrega}>Usar Casa</button>}
                    {gpsNota && <p role="status" className="checkout-localizacao__nota">{gpsNota}</p>}
                  {validandoCamposCasa && !delOk && <p role="alert" className="checkout-localizacao__nota">Preencha os campos em vermelho para salvar sua casa.</p>}
                  {erroEntrega && <div style={{ color: "var(--danger)", fontSize: 12, fontWeight: 700, margin: "-4px 0 10px" }}>{erroEntrega}</div>}
                  <div className="field">
                    <label>Bairro</label>
                    {/* Combobox pesquisável (objetivo 7): a regra de negócio
                        não muda — só `bairroIdx` (setado ao ESCOLHER uma
                        opção da lista) alimenta taxa/payload, nunca o texto
                        livre digitado aqui. Sticky enquanto a busca está
                        ativa no mobile (bairroSearchActive) pra manter o
                        buscador visível logo abaixo do stepper enquanto o
                        cliente rola os resultados — sem `fixed`/`100vh`, só
                        `position:sticky` de verdade, com offset calculado
                        pela altura real do stepper (--steps-h). */}
                    {!gpsEstrito && bairroGpsConfirmado && bairroSelecionado ? (
                      <p className="checkout-bairro-confirmado">{bairroSelecionado.name} · {money(bairroSelecionado.fee)}</p>
                    ) : <div className={`combo has-icon ${bairroSearchActive ? "combo-sticky" : ""}`} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setBairroDropdownOpen(false); }}>
                      <Search size={16} className="flavor-search-icon" aria-hidden="true" />
                      <input
                        ref={bairroInputRef}
                        type="text"
                        role="combobox"
                        aria-expanded={bairroDropdownOpen}
                        aria-autocomplete="list"
                        aria-haspopup="listbox"
                        aria-controls="bairro-combo-list"
                        className="flavor-search-input"
                        data-casa-campo="bairro" placeholder="Buscar bairro"
                        aria-invalid={bairroErro||undefined}
                        style={bairroErro ? enderecoErroStyle : undefined}
                        value={bairroDropdownOpen ? bairroQuery : (bairroSelecionado ? `${bairroSelecionado.name} · ${money(bairroSelecionado.fee)}` : "")}
                        onFocus={handleBairroFocus}
                        onChange={(e) => { setBairroQuery(e.target.value); if (erroEntrega) setErroEntrega(""); }}
                      />
                      {bairroDropdownOpen && (
                        // Área de resultados nunca escondida pelo teclado:
                        // com o teclado ativo, o teto passa a ser calculado a
                        // partir da altura REAL visível (visualViewport),
                        // não um valor fixo — sobra o máximo de espaço entre
                        // o buscador e o teclado, sempre rolável dentro dele.
                        <div
                          className="combo-dropdown combo-dropdown-bairro"
                          id="bairro-combo-list"
                          role="listbox"
                          style={bairroSearchActive && viewportAlturaVisivel ? { maxHeight: Math.max(160, viewportAlturaVisivel - stepsHeight - 140) } : undefined}
                        >
                          {bairrosFiltrados.length === 0 ? (
                            <div className="combo-empty">Nenhum bairro encontrado.<br />Confira o nome e tente novamente.</div>
                          ) : bairrosFiltrados.map((b) => (
                            <div key={b.i} className="combo-opt combo-opt-bairro" role="option" aria-selected={String(b.i) === bairroIdx} onMouseDown={(e) => { e.preventDefault(); setBairroIdx(String(b.i)); setBairroQuery(""); setBairroDropdownOpen(false); if (erroEntrega) setErroEntrega(""); }}>
                              <span>{b.name}</span>
                              <span className="combo-opt-fee">{money(b.fee)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>}
                    {bairroErro && <div style={{ color: "var(--danger)", fontSize: 12, marginTop: 4 }}>Selecione o bairro</div>}
                  </div>
                  <div className="field">
                    <label>Rua</label>
                    <div className="combo" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setRuaDropdownOpen(false); }}>
                      <input
                        type="text"
                        role="combobox"
                        aria-expanded={ruaDropdownOpen && ruaSugestoes.length > 0}
                        aria-autocomplete="list"
                        aria-haspopup="listbox"
                        aria-controls="rua-combo-list"
                        value={rua}
                        onChange={(e) => { setRua(e.target.value); setRuaDropdownOpen(true); if (erroEntrega) setErroEntrega(""); }}
                        onFocus={() => setRuaDropdownOpen(true)}
                        data-casa-campo="rua" placeholder="Rua das Flores"
                        aria-invalid={ruaErro||undefined}
                        style={ruaErro ? enderecoErroStyle : undefined}
                      />
                      {ruaDropdownOpen && ruaSugestoes.length > 0 && (
                        <div className="combo-dropdown" id="rua-combo-list" role="listbox">
                          {ruaSugestoes.map((r) => (
                            <div key={r} className="combo-opt" role="option" aria-selected={r === rua} onMouseDown={(e) => { e.preventDefault(); setRua(r); setRuaDropdownOpen(false); if (erroEntrega) setErroEntrega(""); }}>
                              <span>{r}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    {ruaErro && <div style={{ color: "var(--danger)", fontSize: 12, marginTop: 4 }}>Preencha a rua</div>}
                  </div>
                  <div className="field">
                    <label>Número</label>
                    <div style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
                      <input value={numero} onChange={(e) => { setNumero(e.target.value); if (erroEntrega) setErroEntrega(""); }} onBlur={()=>setNumero(numeroCasaPadrao(numero))} data-casa-campo="numero" inputMode="text" placeholder="123" aria-invalid={numeroErro||undefined} style={numeroErro ? enderecoErroStyle : undefined} />
                      <button type="button" onClick={() => { setNumero("S/N"); if (erroEntrega) setErroEntrega(""); }} style={{ flex: "0 0 auto", border: "1px solid var(--line-strong)", borderRadius: 13, background: numero.trim().toUpperCase() === "S/N" ? "var(--brand-soft)" : "var(--surface2)", color: numero.trim().toUpperCase() === "S/N" ? "var(--brand)" : "var(--text)", fontSize: 12, fontWeight: 700, padding: "0 12px" }}>S/N</button>
                    </div>
                    {numeroErro && <div style={{ color: "var(--danger)", fontSize: 12, marginTop: 4 }}>Preencha o número</div>}
                  </div>
                  <div className="field"><label>Referência (opcional)</label><input value={referencia} onChange={(e) => {setReferencia(e.target.value)}} placeholder="Perto do mercado" /></div>
                    {bairroSelecionado && <div className="checkout-summary">Entrega: {money(bairroSelecionado.fee)} · Total: {money(finalTotal)}</div>}
                    {bairroGpsConfirmado && comprovanteMapa && <label style={{display:"flex",alignItems:"flex-start",gap:8,fontSize:13,margin:"0 0 10px"}}>
                      <input type="checkbox" checked={cooperarComMapa} onChange={e=>setCooperarComMapa(e.target.checked)} />
                      <span>Ajudar a melhorar o mapa (opcional). Envia só o nome da rua e a região aproximada.</span>
                    </label>}
                    <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:8,margin:"0 0 10px"}}>
                      {!gpsEstrito && mapaConfirmado && delOk && <button type="button" className="checkout-localizacao__manual checkout-pino-ajustar" disabled={gpsEmBusca} onClick={marcarCasaEntrega}
                        aria-describedby="casa-entrega-ajuda">{casaEntrega ? "Atualizar Casa" : "Salvar como Casa"}</button>}
                      {!gpsEstrito && casaEntrega && <button type="button" className="checkout-localizacao__manual checkout-pino-ajustar" onClick={esquecerCasaEntrega} disabled={gpsEmBusca||casaOcupada} style={{color:"var(--danger)"}}>Remover Casa salva</button>}
                    </div>
                    {!gpsEstrito && mapaConfirmado && delOk && <p id="casa-entrega-ajuda" className="checkout-localizacao__nota">Se salvar como Casa, o endereço fica guardado neste navegador.</p>}
                    <button type="button" className="btn checkout-localizacao__acao" onClick={continueToPayment}>Confirmar endereço</button>
                    {!marcandoPinoEntrega && !mapaConfirmado && <small className="checkout-localizacao__credito">Ruas: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></small>}
                  </div>
                )}
              </>}
              {!enderecoIsolado && <div className="checkout-summary">{cartCount} {cartCount === 1 ? "item" : "itens"} · {money(finalTotal)}</div>}
            </section>
          )}
          {screen === "sc-pay" && (
            <section className="screen active pay-screen pilot-category-screen pilot-pay-screen">
              <TopBack onClick={() => go("sc-delivery")} />
              <div className="screen-head pay-head"><h2>{premioSemCobranca ? "Confirme seu prêmio" : "Pagamento"}</h2></div>


              <AgendamentoCheckout onEscolher={setAgendadoParaISO} valor={agendadoParaISO} horario={menu.horario} />
              <div ref={pagamentoRef} className="pay-section-card payment-choice">
                <div className="pay-section-title">{premioSemCobranca ? "Seu prêmio cobre esta pizza — sem cobrança" : "Escolha o pagamento"}</div>
                {!premioSemCobranca && <div className="payment-grid">
                  {[...(menu.payments || []), "Misto"].map((p) => (
                    <button key={p} type="button" data-pagamento={p.toLowerCase()} className={`payment-card ${(p === "Misto" ? isHibrido || paymentModal === "Misto" : payment === p && paymentModal !== "Misto") ? "sel" : ""}`} aria-pressed={p === "Misto" ? isHibrido || paymentModal === "Misto" : payment === p && paymentModal !== "Misto"} onClick={() => openPaymentConfig(p)}>
                      <span className="payment-icon">{paymentIcon(p)}</span>
                      <span className="payment-card-text"><strong>{paymentLabel(p)}</strong><small>{paymentSummary(p)}</small></span>
                    </button>
                  ))}
                </div>}
            {paymentModal === "Misto" && (() => {
              const pixNumAtual = parseValorInput(mistoPixInput);
              const dinheiroNumAtual = parseValorInput(mistoDinheiroInput);
              const somaAtual = (isNaN(pixNumAtual) ? 0 : pixNumAtual) + (isNaN(dinheiroNumAtual) ? 0 : dinheiroNumAtual);
              const somaBate = !isNaN(pixNumAtual) && !isNaN(dinheiroNumAtual) && Math.abs(somaAtual - finalTotal) <= 0.01;
              const dinheiroAtivo = !isNaN(dinheiroNumAtual) && dinheiroNumAtual > 0;
              return (
                <div className="pilot-mixed-fields">
                  <h3>Divida entre Pix e dinheiro</h3>
                  <div className="misto-fields">
                    <div className="field money-field">
                      <label htmlFor="pilot-misto-pix"><span className="misto-campo-icone misto-campo-pix" aria-hidden="true"><IconePix size={18} /></span>Valor no Pix</label>
                      <input id="pilot-misto-pix" value={mistoPixInput} onChange={(e) => onChangeMistoPix(e.target.value)} inputMode="decimal" placeholder="Ex: 50" />
                    </div>
                    <div className="field money-field">
                      <label htmlFor="pilot-misto-cash"><span className="misto-campo-icone misto-campo-dinheiro" aria-hidden="true"><IconeDinheiro size={18} /></span>Valor em dinheiro</label>
                      <input id="pilot-misto-cash" value={mistoDinheiroInput} onChange={(e) => onChangeMistoDinheiro(e.target.value)} inputMode="decimal" placeholder="Ex: 30" />
                    </div>
                  </div>
                  <p className={`misto-resumo ${somaBate ? "ok" : ""}`}>
                    {`Pix R$ ${isNaN(pixNumAtual) ? "0,00" : pixNumAtual.toFixed(2).replace(".", ",")} + Dinheiro R$ ${isNaN(dinheiroNumAtual) ? "0,00" : dinheiroNumAtual.toFixed(2).replace(".", ",")}`}
                    {!somaBate && ` (total: ${money(somaAtual)})`}
                  </p>
                  {erroMisto && <div className="pay-error">{erroMisto}</div>}
                  {dinheiroAtivo && (
                    <>
                      <div className="money-choice-row">
                        <button type="button" className={`btn ${trocoOpcao === "nao" ? "" : "btn-ghost"}`} onClick={() => { setTrocoOpcao("nao"); setTroco(""); setErroTroco(""); }}>Sem troco</button>
                        <button type="button" className={`btn ${trocoOpcao === "sim" ? "" : "btn-ghost"}`} onClick={() => { setTrocoOpcao("sim"); setErroTroco(""); }}>Troco para quanto?</button>
                      </div>
                      {trocoOpcao === "sim" && (
                        <div className="field money-field">
                          <label>Vai pagar a parte em dinheiro com quanto?</label>
                          <input value={troco} onChange={(e) => { setTroco(e.target.value); if (erroTroco) setErroTroco(""); }} inputMode="decimal" placeholder={`Ex: ${Math.ceil(dinheiroNumAtual / 10) * 10 || 50}`} />
                        </div>
                      )}
                      {erroTroco && <div className="pay-error">{erroTroco}</div>}
                    </>
                  )}
                  <div className="pilot-mixed-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setPaymentModal(null)}>Cancelar</button>
                    <button type="button" className="btn" onClick={confirmPaymentConfig}>Salvar divisão</button>
                  </div>
                </div>
              );
            })()}
                {erroPagamento && <div className="pay-error">{erroPagamento === "pagamento" ? "Escolha como você vai pagar." : erroPagamento}</div>}
                {!erroPagamento && hibridoBloqueado && (
                  <div className="pay-error">
                    {!hibridoSomaValida
                      ? `A divisão do pagamento misto não bate mais com o total (${money(finalTotal)}). Toque em "Pagamento misto" para ajustar.`
                      : "Falta confirmar o troco do pagamento misto. Toque em \"Pagamento misto\" para ajustar."}
                  </div>
                )}
              </div>

              <section id="pilot-pay-personal" tabIndex={-1} className="pay-section-card pilot-pay-personal" aria-label="Seus dados">
              {/* Bloco: Identificação */}
              {!editandoIdentidade && nome.trim() && (telefoneValido(telefone) || vinculoWhatsappAtivo) ? (
                <div className="pay-section-card">
                  <div className="pay-section-title">Seus dados</div>
                  <div className="identidade-row">
                    <div className="identidade-avatar" aria-hidden="true">{ICONS.pessoa}</div>
                    <div className="identidade-info">
                      <div className="identidade-nome">{nome.trim()}</div>
                      {vinculoWhatsappAtivo
                        ? <span className="wa-badge">✅ Vinculado ao WhatsApp · final {waFinal}</span>
                        : <span className="identidade-tel">{telefone}</span>}
                    </div>
                  </div>
                  <p className="identidade-explicacao">Vamos usar esses dados neste pedido.<br />{premioSemCobranca ? "Se estiver tudo certo, é só finalizar seu prêmio." : "Se estiver tudo certo, é só escolher o pagamento."}</p>
                  <div className="pay-divider" />
                  <div className="pay-actions-row">
                    <button type="button" className="pay-action-link" onClick={() => setEditandoIdentidade(true)}>{vinculoWhatsappAtivo ? "Alterar nome" : "Alterar dados"}</button>
                    {vinculoWhatsappAtivo && (
                      <button
                        type="button"
                        className="pay-action-link muted"
                        onClick={() => { setUsarOutroWhatsapp(true); void fetch("/api/comportamento", { method: "DELETE" }).catch(() => {}); setEditandoIdentidade(true); }}
                      >Usar outro WhatsApp</button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="pay-section-card">
                  <div className="pay-section-title">Seus dados</div>
                  <p className="pay-section-help">Usamos esses dados pra confirmar seu pedido.</p>
                  <div className="field">
                    <label htmlFor="pilot-pay-name">Seu nome</label>
                    <input id="pilot-pay-name" autoComplete="name" ref={nomeRef} value={nome} onChange={(e) => { setNome(e.target.value); if (erroNome) setErroNome(""); }} placeholder="Como te chamamos?" />
                    {erroNome && <div style={{ color: "var(--danger)", fontSize: 12, marginTop: 4 }}>{erroNome}</div>}
                  </div>
                  {vinculoWhatsappAtivo ? (
                    <div className="field">
                      <div className="wa-inline-note">
                        <span className="wa-badge">✅ Vinculado ao seu WhatsApp · final {waFinal}</span>
                        <button
                          type="button"
                          className="pay-action-link"
                          onClick={() => { setUsarOutroWhatsapp(true); void fetch("/api/comportamento", { method: "DELETE" }).catch(() => {}); }}
                        >Usar outro WhatsApp</button>
                      </div>
                    </div>
                  ) : (
                    <div className="field">
                      <label htmlFor="pilot-pay-phone">WhatsApp</label>
                      <input id="pilot-pay-phone" autoComplete="tel-national" ref={telefoneRef} value={telefone} onChange={(e) => { const f = formatTel(e.target.value); setTelefone(f); if (erroTelefone) setErroTelefone(""); }} inputMode="tel" placeholder="(99) 9 9999-9999" />
                      {waFinal && usarOutroWhatsapp && (
                        <button
                          type="button"
                          className="pay-action-link"
                          style={{ fontSize: 12, marginTop: 6 }}
                          onClick={async () => { if (waToken) await fetch(`/api/cardapio-whatsapp-session?t=${encodeURIComponent(waToken)}`, { cache: "no-store" }).catch(() => null); setUsarOutroWhatsapp(false); setTelefone(""); setErroTelefone(""); }}
                        >Voltar a usar o WhatsApp vinculado (final {waFinal})</button>
                      )}
                      {erroTelefone && <div style={{ color: "var(--danger)", fontSize: 12, marginTop: 4 }}>{erroTelefone}</div>}
                    </div>
                  )}
                </div>
              )}
                <div className="field pilot-pay-notes">
                  <label htmlFor="pilot-pay-note">Recado pra cozinha <small className="pilot-pay-summary-count">(opcional)</small></label>
                  <textarea id="pilot-pay-note" rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Ex.: sem cebola" />
                </div>
              </section>
              {gpsEstrito&&delType==="delivery"&&<ResumoEnderecoEntrega rua={rua} numero={numero} bairro={bairroSelecionado?.name} referencia={referencia} ocupado={sending} onTrocar={trocarEnderecoNoResumo}/>}
              <details className="order-summary-compact">
                <summary><span>Resumo do pedido</span><small className="pilot-pay-summary-count">{cartCount} {cartCount === 1 ? "item" : "itens"}</small></summary>
                <div className="summary-lines">
                  {cart.map((c, i) => (
                    <div key={i} className="summary-line">
                      <span>{c.qty > 1 ? `${c.qty}x ` : ""}{c.name}{c.detail ? ` - ${c.detail}` : ""}</span>
                      <strong>{money(c.price * c.qty)}</strong>
                    </div>
                  ))}
                  {fee > 0 && <div className="summary-line"><span>Taxa de entrega</span><strong>{money(fee)}</strong></div>}
                  <button type="button" className="summary-edit" onClick={() => go("sc-cart")}>Editar carrinho</button>
                </div>
              </details>
              {cartEsgotado && <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 10, background: "color-mix(in srgb, var(--danger) 10%, transparent)", color: "var(--danger)", fontSize: 13, fontWeight: 700 }}>{ICONS.alerta} Um item do seu pedido ficou esgotado. Remova para continuar.</div>}
            </section>
          )}
          {screen === "sc-done" && (
            <section className="screen active done-screen">
              <div className={`success success-pix ${pixNaoPago ? "success-pix-pendente" : ""}`}>
                {/* Pix pendente: nada de check verde nem "Pedido recebido" no
                    topo — isso diz "acabou", e o pedido só vai pra cozinha
                    depois que o pagamento cair. O topo é o aviso de
                    pagamento (PixPagamentoCard). Check+título voltam quando
                    pago e seguem normais fora do Pix. */}
                {/* Bilhete é a tela final de todas as formas pagas: título e
                    status moram dentro dele, sem check/título duplicados fora.
                    Só prêmio sem cobrança mantém o topo antigo. */}
                {premioSemCobranca && (
                  <>
                    <div className="check">{ICONS.check}</div>
                    <h2>Pedido recebido!</h2>
                    <p>Valeu, {nome.split(" ")[0]}! A pizzaria já recebeu seu pedido e vai começar a preparar em breve.</p>
                  </>
                )}
                {pedidoConfirmado && (
                  <>
                    {premioSemCobranca && (
                      <>
                        <div className="pedido-pill">Pedido #{pedidoConfirmado.numero}</div>
                        {statusPedidoConfirmado !== "novo" && (
                          <p style={{ color: statusPedidoConfirmado === "cancelado" ? COR_CANCELADO.texto : "var(--brand-text)", fontSize: 13, fontWeight: 800, margin: "-10px 0 4px" }}>{STATUS_PEDIDO_LABEL[statusPedidoConfirmado]}</p>
                        )}
                        <div className="ticket-card">
                          <div className="ticket-stub">
                            <div className="ticket-icon"><Receipt size={24} aria-hidden="true" /></div>
                          </div>
                          <div className="ticket-body">
                            <span className="ticket-label"><Sparkles size={13} aria-hidden="true" /> Total do pedido <Sparkles size={13} aria-hidden="true" /></span>
                            <span className="ticket-value">{money(pedidoConfirmado.total)}</span>
                            {(isDinheiroPuro || isCartaoPuro) && (
                              <span className="ticket-badge">
                                <Sparkles size={11} aria-hidden="true" />
                                {isDinheiroPuro ? "Pagamento em dinheiro" : "Pagamento no cartão"}
                              </span>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                    {/* Todas as confirmações pagas: voltar universal no topo
                        (Lucas) volta pra corrigir/trocar forma na edição
                        existente enquanto pedido novo/editável — backend
                        invalida cobrança Pix antiga ao trocar. */}
                    {!premioSemCobranca && statusPedidoConfirmado === "novo" && pedidoConfirmado.statusToken && (
                      <div style={{ alignSelf: "stretch", marginBottom: 12 }}>
                        <TopBack onClick={() => { window.location.href = `/pedido/editar/${pedidoConfirmado.id}?token=${encodeURIComponent(pedidoConfirmado.statusToken || "")}`; }} />
                      </div>
                    )}
                    {!premioSemCobranca && (isPagamentoPix || isDinheiroPuro || isCartaoPuro) && (
                      <PixPagamentoCard
                        formaPagamento={formaPagamentoBilhete}
                        statusPix={statusPixCliente}
                        statusLabel={PIX_STATUS_LABEL[statusPixCliente]}
                        pedidoNumero={pedidoConfirmado.numero}
                        pedidoTotal={pedidoConfirmado.total}
                        pixCodigoCopiaECola={pixCodigoCopiaECola}
                        temPixCopiaECola={temPixCopiaECola}
                        isHibrido={isHibrido}
                        hibridoAtual={hibridoAtual}
                        trocoConfirmadoTexto={trocoConfirmadoTexto}
                        money={money}
                        onToast={showToast}
                      />
                    )}
                    {acompanharPedidoVisivel && (
                    <a href={`/rastrear/${pedidoConfirmado.id}${pedidoConfirmado.statusToken ? `?token=${encodeURIComponent(pedidoConfirmado.statusToken)}` : ""}`} className="btn btn-icon acompanhar-pedido-btn" style={{ textDecoration: "none" }}>
                      {verPedido ? <Receipt size={21} aria-hidden="true" /> : <Bike size={21} aria-hidden="true" />} {verPedido ? "Ver pedido" : "Acompanhar pedido"}
                    </a>
                    )}
                    {/* Avisos de corrigir/aceito não moram dentro do
                        Acompanhar: seguem visíveis mesmo sem o botão
                        (ex.: dinheiro ao receber ainda não confirmado). */}
                    {!pixNaoPago && statusPedidoConfirmado === "novo" && pedidoConfirmado.statusToken && (
                      <>
                        <p className="hint-row"><Clock size={13} aria-hidden="true" /> Você ainda pode corrigir seu pedido enquanto ele não for aceito.</p>
                      </>
                    )}
                    {statusPedidoConfirmado !== "novo" && statusPedidoConfirmado !== "cancelado" && (
                      <p style={{ fontSize: 13, color: "var(--text-sub)", margin: "0 0 10px", textAlign: "left" }}>
                        Seu pedido já foi aceito pela loja. Para solicitar alguma mudança, fale diretamente com a loja.
                      </p>
                    )}
                   </>
                )}
                {/* Pix pendente (puro ou parte do misto): sem novo
                    pedido competindo — foco no pagamento (Lucas). */}
                {!pixNaoPago && (
                <button className="btn btn-ghost btn-icon" style={{ marginTop: pedidoConfirmado ? 0 : 22 }} onClick={() => resetAll()}>
                  <Plus size={17} aria-hidden="true" /> Fazer novo pedido
                </button>
                )}
              </div>
            </section>
          )}
          {screen === "sc-done" && conviteRankingPedido && (
            <RankingInviteModal
              onParticipar={() => { window.location.href = `/cliente?fromOrder=1&pedido=${encodeURIComponent(pedidoConfirmado?.id ?? "")}` }}
              onDepois={adiarConviteRankingNestaSessao}
            />
          )}
          {!enderecoIsolado && <div style={{ padding: "4px 0 0", textAlign: "center", fontSize: 11, color: "var(--text-secondary)", display: "flex", flexDirection: "column", alignItems: "center" }}>
            {screen === "sc-start" && <div style={{ marginTop: 24 }}><TrabalheConoscoCardapio lugar="rodape" /></div>}
            <a href="/privacidade" style={{ color: "inherit", textDecoration: "underline", textUnderlineOffset: 3 }}>Privacidade</a>
          </div>}
        </main>
      </div>
      {cartCount > 0 && screen === "sc-cart" && (
        <div className={`delivery-cta-bar pilot-cart-dock ${showBottomNav ? "stacked" : ""}`}>
          <div className="delivery-cta-inner cart-cta-inner">
            <div className="delivery-cta-info">
              <div className="delivery-cta-label">Subtotal</div>
              <div className="delivery-cta-total">{money(cartTotal)}</div>
            </div>
            {/* Botão "Adicionar" removido do dock — redundante com "+ Adicionar
                mais" que já existe na área principal da Sacola (ver
                go("sc-start") logo abaixo, intocado). O CTA principal ganha
                a largura liberada em .cart-cta-inner (ver CSS: 2 colunas em
                vez de 3). */}
            <button className="btn delivery-cta-btn" disabled={cartEsgotado||gpsEmBusca} onClick={() => {if(!cartEsgotado){if(casaDireto)void irParaPagamentoComCasa();else go("sc-delivery")}}}>{gpsEmBusca?"Conferindo endereço…":casaDireto?"Ir para o pagamento":"Ir para entrega"}</button>
          </div>
        </div>
      )}
      {/* Dock flutuante da Entrega escondia os resultados da busca de bairro
          no mobile. Fonte de verdade: `bairroSearchActive` (busca ativada),
          não detecção de teclado — o dock some assim que o cliente toca no
          buscador, sem esperar animação/resize do Safari. Some por completo
          (não renderiza, nunca só opacity) até a busca encerrar (seleção ou
          blur pra fora do combo). Só nessa tela: Sacola/Pagamento não têm
          esse problema e continuam com o dock sempre visível. */}
      {cartCount > 0 && screen === "sc-delivery" && !enderecoIsolado && !bairroSearchActive && (
        <div className="delivery-cta-bar">
          <div className="delivery-cta-inner">
            <div className="delivery-cta-info">
              <div className="delivery-cta-label">Total</div>
              <div className="delivery-cta-total">{money(finalTotal)}</div>
            </div>
            <button className="delivery-cta-cart" onClick={() => go("sc-cart")}>Sacola</button>
            <button className="btn delivery-cta-btn" disabled={!delType} onClick={continueToPayment}>{premioSemCobranca ? "Revisar prêmio" : "Continuar para pagamento"}</button>
          </div>
        </div>
      )}
      {cartCount > 0 && screen === "sc-pay" && (
        <div className="delivery-cta-bar pilot-payment-cta">
          <div className="delivery-cta-inner pay-cta-inner">
            <div className="delivery-cta-info">
              <div className="delivery-cta-label">Total</div>
              <div className="delivery-cta-total">{money(finalTotal)}</div>
            </div>
            {envioCheckoutIncerto && <p role="status" className="checkout-localizacao__nota">Ainda não sabemos se o pedido entrou. Confira a tentativa sem mudar os dados.</p>}
            <button className="btn delivery-cta-btn" disabled={sending || (!envioCheckoutIncerto && cartEsgotado) || hibridoBloqueado || paymentModal === "Misto"} onClick={finish}>{sending ? "Enviando…" : envioCheckoutIncerto ? "Conferir envio" : "Finalizar pedido"}</button>
          </div>
        </div>
      )}
      {showStrongCartCta && (
        <div className={`delivery-cta-bar ${showBottomNav ? "stacked" : ""}`}>
          <div className="delivery-cta-inner pay-cta-inner">
            <div className="delivery-cta-info">
              <div className="delivery-cta-label">Sacola</div>
              <div className="delivery-cta-total">{cartCount} {cartCount === 1 ? "item" : "itens"} · {money(finalTotal)}</div>
            </div>
            <button className="btn delivery-cta-btn" onClick={() => go("sc-cart")}>Revisar pedido</button>
          </div>
        </div>
      )}
      {cartCount > 0 && !showStrongCartCta && !showBottomNav && screen !== "sc-done" && screen !== "sc-cart" && screen !== "sc-delivery" && screen !== "sc-pay" && (<div className="cartbar show"><div className="cartbar-inner"><div className="cartbar-info"><div className="cartbar-count">Sacola</div><div className="cartbar-total">{cartCount} {cartCount === 1 ? "item" : "itens"} · {money(finalTotal)}</div></div><button className="cartbar-link" onClick={() => go("sc-cart")}>Editar</button></div></div>)}
      <style>{`:root{--pix-pendente-fixed-offset:${pixBarVisivel ? PIX_PENDENTE_BAR_HEIGHT_PX : 0}px}`}</style>
      {pixBarVisivel && <PixPendenteBar pendente={pixPendente} />}
      {showBottomNav && (
        <ClientBottomNav
          active={tabAtivaCardapio(screen)}
          // Pedido já feito: a sacola dele não volta por aqui, senão o
          // cliente fecharia a mesma compra duas vezes.
          cartCount={screen === "sc-done" ? 0 : cartCount}
          onInicioClick={() => (screen === "sc-done" ? resetAll() : go("sc-start"))}
          onSacolaClick={() => { if (screen === "sc-done") resetAll(); go("sc-cart"); }}
          pixPendente={!!pixPendente}
        />
      )}
      {paymentModal && paymentModal !== "Misto" && (
        <div className="payment-modal-backdrop" role="presentation" onClick={() => setPaymentModal(null)}>
          <div ref={paymentModalRef} className={`payment-modal ${paymentModal === "Dinheiro" ? "pilot-cash-dialog" : ""}`} role="dialog" aria-modal="true" aria-labelledby="payment-modal-title" onClick={(e) => e.stopPropagation()}>
            <div className="payment-modal-head">
              <div>
                {paymentModal === "Dinheiro" ? (
                  <>
                    <h3 id="payment-modal-title">Precisa de troco?</h3>
                    {trocoOpcao && (
                      <span className="money-status-badge">{trocoOpcao === "nao" ? "Sem troco" : "Precisa de troco"}</span>
                    )}
                  </>
                ) : (
                  <>
                    <div className="payment-modal-kicker">Pagamento</div>
                    <h3 id="payment-modal-title">{paymentLabel(paymentModal)}</h3>
                  </>
                )}
              </div>
              <button type="button" className="payment-modal-close" aria-label="Fechar" onClick={() => setPaymentModal(null)}>×</button>
            </div>
            {paymentModal === "Pix" && (
              <div className="payment-modal-body">
                <p>A pizzaria confirma o Pix antes de preparar.</p>
                <p>Depois de finalizar, as instrucoes aparecem no pedido.</p>
              </div>
            )}
            {paymentModal === "Cartao" && (
              <div className="payment-modal-body">
                <p>Pagamento na maquina da pizzaria.</p>
                <p>Vale para entrega, retirada ou consumo no local.</p>
              </div>
            )}
            {paymentModal !== "Pix" && paymentModal !== "Cartao" && paymentModal !== "Dinheiro" && (
              <div className="payment-modal-body"><p>{paymentHint(paymentModal)}</p></div>
            )}
            {paymentModal === "Dinheiro" && (
              <div className="payment-modal-body">
                <div className="money-choice-row">
                  <button type="button" className={`btn ${trocoOpcao === "nao" ? "" : "btn-ghost"}`} onClick={confirmDinheiroSemTroco}>Não preciso</button>
                  <button type="button" className={`btn ${trocoOpcao === "sim" ? "" : "btn-ghost"}`} onClick={() => { setTrocoOpcao("sim"); setErroTroco(""); }}>Preciso</button>
                </div>
                {trocoOpcao === "sim" && (
                  <div className="field money-field">
                    <label>Vai pagar com quanto?</label>
                    <input value={troco} onChange={(e) => { setTroco(e.target.value); if (erroTroco) setErroTroco(""); }} inputMode="numeric" placeholder={`Ex: ${Math.ceil((cartTotal + fee) / 10) * 10}`} />
                  </div>
                )}
                {erroTroco && <div className="pay-error">{erroTroco}</div>}
              </div>
            )}
            {(paymentModal !== "Dinheiro" || trocoOpcao === "sim") && (
              <div className={`payment-modal-actions ${paymentModal === "Dinheiro" ? "single" : ""}`}>
                {paymentModal !== "Dinheiro" && <button type="button" className="btn btn-ghost" onClick={() => setPaymentModal(null)}>Cancelar</button>}
                <button type="button" className="btn" onClick={confirmPaymentConfig}>Confirmar</button>
              </div>
            )}
          </div>
        </div>
      )}
      {(screen === "sc-build" || (screen === "sc-list" && (calzoneMode || pastelMode))) && flavorModalOpen && size && (
        <div className="flavor-modal-backdrop" role="presentation" onClick={() => setFlavorModalOpen(false)}>
          <div ref={flavorModalRef} className="flavor-modal payment-modal" role="dialog" aria-modal="true" aria-labelledby="flavor-modal-title" onClick={(e) => e.stopPropagation()}>
            {/* Cabeçalho enxuto: título (onde estou) + uma linha de instrução
                que some assim que os chips passam a contar o estado. */}
            <div className="payment-modal-head flavor-modal-head">
              <div className="flavor-modal-head-text">
                <h3 id="flavor-modal-title">{flavorModalTitle}</h3>
                {saboresEscolhidos.length === 0 && <p className="flavor-modal-msg">{flavorModalMessage}</p>}
              </div>
              <button type="button" className="payment-modal-close" aria-label="Fechar" onClick={() => setFlavorModalOpen(false)}>×</button>
            </div>
            {renderFlavorChips()}
            {(showFlavorSearch || Boolean(homeFlavor) || Boolean(flavorSearchQuery)) && (
              <div className="pilot-menu-search-field pilot-flavor-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  inputMode="search"
                  placeholder="Buscar sabor"
                  aria-label="Buscar sabor"
                  value={flavorSearchQuery}
                  onChange={(e) => setFlavorSearchQuery(e.target.value)}
                />
                {flavorSearchQuery && <button type="button" aria-label="Limpar busca de sabores" onClick={(event) => { setFlavorSearchQuery(""); event.currentTarget.parentElement?.querySelector("input")?.focus(); }}>×</button>}
              </div>
            )}
            <div className="flavor-modal-body">
              {!miniPizzaMode && !calzoneMode && !pastelMode && menu.pizzaCatalog && (
                <div className="pizza-category-tabs modal-tabs" role="tablist" aria-label="Categoria dos sabores">
                  {(["tradicional", "especial", "doce"] as const).map((category) => (
                    <button key={category} type="button" role="tab" aria-selected={pizzaCategoryFilter === category} data-flavor-tab={category} className={pizzaCategoryFilter === category ? "active" : ""} onClick={() => setPizzaCategoryFilter(category)}>
                      {CATEGORIA_PIZZA_LABEL[category]}
                    </button>
                  ))}
                </div>
              )}
              {flavorSearchNorm && flavorSections.length === 0 && (
                <div className="flavor-search-empty">Nenhum sabor encontrado para &quot;{flavorSearchQuery.trim()}&quot;.</div>
              )}
              {flavorSections.map((section) => (
                <div key={section.title} className="pilot-flavor-family">
                  {/* Com as abas ativas existe UMA seção só e o rótulo repetia
                      o nome da aba logo acima — ruído puro. Ele volta quando
                      há mais de uma seção (cardápio legado: Salgadas/Doces). */}
                  {flavorSections.length > 1 && (
                    <div className={`section-label ${section.title === "Especiais" ? "section-label-especial" : ""}`}>{section.title}</div>
                  )}
                  {section.flavors.map((f) => renderFlavorRow(f, section, "modal"))}
                </div>
              ))}
            </div>
            <div className="payment-modal-actions single">
              <button type="button" className="btn" disabled={!buildOk} onClick={confirmFromModal}>{buildActionLabel}{precoCtaSufixo}</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="toast show">{toast}</div>}
    </>
  )
}

// ==================== ROOT ====================

export default function CardapioPage() {
  // O domínio principal também renderiza esta tela. Só aplica economia
  // depois de distinguir a vitrine pública do painel de estoque.
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  // Prévia fictícia local/dev: a aba Cardápio do painel mostra a tela do
  // ATENDENTE (adicionar/editar/remover/esgotar), nunca a do cliente.
  // Sem API e sem login; produção nunca liga (ver previaFicticiaLocal).
  const [previaFicticia] = useState(() => previaFicticiaLocalNaUrlAtual());
  const { menu, erro, retry } = useLiveMenu({
    respeitarExpediente: isAdmin === false, habilitado: isAdmin !== null && !previaFicticia,
  });

  useEffect(() => {
    let ehEquipe = false;
    try {
      for (const cookie of document.cookie.split(";")) {
        const t = cookie.trim();
        if (t.startsWith("auth-user=")) {
          const raw = t.substring("auth-user=".length);
          let decoded = raw;
          try { decoded = decodeURIComponent(raw); } catch {}
          const user = JSON.parse(decoded);
          ehEquipe = !!user && ["admin", "atendente", "dev"].includes(user.role);
          break;
        }
      }
    } catch {}
    queueMicrotask(() => setIsAdmin(ehEquipe));
  }, []);

  if (previaFicticia) return <CardapioAtendentePrevia />;

  if (erro) return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, background: "var(--background)", color: "var(--foreground)", fontFamily: "system-ui", padding: 24 }}>
      <div style={{ fontSize: 40 }}>🍕</div>
      <p style={{ fontWeight: 700, fontSize: 16, margin: 0 }}>Não foi possível carregar o cardápio.</p>
      <button onClick={retry} style={{ border: "1px solid var(--surface-elevated)", background: "transparent", color: "var(--foreground)", padding: "10px 20px", borderRadius: 10, cursor: "pointer", fontSize: 14 }}>Tentar de novo</button>
    </div>
  );

  if (!menu) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--background)", color: "var(--foreground)", fontFamily: "system-ui" }}>
      <div style={{ textAlign: "center" }}><div style={{ fontSize: 36, marginBottom: 12 }}>🍕</div><p>Carregando cardápio…</p></div>
    </div>
  );

  if (isAdmin) return <AdminCardapio menu={menu} onSair={() => setIsAdmin(false)} />;
  return <PublicCardapio menu={menu} atualizarMenu={retry} />;
}

const CSS = `
:root{--font-ui:"Archivo","Archivo Fallback",ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;/* Tipografia única, clean e minimalista, dos títulos do fluxo (Lucas, 2027-01-01): Archivo local, a mesma do resto do site — sem Inter não carregada nem system-ui solta. */}
:root[data-theme="dark"]{--bg:var(--background);--surface2:var(--surface-secondary);--text:var(--text-primary);--text-sub:var(--text-secondary);--text-faint:var(--text-muted);--brand:var(--primary);--brand-press:var(--primary-active);--brand-soft:var(--primary-soft);--brand-foreground:var(--on-primary);--gold:var(--brand-text);--green:var(--success);--green-soft:var(--success-surface);--green-foreground:var(--on-success);--line:rgba(var(--overlay-rgb), 0.08);--line-strong:rgba(var(--overlay-rgb), 0.16);}
:root[data-theme="light"]{--bg:var(--background);--surface2:var(--surface-secondary);--text:var(--text-primary);--text-sub:var(--text-secondary);--text-faint:var(--text-muted);--brand:var(--primary);--brand-press:var(--primary-active);--brand-soft:var(--primary-soft);--brand-foreground:var(--on-primary);--gold:var(--brand-text);--green:var(--success);--green-soft:var(--success-surface);--green-foreground:var(--on-success);--line:rgba(var(--overlay-rgb), 0.08);--line-strong:rgba(var(--overlay-rgb), 0.14);}
*{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{font-family:var(--font-ui);background:var(--bg);color:var(--text);line-height:1.5;overflow-x:hidden;padding-bottom:112px;transition:background .35s,color .35s;font-size:16px;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
.wrap{width:min(100%,540px);max-width:540px;margin:0 auto;min-height:100vh;position:relative;font-family:var(--font-ui);padding-top:46px}
.wrap-start{padding-top:0;background:var(--bg)}
.wrap h1,.wrap h2,.wrap h3,.wrap button,.wrap input,.wrap select,.wrap textarea{font-family:var(--font-ui)}
header{width:100%;background:var(--surface);padding:18px 20px;border-bottom:1px solid var(--line);transition:background .35s}
.head-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.logo{display:flex;align-items:center;gap:10px;min-width:0;flex-shrink:1}
.logo h1,.logo p{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.theme-btn{flex-shrink:0}
.logo-mark{width:42px;height:42px;border-radius:13px;background:var(--brand);display:flex;align-items:center;justify-content:center;font-size:22px;box-shadow:0 2px 10px var(--brand-soft)}
.logo h1{font-family:var(--font-ui);font-weight:600;font-size:19px;letter-spacing:0;line-height:1.1}
.logo p{font-size:12.5px;color:var(--text-sub);margin-top:3px;font-weight:400}
.theme-btn{width:40px;height:40px;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface2);color:var(--text);font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:.2s}
.theme-btn:active{transform:scale(.92)}
.status-row{display:flex;align-items:center;gap:10px;margin-top:14px}
.status{display:inline-flex;align-items:center;gap:7px;background:var(--green-soft);color:var(--green);padding:6px 13px;border-radius:20px;font-size:12.5px;font-weight:500}
.eta{color:var(--text-sub);font-size:12.5px;font-weight:600}
.status .dot{width:7px;height:7px;border-radius:50%;background:var(--green);animation:pulse 2s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 var(--green-soft)}70%{box-shadow:0 0 0 7px transparent}100%{box-shadow:0 0 0 0 transparent}}
.steps{position:fixed;top:0;left:50%;transform:translateX(-50%);width:100%;max-width:540px;z-index:50;display:flex;gap:8px;padding:12px 20px;align-items:center;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:0 1px 8px rgba(51,46,41,.16);transition:background .35s}
.step-chip{display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:500;color:var(--text-faint);letter-spacing:0}
.step-chip .num{width:22px;height:22px;border-radius:50%;border:1.5px solid var(--line-strong);display:flex;align-items:center;justify-content:center;font-size:11px;transition:.25s}
.step-chip.active{color:var(--text);font-weight:600}
.step-chip.active .num{background:var(--brand);border-color:var(--brand);color:var(--brand-foreground)}
.step-chip.done{color:var(--green)}
.step-chip.done .num{background:var(--green);border-color:var(--green);color:var(--green-foreground)}
.step-line{flex:1;height:1.5px;background:var(--line);border-radius:2px}
.step-line.done{background:var(--green)}
main{width:100%;padding:6px 20px 20px}
.wrap-start main{padding:18px 20px 112px}
.screen{width:100%}
.screen.active{display:block;animation:slide .4s cubic-bezier(.2,.8,.2,1)}
@keyframes slide{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:none}}
.top-back{display:flex;align-items:center;gap:12px;margin:4px 0 0}
.top-back button{width:40px;height:40px;display:flex;align-items:center;justify-content:center;padding:0;border:none;background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--text-sub);border-radius:50%;cursor:pointer;flex-shrink:0;transition:background .16s,transform .14s}
.top-back button:active{transform:scale(.94)}
.top-back button:focus-visible{outline:2px solid var(--text);outline-offset:3px}
.top-back-title{font-family:var(--font-ui);font-size:16.5px;font-weight:650;color:var(--text);letter-spacing:-.02em}
/* Montagem (Pizza/Borda/Adicionais/produto/Novidades/Pagamento): mesmo voltar
   da Sacola/Entrega. Explícito aqui porque a regra antiga da montagem
   (44px transparente, título 13px) ainda valia na tela do cliente. */
.pilot-category-screen>.top-back button{width:40px!important;height:40px!important;padding:0;border:none;border-radius:50%;background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--text-sub);box-shadow:none}
.pilot-category-screen>.top-back .top-back-title{font-family:var(--font-ui);font-size:16.5px!important;font-weight:650;color:var(--text);letter-spacing:-.02em}
.header-min{padding:12px 20px;position:sticky;top:0;z-index:41;background:var(--surface)}
.header-min > .pilot-shop-status-row{margin-top:10px}
.header-min .logo-mark{width:34px;height:34px;border-radius:10px;font-size:18px}
.header-min .logo h1{font-size:15.5px}
.header-min .logo p{font-size:12px;margin-top:2px}
/* Títulos (Lucas, 2027-01-01): um padrão só em todas as telas do cliente.
   Pequeno ao lado do voltar = contexto; grande = a ação da tela.
   Nunca os dois dizendo a mesma coisa. Respiro igual: 20px do voltar
   até o título grande, 19px dele até o conteúdo. */
.screen-head{margin:20px 0 19px}
.eyebrow{font-size:11px;font-weight:600;color:var(--gold);text-transform:uppercase;letter-spacing:1.4px;margin-bottom:7px}
.screen-head h2{font-family:var(--font-ui);font-weight:650;font-size:25px;letter-spacing:-.03em;margin:0;line-height:1.12}
.screen-head p{font-size:14.5px;color:var(--text-sub);margin-top:7px;font-weight:400;line-height:1.5}
.pizza-ctx{display:flex;align-items:center;gap:11px;background:var(--brand-soft);border-radius:14px;padding:12px 15px;margin:16px 0 2px}
.pc-badge{background:var(--brand);color:var(--brand-foreground);font-weight:600;font-size:12px;padding:5px 11px;border-radius:20px;white-space:nowrap}
.pc-txt{font-size:13px;color:var(--text-sub);flex:1}
.pc-txt strong{color:var(--text);font-weight:600}
.pizza-dots{display:flex;gap:5px}
.pd{width:7px;height:7px;border-radius:50%;background:var(--line-strong)}
.pd.done{background:var(--green)}.pd.cur{background:var(--brand);transform:scale(1.3)}
.opt{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:17px;margin-bottom:10px;cursor:pointer;display:flex;align-items:center;gap:14px;transition:transform .14s,border-color .14s,background .14s;box-shadow:var(--shadow-sm)}
.opt:active{transform:scale(.98)}
.opt:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
/* Selecionado universal (todas as telas do cliente): contorno fino de
   1px na cor de destaque + fundo suave da mesma cor + check/peso.
   Nunca contorno duplo, grosso ou sombra de seleção. Chip/pílula é a
   variante sem contorno: fundo cheio e texto invertido (hora). Cor só
   muda onde já é identidade: especial roxo, reserva verde-água. */
.opt.sel{border-color:var(--brand);background:var(--brand-soft)}
.opt-emoji{font-size:27px;flex:0 0 auto;width:33px;text-align:center}
.opt-body{flex:1;min-width:0}
.opt-title{font-weight:600;font-size:15.5px;letter-spacing:-.1px}
.opt-desc{font-size:13px;color:var(--text-sub);margin-top:3px;line-height:1.4;font-weight:400}
.opt-price{font-weight:600;font-size:14.5px;color:var(--gold);white-space:nowrap}
.opt-check{width:23px;height:23px;border-radius:50%;border:2px solid var(--line-strong);flex:0 0 auto;display:flex;align-items:center;justify-content:center;font-size:13px;color:var(--brand-foreground);transition:.16s}
.opt.sel .opt-check{background:var(--brand);border-color:var(--brand)}
.opt.sel .opt-check::after{content:"✓"}
.opt-agendar-opcional{background:transparent;border:1.5px dashed var(--line-strong);box-shadow:none;padding:13px 15px;margin-top:0;gap:11px}
.opt-agendar-opcional .opt-emoji{width:24px;color:var(--text-sub);display:flex;align-items:center;justify-content:center}
.opt-agendar-opcional .opt-emoji svg{width:18px;height:18px}
.opt-agendar-opcional .opt-title{font-size:14px;font-weight:500;color:var(--text-sub)}
.opt-agendar-opcional .opt-desc{font-size:12px;color:var(--text-faint)}
/* Reserva guardada: tom verde-água próprio, nunca o amarelo de opção selecionada — agendar não é recebimento, então não pode parecer um segundo check. */
.opt-agendar-seta{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;color:var(--text-sub);background:color-mix(in srgb,var(--text) 6%,transparent)}
.opt-agendar-opcional.com-reserva{background:color-mix(in srgb,#2e9e7b 13%,transparent);border-color:color-mix(in srgb,#2e9e7b 55%,transparent)}
.opt-agendar-opcional.com-reserva .opt-title{color:var(--text);font-weight:600}
.opt-agendar-opcional.com-reserva .opt-desc{color:var(--text-sub)}
.opt-agendar-opcional.com-reserva .opt-emoji{color:#24705f}
.opt-agendar-opcional.com-reserva .opt-agendar-seta{color:#24705f;background:color-mix(in srgb,#2e9e7b 18%,transparent)}
.home-screen{padding-bottom:8px}
.promo-scroll{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none;margin:0 -20px;padding:0 20px 4px}
.promo-scroll::-webkit-scrollbar{display:none}
/* Card de promoção é um "poster" sempre escuro (navy/graphite), independente
   do tema da página — por isso o texto usa valores fixos claros (não os
   tokens --text-* que invertem com o tema) para nunca perder contraste. */
.promo-card{flex:0 0 86%;scroll-snap-align:start;background:linear-gradient(145deg,rgba(58,53,47,.92),rgba(36,32,29,.98) 58%,#332e29);border:1px solid color-mix(in srgb, var(--primary) 28%, transparent);border-radius:22px;padding:20px;box-shadow:0 18px 50px rgba(51,46,41,.34),inset 0 1px 0 rgba(255,255,255,.04)}
.promo-label{color:#ffda3d;font-size:10.5px;font-weight:800;letter-spacing:1.4px;margin-bottom:10px}
.promo-card h2{color:#f4eee6;font-size:25px;font-weight:850;line-height:1.08;letter-spacing:0;margin-bottom:8px}
.promo-card p{color:#d9d0c3;font-size:14px;line-height:1.45;margin-bottom:18px}
.promo-btn{width:100%;border:0;border-radius:15px;background:var(--brand);color:var(--brand-foreground);padding:15px 16px;font-size:15px;font-weight:800;box-shadow:0 12px 26px color-mix(in srgb, var(--primary) 30%, transparent)}
@media (min-width:640px){.promo-card{flex-basis:340px}}
.home-copy{margin:24px 0 14px}
.home-copy h2{color:var(--text);font-family:var(--font-ui);font-size:25px;font-weight:650;letter-spacing:-.03em;line-height:1.12}
.home-copy p{color:var(--text-secondary);font-size:14px;margin-top:6px}
.home-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.home-cat{position:relative;min-height:112px;text-align:left;background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:14px 14px 15px;display:flex;flex-direction:column;color:var(--text-primary);box-shadow:var(--shadow-sm)}
.home-cat:active{transform:scale(.98);border-color:color-mix(in srgb, var(--primary) 50%, transparent)}
/* Duas zonas claras no topo do card: ícone à esquerda, selo (quando existe)
   à direita — ambos elementos reais do fluxo, nunca sobrepostos por
   position:absolute. O nome fica isolado embaixo, livre para ser o
   elemento mais forte do card (ver .home-cat strong). */
.home-cat-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:15px}
.home-cat strong{display:block;font-size:15.5px;font-weight:800;letter-spacing:0;line-height:1.25}
.home-cat-special{border-color:color-mix(in srgb, #a78bfa 48%, var(--line));background:color-mix(in srgb, #a78bfa 7%, var(--surface))}
/* Ponto de entrada próprio de Novidades — banner discreto entre a promoção
   do dia e a grade de categorias, nunca confundido com "Pizzas Especiais"
   (essa continua sendo uma categoria real, ver home-cat-special acima). */
.home-novidades-card{width:100%;display:flex;align-items:center;gap:12px;text-align:left;background:color-mix(in srgb, #facc15 10%, var(--surface));border:1px solid color-mix(in srgb, #facc15 42%, var(--line));border-radius:16px;padding:13px 14px;margin-bottom:14px;color:var(--text-primary);box-shadow:var(--shadow-sm)}
.home-novidades-card:active{transform:scale(.98)}
.home-novidades-card svg:first-child{flex:0 0 auto;color:#b8860b}
.home-novidades-card svg:last-child{flex:0 0 auto;color:var(--text-sub)}
.home-novidades-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.home-novidades-body strong{font-size:15px;font-weight:800}
.home-novidades-body span{font-size:12.5px;color:var(--text-sub);font-weight:400}
.novidade-secao{margin-bottom:18px}
.novelty-badge{display:inline-flex;align-items:center;width:max-content;border-radius:999px;background:#facc15;color:#4a3a14;font-size:9.5px;font-weight:900;line-height:1;padding:5px 7px;text-transform:uppercase;letter-spacing:.55px;white-space:nowrap}
/* No card de categoria da home o selo é só apoio — nome + ícone continuam
   sendo o elemento dominante. Microbadge de verdade: fonte pequena, peso
   moderado (não 900 como o .novelty-badge base), padding mínimo, sem
   letter-spacing chamativo. Fica dentro de .home-cat-top (flex row), nunca
   position:absolute — reserva espaço real em vez de flutuar por cima do
   ícone. Escopado só aqui, sem alterar .novelty-badge base (usado em
   listas/modais de sabor, calibrado à parte em .flavor-opt .novelty-badge
   abaixo). */
.home-novelty{flex:0 0 auto;font-size:8px;font-weight:700;line-height:1.4;padding:2.5px 6px;letter-spacing:.2px}
@media (min-width:640px){.home-novelty{font-size:9px}}
/* O selo acompanha o texto como se fosse mais uma palavra (inline), em vez de
   ser um item flex que quebra sozinho para a linha de baixo — era isso que
   fazia a linha do sabor variar de 56px para 90px conforme o nome. */
.opt-title-with-badge{display:block}
.opt-title-with-badge .novelty-badge{margin-left:7px;vertical-align:middle;position:relative;top:-1px}
.pizza-category-tabs{display:flex;gap:8px;overflow-x:auto;padding:2px 0 10px;margin-bottom:8px;scrollbar-width:none}
.pizza-category-tabs::-webkit-scrollbar{display:none}
.pizza-category-tabs button{flex:0 0 auto;border:1px solid var(--line);background:var(--surface);color:var(--text-sub);border-radius:999px;padding:9px 13px;font-family:var(--font-ui);font-size:12.5px;font-weight:800;cursor:pointer}
.pizza-category-tabs button.active{border-color:var(--brand);background:var(--brand-soft);color:var(--text)}
.pizza-category-tabs button[aria-selected="true"]:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.modal-tabs{position:sticky;top:0;z-index:2;background:var(--surface);padding-top:4px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:11px}
.grid2 .opt{flex-direction:column;align-items:flex-start;gap:7px;padding:17px;position:relative}
.grid2 .opt-check{position:absolute;top:13px;right:13px;width:20px;height:20px}
.grid2 .opt-emoji{width:auto}
.section-label{font-size:11px;font-weight:600;color:var(--text-sub);text-transform:uppercase;letter-spacing:1px;margin:22px 0 10px;display:flex;align-items:center;gap:7px}
.size-choice{padding-top:8px}
.choice-nudge{margin:0 0 12px;padding:10px 12px;border-radius:12px;background:var(--surface2);border:1px solid var(--line);color:var(--text-sub);font-size:13px;font-weight:700}
.choice-nudge.ok{color:var(--green);background:var(--green-soft);border-color:color-mix(in srgb, var(--success) 26%, transparent)}
.mini-size-opt{min-height:136px}
.muted-head{opacity:.68}
.locked-note{border:1px dashed var(--line-strong);border-radius:15px;padding:18px 14px;color:var(--text-sub);font-size:13.5px;text-align:center;background:rgba(var(--overlay-rgb), 0.02)}
.mam{display:flex;align-items:center;justify-content:space-between;background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:16px 18px;margin-bottom:14px;cursor:pointer;box-shadow:var(--shadow-sm)}
.mam.on{border-color:var(--brand);background:var(--brand-soft)}
.mam-txt strong{font-weight:600;font-size:15.5px;letter-spacing:-.1px}
.mam-txt p{font-size:13px;color:var(--text-sub);margin-top:2px;font-weight:400}
.choice-block{background:rgba(var(--overlay-rgb), 0.025);border:1px solid var(--line);border-radius:18px;padding:2px 10px 12px;margin-bottom:22px}
.flavor-head{margin-top:6px;margin-bottom:14px}
.flavor-mode{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.flavor-mode-card{text-align:left;background:var(--surface);border:1px solid var(--line);border-radius:15px;padding:14px;color:var(--text);box-shadow:var(--shadow-sm)}
.flavor-mode-card.sel{border-color:var(--brand);background:var(--brand-soft)}
.flavor-mode-card strong{display:block;font-size:14.5px;font-weight:800}
.flavor-mode-card span{display:block;font-size:12.5px;color:var(--text-sub);margin-top:3px;line-height:1.35}
.mini-flow-note{margin:-2px 0 12px;padding:11px 12px;border-radius:13px;background:var(--brand-soft);color:var(--text-sub);font-size:13px;font-weight:700}
.flavor-list{max-height:470px;overflow-y:auto;padding-right:2px;padding-bottom:86px;scrollbar-width:thin}
/* Linha de sabor mais baixa e sem emoji decorativo: cabem ~2 opções a mais
   por tela e o olho percorre nome → preço → estado sem desviar. O alvo de
   toque continua com 56px de altura mínima. */
.menu-illustration{flex:0 0 50px;width:50px;height:50px;object-fit:cover;border-radius:10px}
.menu-illustration-extra{flex-basis:48px;width:48px;height:48px;border-radius:9px}
.menu-illustration[hidden]{display:none}
.flavor-opt{padding:11px 14px;margin-bottom:6px;gap:12px;min-height:56px;border-radius:14px;box-shadow:none}
.flavor-opt .opt-title{font-size:15px}
.flavor-opt-price{font-size:13.5px;font-weight:700;color:var(--text-sub);white-space:nowrap}
.flavor-opt.sel .flavor-opt-price{color:var(--text)}
/* Telas estreitas (320/360): sem este ajuste, nome longo + selo "Novidade"
   ocupava TRÊS linhas (92px) e empurrava metade da lista para fora da tela. */
@media(max-width:380px){
  .flavor-opt{padding:10px 12px;gap:9px}
  .flavor-opt .opt-title{font-size:14px}
  .flavor-opt .novelty-badge{font-size:8.5px;padding:4px 5px;letter-spacing:.4px}
  .flavor-opt-price{font-size:12.5px}
}
/* 320px é o piso: aqui o nome mais longo do cardápio ainda precisava de uma
   3ª linha, então o preço e a marca de seleção cedem alguns pixels para o
   nome — que é a informação que não pode encolher nem ser cortada. */
@media(max-width:340px){
  .flavor-opt{padding:9px 10px;gap:7px}
  .flavor-opt .opt-title{font-size:13.5px}
  .flavor-opt .opt-check{width:20px;height:20px}
  .flavor-opt-price{font-size:12px}
}
.section-label-especial{color:#a78bfa}
.flavor-opt-especial{border-left:3px solid color-mix(in srgb, #a78bfa 55%, transparent)}
.flavor-opt-especial.sel{border-color:#a78bfa;background:color-mix(in srgb, #a78bfa 10%, var(--surface))}
.switch{width:48px;height:28px;border-radius:20px;background:var(--line-strong);position:relative;flex:0 0 auto;transition:.22s}
.switch::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:var(--foreground);transition:.22s;box-shadow:0 1px 3px rgba(51,46,41,.3)}
.mam.on .switch{background:var(--brand)}
.mam.on .switch::after{left:23px}
.half-hint{font-size:13.5px;color:var(--gold);margin:-4px 0 12px;font-weight:500;padding-left:2px}
/* Sabores escolhidos: chips de UMA linha, no lugar dos cards de ~70px que a
   seção "Escolhidos" usava. Cada chip é o próprio botão de remover (alvo de
   toque cheio, ≥40px), então tirar um sabor não exige achá-lo na aba de
   origem. */
.sabor-chips{display:flex;flex-wrap:wrap;align-items:center;gap:7px;margin:0 0 10px}
.sabor-chip{display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:8px 12px;border-radius:999px;border:1px solid var(--brand);background:var(--brand-soft);color:var(--text);font-family:var(--font-ui);font-size:13px;font-weight:700;cursor:pointer;max-width:100%}
.sabor-chip-nome{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sabor-chip-x{font-size:16px;line-height:1;color:var(--text-sub);flex:0 0 auto}
.sabor-chip:hover .sabor-chip-x,.sabor-chip:focus-visible .sabor-chip-x{color:var(--danger)}
.sabor-chip:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.sabor-chip-vazio{display:inline-flex;align-items:center;min-height:40px;padding:8px 12px;border-radius:999px;border:1px dashed var(--line-strong);color:var(--text-sub);font-size:12.5px;font-weight:600}
/* Cabeçalho do modal de sabores: título + no máximo uma linha de instrução. */
.flavor-modal-head{margin-bottom:10px}
.flavor-modal-head-text{min-width:0}
.flavor-modal .sabor-chips{margin:0 0 8px}
.btn{width:100%;background:var(--brand);color:var(--brand-foreground);border:none;border-radius:14px;padding:16px;font-family:var(--font-ui);font-size:15.5px;font-weight:600;cursor:pointer;transition:transform .14s,background .14s;box-shadow:0 3px 12px var(--brand-soft);letter-spacing:.1px}
.btn:active{transform:scale(.98);background:var(--brand-press)}
.btn:disabled{opacity:.35;box-shadow:none;cursor:not-allowed}
.btn-ghost{background:transparent;border:1px solid var(--line-strong);color:var(--text);box-shadow:none}
.btn-row{display:flex;gap:11px;margin-top:16px}
.btn-row .btn{margin:0}
.btn-sm{padding:14px;font-size:15px}
.btn-back{flex:0 0 auto;width:54px;padding:14px 0}
.cart-item{background:var(--surface);border:1px solid var(--line);border-radius:15px;padding:15px 16px;margin-bottom:10px;display:flex;gap:12px;align-items:flex-start;box-shadow:var(--shadow-sm)}
.ci-emoji{font-size:23px}
.ci-body{flex:1;min-width:0}
.ci-tag{background:var(--brand-soft);color:var(--gold);font-size:11px;font-weight:600;padding:2px 9px;border-radius:20px;margin-right:7px}
.ci-name{font-weight:600;font-size:14.5px;letter-spacing:-.1px}
.ci-detail{font-size:13px;color:var(--text-sub);margin-top:3px;line-height:1.4}
.ci-price{font-weight:600;color:var(--gold);font-size:14.5px;margin-top:6px}
.ci-remove{background:none;border:none;color:var(--text-faint);font-size:18px;cursor:pointer;padding:2px 4px;line-height:1}
.qty-pill{display:inline-flex;align-items:center;gap:14px;background:var(--surface2);border:1px solid var(--line);border-radius:30px;padding:5px 7px;margin-top:9px}
.qty-pill button{width:30px;height:30px;border-radius:50%;border:none;background:var(--brand);color:var(--brand-foreground);font-size:18px;cursor:pointer;font-weight:600;display:flex;align-items:center;justify-content:center}
.qty-pill span{font-weight:600;min-width:20px;text-align:center}
.qty-pill-sm{flex:0 0 auto;margin-top:0;gap:8px;padding:3px 5px}
.qty-pill-sm button{width:24px;height:24px}
.qty-pill-sm span{font-size:13px;min-width:14px}
.field{margin-bottom:14px}
.field label{display:block;font-size:13px;font-weight:600;margin-bottom:7px;letter-spacing:0}
.field input,.field select{width:100%;background:var(--surface);border:1px solid var(--line-strong);border-radius:13px;padding:14px;color:var(--text);font-family:var(--font-ui);font-size:15.5px;transition:.16s;font-weight:400}
.field input:focus,.field select:focus{outline:none;border-color:var(--brand)}
.delivery-screen{padding-bottom:132px}
.wrap.wrap-endereco-isolado{padding-top:0}
.delivery-screen--isolado{padding:14px 0 28px}
.checkout-endereco-voltar{display:grid;place-items:center;width:40px;height:40px;padding:0;margin:0 0 18px;border:none;border-radius:50%;background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--text-sub);cursor:pointer;transition:background .16s,transform .14s}
.checkout-endereco-voltar:active{transform:scale(.94)}
.checkout-endereco-voltar:focus-visible{outline:2px solid var(--text);outline-offset:3px}
.delivery-screen--isolado .checkout-localizacao{max-width:460px;margin:0 auto;border-radius:22px;padding:16px;box-shadow:0 5px 18px #211b101d}
.checkout-localizacao--formulario h2{font-family:var(--font-ui);font-weight:650;letter-spacing:-.02em;margin:0 0 9px;font-size:22px}
.delivery-screen--mapa-tela-inteira .checkout-endereco-voltar{position:fixed;z-index:72;top:max(14px,env(safe-area-inset-top,0px));left:max(16px,env(safe-area-inset-left,0px));margin:0;background:var(--surface);color:var(--text);box-shadow:var(--shadow-sm)}
.delivery-screen--isolado .checkout-localizacao--mapa{position:fixed;inset:0;z-index:71;isolation:isolate;display:grid;grid-template-columns:minmax(0,1fr);max-width:none;margin:0;border:0;border-radius:0;min-height:0;align-content:end;gap:8px;padding:12px max(16px,env(safe-area-inset-right,0px)) max(14px,env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px));overflow:hidden;background:#2a3632;box-shadow:none}
.delivery-screen--mapa-tela-inteira .checkout-localizacao__creditos{margin:0}
.checkout-localizacao--mapa::before{content:"";position:absolute;inset:-10px;z-index:-1;background:linear-gradient(to bottom,transparent 42%,#24201da6),url("/mapa-alto-alegre-entrega.svg") center 44%/cover no-repeat;filter:blur(3px);pointer-events:none}
.checkout-localizacao__cartao{justify-self:center;width:min(100%,330px);padding:17px 18px 15px;border:1px solid #ffffff38;border-radius:16px;background:#2e2925;color:#fff}
.checkout-localizacao__cartao h2{font-family:var(--font-ui);font-weight:650;margin:0;font-size:18px;line-height:1.2;letter-spacing:-.02em}
.checkout-localizacao__cartao p{margin:8px 0 14px;color:#e0e6e2;font-size:13px;line-height:1.35}
.checkout-localizacao__creditos{justify-self:end;color:#eef3ef;font-size:10px;background:#38322ddb;padding:2px 5px;border-radius:4px}
.checkout-localizacao__creditos a{color:inherit;text-underline-offset:2px}
.checkout-localizacao__creditos a:focus-visible,.checkout-localizacao__cartao .checkout-localizacao__acao:focus-visible{outline:2px solid #fff;outline-offset:2px}
.checkout-bairro-confirmado{padding:12px;margin:0;border-radius:10px;background:var(--brand-soft);font-weight:700}
.checkout-localizacao__cartao .checkout-localizacao__alternativa{width:100%;min-height:44px;color:#fff}
.checkout-localizacao__cartao .checkout-localizacao__alternativa:focus-visible{outline-color:#fff}
.checkout-localizacao__manual svg{vertical-align:middle;margin-right:6px}
.checkout-localizacao__manual:disabled{opacity:.6}
.checkout-localizacao .checkout-pino-ajustar{display:inline-flex;align-items:center;justify-self:start;gap:6px;padding:0}
.checkout-pino-ajustar svg{display:block;flex:none;margin:0}
.checkout-localizacao{display:grid;gap:6px;margin:0 0 16px;padding:12px;border:1px solid var(--line-strong);border-radius:14px;background:var(--surface);scroll-margin-block-start:78px}
.checkout-localizacao__nota{margin:0 0 2px;font-size:14px;color:var(--text);line-height:1.45}
.checkout-localizacao .checkout-localizacao__acao{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;min-height:48px;background:#f4ca4e;color:#3a2f1f;font-size:15px;font-weight:750}
.checkout-localizacao__acao--guiada{position:relative;overflow:hidden}
.checkout-localizacao__acao--guiada:after{content:"";position:absolute;inset:-20% auto -20% -32%;width:25%;pointer-events:none;background:linear-gradient(100deg,transparent,#fff9,transparent);transform:skewX(-18deg);opacity:0}
.checkout-localizacao__acao--guiada:not(:disabled):after{animation:checkout-brilho-localizacao 2.7s ease-out .5s 2}
@keyframes checkout-brilho-localizacao{0%,15%{left:-32%;opacity:0}22%{opacity:.8}50%,100%{left:115%;opacity:0}}
@media (prefers-reduced-motion:reduce){.checkout-localizacao__acao--guiada:after{animation:none!important}}
.checkout-mapa-confirmado{height:clamp(132px,26svh,202px);position:relative;overflow:hidden;isolation:isolate;border-radius:15px;background:#2a3632;margin:0 0 10px}
.checkout-mapa-confirmado>svg:first-child{position:absolute;inset:0;width:100%;height:100%}
.checkout-mapa-confirmado__selo{position:absolute;top:9px;left:9px;background:#2e2925e8;color:#fff;border-radius:99px;padding:5px 8px;font-size:11px;font-weight:700}
.checkout-mapa-confirmado__ponto{position:absolute;top:50%;left:50%;transform:translate(-50%,-94%);color:#3a2f1f;fill:#f4ca4e;filter:drop-shadow(0 3px 4px #332e2977)}
.checkout-mapa-confirmado .checkout-localizacao__creditos{position:absolute;right:6px;bottom:6px}
.checkout-localizacao .checkout-localizacao__acao:disabled{opacity:.7}
.checkout-localizacao__manual{min-height:42px;text-align:center;background:none;border:0;color:var(--text);font:inherit;font-size:14px;font-weight:700;text-decoration:underline;text-underline-offset:3px}
.checkout-localizacao__manual:focus-visible,.checkout-localizacao__acao:focus-visible{outline:2px solid var(--text);outline-offset:3px}
.checkout-localizacao__credito{font-size:11px;color:var(--text-sub);text-align:center}
.checkout-localizacao__credito a{color:inherit;text-underline-offset:2px}
.delivery-cta-bar{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:540px;z-index:55;background:linear-gradient(to top,var(--bg) 78%,transparent);padding:18px 20px calc(env(safe-area-inset-bottom) + 14px);pointer-events:none}
.delivery-cta-inner{display:grid;grid-template-columns:auto auto minmax(0,1fr);align-items:center;gap:14px;background:var(--surface);border:1px solid var(--line-strong);border-radius:20px;padding:14px;box-shadow:0 -10px 34px rgba(51,46,41,.28);pointer-events:auto}
.delivery-cta-info{min-width:74px;padding-left:6px}
.delivery-cta-label{font-size:11px;color:var(--text-sub);font-weight:700;text-transform:uppercase;letter-spacing:.14em}
.delivery-cta-total{font-size:18px;font-weight:800;color:var(--text);line-height:1.2;white-space:nowrap;margin-top:2px;display:block}
.delivery-cta-cart{border:1px solid var(--line-strong);background:transparent;color:var(--text-sub);border-radius:999px;padding:10px 12px;font-size:12.5px;font-weight:700}
.delivery-cta-btn{margin:0;padding:14px 12px;border-radius:13px;min-width:0;white-space:normal;line-height:1.15}
.pay-screen{padding-bottom:132px}
.pay-cta-inner{grid-template-columns:auto minmax(0,1fr)}
.cart-screen{padding-bottom:194px}
.cart-cta-inner{grid-template-columns:auto minmax(0,1fr)}
.list-screen{padding-bottom:194px}
.done-screen{padding-bottom:96px}
.another-screen{padding-bottom:132px}
.order-summary-compact{background:var(--surface);border:1px solid var(--line);border-radius:15px;margin:0 0 16px;box-shadow:var(--shadow-sm);overflow:hidden}
.order-summary-compact summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;cursor:pointer;color:var(--text-sub);font-size:13px;font-weight:700}
.order-summary-compact summary::-webkit-details-marker{display:none}
.order-summary-compact summary strong{font-size:16px;color:var(--gold)}
.summary-lines{border-top:1px solid var(--line);padding:10px 14px 12px}
.summary-line{display:flex;justify-content:space-between;gap:12px;color:var(--text-sub);font-size:12.5px;line-height:1.35;padding:4px 0}
.summary-line span{min-width:0}
.summary-line strong{white-space:nowrap;color:var(--text);font-weight:700}
.summary-edit{margin-top:8px;background:transparent;border:1px solid var(--line-strong);border-radius:999px;color:var(--text-sub);font-size:12.5px;font-weight:800;padding:8px 12px}
/* Agrupamento do pagamento: grupos longe (28px), dentro junto.
   Explícito aqui porque o CSS externo não atualizou na tela. */
.payment-choice{margin:0 0 28px}
/* Cores padrão de pagamento: só ícone + fundo suave, espelho de pagamentoAprovado.css. */
body .wrap .pilot-pay-screen{--pag-pix:#079b8d;--pag-dinheiro:#1e7a3c;--pag-cartao:#cf7d00}
:root[data-theme="dark"] body .wrap .pilot-pay-screen{--pag-pix:#25c2b2;--pag-dinheiro:#4cc96f;--pag-cartao:#f0a832}
body .wrap .pilot-pay-screen .payment-card[data-pagamento="pix"] .payment-icon{color:var(--pag-pix);background:color-mix(in srgb,var(--pag-pix) 12%,transparent)}
body .wrap .pilot-pay-screen .payment-card[data-pagamento="dinheiro"] .payment-icon{color:var(--pag-dinheiro);background:color-mix(in srgb,var(--pag-dinheiro) 12%,transparent)}
body .wrap .pilot-pay-screen .payment-card[data-pagamento="cartao"] .payment-icon{color:var(--pag-cartao);background:color-mix(in srgb,var(--pag-cartao) 14%,transparent)}
body .wrap .pilot-pay-screen .payment-card[data-pagamento="misto"] .payment-icon{background:linear-gradient(90deg,color-mix(in srgb,var(--pag-pix) 14%,transparent) 50%,color-mix(in srgb,var(--pag-dinheiro) 14%,transparent) 50%)}
body .wrap .pilot-pay-screen .payment-icon-misto{display:inline-flex;align-items:center;gap:2px}
body .wrap .pilot-pay-screen .payment-icon-misto svg:first-child{color:var(--pag-pix)}
body .wrap .pilot-pay-screen .payment-icon-misto svg:last-child{color:var(--pag-dinheiro)}
body .wrap .pilot-pay-screen .payment-card.sel[data-pagamento="pix"] .payment-icon{background:color-mix(in srgb,var(--pag-pix) 20%,transparent)}
body .wrap .pilot-pay-screen .payment-card.sel[data-pagamento="dinheiro"] .payment-icon{background:color-mix(in srgb,var(--pag-dinheiro) 20%,transparent)}
body .wrap .pilot-pay-screen .payment-card.sel[data-pagamento="cartao"] .payment-icon{background:color-mix(in srgb,var(--pag-cartao) 22%,transparent)}
body .wrap .pilot-pay-screen .payment-card.sel[data-pagamento="misto"] .payment-icon{background:linear-gradient(90deg,color-mix(in srgb,var(--pag-pix) 22%,transparent) 50%,color-mix(in srgb,var(--pag-dinheiro) 22%,transparent) 50%)}
body .wrap .pilot-mixed-fields label[for="pilot-misto-pix"],body .wrap .pilot-mixed-fields label[for="pilot-misto-cash"]{display:flex;align-items:center;gap:7px}
body .wrap .pilot-mixed-fields .misto-campo-icone{display:inline-flex;flex:none}
body .wrap .pilot-mixed-fields .misto-campo-pix{color:var(--pag-pix)}
body .wrap .pilot-mixed-fields .misto-campo-dinheiro{color:var(--pag-dinheiro)}
.pilot-pay-screen .payment-choice{margin-bottom:28px!important}
/* Seus dados (Lucas, 2027-01-01): mesma tela, título forte e campos
   leves — num olhar se sabe que embaixo é dado, não outra escolha.
   Explícito aqui porque o CSS externo não atualizou na tela. */
.pilot-pay-personal .pay-section-title{font-size:16.5px!important;font-weight:750!important;letter-spacing:-.02em!important;color:var(--text)!important;margin-bottom:3px!important}
.pilot-pay-personal .pay-section-help{font-size:12.5px;color:var(--text-sub);line-height:1.45;margin:0 0 14px}
.pilot-pay-personal .identidade-row{margin-top:9px}
.pilot-pay-personal .field{margin-bottom:10px}
.pilot-pay-personal .field label{font-size:12.5px;font-weight:550;color:var(--text-sub);margin-bottom:6px}
.pilot-pay-personal .field input{background:color-mix(in srgb,var(--text) 2%,transparent)!important;border:1px solid color-mix(in srgb,var(--text) 9%,transparent)!important;border-radius:16px;padding:0 14px;min-height:52px!important;font-size:15px;font-weight:500}
.pilot-pay-personal .field input::placeholder{color:var(--text-sub);font-weight:400}
.pilot-pay-personal .field input:focus{border-color:var(--brand)!important;background:color-mix(in srgb,var(--brand) 6%,transparent)!important}
.pilot-pay-personal .identidade-avatar{background:color-mix(in srgb,var(--text) 5%,transparent);border:1px solid color-mix(in srgb,var(--text) 9%,transparent)}
.pilot-pay-personal .identidade-nome{font-size:15.5px;font-weight:700}
.pilot-pay-personal .identidade-explicacao{font-size:12.5px}
.pilot-pay-personal .wa-badge{font-size:11.5px;font-weight:600;padding:3px 9px}
.pilot-pay-personal .pilot-pay-notes{margin-top:6px}
.pilot-pay-personal .pilot-pay-notes #pilot-pay-note{background:color-mix(in srgb,var(--text) 2%,transparent)!important;border:1px solid color-mix(in srgb,var(--text) 9%,transparent)!important;border-radius:16px;padding:12px 14px;font-size:15px;font-weight:500}
.pilot-pay-personal .pilot-pay-notes #pilot-pay-note:focus{outline:none;border-color:var(--brand)!important;background:color-mix(in srgb,var(--brand) 6%,transparent)!important}
.payment-grid{display:grid;gap:10px}
.payment-card{width:100%;display:flex;align-items:center;gap:12px;text-align:left;background:var(--surface);border:1px solid var(--line);border-radius:16px;color:var(--text);padding:15px;box-shadow:var(--shadow-sm)}
.payment-card.sel{border-color:var(--brand);background:var(--brand-soft)}
.payment-icon{width:34px;height:34px;border-radius:12px;background:var(--surface2);display:flex;align-items:center;justify-content:center;color:var(--brand);font-size:18px;font-weight:900;flex:0 0 auto}
.payment-card-text{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.payment-card-text strong{font-size:15px;font-weight:850;color:var(--text)}
.payment-card-text small{font-size:12.5px;color:var(--text-sub);line-height:1.35}
.pay-error{color:var(--danger);font-size:12px;font-weight:700;margin-top:8px}
/* Cards de seção da etapa de pagamento (pagamento / identificação / observações) —
   mesmo bloco visual, mais respiro entre eles do que o antigo layout colado. */
.pay-section-card{background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:18px 16px;margin-bottom:18px;box-shadow:var(--shadow-sm)}
.pay-section-card:last-of-type{margin-bottom:0}
.pay-section-title{font-family:var(--font-ui);font-size:11px;font-weight:650;color:var(--text-sub);text-transform:uppercase;letter-spacing:.16em;margin-bottom:14px;display:flex;align-items:center;gap:8px}
.pay-section-help{font-size:13px;color:var(--text-sub);line-height:1.5;margin:0 0 12px}
.pay-section-card .field:last-child{margin-bottom:0}
.pay-section-card .field input{background:var(--surface2)}
.identidade-row{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.identidade-avatar{width:40px;height:40px;border-radius:50%;background:var(--surface2);border:1px solid var(--line-strong);display:flex;align-items:center;justify-content:center;font-size:18px;flex:0 0 auto}
.identidade-info{min-width:0}
.identidade-nome{font-size:16px;font-weight:800;color:var(--text)}
.identidade-tel{display:block;font-size:13px;color:var(--text-sub);margin-top:2px}
.wa-badge{display:inline-flex;align-items:center;gap:6px;margin-top:4px;padding:4px 10px;border-radius:999px;background:var(--green-soft);color:var(--green);font-size:12px;font-weight:700;line-height:1.4}
.identidade-explicacao{font-size:13px;color:var(--text-sub);line-height:1.5;margin:0 0 14px}
.pay-divider{height:1px;background:var(--line);margin:0 0 14px}
.pay-actions-row{display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.pay-action-link{background:none;border:none;color:var(--gold);font-size:13px;font-weight:700;cursor:pointer;padding:11px 2px;margin:-11px -2px;text-decoration:underline;text-underline-offset:2px;min-height:44px;display:inline-flex;align-items:center}
.pay-action-link.muted{color:var(--text-sub)}
.obs-help-row{display:flex;align-items:flex-start;gap:10px;margin-bottom:14px}
.obs-icon{font-size:16px;line-height:1.5;flex:0 0 auto}
.wa-inline-note{display:flex;flex-direction:column;align-items:flex-start;gap:8px}
.payment-modal-backdrop{position:fixed;inset:0;z-index:80;background:rgba(51,46,41,.55);display:flex;align-items:flex-end;justify-content:center;padding:20px}
.payment-modal{width:100%;max-width:500px;background:var(--surface);border:1px solid var(--line-strong);border-radius:20px;padding:16px;box-shadow:0 -14px 45px rgba(51,46,41,.35);animation:sheet .22s ease-out}
.payment-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px}
.payment-modal-kicker{font-size:11px;color:var(--gold);text-transform:uppercase;letter-spacing:1px;font-weight:800}
.payment-modal h3{font-family:var(--font-ui);font-size:21px;font-weight:650;letter-spacing:-.02em;line-height:1.15;margin-top:3px}
.payment-modal-close{width:36px;height:36px;border-radius:999px;background:var(--surface2);border:1px solid var(--line-strong);color:var(--text-sub);font-size:22px;line-height:1}
.payment-modal-body{color:var(--text-sub);font-size:14px;line-height:1.45}
.payment-modal-body p + p{margin-top:7px}
.money-status-badge{display:inline-block;margin-top:6px;padding:3px 10px;border-radius:999px;background:var(--brand-soft);color:var(--gold);font-size:11px;font-weight:700}
.money-choice-title{font-size:13px;font-weight:800;color:var(--text);margin-bottom:10px}
.money-choice-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}
.money-choice-row .btn{padding:12px 8px;font-size:13px}
.money-field{margin:0}
.misto-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}
.misto-resumo{font-size:13px;font-weight:700;color:var(--text);background:var(--surface2);border:1px solid var(--line-strong);border-radius:12px;padding:10px 12px;margin:0 0 10px}
.misto-resumo.ok{color:var(--green);background:var(--green-soft);border-color:color-mix(in srgb, var(--success) 26%, transparent)}
.payment-modal-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px}
.payment-modal-actions.single{grid-template-columns:1fr}
.payment-modal-actions .btn{padding:13px 10px}
@keyframes sheet{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.flavor-modal-backdrop{position:fixed;inset:0;z-index:85;background:rgba(51,46,41,.6);display:flex;align-items:flex-end;justify-content:center;padding:16px}
.flavor-modal{max-height:82vh;display:flex;flex-direction:column;padding-bottom:14px;background:var(--surface);overflow:hidden}
.flavor-modal-body{overflow-y:auto;flex:1 1 auto;padding-right:2px;margin:2px 0 4px;scrollbar-width:thin;background:var(--surface)}
.flavor-modal-body .opt{margin-bottom:8px}
.flavor-modal-msg{font-size:13.5px;font-weight:700;color:var(--text);margin-top:4px}
.flavor-modal-hint{font-size:12.5px;color:var(--text-sub);margin-top:3px;line-height:1.35}
.flavor-search{flex:0 0 auto;margin:0 0 10px;position:relative}
.flavor-search-input{width:100%;box-sizing:border-box;padding:11px 14px;border-radius:12px;border:1px solid var(--border);background:var(--surface2);color:var(--text);font-size:14.5px;line-height:1.3;font-weight:400}
.flavor-search.has-icon .flavor-search-input{padding-left:38px}
.flavor-search-icon{position:absolute;left:13px;top:50%;transform:translateY(-50%);color:var(--text-sub);pointer-events:none}
.flavor-search-input:focus{outline:none;border-color:var(--gold);box-shadow:0 0 0 3px color-mix(in srgb, var(--gold) 18%, transparent)}
.flavor-search-input::placeholder{color:var(--text-sub);font-weight:400}
.flavor-search-empty{font-size:13.5px;color:var(--text-sub);text-align:center;padding:18px 8px}
/* Combobox pesquisável (bairro/rua) — mesmo visual do campo de texto do
   formulário (.field input), com dropdown de sugestões ancorado abaixo. */
.combo{position:relative}
/* Offset = altura real do stepper (--steps-h, medida via ResizeObserver) +
   10px de respiro — nunca top:8px cego, que ficava atrás do stepper fixo
   (z-index maior) e escondia o buscador atrás do fluxo Itens/Sacola/Entrega/
   Pagar. */
.combo-sticky{position:sticky;top:calc(var(--steps-h, 46px) + 10px);z-index:22;background:var(--surface);border-radius:12px}
.combo.has-icon input{padding-left:38px}
.combo .flavor-search-input{padding:12px 14px;border-radius:12px;border:1px solid var(--line-strong);background:var(--surface);font-size:15px}
.combo-dropdown{position:absolute;left:0;right:0;top:calc(100% + 6px);background:var(--surface);border:1px solid var(--line-strong);border-radius:12px;box-shadow:var(--shadow-md, 0 8px 24px rgba(51,46,41,.18));max-height:230px;overflow-y:auto;z-index:20}
.combo-opt{position:relative;padding:13px 14px;font-size:14px;color:var(--text);cursor:pointer;display:flex;justify-content:space-between;gap:10px;align-items:center}
.combo-opt:hover,.combo-opt[aria-selected="true"]{background:var(--brand-soft)}
/* Divisória sutil entre bairros: 10% de respiro em cada lado, nunca 100% da
   largura. Pseudo-elemento (sem markup extra); :not(:last-child) já cobre
   "sem linha após o último item" e "sem linha com resultado único". */
.combo-opt:not(:last-child)::after{content:"";position:absolute;left:10%;right:10%;bottom:0;height:1px;background:var(--line-strong);opacity:.7}
.combo-opt-fee{color:var(--text-sub);font-size:12.5px;white-space:nowrap;flex:0 0 auto}
.combo-empty{padding:14px;font-size:13px;color:var(--text-sub);text-align:center}
/* Lista de bairros: fundo cinza muito leve (token neutro já existente,
   --surface2) para separar visualmente do buscador branco (.combo-sticky) —
   igual autocomplete moderno (busca em primeiro plano, resultados discretos
   atrás). Escopado só ao dropdown de bairro (não à sugestão de rua) via
   .combo-dropdown-bairro/.combo-opt-bairro. */
.combo-dropdown-bairro{background:var(--surface2)}
.combo-opt-bairro{--bairro-x:22px;padding-inline:var(--bairro-x);padding-block:14px}
/* Divisor alinhado exatamente com o texto do bairro e o valor da taxa (nunca
   width/porcentagem fixa) — o mesmo inset do padding horizontal do item, via
   a mesma variável --bairro-x, então acompanha qualquer largura de tela. */
.combo-opt-bairro:not(:last-child)::after{left:var(--bairro-x);right:var(--bairro-x);opacity:1}
.opt-desc-ingredients{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.cartbar{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:540px;z-index:50;background:transparent;padding:0 20px calc(env(safe-area-inset-bottom) + 14px);pointer-events:none}
.cartbar-inner{margin:0 auto;display:flex;align-items:center;gap:14px;background:var(--surface-elevated);border:1px solid var(--line-strong);border-radius:20px;padding:12px 12px 12px 16px;box-shadow:0 -10px 34px rgba(51,46,41,.35);pointer-events:auto}
.cartbar-info{flex:1}
.cartbar-count{font-size:12.5px;color:var(--text-sub);font-weight:500}
.cartbar-total{font-family:var(--font-ui);font-weight:700;font-size:15px;line-height:1.2;letter-spacing:0}
.cartbar-link{border:1px solid var(--line-strong);background:transparent;color:var(--text-sub);border-radius:999px;padding:9px 13px;font-size:12.5px;font-weight:700}
.delivery-cta-bar.stacked{bottom:calc(${CLIENT_BOTTOM_NAV_HEIGHT_PX}px + var(--pix-pendente-fixed-offset, 0px));transition:bottom .2s ease}
.checkout-summary{margin:14px 0 10px;color:var(--text-sub);font-size:13px;font-weight:700;text-align:center}
.empty{text-align:center;padding:54px 20px;color:var(--text-sub)}
.empty .big{font-size:56px;margin-bottom:14px;opacity:.4}
.cardapio-illustration{text-align:center;padding:36px 20px}
.cardapio-illustration-icon{font-size:40px;margin-bottom:10px;line-height:1}
.cardapio-illustration-title{font-weight:700;font-size:15.5px;color:var(--text)}
.cardapio-illustration-text{font-size:13px;color:var(--text-sub);margin-top:4px;line-height:1.4}
.cardapio-illustration.compact{text-align:left;padding:0;display:flex;align-items:center;gap:10px}
.cardapio-illustration.compact .cardapio-illustration-icon{font-size:22px;margin-bottom:0}
.cardapio-illustration.compact .cardapio-illustration-title{font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--text-sub);font-weight:600}
.success{text-align:center;padding:34px 8px}
.success .check{width:80px;height:80px;border-radius:50%;background:var(--green);margin:0 auto 20px;display:flex;align-items:center;justify-content:center;font-size:42px;color:var(--green-foreground);animation:pop .55s cubic-bezier(.2,1.4,.4,1)}
.success .check.check-compact{width:44px;height:44px;font-size:22px;margin-bottom:10px}
.success.success-pix{padding-top:12px}
/* Pix puro não pago: foco no pagamento — Acompanhar/Fazer novo nem
   aparecem. Editar é exceção quieta (Lucas): lápis pequeno abaixo do
   bilhete, sem competir com Copiar. Pagou, voltam; fora do Pix, iguais. */
.pix-voltar-link{display:flex;align-items:center;justify-content:center;width:40px;height:40px;margin:0 0 12px;border:none;border-radius:50%;background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--text-sub);text-decoration:none;transition:background .16s,transform .14s}
.pix-voltar-link:active{transform:scale(.94)}
.pix-voltar-link:focus-visible{outline:2px solid var(--text);outline-offset:3px}
/* Pix em bilhete (referência do Lucas), espelhado de pixVisualAprovado.css:
   CSS externo já não atualizou na tela dele; regra explícita aqui pega. */
.pix-premium.pilot-pix.pix-bilhete{container-type:inline-size;--bilhete-respiro:24px;--pag-pix:#079b8d;--pag-dinheiro:#1e7a3c;--pag-cartao:#cf7d00;--status-pendente:#b96a00;gap:0;margin-bottom:var(--bilhete-respiro);padding:0;background:transparent;border:0;border-radius:0;box-shadow:none;overflow:visible;text-align:left;filter:drop-shadow(0 0 22px rgba(51,46,41,.20)) drop-shadow(0 10px 30px rgba(51,46,41,.18)) drop-shadow(0 2px 8px rgba(51,46,41,.10))}
:root[data-theme="dark"] .pix-premium.pilot-pix.pix-bilhete{--pag-pix:#25c2b2;--pag-dinheiro:#4cc96f;--pag-cartao:#f0a832;--status-pendente:#f0a832;filter:drop-shadow(0 0 24px rgba(0,0,0,.55)) drop-shadow(0 10px 30px rgba(0,0,0,.45)) drop-shadow(0 2px 8px rgba(0,0,0,.30))}
.pilot-pix .pix-bilhete-secao{background:var(--surface)}
.pilot-pix .pix-bilhete-topo{--bilhete-respiro-visual:24px;padding:var(--bilhete-respiro-visual) var(--bilhete-respiro) 0;border-radius:26px 26px 0 0;-webkit-mask-image:radial-gradient(circle 13px at 0 100%,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 100%,transparent 12.5px,#000 13px);-webkit-mask-composite:source-in;mask-image:radial-gradient(circle 13px at 0 100%,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 100%,transparent 12.5px,#000 13px);mask-composite:intersect}
.pilot-pix .pix-bilhete-meio{padding:var(--bilhete-respiro);-webkit-mask-image:radial-gradient(circle 13px at 0 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 0,transparent 12.5px,#000 13px);-webkit-mask-composite:source-in;mask-image:radial-gradient(circle 13px at 0 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 0,transparent 12.5px,#000 13px);mask-composite:intersect}
.pilot-pix .pix-bilhete-meio:not(.pix-bilhete-ultima){-webkit-mask-image:radial-gradient(circle 13px at 0 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 0 100%,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 100%,transparent 12.5px,#000 13px);-webkit-mask-composite:source-in;mask-image:radial-gradient(circle 13px at 0 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 0 100%,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 100%,transparent 12.5px,#000 13px);mask-composite:intersect}
.pilot-pix .pix-bilhete-canhoto{padding:0 0 calc(var(--bilhete-respiro) + 13px)}
.pilot-pix .pix-bilhete-ultima{border-radius:0 0 14px 14px;-webkit-mask-image:radial-gradient(circle 13px at 0 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 0,transparent 12.5px,#000 13px),radial-gradient(ellipse 27% 13px at 50% 100%,transparent 97%,#000 100%);-webkit-mask-size:100% 100%,100% 100%,calc(100%/6) 100%;-webkit-mask-repeat:no-repeat,no-repeat,repeat-x;-webkit-mask-composite:source-in,source-in;mask-image:radial-gradient(circle 13px at 0 0,transparent 12.5px,#000 13px),radial-gradient(circle 13px at 100% 0,transparent 12.5px,#000 13px),radial-gradient(ellipse 27% 13px at 50% 100%,transparent 97%,#000 100%);mask-size:100% 100%,100% 100%,calc(100%/6) 100%;mask-repeat:no-repeat,no-repeat,repeat-x;mask-composite:intersect}
.pilot-pix .pix-bilhete-meio.pix-bilhete-ultima{padding-bottom:calc(var(--bilhete-respiro) + 13px)}
.pilot-pix .pix-alerta,.pilot-pix .pix-alerta.pago{padding:0;border:0;box-shadow:none;animation:none;background:none;text-align:center}
.pilot-pix .pilot-pix-marca{display:block;width:72px;height:auto;margin:0 auto 12px;object-fit:contain}
.pilot-pix .pix-pago-marca{display:block;width:50px;height:auto;margin:4px auto 0;object-fit:contain}
.pilot-pix .pix-forma-icone{display:flex;align-items:center;justify-content:center;width:64px;height:64px;margin:0 auto 12px;border-radius:18px;background:var(--brand-soft);color:var(--brand-text)}
.pilot-pix .pix-forma-dinheiro{background:color-mix(in srgb,var(--pag-dinheiro) 13%,transparent);color:var(--pag-dinheiro)}
.pilot-pix .pix-forma-cartao{background:color-mix(in srgb,var(--pag-cartao) 15%,transparent);color:var(--pag-cartao)}
.pilot-pix .pix-forma-misto{gap:5px;background:linear-gradient(90deg,color-mix(in srgb,var(--pag-pix) 15%,transparent) 50%,color-mix(in srgb,var(--pag-dinheiro) 15%,transparent) 50%)}
.pilot-pix .pix-forma-misto svg:first-child{color:var(--pag-pix)}
.pilot-pix .pix-forma-misto svg:last-child{color:var(--pag-dinheiro)}
.pilot-pix .pix-alerta-headline{font-family:var(--font-ui);font-size:28px;font-weight:800;letter-spacing:-.03em;line-height:1.12}
.pilot-pix .pix-alerta.pago .pix-alerta-headline{color:var(--text)}
.pilot-pix.pix-bilhete-pix.is-pago .pix-alerta.pago .pix-alerta-headline{color:var(--green)}
.pilot-pix.pagamento-confirmado .pix-bilhete-secao{background:color-mix(in srgb,var(--green) 6%,var(--surface))}
.pilot-pix.pagamento-confirmado .pix-alerta.pago .pix-alerta-headline{color:var(--green)}
.pilot-pix.pagamento-confirmado .pix-linha .pix-linha-icone{color:var(--green);background:color-mix(in srgb,var(--green) 13%,transparent)}
.pilot-pix.pagamento-parcial .pix-bilhete-topo,.pilot-pix.pagamento-parcial .pix-bilhete-meio,.pilot-pix.pagamento-parcial .pix-bilhete-canhoto{background:color-mix(in srgb,var(--status-pendente) 7%,var(--surface))}
.pilot-pix.pagamento-parcial .pix-alerta-sub strong{color:var(--status-pendente)}
.pilot-pix .pix-alerta.pendente .pix-alerta-headline{display:flex;align-items:center;justify-content:center;gap:10px;color:var(--status-pendente)}
.pilot-pix .pix-pendente-relogio{display:flex;flex:none;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;color:var(--status-pendente);background:color-mix(in srgb,var(--status-pendente) 14%,transparent);animation:pendentePulso 1.8s ease-in-out infinite}
@keyframes pendentePulso{0%,100%{transform:scale(1);box-shadow:0 0 0 0 color-mix(in srgb,var(--status-pendente) 28%,transparent)}50%{transform:scale(1.08);box-shadow:0 0 0 7px transparent}}
@media(prefers-reduced-motion:reduce){.pilot-pix .pix-pendente-relogio{animation:none}}
.pilot-pix .pix-alerta-sub{margin:8px auto 0;max-width:32ch;color:color-mix(in srgb,var(--text-sub) 82%,transparent);font-size:12.5px;font-weight:500;line-height:1.45;text-wrap:balance}
.pilot-pix .pix-alerta-sub strong{color:var(--text-sub);font-weight:600}
@supports (width:1cqw){.pilot-pix .pix-bilhete-topo{--bilhete-respiro-visual:clamp(24px,8cqw,32px)}}
.pilot-pix .pix-bilhete-topo:has(.pix-confete){padding-top:calc(var(--bilhete-respiro-visual) + 6px)}
.pilot-pix .pix-bilhete-divisoria{margin:calc(var(--bilhete-respiro-visual) - 4px) -11px 0;border-top:1.5px dashed color-mix(in srgb,var(--text) 22%,transparent)}
.pilot-pix .pix-resumo-linha{flex-direction:row;align-items:flex-start;justify-content:space-between;gap:16px;margin:0;padding:0;background:none;border:0}
.pilot-pix .pix-resumo-campo{display:grid;gap:4px;min-width:0}
.pilot-pix .pix-resumo-campo-valor{text-align:right;justify-items:end}
.pilot-pix .pix-resumo-label{font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--text-sub)}
/* Numero do pedido do MESMO tamanho/peso do total (Lucas, 2027-01-01): espelho de pixVisualAprovado.css, todo estado do bilhete. */
.pilot-pix .pix-resumo-pedido{font-size:28px;font-weight:750;letter-spacing:-.03em;line-height:1.05;color:var(--text)}
.pilot-pix .pix-resumo-linha .pix-resumo-campo-valor strong{font-size:28px;font-weight:750;letter-spacing:-.03em;line-height:1.05;color:var(--text)}
.pilot-pix .pix-hibrido-card{margin-top:22px;padding:14px 16px;background:var(--surface2);border:0;border-radius:16px;box-shadow:none;font-size:13.5px}
.pilot-pix .pix-linha{display:flex;align-items:center;gap:9px}
.pilot-pix .pix-linha-icone{display:flex;flex:none;align-items:center;justify-content:center;width:44px;height:44px;border-radius:13px}
.pilot-pix .pix-linha-icone svg{width:32px;height:32px;flex:none}
.pilot-pix .pix-linha-pix .pix-linha-icone{color:var(--pag-pix);background:color-mix(in srgb,var(--pag-pix) 13%,transparent)}
.pilot-pix .pix-linha-dinheiro .pix-linha-icone{color:var(--pag-dinheiro);background:color-mix(in srgb,var(--pag-dinheiro) 13%,transparent)}
.pilot-pix .pix-linha-cartao .pix-linha-icone{color:var(--pag-cartao);background:color-mix(in srgb,var(--pag-cartao) 15%,transparent)}
.pilot-pix .pix-linha-troco .pix-linha-icone{color:color-mix(in srgb,var(--pag-dinheiro) 65%,transparent);background:color-mix(in srgb,var(--pag-dinheiro) 8%,transparent)}
.pilot-pix.pix-bilhete-misto .pix-linha-falta{font-size:15px;font-weight:650;color:var(--text)}
.pilot-pix.pix-bilhete-misto .pix-linha-falta strong{font-weight:800}
/* Status do Pix no misto (Lucas, 2027-01-01): espelho de pixVisualAprovado.css — "pague agora" ambar com peso, Pix confirmado "pago" verde com peso. */
.pilot-pix.pix-bilhete-misto .pix-pix-status{font-weight:800}
.pilot-pix.pix-bilhete-misto .pix-pix-status.is-pendente{color:var(--status-pendente)}
.pilot-pix.pix-bilhete-misto .pix-pix-status.is-pago{color:var(--green)}
/* "Pago" do dinheiro/cartao (Lucas, 2027-01-01): espelho de pixVisualAprovado.css — mesmo verde e peso do "pago" do Pix. */
.pilot-pix .pix-pago-status{color:var(--green);font-weight:800}
/* "Ao receber" (Lucas, 2027-01-01): espelho de pixVisualAprovado.css — alerta ambar do pendente, SEM peso/bold. */
.pilot-pix .pix-ao-receber{color:var(--status-pendente);font-weight:400}
.pilot-pix.pix-bilhete-misto .pix-linha-pix .pix-linha-icone{background:none;border:0}
.pilot-pix.pix-bilhete-misto .pix-linha{gap:12px}
.pilot-pix.pix-bilhete-misto .pix-linha-falta .pix-linha-icone{width:54px;height:40px;border:0;background:none}
.pilot-pix .pix-linha-logo{width:50px;height:auto;object-fit:contain}
.pilot-pix.pix-bilhete-misto .pix-linha-pix.pix-linha-falta .pix-linha-logo{animation:pixFaltaPulso 1.6s ease-in-out infinite;transform-origin:center;will-change:transform,filter}
@keyframes pixFaltaPulso{0%,100%{transform:scale(1);filter:drop-shadow(0 0 0 transparent) drop-shadow(0 0 0 transparent)}50%{transform:scale(1.12);filter:drop-shadow(0 3px 10px color-mix(in srgb,var(--pag-pix) 55%,transparent)) drop-shadow(0 0 14px color-mix(in srgb,var(--pag-pix) 28%,transparent))}}
.pilot-pix.pix-bilhete-misto .pix-linha-dinheiro.pix-linha-falta-calma .pix-linha-icone{animation:dinheiroFaltaPulsoCalmo 2.4s ease-in-out infinite;transform-origin:center;will-change:transform,box-shadow}
@keyframes dinheiroFaltaPulsoCalmo{0%,100%{transform:scale(1);box-shadow:0 0 0 0 color-mix(in srgb,var(--pag-dinheiro) 32%,transparent)}50%{transform:scale(1.06);box-shadow:0 0 0 7px transparent}}
@media(prefers-reduced-motion:reduce){.pilot-pix.pix-bilhete-misto .pix-linha-pix.pix-linha-falta .pix-linha-logo{animation:none}.pilot-pix.pix-bilhete-misto .pix-linha-dinheiro.pix-linha-falta-calma .pix-linha-icone{animation:none}}
:root[data-theme="dark"] .pilot-pix .pilot-pix-marca{background:#e6f4f1;border-radius:12px;padding:6px 10px;box-sizing:border-box}
:root[data-theme="dark"] .pilot-pix .pix-linha-logo{background:#e6f4f1;border-radius:8px;padding:2px 3px;box-sizing:border-box}
:root[data-theme="dark"] .pilot-pix .pix-pago-marca{background:#e6f4f1;border-radius:8px;padding:2px 3px;box-sizing:border-box}
.pilot-pix.pix-bilhete-misto .pix-linha-leve{font-size:12.5px;color:var(--text-sub)}
.pilot-pix.pix-bilhete-misto .pix-linha-leve strong{font-weight:600}
.pilot-pix.pix-bilhete-misto .pix-linha-leve .pix-linha-icone{width:40px;height:40px;margin:0 7px;opacity:.62}
.pilot-pix.pix-bilhete-misto .pix-linha-leve .pix-linha-icone svg{width:26px;height:26px}
.pilot-pix.pix-bilhete-misto .pix-linha-pix.pix-linha-leve .pix-linha-icone{width:54px;height:40px;margin:0;background:none}
.pilot-pix.pix-bilhete-misto .pix-linha-leve .pix-linha-logo{width:34px;opacity:.7}
.pilot-pix.pix-bilhete-misto .pix-linha-dinheiro:not(.pix-linha-leve) .pix-linha-icone,.pilot-pix.pix-bilhete-misto .pix-linha-troco:not(.pix-linha-leve) .pix-linha-icone{margin:0 5px}
.pilot-pix.pix-bilhete-cartao .pix-linha-leve,.pilot-pix.pix-bilhete-dinheiro .pix-linha-leve{font-size:12.5px;color:var(--text-sub)}
.pilot-pix.pix-bilhete-cartao .pix-linha-leve strong,.pilot-pix.pix-bilhete-dinheiro .pix-linha-leve strong{font-weight:600}
.pilot-pix.pix-bilhete-cartao .pix-linha-leve .pix-linha-icone,.pilot-pix.pix-bilhete-dinheiro .pix-linha-leve .pix-linha-icone{opacity:.62}
.pilot-pix.pix-bilhete-cartao .pix-linha-leve .pix-linha-icone svg,.pilot-pix.pix-bilhete-dinheiro .pix-linha-leve .pix-linha-icone svg{width:26px;height:26px}
.pilot-pix .pix-copia-cola-card{margin-top:22px;padding:0;background:none;border:0;box-shadow:none;gap:0}
.pilot-pix .pix-copiar-btn{margin-top:0;background:var(--brand);color:var(--brand-foreground);border:0;border-radius:14px;padding:14px;font-size:16px;font-weight:700;box-shadow:none}
.pilot-pix .pix-copiar-btn.copiado{background:var(--green);color:var(--green-foreground);animation:pixPop .4s ease-out}
.pilot-pix .pix-pos-pagamento{margin:12px 0 0;text-align:center;font-size:12px;color:color-mix(in srgb,var(--text-sub) 82%,transparent)}
.pilot-pix .pix-qr-card{margin:0 13px;padding:calc(var(--bilhete-respiro) - 10px) 6px 0;background:none;border:0;border-top:1.5px dashed color-mix(in srgb,var(--text) 18%,transparent);box-shadow:none;gap:10px;text-align:center}
.pilot-pix .pix-qr-toggle{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:10px 14px;background:none;border:0;border-radius:999px;font-family:var(--font-ui);font-size:14px;font-weight:700;color:var(--text);cursor:pointer}
.pilot-pix .pix-qr-toggle:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.pilot-pix .pix-qr-chevron{color:var(--text-sub);transition:transform .2s ease}
.pilot-pix .pix-qr-card.is-aberto .pix-qr-chevron{transform:rotate(180deg)}
.pilot-pix .pix-qr-conteudo{display:grid;gap:10px;justify-items:center;padding-top:2px}
.pilot-pix .pix-qr-titulo{margin:0;font-size:13px;font-weight:600;color:var(--text-sub)}
.pilot-pix .pix-qr-glow{padding:8px;animation:none;max-width:min(100%,164px);margin-inline:auto;background:#fff;box-shadow:none;border-radius:14px}
.pilot-pix .pix-qr-svg{width:min(148px,50vw);max-width:148px;height:auto}
.pilot-pix .pix-confete{position:relative;display:block;width:104px;height:96px;margin:0 auto 2px}
.pilot-pix .pix-confete::before{content:"";position:absolute;left:50%;bottom:2px;width:78px;height:26px;border-radius:50%;background:radial-gradient(ellipse,rgba(124,77,255,.30),rgba(255,150,40,.16) 58%,transparent 74%);filter:blur(5px);transform:translateX(-50%);animation:confeteSombra 5.2s ease-in-out 1.15s infinite}
.pilot-pix .confete-icone-3d{position:absolute;left:50%;bottom:2px;width:80px;height:auto;transform-origin:38% 92%;animation:confeteExplode 1.15s cubic-bezier(.2,1.4,.3,1) both,confeteCalmo 5.2s ease-in-out 1.15s infinite;filter:drop-shadow(0 9px 11px rgba(84,52,140,.20)) saturate(1.04)}
.pilot-pix .confete-brilho{position:absolute;left:50%;bottom:2px;width:80px;height:96px;transform-origin:38% 92%;pointer-events:none;mix-blend-mode:screen;background:linear-gradient(112deg,transparent 34%,rgba(255,255,255,.55) 49%,rgba(255,255,255,.08) 58%,transparent 72%);background-size:260% 100%;-webkit-mask-image:url(/cardapio/ilustracoes/pagamento/confete-clay.webp);-webkit-mask-size:contain;-webkit-mask-repeat:no-repeat;-webkit-mask-position:bottom center;mask-image:url(/cardapio/ilustracoes/pagamento/confete-clay.webp);mask-size:contain;mask-repeat:no-repeat;mask-position:bottom center;animation:confeteExplode 1.15s cubic-bezier(.2,1.4,.3,1) both,confeteCalmo 5.2s ease-in-out 1.15s infinite,confeteBrilho 1.15s ease-out both}
.pilot-pix .clay-fita{position:absolute;overflow:visible;filter:drop-shadow(0 3px 3px rgba(51,46,41,.18))}
.pilot-pix .clay-fita path{fill:none;stroke-linecap:round;stroke-width:9}
.pilot-pix .fita-azul{left:2px;top:-3px;width:26px;height:41px;animation:pecaExplode .85s .12s cubic-bezier(.2,1.4,.3,1) both,fitaCalma 5.6s ease-in-out 1.1s infinite}
.pilot-pix .fita-azul path{stroke:#4a9df5}
.pilot-pix .fita-amarela{right:-2px;top:26px;width:38px;height:19px;animation:pecaExplode .85s .2s cubic-bezier(.2,1.4,.3,1) both,fitaCalma 6s ease-in-out 1.1s infinite reverse}
.pilot-pix .fita-amarela path{stroke:#ffb92e}
.pilot-pix .clay-estrela{position:absolute;right:10px;top:-5px;width:23px;height:23px;overflow:visible;filter:drop-shadow(0 3px 3px rgba(160,105,0,.25));animation:pecaExplode .9s .18s cubic-bezier(.2,1.4,.3,1) both,estrelaCalma 5.4s ease-in-out 1.15s infinite}
.pilot-pix .clay-estrela path{fill:#ffc93c;stroke:#ffc93c;stroke-width:7;stroke-linejoin:round}
.pilot-pix .clay-bolinha{position:absolute;border-radius:50%;box-shadow:inset -2px -3px 4px rgba(0,0,0,.14),inset 2px 2px 3px rgba(255,255,255,.45),0 3px 5px rgba(51,46,41,.16);animation:pecaExplode .8s cubic-bezier(.2,1.4,.3,1) both,bolinhaCalma 5s ease-in-out 1.1s infinite}
.pilot-pix .bolinha-laranja{left:0;top:29px;width:9px;height:9px;background:radial-gradient(circle at 32% 28%,#ffb59a,#ff6a3d 72%);animation-delay:.08s,1.18s}
.pilot-pix .bolinha-azul{right:2px;top:53px;width:9px;height:9px;background:radial-gradient(circle at 32% 28%,#a8dcff,#3d94f5 72%);animation-delay:.16s,1.26s}
.pilot-pix .bolinha-amarela{left:14px;top:7px;width:8px;height:8px;background:radial-gradient(circle at 32% 28%,#ffe9a3,#ffb92e 72%);animation-delay:.24s,1.34s}
.pilot-pix .bolinha-rosa{right:0;top:10px;width:8px;height:8px;background:radial-gradient(circle at 32% 28%,#ffb59a,#ff6a3d 72%);animation-delay:.3s,1.4s}
@keyframes confeteExplode{0%{transform:translateX(-50%) translateY(14px) rotate(-7deg) scale(.55,.7)}45%{transform:translateX(-50%) translateY(-12px) rotate(4deg) scale(1.08,.94)}70%{transform:translateX(-50%) translateY(2px) rotate(-1.5deg) scale(.97,1.04)}100%{transform:translateX(-50%) translateY(0) rotate(-1deg) scale(1)}}
@keyframes confeteCalmo{0%,100%{transform:translateX(-50%) translateY(0) rotate(-1deg)}50%{transform:translateX(-50%) translateY(-4px) rotate(1deg)}}
@keyframes confeteSombra{0%,100%{transform:translateX(-50%) scale(1);opacity:.85}50%{transform:translateX(-50%) scale(.94);opacity:.65}}
@keyframes pecaExplode{0%{opacity:0;transform:translateY(18px) scale(.2) rotate(-25deg)}55%{opacity:1;transform:translateY(-8px) scale(1.18) rotate(10deg)}100%{opacity:1;transform:translateY(0) scale(1) rotate(0)}}
@keyframes fitaCalma{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-3px) rotate(2deg)}}
@keyframes estrelaCalma{0%,100%{transform:translateY(0) rotate(-4deg)}50%{transform:translateY(-3px) rotate(4deg)}}
@keyframes bolinhaCalma{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-4px) scale(.97,1.03)}}
@keyframes confeteBrilho{0%{background-position:130% 0;opacity:.22}45%{opacity:.9}100%{background-position:-60% 0;opacity:.25}}
@media(prefers-reduced-motion:reduce){.pilot-pix .confete-icone-3d{animation:none;transform:translateX(-50%)}.pilot-pix .clay-fita,.pilot-pix .clay-estrela,.pilot-pix .clay-bolinha,.pilot-pix .pix-confete::before{animation:none}.pilot-pix .confete-brilho{animation:none;transform:translateX(-50%);opacity:.25}}
@keyframes pop{from{transform:scale(0)}to{transform:scale(1)}}
.success h2{font-family:var(--font-ui);font-weight:650;font-size:25px;margin-bottom:9px;letter-spacing:-.03em;line-height:1.12}
.success h2.success-h2-compact{font-size:15px;margin-bottom:18px;color:var(--text-sub);font-weight:600}
.success p{color:var(--text-sub);font-size:15px;margin-bottom:5px}
.pedido-pill{display:inline-block;margin:14px 0 18px;padding:8px 18px;border-radius:999px;background:var(--surface2);color:var(--text);font-size:15px;font-weight:800;letter-spacing:-.2px}
.ticket-card{position:relative;display:flex;align-items:stretch;margin:0 0 18px;border-radius:22px;background:linear-gradient(160deg, var(--brand-soft), var(--surface) 65%);border:1px solid color-mix(in srgb, var(--primary) 45%, transparent);box-shadow:0 14px 30px color-mix(in srgb, var(--primary) 18%, transparent);overflow:hidden}
.ticket-card::before,.ticket-card::after{content:"";position:absolute;top:50%;width:26px;height:26px;border-radius:50%;background:var(--bg);transform:translateY(-50%);z-index:1}
.ticket-card::before{left:-13px}
.ticket-card::after{right:-13px}
.ticket-stub{flex:0 0 auto;width:88px;display:flex;align-items:center;justify-content:center;position:relative}
.ticket-stub::after{content:"";position:absolute;top:10%;bottom:10%;right:0;border-left:2px dashed color-mix(in srgb, var(--primary) 55%, transparent)}
.ticket-icon{width:52px;height:52px;border-radius:50%;border:2px solid var(--brand);display:flex;align-items:center;justify-content:center;color:var(--brand-text)}
.ticket-body{flex:1 1 auto;text-align:center;padding:22px 18px;display:flex;flex-direction:column;align-items:center;gap:6px}
.ticket-label{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:800;color:var(--brand-text);text-transform:uppercase;letter-spacing:.04em}
.ticket-value{font-family:var(--font-ui);font-size:clamp(34px,10vw,44px);font-weight:800;letter-spacing:-1px;color:var(--text);line-height:1.05}
.ticket-badge{display:inline-flex;align-items:center;gap:6px;margin-top:4px;padding:6px 14px;border-radius:999px;background:color-mix(in srgb, var(--primary) 16%, transparent);border:1px solid color-mix(in srgb, var(--primary) 40%, transparent);color:var(--brand-text);font-size:12.5px;font-weight:800}
.info-card-v2{display:flex;align-items:center;gap:12px;text-align:left;background:var(--surface);border:1px solid var(--line-strong);border-radius:16px;padding:14px 16px;margin-bottom:10px;text-decoration:none;color:inherit}
.info-icon-v2{flex:0 0 auto;width:40px;height:40px;border-radius:50%;background:var(--brand-soft);color:var(--brand-text);display:flex;align-items:center;justify-content:center}
.info-text-v2{flex:1 1 auto;min-width:0}
.info-text-v2 strong{display:block;font-size:14px;font-weight:800;color:var(--text);line-height:1.3}
.info-text-v2 span{display:block;font-size:12.5px;color:var(--text-sub);margin-top:2px}
.info-chevron{flex:0 0 auto;color:var(--text-faint)}
.btn-icon{display:flex;align-items:center;justify-content:center;gap:9px}
.btn-outline-v2{background:transparent;border:1.5px solid var(--brand);color:var(--text)}
.hint-row{display:flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;color:var(--text-sub);margin:0 0 14px}
/* Acompanhar pedido (Lucas): FORA do bilhete, embaixo e forte — e a
   proxima acao depois de confirmar. Bilhete aprovado intocado;
   Fazer novo segue quieto (ghost) abaixo dele. */
.acompanhar-pedido-btn{min-height:60px;margin-bottom:12px;border-radius:18px;font-size:16.5px;font-weight:750;gap:10px;box-shadow:0 8px 24px var(--brand-soft)}
.acompanhar-pedido-btn:focus-visible{outline:2px solid var(--brand);outline-offset:3px}
.pix-resumo-linha{display:flex;align-items:baseline;justify-content:center;gap:8px;flex-wrap:wrap;margin:2px 0 16px;font-size:13.5px;color:var(--text-sub);font-weight:600}
.pix-resumo-linha strong{color:var(--text);font-weight:800}
.pix-premium{display:flex;flex-direction:column;gap:14px;text-align:left;margin-bottom:16px}
.pix-alerta{position:relative;text-align:center;background:linear-gradient(180deg, color-mix(in srgb, var(--primary) 20%, var(--surface)), var(--surface) 75%);border:2px solid var(--brand);border-radius:24px;padding:22px 18px 20px;box-shadow:0 10px 34px color-mix(in srgb, var(--primary) 28%, transparent);animation:pixCardIn .45s ease-out both,pixGlow 2.6s ease-in-out infinite}
.pix-alerta.pago{background:linear-gradient(180deg, var(--green-soft), var(--surface) 75%);border-color:var(--green);box-shadow:0 10px 34px color-mix(in srgb, var(--green) 24%, transparent);animation:pixCardIn .45s ease-out both}
.pix-alerta-eyebrow{display:inline-flex;align-items:center;gap:6px;background:var(--brand);color:var(--brand-foreground);padding:6px 14px;border-radius:999px;font-size:12px;font-weight:800;letter-spacing:.03em;margin-bottom:14px}
.pix-alerta-eyebrow.pago{background:var(--green);color:var(--green-foreground)}
.pix-alerta-eyebrow .pix-alerta-dot{width:7px;height:7px;border-radius:50%;background:var(--brand-foreground);animation:pixDot 1.4s ease-in-out infinite}
.pix-alerta-headline{margin:0;font-size:clamp(24px,7vw,32px);font-weight:800;line-height:1.08;letter-spacing:-.6px;color:var(--text)}
.pix-alerta-headline .destaque{color:var(--brand-text);background:var(--brand-soft);padding:0 8px;border-radius:8px;white-space:nowrap}
.pix-alerta.pago .pix-alerta-headline{color:var(--green)}
.pix-alerta-regra{margin:14px 0 0;font-size:16.5px;font-weight:800;color:var(--text);line-height:1.4}
.pix-alerta-sub{margin:6px 0 0;font-size:13.5px;color:var(--text-sub);font-weight:500;line-height:1.5}
.pix-alerta-acao{margin:16px 0 0;display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:700;color:var(--text)}
.pix-alerta-seta{animation:pixBounce 1.6s ease-in-out infinite;color:var(--brand-text)}
.pix-resumo-linha{display:flex;align-items:baseline;justify-content:center;gap:8px;flex-wrap:wrap;font-size:13.5px;color:var(--text-sub);font-weight:600}
.pix-resumo-linha strong{color:var(--text);font-weight:800}
.pix-hibrido-card{text-align:left;background:var(--surface);border:1px solid var(--line-strong);border-radius:16px;padding:14px 16px;display:grid;gap:4px;font-size:14px;color:var(--text);line-height:1.5;animation:pixCardIn .4s ease-out .12s both}
.pix-hibrido-card p{margin:0}
.pix-qr-card{display:flex;flex-direction:column;align-items:center;gap:10px;background:var(--surface);border:1px solid var(--line-strong);border-radius:20px;padding:22px 18px;box-shadow:var(--shadow-sm);animation:pixCardIn .4s ease-out .16s both}
.pix-qr-glow{padding:10px;border-radius:16px;background:var(--surface);box-shadow:0 0 0 1px var(--line),0 0 30px color-mix(in srgb, var(--primary) 32%, transparent);animation:pixQrGlow 2.6s ease-in-out infinite}
.pix-qr-svg{width:min(220px,60vw);max-width:220px;height:auto;display:block;border-radius:10px}
.pix-qr-legenda{margin:0;font-size:12.5px;color:var(--text-sub);text-align:center}
.pix-copia-cola-card{text-align:left;background:var(--surface);border:1px solid var(--line-strong);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:10px;box-shadow:var(--shadow-sm);animation:pixCardIn .4s ease-out .2s both}
.pix-copiar-btn{width:100%;display:flex;align-items:center;justify-content:center;gap:8px;background:var(--brand);color:var(--brand-foreground);border:none;border-radius:14px;padding:17px;font-family:var(--font-ui);font-size:16.5px;font-weight:800;cursor:pointer;transition:transform .14s,background .18s,color .18s,box-shadow .18s;box-shadow:0 6px 20px color-mix(in srgb, var(--primary) 45%, transparent)}
.pix-copiar-btn:active{transform:scale(.97)}
.pix-copiar-btn.copiado{background:var(--green);box-shadow:0 6px 20px color-mix(in srgb, var(--green) 45%, transparent);animation:pixPop .35s ease-out}
.pix-reforco{display:flex;align-items:flex-start;gap:10px;background:var(--surface2);border:1px solid var(--line);border-radius:14px;padding:12px 14px;font-size:13px;color:var(--text-sub);line-height:1.5;font-weight:600;animation:pixCardIn .4s ease-out .24s both}
.pix-reforco svg{flex:0 0 auto;color:var(--brand-text);margin-top:1px}
.pix-como-funciona{background:var(--surface);border:1px solid var(--line-strong);border-radius:18px;padding:16px;animation:pixCardIn .4s ease-out .32s both}
.pix-como-funciona-titulo{display:block;font-size:11px;font-weight:700;color:var(--text-sub);text-transform:uppercase;letter-spacing:.14em;margin-bottom:12px}
.pix-como-funciona-passos{display:flex;flex-direction:column;gap:12px}
.pix-passo{display:flex;align-items:center;gap:10px}
.pix-passo-icone{flex:0 0 auto;width:34px;height:34px;border-radius:10px;background:var(--brand-soft);color:var(--brand-text);display:flex;align-items:center;justify-content:center}
.pix-passo-num{flex:0 0 auto;width:18px;height:18px;border-radius:50%;background:var(--line-strong);color:var(--text-sub);font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center}
.pix-passo-texto{font-size:13.5px;color:var(--text);font-weight:600;line-height:1.4}
@keyframes pixCardIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes pixFadeIn{from{opacity:0}to{opacity:1}}
@keyframes pixPulse{0%,100%{box-shadow:0 0 0 0 var(--brand-soft)}50%{box-shadow:0 0 0 6px transparent}}
@keyframes pixGlow{0%,100%{box-shadow:0 10px 34px color-mix(in srgb, var(--primary) 28%, transparent)}50%{box-shadow:0 10px 44px color-mix(in srgb, var(--primary) 46%, transparent)}}
@keyframes pixQrGlow{0%,100%{box-shadow:0 0 0 1px var(--line),0 0 30px color-mix(in srgb, var(--primary) 32%, transparent)}50%{box-shadow:0 0 0 1px var(--line),0 0 42px color-mix(in srgb, var(--primary) 50%, transparent)}}
@keyframes pixDot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.7)}}
@keyframes pixBounce{0%,100%{transform:translateY(0)}50%{transform:translateY(5px)}}
@keyframes pixPop{0%{transform:scale(1)}40%{transform:scale(1.04)}100%{transform:scale(1)}}
@media(min-width:640px){.pix-como-funciona-passos{flex-direction:row}.pix-passo{flex-direction:column;text-align:center;flex:1;gap:6px}}
@media(prefers-reduced-motion:reduce){.pix-alerta,.pix-hibrido-card,.pix-qr-card,.pix-copia-cola-card,.pix-como-funciona,.pix-reforco{animation:none}.pix-alerta,.pix-qr-glow,.pix-alerta-eyebrow .pix-alerta-dot,.pix-alerta-seta{animation:none}.pix-copiar-btn{transition:none}.pix-copiar-btn.copiado{animation:none}}
/* Camada de notificação: precisa ficar ACIMA dos modais (payment 80,
   flavor 85) — é dentro do modal de sabores que nascem os avisos de limite
   de 2 sabores e de sabor esgotado; com z-index 60 eles apareciam atrás do
   backdrop e o cliente nunca lia a mensagem. Mensagens longas (estas duas)
   não cabem numa linha em telas de 390px: white-space nowrap cortava o
   texto, então quebram dentro da largura da tela em vez de vazar. */
.toast{position:fixed;bottom:168px;left:50%;transform:translateX(-50%);background:var(--green);color:var(--green-foreground);padding:12px 22px;border-radius:30px;font-size:13.5px;font-weight:500;z-index:95;max-width:calc(100vw - 32px);text-align:center}
.qty-grid{display:flex;flex-direction:column;gap:10px}
@media(min-width:480px){.qty-grid{display:grid;grid-template-columns:1fr 1fr;gap:11px}}
.qty-card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:16px 18px;cursor:pointer;display:flex;align-items:center;gap:14px;transition:transform .14s,border-color .14s,background .14s;box-shadow:var(--shadow-sm)}
.qty-card:active{transform:scale(.98);border-color:var(--brand);background:var(--brand-soft)}
.qty-card-icon{font-size:24px;flex:0 0 auto;width:36px;text-align:center}
.qty-card-body{flex:1;min-width:0}
.qty-card-title{font-weight:600;font-size:15.5px;letter-spacing:-.1px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.qty-card-sub{font-size:13px;color:var(--text-sub);margin-top:3px;font-weight:400}
.qty-badge{font-size:10px;font-weight:700;color:var(--gold);background:var(--brand-soft);padding:2px 8px;border-radius:20px;white-space:nowrap;letter-spacing:.2px}
.sc-build-screen{padding-top:10px;padding-bottom:96px}
.build-foot{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:540px;z-index:55;background:var(--surface);border-top:1px solid var(--line);box-shadow:0 -4px 18px rgba(51,46,41,.18);padding:12px 20px calc(env(safe-area-inset-bottom) + 14px)}
.build-foot-hint{font-size:12.5px;color:var(--text-sub);font-weight:700;text-align:center;margin-bottom:8px}
.build-foot .btn{margin:0}
`;
