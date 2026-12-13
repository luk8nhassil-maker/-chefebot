"use client"
import SalaoImprimirPedido, { type StatusCozinhaConfirmado } from "./SalaoImprimirPedido"
import CancelarConcluidoSalao, { useCancelamentosSalao } from "./CancelarConcluidoSalao"
import EquipeSalao, { useAcessoEquipeSalao } from "./EquipeSalao"

// Interface do Módulo Salão — comandas de mesa, completamente separada do
// painel administrativo (/pedidos). Reaproveita EXCLUSIVAMENTE o catálogo, o
// motor de preço e o motor de pedido já oficiais (src/lib/montagemManual.ts e
// POST /api/pedido-app, chamado internamente pelas rotas de envio do Salão) —
// nenhuma lógica de catálogo/preço/pedido paralela vive aqui.
//
// Redesenho UX/UI: a navegação fala a língua do garçom (Fazer pedido /
// Pedidos abertos; "Pedido inicial"/"Complemento N" em vez de "Rodada 1/2"),
// nunca expõe termos técnicos (clientRequestId, status bruto, pedidoId) e
// sempre oferece uma próxima ação — nenhuma tela é um beco sem saída. A
// estrutura técnica de rodadas continua exatamente a mesma no backend; esta
// tela só decide como e quando chamar cada rota já existente.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import Link from "next/link"
import {
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Coins,
  LogOut,
  Minus,
  Plus,
  Pizza,
  ReceiptText,
  Search,
  ShoppingBag,
  Users,
} from "lucide-react"
import type { ItemApp } from "@/lib/pedidoAppItens"
import { norm } from "@/lib/pedidoAppItens"
import type { PizzaCategoryId } from "@/lib/catalog/pizzas"
import type { PizzaSizeCode } from "@/lib/catalog/officialMenu2026"
import { nextFlavorSelection } from "@/lib/pizzaSabores"
import { imagemBebida } from "@/app/cardapio/bebidasAssets"
import { ABAS_SABOR_SALAO, etapasDoProdutoSalao, indiceUnidadeRemovivelSalao, quantidadeProdutoFixoSalao } from "./montagemSalao"
import SalaoBebidas from "./SalaoBebidas"
import { gerarClientRequestId } from "@/survival/clientRequestId"
import { descreverStatusPedidoSalao, prioridadeStatusPedidoSalao, type StatusPedidoSalao } from "@/lib/salaoOperacao"
import { useDialogA11y } from "@/components/useDialogA11y"
import ReceberContaSalao from "./ReceberContaSalao"
import "./estilo-piloto.css"
import CarregamentoChefe from "@/components/CarregamentoChefe"
import { menuIllustration } from "@/app/cardapio/menuIllustrations"
import "@/app/salao/catalogo-piloto.css"
import {
  CATEGORIAS,
  listarProdutosManuais,
  buscarProdutos,
  etapaSatisfeita,
  montagemCompleta,
  motivoBloqueio,
  resumoEtapa,
  alternarAdicional,
  construirItemManual,
  selecaoVazia,
  adaptarCardapioParaMontagem,
  type CategoriaManual,
  type MenuManual,
  type ProdutoManual,
  type SelecaoMontagem,
} from "@/lib/montagemManual"

// ---------------------------------------------------------------------------
// Modelo de dados (espelha src/lib/comandas.ts) — nomes técnicos só aqui;
// toda a UI abaixo fala "Pedido inicial"/"Complemento N"/estados humanos.
// ---------------------------------------------------------------------------

type StatusComanda = "aberta" | "enviada" | "fechada"
type StatusRodada = "rascunho" | "enviando" | "enviada" | "falha_envio"

type Rodada = {
  id: string
  numero: number
  status: StatusRodada
  itens: ItemApp[]
  observacao?: string
  subtotal: number
  criadaEm: string
  atualizadaEm: string
  enviadaEm?: string
  pedidoId?: string
  pedidoNumero?: number
  pedidoStatus?: StatusPedidoSalao
  pedidoStatusAtualizadoEm?: string
  erroUltimaTentativa?: string
  edicaoOficialDisponivel?: boolean
}

type Comanda = {
  id: string
  numero: number
  cliente?: string
  mesa?: string
  complemento?: string
  itens: ItemApp[]
  observacao?: string
  status: StatusComanda
  abertaEm: string
  pedidoId?: string
  pedidoNumero?: number
  rodadas?: Rodada[]
  totalParcial?: number
  conta?: { status: "aberta" | "conta_solicitada" | "fechando" | "fechada" }
}

// ---------------------------------------------------------------------------
// Utilidades de exibição — nenhuma delas decide preço/estoque, só como
// mostrar o que o backend já calculou.
// ---------------------------------------------------------------------------

const money = (v: number) => "R$ " + v.toFixed(2).replace(".", ",")

function identificacaoCliente(c: Pick<Comanda, "cliente" | "mesa">): string {
  return c.cliente || "Nome pendente"
}

function identificacaoMesa(c: Pick<Comanda, "mesa" | "complemento">): string {
  if (!c.mesa) return "Sem mesa"
  return c.complemento ? `Mesa ${c.mesa} (${c.complemento})` : `Mesa ${c.mesa}`
}

function rotuloRodada(r: Pick<Rodada, "numero">): string {
  return r.numero === 1 ? "Pedido inicial" : `Complemento ${r.numero}`
}

/** A rodada "em andamento" (nunca mais de uma) — undefined quando tudo já
 *  foi enviado e nenhuma nova ainda foi montada. */
function rodadaAtiva(comanda: Comanda): Rodada | undefined {
  return comanda.rodadas?.find((r) => r.status !== "enviada")
}

/** Estado humano da comanda para a lista de Pedidos abertos — nunca expõe
 *  status técnico bruto. */
function rodadaEnviadaMaisUrgente(comanda: Comanda): Rodada | undefined {
  return comanda.rodadas
    ?.filter((rodada) => rodada.status === "enviada")
    .slice()
    .sort((a, b) => prioridadeStatusPedidoSalao(a.pedidoStatus) - prioridadeStatusPedidoSalao(b.pedidoStatus))[0]
}

/** Prioriza primeiro falhas locais de envio e depois a situação REAL da
 * cozinha. Pedido pronto/cancelado/sincronização pendente sobe acima de
 * pedidos que só estão aguardando ou em preparo. */
function prioridadeOrdenacao(comanda: Comanda): number {
  const ativa = rodadaAtiva(comanda)
  if (ativa?.status === "falha_envio") return 0
  const enviadaUrgente = rodadaEnviadaMaisUrgente(comanda)
  if (enviadaUrgente) return 1 + prioridadeStatusPedidoSalao(enviadaUrgente.pedidoStatus)
  if (ativa && (ativa.status === "rascunho" || ativa.status === "enviando") && ativa.itens.length > 0) return 4
  return 8
}

/** Endpoint de itens da rodada ativa — a Rodada 1 ainda vive nos campos
 *  "raiz" da comanda (rota .../comandas/[id]); Rodada 2+ tem rota própria.
 *  Nunca um segundo motor: só decide qual rota oficial já existente chamar. */
function urlItensRodada(comandaId: string, rodada: Rodada): string {
  return rodada.numero === 1 ? `/api/salao/comandas/${comandaId}` : `/api/salao/comandas/${comandaId}/rodadas/${rodada.id}`
}
function urlEnviarRodada(comandaId: string, rodada: Rodada): string {
  return rodada.numero === 1
    ? `/api/salao/comandas/${comandaId}/enviar`
    : `/api/salao/comandas/${comandaId}/rodadas/${rodada.id}/enviar`
}

// ---------------------------------------------------------------------------
// Tokens visuais
// ---------------------------------------------------------------------------

const FONT = "'Archivo', sans-serif"
const COR_TEXTO_CTA = "#374151"
const card: React.CSSProperties = { background: "var(--surface)", border: "1px solid var(--surface-secondary)", borderRadius: 14, padding: 14 }
const input: React.CSSProperties = { width: "100%", height: 48, background: "var(--background)", border: "1px solid var(--surface-secondary)", borderRadius: 10, padding: "0 14px", color: "var(--foreground)", fontSize: 15, fontWeight: 600, fontFamily: FONT, outline: "none", boxSizing: "border-box" }
const btnPrimario: React.CSSProperties = { height: 48, borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: "pointer", fontFamily: FONT, border: "none", background: "var(--primary)", color: COR_TEXTO_CTA }
const btnSecundario: React.CSSProperties = { height: 48, borderRadius: 12, fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: FONT, border: "1px solid var(--surface-secondary)", background: "transparent", color: "var(--foreground-secondary)" }
const btnDesabilitado: React.CSSProperties = { opacity: 0.5, cursor: "not-allowed" }
const rotulo: React.CSSProperties = { fontSize: 11, fontWeight: 900, letterSpacing: ".5px", textTransform: "uppercase", color: "var(--foreground-muted)", margin: "0 0 6px" }

/** Estilos globais do módulo Salão — a navegação em si é decidida em JS
 *  (ver useEhDesktop/NavegacaoPrincipal), nunca duplicada no DOM por CSS: um
 *  controle "escondido" só por display:none continuaria focável por teclado,
 *  então cada render só coloca UMA navegação na árvore. */
function EstiloSalao() {
  return (
    <style>{`
        @keyframes sal-aparecer-registro { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: no-preference) { .sal-registro { animation: sal-aparecer-registro 180ms ease-out both; } }

      .sal-shell{min-height:100svh;background:var(--background);font-family:${FONT};display:flex;flex-direction:column}
      .sal-header{flex-shrink:0;width:100%;box-sizing:border-box;min-height:66px;background:var(--surface);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 16px}
      .sal-header-brand{display:flex;align-items:center;gap:10px;min-width:0}
      .sal-header-icon{flex-shrink:0;width:40px;height:40px;border-radius:11px;background:var(--primary);display:flex;align-items:center;justify-content:center}
      .sal-header-text{min-width:0;overflow:hidden}
      .sal-header-title{margin:0;font-size:16px;font-weight:800;color:var(--foreground);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .sal-header-subtitle{margin:0;font-size:12.5px;font-weight:600;color:var(--foreground-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .sal-header-sair{flex-shrink:0;display:flex;align-items:center;gap:6px;height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--border);background:var(--surface);color:var(--foreground-secondary);font-family:${FONT};font-size:13.5px;font-weight:800;cursor:pointer}
      .sal-content{flex:1;width:100%;box-sizing:border-box;padding:16px;display:flex;flex-direction:column;gap:14px}
      .sal-content-central{max-width:560px;width:100%;margin:0 auto;box-sizing:border-box}
      .sal-topnav{display:flex;gap:6px;border:1px solid var(--surface-secondary);border-radius:12px;padding:4px;max-width:420px;margin:0 auto}
      .sal-bottomnav{display:flex;position:fixed;left:50%;bottom:16px;transform:translateX(-50%);width:min(540px, calc(100vw - 32px));z-index:60;background:var(--surface);border-radius:20px;box-shadow:0 6px 24px rgba(0,0,0,.12);padding:8px}
      .sal-bottomnav{bottom:calc(9px + env(safe-area-inset-bottom));background:color-mix(in srgb,var(--surface) 84%,transparent);border:1px solid color-mix(in srgb,var(--border) 70%,transparent);box-sizing:border-box;backdrop-filter:blur(17px);-webkit-backdrop-filter:blur(17px)}
      .sal-bottomnav-veil{position:fixed;inset:auto 0 0;height:calc(115px + env(safe-area-inset-bottom));z-index:59;pointer-events:none;background:linear-gradient(to bottom,transparent,color-mix(in srgb,var(--background) 82%,transparent) 72%,var(--background));backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);mask-image:linear-gradient(transparent 0%,black 62%);-webkit-mask-image:linear-gradient(transparent 0%,black 62%)}
      .sal-bottomnav-spacer{height:calc(64px + env(safe-area-inset-bottom))}
      .sal-stage-body{width:min(100%,640px);align-self:center;box-sizing:border-box}
      .sal-inicio{display:grid;gap:16px}
      .sal-inicio h1{font-weight:900;letter-spacing:-.035em;font-size:clamp(25px,7vw,34px);line-height:1.1;margin:0}
      .sal-inicio p{margin:0;line-height:1.4;color:var(--foreground-secondary)}
      .sal-grade-categorias{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      .sal-categoria-card{border:1px solid var(--border);border-radius:17px;background:var(--surface);color:var(--foreground);padding:12px 10px 9px;min-height:112px;display:grid;justify-items:center;align-content:space-between;gap:6px;text-align:center;font:800 14px/1.16 ${FONT};cursor:pointer}
      .sal-categoria-card:disabled{opacity:.65;cursor:wait}
      .sal-categoria-card:focus-visible,.sal-sec-link:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
      .sal-arte{object-fit:contain;display:block}
      .sal-figura-item{display:grid;grid-template-columns:48px minmax(0,1fr);gap:10px;align-items:center}
      .sal-figura-item strong{overflow-wrap:anywhere}
      .sal-revisao-acoes{padding-left:58px}
      .sal-revisao-topo{width:min(100%,560px);align-self:center;box-sizing:border-box;display:grid;gap:5px;padding:12px 16px 0}
      .sal-revisao-topo button{background:none;border:0;min-height:44px;justify-self:start;color:var(--foreground-secondary);font:800 14px ${FONT};cursor:pointer}
      .sal-sec-link{justify-self:start;display:inline-flex;align-items:center;gap:6px;font:800 13px/1.2 ${FONT};padding:7px 0;min-height:44px;color:var(--foreground-secondary);background:none;border:none;cursor:pointer;text-decoration:none}
      .sal-titulo-comandas{display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:9px}
      .sal-titulo-comandas h1{margin:0}
      @media(min-width:600px){.sal-grade-categorias{grid-template-columns:repeat(3,minmax(0,1fr))}}
      @media(prefers-reduced-transparency:reduce){.sal-bottomnav,.sal-bottomnav-veil{backdrop-filter:none;-webkit-backdrop-filter:none}}

      .sal-action-footer{width:min(100%,640px);align-self:center;box-sizing:border-box;background:var(--background);border-top:1px solid var(--surface);padding:12px 16px calc(12px + env(safe-area-inset-bottom));flex-shrink:0;display:grid;gap:8px}
      .sal-navitem{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:48px;border:none;background:none;color:var(--foreground-secondary);font-family:${FONT};font-size:11.5px;font-weight:700;border-radius:14px;cursor:pointer;position:relative}
      .sal-montagem-acoes{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .sal-montagem-acoes button:last-child{flex:1}
      .sal-montagem-preco{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-size:14px;font-weight:900;color:var(--brand-text)}
      .sal-contador-opcoes{display:inline-grid;min-width:18px;height:18px;place-items:center;margin-inline-start:6px;padding:0 3px;border-radius:999px;background:var(--primary-foreground);color:var(--primary);font-size:11px}
      .sal-comandas-busca{display:flex;align-items:center;gap:8px;margin:0 0 14px;padding:0 12px;background:var(--surface);color:var(--foreground-muted);border:1px solid var(--border);border-radius:12px}
      .sal-comandas-busca input{flex:1;min-width:0;min-height:44px;border:0;background:transparent;color:var(--foreground);font:inherit}
      .sal-comandas-busca:focus-within{outline:2px solid var(--primary)}
      .sal-revisao-item{display:grid;gap:7px;padding:3px 0 8px;border-bottom:1px solid var(--surface-secondary);font-size:14px}
      .sal-revisao-item:last-child{border-bottom:0}
      .sal-revisao-preco{display:block;color:var(--brand-text);font-weight:800;font-size:12px;margin-top:5px}
      .sal-revisao-acoes{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      .sal-revisao-acoes button{min-height:44px;min-width:44px;padding:0 7px;background:var(--background);border:1px solid var(--border);border-radius:8px;color:var(--foreground);font-weight:750;font-size:12px;cursor:pointer}
      .sal-revisao-acoes button:last-child{color:var(--danger-text)}
      .sal-revisao-acoes button:disabled{cursor:not-allowed;opacity:.6}
      .sal-bilhete{width:min(calc(100% - 32px),560px);box-sizing:border-box;margin:0 auto;padding:16px 0;display:grid;align-content:start;gap:12px;flex:1}
      .sal-bilhete-topo{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px}
      .sal-bilhete-perfil{width:44px;height:44px;display:grid;place-items:center;border-radius:50%;background:var(--primary-soft);color:var(--brand-text)}
      .sal-bilhete-topo h1{font-size:20px;line-height:1.15;overflow-wrap:anywhere;margin:0}
      .sal-bilhete-topo p,.sal-bilhete-topo time{font-size:12px;color:var(--foreground-secondary);margin:4px 0 0}
      .sal-bilhete-topo time{white-space:nowrap;text-align:end}
      .sal-bilhete-rodada{display:grid;gap:7px}
      .sal-bilhete-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:start;padding-block:6px}
      .sal-bilhete-item strong{font-size:14px;overflow-wrap:anywhere}
      .sal-bilhete-item>strong{font-weight:800;text-align:end;white-space:nowrap}
      .sal-bilhete-opcoes{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;color:var(--foreground-secondary);margin-top:4px;font-size:12px;overflow-wrap:anywhere}
      .sal-bilhete-opcoes b{border-radius:5px;padding:2px 5px;background:var(--primary-soft);color:var(--brand-text);font-size:10px}
      .sal-bilhete-opcoes b[data-tipo=adicionais]{background:var(--success-surface);color:var(--success-text)}
      .sal-receber{background:var(--success-surface)!important;color:var(--success-text)!important;border-color:var(--success-border)!important;display:inline-flex;align-items:center;justify-content:center;gap:6px}
      .sal-comandas{min-width:0}
      .sal-comandas h1{margin:0 0 14px;font-size:26px;font-weight:900;color:var(--foreground)}
      .sal-filtros{box-sizing:border-box;display:flex;flex-flow:row nowrap;gap:4px;width:100%;min-width:0;margin:0 0 23px;padding:5px;border-radius:15px;background:var(--surface-secondary);overflow-x:auto;overscroll-behavior-inline:contain;scrollbar-width:thin}
      .sal-filtro{display:flex;flex:1 0 auto;align-items:center;justify-content:center;gap:5px;min-height:44px;min-width:max-content;padding:6px 9px;border:0;border-radius:10px;font:730 .8125rem/1.18 ${FONT};white-space:nowrap;cursor:pointer}
      .sal-filtro strong{display:grid;place-items:center;min-width:20px;padding:3px 4px;border-radius:7px;background:color-mix(in srgb,var(--sal-stage-ink) 13%,var(--sal-stage-bg));font-size:.75rem;font-weight:760;font-variant-numeric:tabular-nums}
      .sal-filtro[aria-pressed=true]{background:var(--sal-stage-active);box-shadow:inset 0 0 0 1px currentColor}
      .sal-filtro[aria-pressed=true] strong{background:var(--sal-stage-ink);color:var(--sal-stage-active)}
      .sal-filtro:focus-visible{outline:2px solid currentColor;outline-offset:-3px}
      .sal-comandas-lista{display:grid;gap:8px}
      .sal-comandas-vazio{text-align:center;font-size:13.5px;color:var(--foreground-muted)}
      .sal-comanda-meta{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap}
      .sal-selo{display:inline-flex;align-items:center;min-height:23px;padding:3px 7px;border-radius:7px;font-size:11px;font-weight:750;white-space:nowrap}
      .sal-comandas [data-stage=all]{--sal-stage-bg:#f3f0ea;--sal-stage-ink:#51493d;--sal-stage-active:#eae5db}
      .sal-comandas [data-stage=waiting]{--sal-stage-bg:#fff2c4;--sal-stage-ink:#624507;--sal-stage-active:#ffe18d}
      .sal-comandas [data-stage=kitchen]{--sal-stage-bg:#e5effb;--sal-stage-ink:#234e82;--sal-stage-active:#cde4fd}
      .sal-comandas [data-stage=served]{--sal-stage-bg:#ddf2e6;--sal-stage-ink:#165b3e;--sal-stage-active:#c7ead7}
      html[data-theme=dark] .sal-comandas [data-stage=all]{--sal-stage-bg:#312e28;--sal-stage-ink:#e9e1d4;--sal-stage-active:#504838}
      html[data-theme=dark] .sal-comandas [data-stage=waiting]{--sal-stage-bg:#423419;--sal-stage-ink:#ffe098;--sal-stage-active:#5a461d}
      html[data-theme=dark] .sal-comandas [data-stage=kitchen]{--sal-stage-bg:#26354d;--sal-stage-ink:#c2defc;--sal-stage-active:#344d6d}
      html[data-theme=dark] .sal-comandas [data-stage=served]{--sal-stage-bg:#284537;--sal-stage-ink:#aeebc9;--sal-stage-active:#365e4a}
      .sal-selo[data-stage=error]{--sal-stage-bg:var(--danger-surface);--sal-stage-ink:var(--danger-text)}
      .sal-filtro,.sal-selo{background:var(--sal-stage-bg,var(--surface-secondary));color:var(--sal-stage-ink,var(--foreground-secondary))}
      @media(max-width:420px){
        .sal-filtros{gap:3px;padding:4px;margin-bottom:25px}
        .sal-filtro{gap:3px;padding-inline:4px;font-size:.75rem}
        .sal-filtro strong{min-width:14px;padding:2px 3px;font-size:.6875rem}
      }
      @media(forced-colors:active){.sal-filtro[aria-pressed=true]{outline:1px solid ButtonText;outline-offset:-2px}}
      .sal-navitem.ativo{color:var(--brand-text);font-weight:900;background:var(--primary-soft)}
      .sal-badge{position:absolute;top:2px;right:22%;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:var(--danger);color:#fff;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center}
      @media (max-width: 767px){
        .sal-action-footer{position:sticky;bottom:0;z-index:70;padding-left:max(16px, env(safe-area-inset-left));padding-right:max(16px, env(safe-area-inset-right));box-shadow:0 -10px 28px color-mix(in srgb, var(--foreground) 8%, transparent)}
      }
      @media (min-width: 768px){
        .sal-content{max-width:900px;margin:0 auto;padding:24px}
      }
      @media (prefers-reduced-motion: reduce){
        .sal-navitem{transition:none}
      }
    `}</style>
  )
}

/** true em tablet/desktop (>=768px) — decide qual navegação renderizar
 *  (nunca as duas ao mesmo tempo). Assume mobile até o primeiro efeito
 *  rodar (seguro para SSR: o servidor não sabe a largura real da tela). */
function useEhDesktop(): boolean {
  const [ehDesktop, setEhDesktop] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)")
    const ouvir = (e: MediaQueryListEvent) => setEhDesktop(e.matches)
    queueMicrotask(() => ouvir({ matches: mq.matches } as MediaQueryListEvent))
    mq.addEventListener("change", ouvir)
    return () => mq.removeEventListener("change", ouvir)
  }, [])
  return ehDesktop
}

/** Cabeçalho fixo do módulo Salão — mesma identificação em toda tela
 *  principal (carregando, erro, home): bloco de marca à esquerda, Sair à
 *  direita. Nunca some com o restante da UI (nem em erro, nem em
 *  carregamento) — o garçom sempre tem como sair. */
function SalaoHeader({ identificacao, onSair, voltarAtendimento }: { identificacao: string; onSair: () => void; voltarAtendimento: boolean }) {
  return (
    <header className="sal-header">
      <div className="sal-header-brand">
        <div className="sal-header-icon">
          <Pizza size={20} color="var(--primary-foreground)" aria-hidden="true" />
        </div>
        <div className="sal-header-text">
          <p className="sal-header-title">{identificacao}</p>
          <p className="sal-header-subtitle">Salão · ChefeBot</p>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
      {voltarAtendimento && <Link href="/pedidos" prefetch={false} className="sal-header-sair" style={{ textDecoration: "none" }}>‹ Voltar ao Atendimento</Link>}
      <button onClick={onSair} className="sal-header-sair" aria-label="Sair">
        <LogOut size={16} aria-hidden="true" />
        Sair
      </button>
      </div>
    </header>
  )
}

function NavegacaoPrincipal({
  aba,
  setAba,
  badge,
  className,
  iconSize,
}: {
  aba: Aba
  setAba: (a: Aba) => void
  badge: number
  className: string
  iconSize: number
}) {
  return (
    <nav className={className} aria-label="Navegação principal">
      <button onClick={() => setAba("pedido")} aria-current={aba === "pedido" ? "page" : undefined} className={`sal-navitem ${aba === "pedido" ? "ativo" : ""}`} style={{ minHeight: 44 }}>
        <ClipboardList size={iconSize} aria-hidden="true" />
        Novo pedido
      </button>
      <button onClick={() => setAba("abertos")} aria-current={aba === "abertos" ? "page" : undefined} className={`sal-navitem ${aba === "abertos" ? "ativo" : ""}`} style={{ minHeight: 44 }}>
        <ReceiptText size={iconSize} aria-hidden="true" />
        Comandas
        {badge > 0 && <span className="sal-badge">{badge}</span>}
      </button>
    </nav>
  )
}

// ---------------------------------------------------------------------------
// Página principal — só decide QUAL tela mostrar; cada tela é seu próprio
// componente abaixo.
// ---------------------------------------------------------------------------

type Aba = "pedido" | "abertos"

type Tela =
  | { tipo: "home" }
  | { tipo: "catalogo" | "revisao"; comandaId: string; rodadaId?: string; voltarBilhete?: boolean }
  | { tipo: "comanda"; comandaId: string }
  | { tipo: "edicao-oficial"; comandaId: string; rodadaId: string }

export default function SalaoPage() {
  const equipeAutorizada = useAcessoEquipeSalao()
  const router = useRouter()
  const [carregando, setCarregando] = useState(true)
  const [naoAutorizado, setNaoAutorizado] = useState(false)
  const [erroCarregar, setErroCarregar] = useState(false)
  const [menu, setMenu] = useState<MenuManual | null>(null)
  const [comandas, setComandas] = useState<Comanda[]>([])
  const [situacaoComandas, setSituacaoComandas] = useState<"carregando" | "pronta" | "erro">("carregando")
  const consultaComandas = useRef<AbortController | null>(null)
  const [aba, setAba] = useState<Aba>("pedido")
  const [filtroComandas, setFiltroComandas] = useState<FiltroComanda>("all")
  const [buscaComanda, setBuscaComanda] = useState("")
  const [testeDesde, setTesteDesde] = useState<number | null>(null)
  const [ocultas, setOcultas] = useState<string[]>([])
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const dados: unknown = JSON.parse(localStorage.getItem("cf-salao-concluidas-ocultas") || "[]")
        if (Array.isArray(dados)) setOcultas(dados.filter((id): id is string => typeof id === "string").slice(-2000))
      } catch { /* limpar a visualização continua possível nesta sessão */ }
    })
  }, [])
  function excluirConcluidaDaTela(id: string) {
    const lista = [...new Set([...ocultas, id])].slice(-2000)
    setOcultas(lista)
    try { localStorage.setItem("cf-salao-concluidas-ocultas", JSON.stringify(lista)) } catch {}
    setRegistro(atual => atual?.comandaId === id ? null : atual)
    voltarParaInicio()
  }
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const valor = Number(sessionStorage.getItem("cf-salao-teste-desde"))
        if (Number.isFinite(valor) && valor > 0) setTesteDesde(valor)
      } catch { /* armazenamento não é requisito para filtrar */ }
    })
  }, [])
  function mostrarNovas() {
    const agora = Date.now()
    setTesteDesde(agora)
    setBuscaComanda("")
    setFiltroComandas("all")
    try { sessionStorage.setItem("cf-salao-teste-desde", String(agora)) } catch {}
  }
  function mostrarTodas() {
    setTesteDesde(null)
    try { sessionStorage.removeItem("cf-salao-teste-desde") } catch {}
  }
  const [tela, setTela] = useState<Tela>({ tipo: "home" })
  const [registro, setRegistro] = useState<{ numero?: number; comandaId: string; rodada: Pick<Rodada, "id" | "status" | "pedidoId" | "pedidoStatus"> } | null>(null)
  const [edicaoSalvaId, setEdicaoSalvaId] = useState<string | null>(null)
  useEffect(() => {
    if (!edicaoSalvaId) return
    const timeout = window.setTimeout(() => setEdicaoSalvaId(null), 3000)
    return () => window.clearTimeout(timeout)
  }, [edicaoSalvaId])
  const ehDesktop = useEhDesktop()
  const [abrindoRascunho, setAbrindoRascunho] = useState(false)
  const [erroRascunho, setErroRascunho] = useState("")
  const aberturaEmVoo = useRef(false)
  const aberturaRequestId = useRef<string | null>(null)

  const [categoriaInicio, setCategoriaInicio] = useState<CategoriaManual>("pizza")
  const [familiaPizzaInicial, setFamiliaPizzaInicial] = useState<PizzaCategoryId>("tradicional")
  const scrollInicio = useRef<number | null>(null)
  useEffect(() => {
    if (tela.tipo === "home" && aba === "pedido" && scrollInicio.current !== null) {
      const y = scrollInicio.current
      scrollInicio.current = null
      if (y <= 0) return
      const id = requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }))
      return () => cancelAnimationFrame(id)
    }
  }, [tela.tipo, aba])

  async function comecarPedido(categoria: CategoriaManual = "pizza", familia: PizzaCategoryId = "tradicional") {
    if (aberturaEmVoo.current) return
    aberturaEmVoo.current = true
    setCategoriaInicio(categoria)
    setFamiliaPizzaInicial(familia)
    scrollInicio.current = window.scrollY
    setAbrindoRascunho(true)
    setErroRascunho("")
    try {
      aberturaRequestId.current ??= gerarClientRequestId()
      const r = await fetch("/api/salao/comandas", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aberturaRequestId: aberturaRequestId.current }),
      })
      const dados = await r.json().catch(() => null)
      if (r.status === 401) { setNaoAutorizado(true); return }
      if (!r.ok || !dados?.ok || !dados.comanda?.id) {
        setErroRascunho(dados?.error || "Não foi possível abrir o pedido. Tente de novo.")
        return
      }
      const comanda = dados.comanda as Comanda
      const primeiraRodada = rodadaAtiva(comanda)
      if (comanda.status === "aberta" && !primeiraRodada?.id) {
        setErroRascunho("Não foi possível abrir os produtos. Toque na categoria para tentar de novo.")
        return
      }
      aberturaRequestId.current = null
      consultaComandas.current?.abort()
      setRegistro(null)
      setComandas((lista) => [...lista.filter((c) => c.id !== comanda.id), comanda])
      setTela(comanda.status === "aberta"
        ? { tipo: "catalogo", comandaId: comanda.id, rodadaId: primeiraRodada?.id }
        : { tipo: "comanda", comandaId: comanda.id })
    } catch {
      setErroRascunho("Não foi possível abrir o pedido. Confira a conexão e tente de novo.")
    } finally {
      aberturaEmVoo.current = false
      setAbrindoRascunho(false)
    }
  }

  const marcarStatusOperacionalComoPendente = useCallback(() => {
    setComandas((atuais) => atuais.map((comanda) => ({
      ...comanda,
      rodadas: comanda.rodadas?.map((rodada) => rodada.status === "enviada"
        ? { ...rodada, pedidoStatus: undefined, pedidoStatusAtualizadoEm: undefined }
        : rodada),
    })))
  }, [])

  const carregarComandas = useCallback(async (periodica = false): Promise<Comanda[] | null> => {
    if (periodica && consultaComandas.current) return null
    consultaComandas.current?.abort()
    const ctrl = new AbortController()
    consultaComandas.current = ctrl
    const limite = window.setTimeout(() => ctrl.abort("prazo"), 10_000)
    const falhou = () => {
      if (!ctrl.signal.aborted || ctrl.signal.reason === "prazo") {
        setSituacaoComandas("erro")
        marcarStatusOperacionalComoPendente()
      }
    }
    try {
      const r = await fetch("/api/salao/comandas", { cache: "no-store", signal: ctrl.signal })
      if (ctrl.signal.aborted) { falhou(); return null }
      if (r.status === 401) { setNaoAutorizado(true); return null }
      const data = await r.json().catch(() => null)
      if (ctrl.signal.aborted) { falhou(); return null }
      if (r.ok && data?.ok && Array.isArray(data.comandas)) {
        setComandas(data.comandas)
        setSituacaoComandas("pronta")
        return data.comandas as Comanda[]
      }
      falhou()
      return null
    } catch {
      falhou()
      return null
    } finally {
      window.clearTimeout(limite)
      if (consultaComandas.current === ctrl) consultaComandas.current = null
    }
  }, [marcarStatusOperacionalComoPendente])

  const carregarCardapio = useCallback(async () => {
    try {
      const r = await fetch("/api/cardapio?scope=salao", { cache: "no-store", credentials: "same-origin" })
      if (r.status === 401) { setNaoAutorizado(true); return }
      const validado = r.ok && adaptarCardapioParaMontagem(await r.json())
      if (!validado) { setErroCarregar(true); return }
      setMenu(validado)
      setErroCarregar(false)
    } catch {
      setErroCarregar(true)
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    let ativo = true
    queueMicrotask(() => {
      if (!ativo) return
      void carregarCardapio()
      void carregarComandas(true)
    })
    return () => { ativo = false; consultaComandas.current?.abort() }
  }, [carregarCardapio, carregarComandas])

  const acompanharComandas = tela.tipo === "comanda" || (tela.tipo === "home" && aba === "abertos")
  useEffect(() => {
    const atualizar = () => {
      if (document.visibilityState !== "hidden") void carregarComandas(true)
    }
    const intervalo = acompanharComandas ? window.setInterval(atualizar, 4000) : undefined
    window.addEventListener("focus", atualizar)
    document.addEventListener("visibilitychange", atualizar)
    return () => {
      if (intervalo !== undefined) window.clearInterval(intervalo)
      window.removeEventListener("focus", atualizar)
      document.removeEventListener("visibilitychange", atualizar)
    }
  }, [acompanharComandas, carregarComandas])

  function tentarNovamenteCarregar() {
    setCarregando(true)
    void carregarCardapio()
  }

  function navegarAba(destino: Aba) {
    setAba(destino)
    if (destino === "abertos") void carregarComandas(true)
  }

  useEffect(() => {
    if (naoAutorizado) router.replace("/salao/login")
  }, [naoAutorizado, router])

  async function sair() {
    await fetch("/api/salao/logout", { method: "POST" }).catch(() => {})
    router.replace("/salao/login")
  }

  function voltarParaInicio() {
    setTela({ tipo: "home" })
    carregarComandas()
  }

  const comandaAtual = (id: string) => comandas.find((c) => c.id === id) || null
  const comandasRegistradas = comandas.filter(c => foiRegistradaNoSalao(c) && !(c.status === "fechada" && ocultas.includes(c.id)))
  function confirmarCozinha(comandaId: string, rodadaId: string, status: StatusCozinhaConfirmado, abrirBilhete = false) {
    consultaComandas.current?.abort()
    setComandas(lista => lista.map(c => c.id === comandaId ? {
      ...c, rodadas: c.rodadas?.map(r => r.id === rodadaId ? { ...r, pedidoStatus: status, edicaoOficialDisponivel: false } : r),
    } : c))
    setRegistro(atual => atual?.comandaId === comandaId ? { ...atual, rodada: { ...atual.rodada, pedidoStatus: status } } : atual)
    if (abrirBilhete && comandaAtual(comandaId)) setTela({ tipo: "comanda", comandaId })
    void carregarComandas()
  }
  const abertasParaBadge = comandasRegistradas.filter((c) => c.status !== "fechada" && (testeDesde === null || Date.parse(c.abertaEm) >= testeDesde)).length
  const identificacaoTerminal = "Terminal do salão"

  if (carregando) {
    return (
      <div className="sal-shell">
        <EstiloSalao />
        <SalaoHeader identificacao={identificacaoTerminal} onSair={sair} voltarAtendimento={ehDesktop && equipeAutorizada} />
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <CarregamentoChefe />
        </div>
      </div>
    )
  }

  if (erroCarregar) {
    return (
      <div className="sal-shell">
        <EstiloSalao />
        <SalaoHeader identificacao={identificacaoTerminal} onSair={sair} voltarAtendimento={ehDesktop && equipeAutorizada} />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 20, gap: 12 }}>
          <p style={{ color: "var(--foreground)", fontFamily: FONT, fontWeight: 800, textAlign: "center" }}>Não consegui carregar os dados agora.</p>
          <button onClick={tentarNovamenteCarregar} style={{ ...btnPrimario, width: 220 }}>Tentar novamente</button>
        </div>
      </div>
    )
  }

  if ((tela.tipo === "catalogo" || tela.tipo === "revisao") && menu) {
    const comanda = comandaAtual(tela.comandaId)
    // Um GET anterior à abertura pode chegar atrasado e ainda não conter
    // a comanda. O editor já valida o id da rodada na reserva canônica.
    const rodadaId = tela.rodadaId ?? (comanda ? rodadaAtiva(comanda)?.id : undefined)
    if (!rodadaId) return <TelaSemDados onVoltar={voltarParaInicio} />
    const { comandaId, voltarBilhete } = tela
    return (
      <EditorSalao
        key={rodadaId}
        comandaId={comandaId}
        rodadaId={rodadaId}
        tela={tela.tipo}
        categoriaInicial={categoriaInicio}
        familiaPizzaInicial={familiaPizzaInicial}
        menu={menu}
        onVoltar={voltarBilhete ? () => { setTela({ tipo: "comanda", comandaId }); void carregarComandas() } : voltarParaInicio}
        onTrocarTela={(tipo) => setTela({ tipo, comandaId, rodadaId, voltarBilhete })}
        onEnviado={(pedidoNumero, pedidoId, comandaEnviada) => {
          if (comandaEnviada?.id === comandaId) setComandas(lista => [...lista.filter(c => c.id !== comandaId), comandaEnviada])
          setRegistro({ numero: pedidoNumero, comandaId, rodada: { id: rodadaId, status: "enviada", pedidoId } })
          setFiltroComandas("all")
          setBuscaComanda("")
          setAba("abertos")
          voltarParaInicio()
        }}
      />
    )
  }

  if (tela.tipo === "edicao-oficial" && menu) {
    const { comandaId, rodadaId } = tela
    function retornarAoBilhete() {
      setTela({ tipo: "comanda", comandaId })
      void carregarComandas()
    }
    return <EditorOficialSalao key={rodadaId} comandaId={comandaId} rodadaId={rodadaId}
      menu={menu} onVoltar={retornarAoBilhete} onConfirmado={(comanda) => {
        if (comanda) setComandas((atuais) => atuais.map((c) => c.id === comandaId ? comanda : c))
        setEdicaoSalvaId(comandaId)
        retornarAoBilhete()
      }} />
  }

  if (tela.tipo === "comanda") {
    const comanda = comandaAtual(tela.comandaId)
    if (!comanda) return <TelaSemDados onVoltar={voltarParaInicio} />
    return (
      <ComandaDetail
        comanda={comanda}
        onVoltar={voltarParaInicio}
        onAtualizado={carregarComandas}
        onExcluirDaTela={() => excluirConcluidaDaTela(comanda.id)}
        onCozinha={(rodadaId, status) => confirmarCozinha(comanda.id, rodadaId, status)}
        edicaoSalva={edicaoSalvaId === comanda.id}
        equipeAutorizada={equipeAutorizada}
        onEditarOficial={(rodadaId) => { setEdicaoSalvaId(null); setTela({ tipo: "edicao-oficial", comandaId: comanda.id, rodadaId }) }}
        onAdicionarItens={async () => {
          const rodadaId = await garantirRodadaEmAndamento(comanda.id)
          if (!rodadaId) throw new Error("Rodada indisponível")
          setTela({ tipo: "catalogo", comandaId: comanda.id, rodadaId, voltarBilhete: true })
        }}
        onContinuarPedido={() => setTela({ tipo: rodadaAtiva(comanda)?.itens.length ? "revisao" : "catalogo", comandaId: comanda.id, voltarBilhete: true })}
        onRevisarETentarNovamente={() => setTela({ tipo: "revisao", comandaId: comanda.id, voltarBilhete: true })}
      />
    )
  }

  return (
    <div className="sal-shell">
      <EstiloSalao />
      <SalaoHeader identificacao={identificacaoTerminal} onSair={sair} voltarAtendimento={ehDesktop && equipeAutorizada} />
      {ehDesktop && (
        <div style={{ padding: "16px 16px 0" }}>
          <NavegacaoPrincipal aba={aba} setAba={navegarAba} badge={abertasParaBadge} className="sal-topnav" iconSize={18} />
        </div>
      )}
      <div className="sal-content" style={{ justifyContent: "flex-start", paddingBottom: ehDesktop ? 24 : 84 }}>
        <div className="sal-content-central" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {aba === "pedido" && <EquipeSalao autorizado={equipeAutorizada} />}
          {aba === "pedido" && menu && (
            <HomeFazerPedido
              comandas={comandas}
              menu={menu}
              onComecarNovoAtendimento={comecarPedido}
              abrindo={abrindoRascunho}
              erro={erroRascunho}
              onContinuarPedido={(comandaId) => {
                const comanda = comandaAtual(comandaId)
                if (comanda && !foiRegistradaNoSalao(comanda)) {
                  setTela({ tipo: rodadaAtiva(comanda)?.itens.length ? "revisao" : "catalogo", comandaId })
                } else setTela({ tipo: "comanda", comandaId })
              }}
            />
          )}
          {aba === "abertos" && (
            <>
              {registro && comandaAtual(registro.comandaId)?.status !== "fechada" && <div role="status" className="sal-registro" style={{ ...card, display: "flex", alignItems: "center", gap: 8, color: "var(--success)" }}>
                <CheckCircle2 size={18} aria-hidden="true" />
                <strong>Pedido registrado na comanda{registro.numero == null ? "" : ` · #${registro.numero}`}</strong>
                <SalaoImprimirPedido comandaId={registro.comandaId} rodada={registro.rodada}
                  confirmarCozinha={!registro.rodada.pedidoStatus || registro.rodada.pedidoStatus === "novo"}
                  onCozinha={status => confirmarCozinha(registro.comandaId, registro.rodada.id, status, true)} />
              </div>}
              {situacaoComandas === "carregando" && <p role="status">Carregando comandas…</p>}
              {situacaoComandas === "erro" && <div style={{ ...card, display: "grid", gap: 8 }}>
                <span role="alert">Não consegui atualizar as comandas.</span>
                <button type="button" onClick={() => void carregarComandas()} style={btnSecundario}>Tentar novamente</button>
              </div>}
              {(situacaoComandas === "pronta" || comandasRegistradas.length > 0) && <PedidosAbertosList comandas={comandasRegistradas} testeDesde={testeDesde} onMostrarNovas={mostrarNovas} onMostrarTodas={mostrarTodas} filtro={filtroComandas} onFiltrar={setFiltroComandas} busca={buscaComanda} onBuscar={setBuscaComanda} onAbrirComanda={(id) => setTela({ tipo: "comanda", comandaId: id })} />}
            </>
          )}
        </div>
      </div>
      {!ehDesktop && (
        <>
          <div className="sal-bottomnav-veil" aria-hidden="true" />
          <div className="sal-bottomnav-spacer" />
          <NavegacaoPrincipal aba={aba} setAba={navegarAba} badge={abertasParaBadge} className="sal-bottomnav" iconSize={20} />
        </>
      )}
    </div>
  )

  async function garantirRodadaEmAndamento(comandaId: string): Promise<string | null> {
    try {
      const r = await fetch(`/api/salao/comandas/${comandaId}/rodadas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientRequestId: gerarClientRequestId() }),
      })
      const data = await r.json().catch(() => null)
      if (r.status === 401) setNaoAutorizado(true)
      if (!r.ok || !data?.ok || typeof data.rodada?.id !== "string") return null
      consultaComandas.current?.abort()
      if (data.comanda?.id === comandaId) setComandas(lista => [...lista.filter(c => c.id !== comandaId), data.comanda])
      return data.rodada.id
    } catch {
      return null
    }
  }
}

function TelaSemDados({ onVoltar }: { onVoltar: () => void }) {
  return (
    <div className="sal-shell" style={{ alignItems: "center", justifyContent: "center", padding: 20, gap: 12 }}>
      <EstiloSalao />
      <p style={{ color: "var(--foreground)", fontFamily: FONT, fontWeight: 800, textAlign: "center" }}>Não encontrei esse pedido agora.</p>
      <button onClick={onVoltar} style={{ ...btnPrimario, width: 220 }}>Voltar para Pedidos abertos</button>
    </div>
  )
}

/** Um rascunho sem identificação só reaparece em Novo pedido. Comandas
 *  enviadas antigas continuam recuperáveis, mesmo se o nome veio vazio. */
function foiRegistradaNoSalao(comanda: Comanda) {
  return !!comanda.cliente?.trim() || comanda.status === "enviada"
    || !!comanda.rodadas?.some((rodada) => rodada.status === "enviada")
}

const ARTES_SALAO: Record<CategoriaManual, string> = {
  pizza: "home/pizza.webp", calzone: "produtos/product-calzone.webp", pastelForno: "home/pastel-forno.webp",
  lanches: "home/lanche.webp", hamburgueres: "home/hamburguer.webp", macarronada: "home/macarronada.webp",
  bebidas: "home/coca-cola.webp", sucos: "home/suco.webp", vitaminas: "home/vitamina.webp",
}

function arteSalao(categoria: CategoriaManual) { return "/cardapio/ilustracoes/" + ARTES_SALAO[categoria] }
function categoriaDoItem(item: ItemApp): CategoriaManual {
  if (item.kind === "pizza") return "pizza"
  const nome = norm(item.name)
  if (/calzone/.test(nome)) return "calzone"
  if (/pastel de forno/.test(nome)) return "pastelForno"
  if (/hamburg|x-burg|x-bac|x-sal/.test(nome)) return "hamburgueres"
  if (/macarr/.test(nome)) return "macarronada"
  if (/vitamina/.test(nome)) return "vitaminas"
  if (/suco/.test(nome)) return "sucos"
  if (/coca|refrigerante|agua|guarana|fanta|cerveja|sprite|pepsi/.test(nome)) return "bebidas"
  return "lanches"
}

function imagemSkuSalao(id: string | undefined) {
  if (id?.startsWith("salao-suco-")) return menuIllustration(id) || menuIllustration(id.slice("salao-".length))
  if (id?.startsWith("bebida-")) return imagemBebida(id)
  return menuIllustration(id)
}

function imagemEscolhaSalao(menu: MenuManual, tipo: string, valor: string, categoria: CategoriaManual) {
  if (categoria !== "pizza") return imagemSkuSalao(valor)
  const id = tipo === "sabores" ? menu.pizzaCatalog?.flavors.find((sabor) => sabor.name === valor)?.id
    : tipo === "borda" ? menu.pizzaCatalog?.borders.find((borda) => borda.label === valor)?.id
      : tipo === "adicionais" ? menu.pizzaCatalog?.addOns.find((adicional) => adicional.label === valor)?.id : undefined
  if (id?.startsWith("bebida-")) return imagemBebida(id)
  return menuIllustration(id)
}

function imagensDaSacolaSalao(item: ItemApp) {
  const fotosDosSabores = item.pizzaSelection?.flavorIds.slice(0, 2).flatMap((id) => menuIllustration(id) || []) ?? []
  if (fotosDosSabores.length) return fotosDosSabores
  return [imagemSkuSalao(item.simpleSelection?.productId) || arteSalao(categoriaDoItem(item))]
}

function SalaoArteSacola({ item }: { item: ItemApp }) {
  const imagens = imagensDaSacolaSalao(item)
  return <span className="sal-sacola-arte" data-dupla={imagens.length > 1 || undefined}>
    {imagens.map((src, index) => <Image key={src + index} className="sal-arte" src={src} alt="" width={50} height={50} loading="lazy" unoptimized />)}
  </span>
}

function SalaoResumoSacola({ total, children }: { total: number; children: React.ReactNode }) {
  return <div className="sal-sacola-dock">
    <div className="sal-sacola-total" aria-label={`Total: ${money(total)}`}><ShoppingBag size={19} aria-hidden="true" /><strong>{money(total)}</strong></div>
    {children}
  </div>
}

function HomeFazerPedido({ comandas, menu, onComecarNovoAtendimento, onContinuarPedido, abrindo, erro }: { comandas: Comanda[]; menu: MenuManual; onComecarNovoAtendimento: (categoria?: CategoriaManual, familia?: PizzaCategoryId) => void; onContinuarPedido: (comandaId: string) => void; abrindo: boolean; erro: string }) {
  const rascunhosComItens = comandas.flatMap((c) => {
    const rodada = rodadaAtiva(c)
    return c.status === "aberta" && rodada?.itens.length ? [{ comanda: c, itens: rodada.itens, atualizadaEm: rodada.atualizadaEm || c.abertaEm || "" }] : []
  }).sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm))
  const categoriasAtivas = useMemo(() => new Set(listarProdutosManuais(menu).map((p) => p.categoria)), [menu])
  return (
    <section className="sal-inicio" aria-labelledby="sal-novo-pedido">
      <div className="sal-inicio-cabecalho">
        <div><h1 id="sal-novo-pedido">Novo pedido</h1><p>Consumo no local</p></div>
        {rascunhosComItens.length > 0 && <details className="sal-rascunhos">
          <summary>Rascunhos</summary>
          <ul aria-label="Rascunhos com itens">
            {rascunhosComItens.map(({ comanda, itens }) => <li key={comanda.id}>
              <button type="button" disabled={abrindo} className="sal-sec-link" onClick={() => onContinuarPedido(comanda.id)}>
                <strong>Continuar pedido</strong><span>{identificacaoCliente(comanda)} · #{comanda.numero}</span><span>{itens[0].name}</span>
              </button>
            </li>)}
          </ul>
        </details>}
      </div>
      {erro && <p role="alert" style={{ color: "var(--danger-text)" }}>{erro}</p>}
      {abrindo && <p role="status">Abrindo pedido…</p>}
      <div className="sal-grade-categorias" aria-label="Categorias do cardápio">
        {CATEGORIAS.filter((c) => categoriasAtivas.has(c.id)).map((c) => <div key={c.id} className="sal-categoria-entrada">
          <button type="button" disabled={abrindo} className="sal-categoria-card" onClick={() => onComecarNovoAtendimento(c.id)}>
            <Image className="sal-arte" src={arteSalao(c.id)} width={73} height={64} unoptimized loading="lazy" alt="" />
            <span>{c.label}</span>
          </button>
          {c.id === "pizza" && menu.pizzaCatalog?.flavors.some((sabor) => sabor.category === "especial" && sabor.available) &&
            <button type="button" disabled={abrindo} className="sal-categoria-card" onClick={() => onComecarNovoAtendimento("pizza", "especial")}>
              <Image className="sal-arte" src="/cardapio/ilustracoes/home/especial.webp" width={73} height={64} unoptimized loading="lazy" alt="" />
              <span>Pizzas Especiais</span>
            </button>}
        </div>)}
      </div>
      <button type="button" className="sal-sec-link" disabled={abrindo} onClick={() => onComecarNovoAtendimento()}><Search size={18} aria-hidden="true" /> Buscar no cardápio</button>

    </section>
  )
}

function ContextoAtendimento({ comanda }: { comanda: Comanda }) {
  return (
    <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--surface)", flexShrink: 0, display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontSize: 15, fontWeight: 900, color: "var(--foreground)", display: "flex", alignItems: "center", gap: 6 }}>
        <Users size={16} aria-hidden="true" /> {identificacaoCliente(comanda)}
      </span>
      <span style={{ fontSize: 12.5, color: "var(--foreground-secondary)" }}>{identificacaoMesa(comanda)} · Comanda #{comanda.numero}</span>
    </div>
  )
}

type CamposClienteSalao = { cliente: string; mesa: string; observacao: string; identificando?: boolean }

function EditorSalao({ comandaId, rodadaId, tela, categoriaInicial, familiaPizzaInicial, menu, onVoltar, onTrocarTela, onEnviado }: {
  comandaId: string; rodadaId: string; tela: "catalogo" | "revisao"; categoriaInicial: CategoriaManual; familiaPizzaInicial: PizzaCategoryId; menu: MenuManual;
  onVoltar: () => void; onTrocarTela: (tela: "catalogo" | "revisao") => void;
  onEnviado: (pedidoNumero?: number, pedidoId?: string, comanda?: Comanda) => void;
}) {
  const [reserva, setReserva] = useState<{ token: string; comanda: Comanda } | null>(null)
  const [indiceSubstituicao, setIndiceSubstituicao] = useState<number | null>(null)
  const [categoriaEditor, setCategoriaEditor] = useState(categoriaInicial)
  const [camposCliente, setCamposCliente] = useState<CamposClienteSalao | null>(null)
  function irParaRevisao() {
    setIndiceSubstituicao(null)
    onTrocarTela("revisao")
  }
  const [erro, setErro] = useState("")
  const atualizarComanda = useCallback((comanda: Comanda) => {
    setReserva((atual) => atual ? { ...atual, comanda } : atual)
  }, [])
  useEffect(() => {
    let ativo = true
    let token: string
    try { token = gerarClientRequestId() } catch {
      queueMicrotask(() => { if (ativo) setErro("Não foi possível reservar a comanda.") })
      return () => { ativo = false }
    }
    let timer: number | undefined
    let expiracao = 0
    let requisicao: Promise<void> | undefined
    const url = `/api/salao/comandas/${comandaId}/edicao`
    const pedir = (acao: string, keepalive = false) => fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acao, tokenEdicao: token, rodadaId }), keepalive,
    })
    const programar = () => { timer = window.setTimeout(() => { requisicao = reservar("renovar") }, 30_000) }
    async function reservar(acao: "abrir" | "renovar") {
      if (!ativo) return
      try {
        const inicio = Date.now()
        const resposta = await pedir(acao)
        const dados = await resposta.json()
        if (!ativo) return
        if (resposta.ok && dados.ok && dados.comanda) {
          expiracao = inicio + 90_000
          if (acao === "abrir") setReserva({ token, comanda: dados.comanda as Comanda })
          programar()
          return
        }
        if (acao === "renovar" && dados.code !== "edicao_conflito"
            && (resposta.status === 409 || resposta.status === 503) && Date.now() < expiracao - 32_000) {
          programar()
          return
        }
        setErro(dados.error || "Edição indisponível. Abra o pedido novamente.")
      } catch {
        if (!ativo) return
        if (acao === "renovar" && Date.now() < expiracao - 32_000) { programar(); return }
        setErro("Não foi possível confirmar a edição. Abra o pedido novamente.")
      }
    }
    // Adia a primeira chamada para evitar iniciar duas reservas no replay de
    // efeitos em modo estrito. A saída espera a abertura/renovação em voo.
    queueMicrotask(() => { if (ativo) requisicao = reservar("abrir") })
    return () => {
      ativo = false
      if (timer !== undefined) window.clearTimeout(timer)
      if (requisicao) void requisicao.finally(() => pedir("liberar", true).catch(() => {}))
    }
  }, [comandaId, rodadaId])
  if (erro) return <div className="sal-shell"><EstiloSalao /><div style={{ padding: 16 }}><p role="alert">{erro}</p><button onClick={onVoltar} style={btnSecundario}>Voltar aos pedidos</button></div></div>
  if (!reserva) return <div className="sal-shell"><EstiloSalao /><div style={{ padding: 16 }}>
    <button type="button" onClick={onVoltar} style={btnSecundario}>‹ Voltar</button>
    <CarregamentoChefe mensagem="Abrindo pedido…" />
  </div></div>
  const rodada = rodadaAtiva(reserva.comanda)
  if (!rodada || rodada.id !== rodadaId) return <TelaSemDados onVoltar={onVoltar} />
  if (tela === "catalogo") return <ProdutoSelector
    comanda={reserva.comanda} rodada={rodada} tokenEdicao={reserva.token} menu={menu}
    indiceSubstituicao={indiceSubstituicao}
    categoriaInicial={categoriaEditor} familiaPizzaInicial={familiaPizzaInicial} onMudarCategoria={setCategoriaEditor}
    onVoltarInicio={indiceSubstituicao === null ? onVoltar : irParaRevisao}
    onRevisar={irParaRevisao} onAtualizado={atualizarComanda}
  />
  return <PedidoReview
    comanda={reserva.comanda} rodada={rodada} tokenEdicao={reserva.token} onAtualizado={atualizarComanda}
    camposCliente={camposCliente}
    onAbrirProdutos={(campos, indice) => { setCamposCliente(campos); setIndiceSubstituicao(indice); onTrocarTela("catalogo") }}
    onEnviado={onEnviado}
  />
}

function EditorOficialSalao({ comandaId, rodadaId, menu, onVoltar, onConfirmado }: {
  comandaId: string; rodadaId: string; menu: MenuManual; onVoltar: () => void
  onConfirmado: (comanda?: Comanda) => void
}) {
  const [reserva, setReserva] = useState<{ token: string; comanda: Comanda } | null>(null)
  const [itens, setItens] = useState<ItemApp[]>([])
  const [catalogo, setCatalogo] = useState(false)
  const [substituicao, setSubstituicao] = useState<number | null>(null)
  const [erroReserva, setErroReserva] = useState("")
  const [erroConfirmar, setErroConfirmar] = useState("")
  const [salvando, setSalvando] = useState(false)
  const [resultadoIncerto, setResultadoIncerto] = useState(false)
  const emVoo = useRef(false)
  const corpoConfirmacao = useRef<string | null>(null)
  const url = `/api/salao/comandas/${comandaId}/edicao`

  useEffect(() => {
    let ativo = true
    let token: string
    try { token = gerarClientRequestId() } catch {
      queueMicrotask(() => { if (ativo) setErroReserva("Não foi possível abrir a edição.") })
      return () => { ativo = false }
    }
    let timer: number | undefined
    let expiracaoLocal = 0
    let requisicao: Promise<void> | undefined
    function pedir(acao: "abrir" | "renovar" | "liberar", keepalive = false) {
      return fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, keepalive,
        body: JSON.stringify({ modo: "oficial", acao, rodadaId, tokenEdicao: token }),
      })
    }
    function programar() {
      timer = window.setTimeout(() => { requisicao = reservar("renovar") }, 30_000)
    }
    async function reservar(acao: "abrir" | "renovar") {
      if (!ativo) return
      if (acao === "renovar" && corpoConfirmacao.current) { programar(); return }
      const inicio = Date.now()
      try {
        const resposta = await pedir(acao)
        const dados = await resposta.json().catch(() => null)
        if (!ativo || (acao === "renovar" && corpoConfirmacao.current)) {
          if (ativo) programar()
          return
        }
        if (resposta.ok && dados?.ok) {
          if (acao === "abrir") {
            const comanda = dados.comanda as Comanda | undefined
            const rodada = comanda?.rodadas?.find((r) => r.id === rodadaId)
            if (!comanda || !rodada) {
              setErroReserva("Não consegui abrir os itens. Volte ao bilhete e tente de novo.")
              return
            }
            setReserva({ token, comanda })
            setItens(rodada.itens)
          }
          expiracaoLocal = inicio + 90_000
          programar()
          return
        }
        if (acao === "renovar" && resposta.status >= 500 && Date.now() < expiracaoLocal - 32_000) {
          programar()
          return
        }
        setErroReserva(dados?.error || "A edição não está mais disponível. Confira o bilhete.")
      } catch {
        if (!ativo) return
        if (acao === "renovar" && (corpoConfirmacao.current || Date.now() < expiracaoLocal - 32_000)) { programar(); return }
        setErroReserva("Não foi possível confirmar a reserva. Confira o bilhete.")
      }
    }
    queueMicrotask(() => { if (ativo) requisicao = reservar("abrir") })
    return () => {
      ativo = false
      if (timer !== undefined) window.clearTimeout(timer)
      if (requisicao) void requisicao.finally(() => pedir("liberar", true).catch(() => {}))
    }
  }, [url, rodadaId])

  async function confirmar() {
    if (!reserva || emVoo.current || !itens.length) return
    const corpo = corpoConfirmacao.current ?? JSON.stringify({
      modo: "oficial", acao: "confirmar", rodadaId, tokenEdicao: reserva.token, itens,
    })
    corpoConfirmacao.current = corpo
    emVoo.current = true
    setSalvando(true)
    setErroConfirmar("")
    const marcarIncerto = () => {
      setResultadoIncerto(true)
      setErroConfirmar("Não consegui confirmar se o pedido foi salvo. Confira o resultado antes de mudar os itens.")
    }
    try {
      const resposta = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: corpo,
      })
      const dados = await resposta.json().catch(() => null)
      if (resposta.ok && dados?.ok) {
        onConfirmado(dados.comanda)
        return
      }
      if (resposta.ok || !dados || resposta.status >= 500) { marcarIncerto(); return }
      // Resposta definitiva: não confundir produto inválido com gravação incerta.
      corpoConfirmacao.current = null
      setResultadoIncerto(false)
      if (resposta.status === 400 || resposta.status === 422) {
        setErroConfirmar(dados.error || "Confira os produtos e tente novamente.")
      } else {
        setErroReserva(dados.error || "O pedido mudou. Volte e confira o bilhete.")
      }
    } catch {
      marcarIncerto()
    } finally {
      emVoo.current = false
      setSalvando(false)
    }
  }

  if (erroReserva) return <div className="sal-shell"><EstiloSalao />
    <div style={{ padding: 16 }}><p role="alert">{erroReserva}</p>
      <button onClick={onVoltar} style={btnSecundario}>Voltar ao bilhete</button></div>
  </div>
  if (!reserva) return <div className="sal-shell"><EstiloSalao />
    <div style={{ padding: 16 }}><CarregamentoChefe mensagem="Abrindo edição…" />
      <button onClick={onVoltar} style={btnSecundario}>Voltar ao bilhete</button></div>
  </div>
  const rodada = reserva.comanda.rodadas?.find((r) => r.id === rodadaId)
  if (!rodada) return <TelaSemDados onVoltar={onVoltar} />
  function voltarDaEscolha() { setCatalogo(false); setSubstituicao(null) }
  function abrirProdutos(indice: number | null) { setSubstituicao(indice); setCatalogo(true) }
  if (catalogo) return <ProdutoSelector comanda={reserva.comanda} rodada={{ ...rodada, itens }}
    tokenEdicao={reserva.token} menu={menu} indiceSubstituicao={substituicao}
    onVoltarInicio={voltarDaEscolha} onRevisar={voltarDaEscolha} onMudarRascunhoOficial={setItens} />
  const bloqueado = salvando || resultadoIncerto
  const alterado = JSON.stringify(itens) !== JSON.stringify(rodada.itens)
  const total = itens.reduce((soma, item) => soma + item.price * item.qty, 0)
  const pedidoNumero = rodada.pedidoNumero ?? reserva.comanda.pedidoNumero
  return <div className="sal-shell">
    <EstiloSalao />
    <div style={{ padding: "14px 16px 0" }}>
      <button type="button" onClick={onVoltar} disabled={salvando} style={btnSecundario}>
        {resultadoIncerto ? "Voltar ao bilhete" : "‹ Cancelar edição"}
      </button>
      <h1 style={{ fontSize: 20, margin: "12px 0 2px" }}>Editar pedido{pedidoNumero == null ? "" : ` #${pedidoNumero}`}</h1>
      <p style={{ margin: 0, fontSize: 13, color: "var(--foreground-secondary)" }}>
        {identificacaoCliente(reserva.comanda)} · {identificacaoMesa(reserva.comanda)} · {rotuloRodada(rodada)}
      </p>
    </div>
    <div className="sal-stage-body" style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={{ margin: 0, fontSize: 13 }}>A cozinha fica bloqueada enquanto você edita. Salve ou cancele para liberar.</p>
      {itens.length > 0 && <div style={{ ...card, display: "grid", gap: 8 }}>
        {itens.map((item, i) => <div key={i} className="sal-revisao-item">
          <div><strong>{item.qty}× {item.name}</strong><DetalhesItemSalao item={item} />
            <span className="sal-revisao-preco">{money(item.price * item.qty)}</span></div>
          <div className="sal-revisao-acoes">
            <button type="button" disabled={bloqueado} onClick={() => abrirProdutos(i)} aria-label={`Substituir ${item.name}`}>Substituir</button>
            <button type="button" disabled={bloqueado} onClick={() => setItens((atual) => atual.filter((_, indice) => i !== indice))} aria-label={`Remover ${item.name}`}>Remover</button>
          </div>
        </div>)}
      </div>}
      {itens.length === 0 && <p style={{ margin: 0, fontSize: 13 }}>Adicione pelo menos um produto para salvar.</p>}
    </div>
    <div className="sal-action-footer">
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16, fontWeight: 900 }}><span>Total</span><span>{money(total)}</span></div>
      {erroConfirmar && <p role="alert" style={{ fontSize: 13, margin: 0, color: "var(--danger)" }}>{erroConfirmar}</p>}
      <button type="button" onClick={() => abrirProdutos(null)} disabled={bloqueado} style={btnSecundario}>Adicionar itens</button>
      <button type="button" onClick={() => void confirmar()} disabled={salvando || !itens.length || !alterado} style={btnPrimario}>
        {salvando ? "Confirmando…" : resultadoIncerto ? "Conferir resultado" : "Salvar alterações"}
      </button>
    </div>
  </div>
}

type SelecaoSalao = SelecaoMontagem & { bordas?: string[] }

function montarPrecoEmAndamento(produto: ProdutoManual, selecao: SelecaoSalao, menu: MenuManual) {
  return produto.categoria === "pizza" ? construirItemManual(produto, selecao, menu, 1, selecao.bordas) : null
}

function ProdutoSelector({ comanda, rodada, tokenEdicao, menu, indiceSubstituicao, categoriaInicial = "pizza", familiaPizzaInicial = "tradicional", onMudarCategoria, onVoltarInicio, onRevisar, onAtualizado, onMudarRascunhoOficial }: { comanda: Comanda; rodada: Rodada; tokenEdicao: string; menu: MenuManual; indiceSubstituicao: number | null; categoriaInicial?: CategoriaManual; familiaPizzaInicial?: PizzaCategoryId; onMudarCategoria?: (c: CategoriaManual) => void; onVoltarInicio: () => void; onRevisar: () => void; onAtualizado?: (comanda: Comanda) => void; onMudarRascunhoOficial?: (itens: ItemApp[]) => void }) {
  const produtos = useMemo(() => listarProdutosManuais(menu), [menu])
  const [categoria, setCategoria] = useState<CategoriaManual>(categoriaInicial)
  const [termo, setTermo] = useState("")
  const buscando = termo.trim().length > 0
  const saboresDaBusca = useMemo(() => {
    const consulta = norm(termo.trim())
    return consulta ? menu.pizzaCatalog?.flavors.filter((sabor) => sabor.available &&
      (norm(sabor.name).includes(consulta) || norm(sabor.ingredients ?? "").includes(consulta))) ?? [] : []
  }, [termo, menu.pizzaCatalog])
  const resultados = useMemo(() => {
    const filtrados = buscarProdutos(produtos, termo, buscando ? "todas" : categoria)
    if (!saboresDaBusca.length) return filtrados
    const ids = new Set(filtrados.map((p) => p.id))
    return [...filtrados, ...produtos.filter((p) => p.tamanhoPizza && !ids.has(p.id) &&
      saboresDaBusca.some((sabor) => sabor.pricesBySizeCode[p.tamanhoPizza as PizzaSizeCode] !== undefined))]
  }, [produtos, termo, buscando, categoria, saboresDaBusca])
  const [itens, setItens] = useState<ItemApp[]>(rodada.itens)
  const substituindo = indiceSubstituicao !== null
  const anterior = substituindo ? itens[indiceSubstituicao] : undefined
  const [confirmacao, setConfirmacao] = useState<string | null>(null)
  const [erroSalvar, setErroSalvar] = useState<string | null>(null)
  const [salvandoItem, setSalvandoItem] = useState(false)
  const salvandoItemRef = useRef(false)

  const salvar = useCallback(async (novosItens: ItemApp[]): Promise<ItemApp[] | null> => {
    setErroSalvar(null)
    if (onMudarRascunhoOficial) { onMudarRascunhoOficial(novosItens); return novosItens }
    try {
      const r = await fetch(urlItensRodada(comanda.id, rodada), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tokenEdicao, itens: novosItens.map((i) => ({ kind: i.kind, name: i.name, detail: i.detail, price: i.price, qty: i.qty, ...(i.pizzaSelection ? { pizzaSelection: i.pizzaSelection } : {}), ...(i.simpleSelection ? { simpleSelection: i.simpleSelection } : {}) })) }),
      })
      const data = await r.json().catch(() => null)
      if (!r.ok || !data?.ok) { setErroSalvar(data?.error || "Não foi possível salvar agora."); return null }
      if (data.comanda) onAtualizado?.(data.comanda)
      const confirmados = data.rodada?.itens ?? data.comanda?.itens
      return Array.isArray(confirmados) ? confirmados as ItemApp[] : novosItens
    } catch {
      setErroSalvar("Não foi possível salvar agora. Verifique a conexão.")
      return null
    }
  }, [comanda.id, rodada, tokenEdicao, onAtualizado, onMudarRascunhoOficial])

  const [produtoAberto, setProdutoAberto] = useState<ProdutoManual | null>(null)
  const [selecao, setSelecao] = useState<SelecaoSalao>(selecaoVazia())
  const [etapaVisivel, setEtapaVisivel] = useState(0)
  const [opcionaisAbertas, setOpcionaisAbertas] = useState<Set<number>>(() => new Set())
  const produtoAbertoRef = useDialogA11y(!!produtoAberto, () => voltarEtapa(), { travarScroll: false })
  const [abaSabor, setAbaSabor] = useState<PizzaCategoryId>(familiaPizzaInicial)
  const [avisoSabor, setAvisoSabor] = useState("")
  const etapas = useMemo(() => (produtoAberto ? etapasDoProdutoSalao(produtoAberto, menu) : []), [produtoAberto, menu])
  const saboresOficiais = useMemo(() => new Map(menu.pizzaCatalog?.flavors.map((sabor) => [sabor.name, sabor])), [menu.pizzaCatalog])
  const etapaAtual = etapas[etapaVisivel]
  const etapaOpcional = etapaAtual?.tipo === "borda" || etapaAtual?.tipo === "adicionais" || etapaAtual?.tipo === "adicional_opcional"
  const opcionalAberta = !!etapaOpcional && opcionaisAbertas.has(etapaVisivel)
  const perguntaAntesDeMostrar = produtoAberto?.categoria !== "pizza" && produtoAberto?.categoria !== "macarronada"
  const mostrarPerguntaOpcional = !!etapaOpcional && !opcionalAberta && perguntaAntesDeMostrar
  const [termoEtapa, setTermoEtapa] = useState("")
  const [termoEtapaChave, setTermoEtapaChave] = useState({ etapaVisivel, produtoAberto })
  if (termoEtapaChave.etapaVisivel !== etapaVisivel || termoEtapaChave.produtoAberto !== produtoAberto) {
    setTermoEtapaChave({ etapaVisivel, produtoAberto })
    setTermoEtapa("")
  }
  const etapaSaboresPizza = etapaAtual?.tipo === "sabores" && produtoAberto?.categoria === "pizza"
  const usaAbasSabores = etapaSaboresPizza && !!menu.pizzaCatalogPresente && !!menu.pizzaCatalog
  const opcoesEtapaVisiveis = etapaAtual ? etapaAtual.opcoes.filter((o) => {
    if (usaAbasSabores) return saboresOficiais.get(o.valor)?.category === abaSabor && !o.esgotado
    return !((etapaAtual.tipo === "borda" || etapaAtual.tipo === "adicional_opcional") && o.valor === "")
  }) : []
  const etapaTemBusca = !mostrarPerguntaOpcional && (etapaAtual?.tipo === "sabores" || etapaAtual?.tipo === "sabor_unico") && (opcoesEtapaVisiveis.length > 5 || Boolean(termoEtapa))
  const termoEtapaNorm = norm(termoEtapa.trim())
  const opcoesEtapaFiltradas = termoEtapaNorm ? opcoesEtapaVisiveis.filter((o) => norm(o.label).includes(termoEtapaNorm) || (o.ingredientes ? norm(o.ingredientes).includes(termoEtapaNorm) : false)) : opcoesEtapaVisiveis
  const opcionalTemSelecao = etapaAtual?.tipo === "borda" ? !!selecao.borda : etapaAtual?.tipo === "adicionais" ? (selecao.adicionais?.length ?? 0) > 0 : etapaAtual?.tipo === "adicional_opcional" ? !!selecao.adicionalOpcional : false
  const bloqueio = mostrarPerguntaOpcional || etapaOpcional ? null : motivoBloqueio(etapaAtual, selecao)
  const rotuloCtaOpcional = etapaAtual?.tipo === "borda" ? (opcionalTemSelecao ? "Continuar" : "Sem borda") : etapaAtual?.tipo === "adicionais" ? (opcionalTemSelecao ? "Continuar" : "Sem adicionais") : etapaAtual?.tipo === "adicional_opcional" ? (opcionalTemSelecao ? "Continuar" : "Sem adicional") : "Continuar"
  const perguntaOpcional = etapaAtual?.tipo === "borda" ? "Vai querer borda?" : etapaAtual?.tipo === "adicionais" ? "Vai querer adicionais?" : etapaAtual?.tipo === "adicional_opcional" ? "Vai querer adicional?" : null
  const ajudaEtapa = mostrarPerguntaOpcional ? "Escolha Sim ou Não." : etapaAtual?.tipo === "borda" ? (etapaAtual.maxEscolhas === 2 ? "Escolha até duas bordas diferentes ou continue sem borda." : "Escolha uma borda ou continue sem borda.") : etapaAtual?.tipo === "adicionais" ? "Escolha os adicionais ou continue sem adicionais." : etapaAtual?.tipo === "adicional_opcional" ? "Escolha 1 adicional ou continue sem adicional." : etapaAtual?.ajuda

  async function confirmarAdicao(item: ItemApp, produtoFixo?: ProdutoManual): Promise<boolean> {
    if (salvandoItemRef.current) return false
    if (substituindo && !anterior) { setErroSalvar("Produto anterior não encontrado. Volte para a revisão."); return false }
    salvandoItemRef.current = true
    setSalvandoItem(true)
    const indiceFixo = produtoFixo ? indiceUnidadeRemovivelSalao(itens, produtoFixo) : -1
    const novos = substituindo
      ? itens.map((atual, indice) => indice === indiceSubstituicao ? { ...item, qty: atual.qty } : atual)
      : indiceFixo < 0 ? [...itens, item] : itens.map((atual, indice) => indice === indiceFixo ? { ...atual, qty: atual.qty + 1 } : atual)
    try {
      const persistiu = await salvar(novos)
      if (!persistiu) return false
      setItens(persistiu)
      if (substituindo) { onRevisar(); return true }
      setConfirmacao(`${item.name} adicionado`)
      window.setTimeout(() => setConfirmacao(null), 1600)
      return true
    } finally { salvandoItemRef.current = false; setSalvandoItem(false) }
  }

  async function removerUmaUnidadeFixa(produto: ProdutoManual) {
    const indice = indiceUnidadeRemovivelSalao(itens, produto)
    if (indice < 0 || substituindo || produto.esgotado || salvandoItemRef.current) return
    salvandoItemRef.current = true
    setSalvandoItem(true)
    try {
      const novos = itens.flatMap((atual, i) => i !== indice ? [atual] : atual.qty > 1 ? [{ ...atual, qty: atual.qty - 1 }] : [])
      const confirmados = await salvar(novos)
      if (confirmados) { setItens(confirmados); setConfirmacao("") }
    } finally { salvandoItemRef.current = false; setSalvandoItem(false) }
  }

  function abrirProduto(produto: ProdutoManual) {
    if (produto.esgotado || salvandoItemRef.current) return
    if (!produto.requerMontagem) {
      const item = construirItemManual(produto, selecaoVazia(), menu)
      if (item) void confirmarAdicao(item, produto)
      return
    }
    const saborBuscado = produto.tamanhoPizza
      ? saboresDaBusca.find((sabor) => sabor.pricesBySizeCode[produto.tamanhoPizza as PizzaSizeCode] !== undefined)
      : undefined
    setAbaSabor(saborBuscado?.category ?? familiaPizzaInicial)
    setAvisoSabor("")
    setTermoEtapaChave({ etapaVisivel: 0, produtoAberto: produto })
    setTermoEtapa(saborBuscado ? termo.trim() : "")
    setProdutoAberto(produto); setSelecao(selecaoVazia()); setEtapaVisivel(0); setOpcionaisAbertas(new Set()); setCategoria(produto.categoria)
  }
  async function finalizarMontagem(selecaoFinal: SelecaoSalao) {
    if (!produtoAberto || !montagemCompleta(etapas, selecaoFinal)) return
    const item = construirItemManual(produtoAberto, selecaoFinal, menu, 1, selecaoFinal.bordas)
    if (!item) { setErroSalvar("Não foi possível montar o produto. Confira os sabores e adicionais."); return }
    const persistiu = await confirmarAdicao(item)
    if (!persistiu) return
    setProdutoAberto(null); setOpcionaisAbertas(new Set()); setTermo("")
    if (!onMudarRascunhoOficial && !substituindo) onRevisar()
  }
  function normalizarOpcionalSemEscolha(atual: SelecaoSalao): SelecaoSalao {
    if (!etapaAtual || !etapaOpcional) return atual
    if (etapaAtual.tipo === "borda" && !atual.borda) return { ...atual, borda: null }
    if (etapaAtual.tipo === "adicionais" && (atual.adicionais?.length ?? 0) === 0) return { ...atual, adicionais: [] }
    if (etapaAtual.tipo === "adicional_opcional" && !atual.adicionalOpcional) return { ...atual, adicionalOpcional: null }
    return atual
  }
  function avancarEtapa() {
    if (!etapaAtual || mostrarPerguntaOpcional || bloqueio || salvandoItemRef.current) return
    if (!etapaOpcional && !etapaSatisfeita(etapaAtual, selecao)) return
    const selecaoFinal = etapaOpcional ? normalizarOpcionalSemEscolha(selecao) : selecao
    if (selecaoFinal !== selecao) setSelecao(selecaoFinal)
    if (etapaVisivel < etapas.length - 1) { setEtapaVisivel(etapaVisivel + 1); return }
    void finalizarMontagem(selecaoFinal)
  }
  function responderOpcional(quer: boolean) {
    if (!etapaAtual || !etapaOpcional) return
    if (quer) { setOpcionaisAbertas((atuais) => { const proximas = new Set(atuais); proximas.add(etapaVisivel); return proximas }); return }
    const novaSelecao: SelecaoSalao = etapaAtual.tipo === "borda" ? { ...selecao, borda: null, bordas: [] } : etapaAtual.tipo === "adicionais" ? { ...selecao, adicionais: [] } : { ...selecao, adicionalOpcional: null }
    setSelecao(novaSelecao)
    if (etapaVisivel < etapas.length - 1) { setEtapaVisivel(etapaVisivel + 1); return }
    void finalizarMontagem(novaSelecao)
  }
  function voltarEtapa() {
    if (etapaOpcional && opcionaisAbertas.has(etapaVisivel)) { setOpcionaisAbertas((atuais) => { const proximas = new Set(atuais); proximas.delete(etapaVisivel); return proximas }); return }
    if (etapaVisivel > 0) setEtapaVisivel(etapaVisivel - 1); else setProdutoAberto(null)
  }
  function escolher(valor: string) {
    if (!etapaAtual || salvandoItemRef.current) return
    if (produtoAberto?.categoria === "macarronada" && (etapaAtual.tipo === "tamanho_item" || etapaAtual.tipo === "adicional_opcional")) {
      const nova = etapaAtual.tipo === "tamanho_item" ? { ...selecao, tamanhoItem: valor } : { ...selecao, adicionalOpcional: valor || null }
      setSelecao(nova)
      if (etapaVisivel < etapas.length - 1) setEtapaVisivel(etapaVisivel + 1)
      else void finalizarMontagem(nova)
      return
    }
    if (etapaAtual.tipo === "sabores" || etapaAtual.tipo === "sabor_unico") {
      const atual = { f1: selecao.sabores[0] ?? null, f2: selecao.sabores[1] ?? null }
      const proxima = nextFlavorSelection(atual, valor, etapaAtual.maxEscolhas === 1)
      if (proxima === atual) {
        setAvisoSabor("Máximo de 2 sabores. Toque em um sabor já escolhido para trocar.")
        return
      }
      setAvisoSabor("")
      setSelecao({ ...selecao, sabores: [proxima.f1, proxima.f2].filter((s): s is string => s !== null) })
    }
    else if (etapaAtual.tipo === "borda") setSelecao((s) => {
      const atuais = s.bordas ?? []
      const bordas = atuais.includes(valor) ? atuais.filter((borda) => borda !== valor)
        : atuais.length < etapaAtual.maxEscolhas ? [...atuais, valor] : atuais
      return { ...s, bordas, borda: bordas[0] ?? null }
    })
    else if (etapaAtual.tipo === "adicionais") setSelecao((s) => ({ ...alternarAdicional(s, valor), bordas: s.bordas }))
    else if (etapaAtual.tipo === "adicional_opcional") setSelecao((s) => ({ ...s, adicionalOpcional: valor || null }))
    else if (etapaAtual.tipo === "tamanho_item") setSelecao((s) => ({ ...s, tamanhoItem: valor }))
    else if (etapaAtual.tipo === "leite") setSelecao((s) => ({ ...s, leite: valor === "com" ? "com" : "sem" }))
  }
  function estaEscolhida(valor: string): boolean {
    if (!etapaAtual) return false
    switch (etapaAtual.tipo) {
      case "sabores": case "sabor_unico": return selecao.sabores.includes(valor)
      case "borda": return selecao.bordas?.includes(valor) ?? false
      case "adicionais": return selecao.adicionais?.includes(valor) ?? false
      case "adicional_opcional": return selecao.adicionalOpcional === valor
      case "tamanho_item": return selecao.tamanhoItem === valor
      case "leite": return selecao.leite === valor
      default: return false
    }
  }
  const total = itens.reduce((s, i) => s + i.price * i.qty, 0)
  const itemProjetado = produtoAberto && montarPrecoEmAndamento(produtoAberto, selecao, menu)
  const quantidadeOpcional = etapaAtual?.tipo === "borda" ? selecao.bordas?.length ?? 0
    : etapaAtual?.tipo === "adicionais" ? selecao.adicionais?.length ?? 0 : 0
  const bebidasAgrupadas = categoria === "bebidas" && !!menu.catalogPresente && !buscando && !substituindo && !onMudarRascunhoOficial
  function precoInicialPizza(tamanho: string | undefined) {
    if (!tamanho) return null
    const precos = menu.pizzaCatalog?.flavors.flatMap((sabor) => {
      const cents = sabor.pricesBySizeCode[tamanho as PizzaSizeCode]
      return sabor.available && typeof cents === "number" ? [cents] : []
    }) ?? []
    return precos.length ? Math.min(...precos) / 100 : null
  }
  function precoSaborNaEtapa(nome: string) {
    const tamanho = produtoAberto?.tamanhoPizza as PizzaSizeCode | undefined
    return tamanho ? saboresOficiais.get(nome)?.pricesBySizeCode[tamanho] : undefined
  }

  return (
    <div className="sal-shell">
      <EstiloSalao />
      {!bebidasAgrupadas && <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 16px 0" }}>
        <button onClick={onVoltarInicio} disabled={salvandoItem} style={{ background: "none", border: "none", color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 800, cursor: "pointer", minHeight: 44 }}>{substituindo ? "‹ Cancelar troca" : onMudarRascunhoOficial ? "‹ Voltar à edição" : "‹ Voltar"}</button>
      </div>}
      {foiRegistradaNoSalao(comanda) && <ContextoAtendimento comanda={comanda} />}
      {substituindo && <p style={{ margin: "10px 16px 0", fontSize: 14, fontWeight: 800, color: "var(--brand-text)" }}>Substituir {anterior?.name || "produto"}</p>}
      <div className="sal-stage-body sal-catalogo-piloto">
        {bebidasAgrupadas ? <SalaoBebidas produtos={produtos} itens={itens} onAdd={abrirProduto} onRemove={(p) => void removerUmaUnidadeFixa(p)} onBack={onVoltarInicio} /> : <>
        <header className="sal-catalogo-intro"><h1>Escolha os produtos</h1><p>Consumo no local</p></header>
        <label className="sal-catalogo-busca">
          <Search size={17} aria-hidden="true" />
          <input type="search" placeholder="Buscar produto…" value={termo} onChange={(e) => setTermo(e.target.value)} aria-label="Buscar produto" />
        </label>
        <section className="sal-catalogo-secao" aria-labelledby="sal-catalogo-categorias">
          <h2 id="sal-catalogo-categorias">Categorias</h2>
          <div className="sal-catalogo-grade-categorias">
            {CATEGORIAS.filter((c) => produtos.some((produto) => produto.categoria === c.id)).map((c) => (
              <button key={c.id} type="button" aria-pressed={categoria === c.id && !buscando}
                onClick={() => { setCategoria(c.id); setTermo(""); onMudarCategoria?.(c.id) }}>
                <strong>{c.label}</strong><Image className="sal-arte" src={arteSalao(c.id)} alt="" height={44} width={44} loading="lazy" unoptimized />
              </button>
            ))}
          </div>
        </section>
        <section className="sal-catalogo-secao" aria-labelledby="sal-catalogo-produtos">
          <h2 id="sal-catalogo-produtos">{categoria === "pizza" && !buscando ? "Escolha o tamanho" : "Produtos"}</h2>
          <div className="sal-catalogo-produtos">
            {resultados.map((p) => {
              const precoDeEntrada = p.categoria === "pizza" ? precoInicialPizza(p.tamanhoPizza) : null
              const quantidade = !p.requerMontagem && !p.esgotado && !substituindo ? quantidadeProdutoFixoSalao(itens, p) : 0
              return <div className="sal-linha-produto" key={p.id}>
                <button type="button" onClick={() => abrirProduto(p)} disabled={p.esgotado || salvandoItem}>
                  <Image className="sal-arte" src={imagemSkuSalao(p.catalogProductId) || arteSalao(p.categoria)} alt="" height={48} width={48} loading="lazy" unoptimized />
                  <span className="sal-catalogo-item-texto"><strong>{p.nome}</strong>{p.esgotado ? <small>Esgotado</small> : p.ingredients ? <small>{p.ingredients}</small> : null}</span>
                  {precoDeEntrada !== null ? <span className="sal-catalogo-preco">A partir de {money(precoDeEntrada)}</span> : p.precoBase !== null && <span className="sal-catalogo-preco">{money(p.precoBase)}</span>}
                </button>
                {quantidade > 0 && <div className="sal-quantidade-fixo" role="group" aria-label={`Quantidade de ${p.nome}`}>
                  <button type="button" aria-label={`Diminuir quantidade de ${p.nome}`} disabled={salvandoItem} onClick={() => void removerUmaUnidadeFixa(p)}><Minus size={15} aria-hidden="true" /></button>
                  <span>{quantidade}</span>
                  <button type="button" aria-label={`Aumentar quantidade de ${p.nome}`} disabled={salvandoItem} onClick={() => abrirProduto(p)}><Plus size={15} aria-hidden="true" /></button>
                </div>}
              </div>
            })}
            {resultados.length === 0 && <p role="status">Nenhum produto encontrado.</p>}
          </div>
        </section></>}
        <p role="status" aria-live="polite" className="sal-catalogo-feedback">{confirmacao || ""}</p>
        {erroSalvar && !produtoAberto && <p role="alert" style={{ fontSize: 12.5, color: "var(--danger)", margin: 0 }}>{erroSalvar}</p>}
      </div>
      {!substituindo && <div className="sal-action-footer sal-sacola-footer">
        <span className="sal-sacola-contagem">{itens.reduce((s, item) => s + item.qty, 0)} item(ns)</span>
        <SalaoResumoSacola total={total}>
          <button onClick={onRevisar} disabled={itens.length === 0 || salvandoItem} style={{ ...btnPrimario, ...(itens.length === 0 || salvandoItem ? btnDesabilitado : {}) }}>{salvandoItem ? "Salvando item…" : itens.length === 0 ? "Adicione pelo menos um produto" : "Ver sacola"}</button>
        </SalaoResumoSacola>
      </div>}
      {produtoAberto && etapaAtual && (
        <div ref={produtoAbertoRef} role="dialog" aria-modal="true" aria-label={`Montar ${produtoAberto.nome}`} style={{ position: "fixed", inset: 0, zIndex: 2900, background: "var(--background)", display: "flex", flexDirection: "column", fontFamily: FONT }}>
          <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--surface)", flexShrink: 0 }}>
            <p style={{ ...rotulo, margin: 0 }}>{produtoAberto.nome} · passo {etapaVisivel + 1} de {etapas.length}</p>
            <p style={{ fontSize: 18, fontWeight: 900, color: "var(--foreground)", margin: "4px 0 2px" }}>{etapaAtual.titulo}</p>
            <p style={{ fontSize: 12.5, fontWeight: 600, color: "var(--foreground-secondary)", margin: 0 }}>{ajudaEtapa}</p>
          </div>
          {etapaSaboresPizza && selecao.sabores.length > 0 && <div className="sal-sabores-selecionados" aria-label="Sabores escolhidos">
            {selecao.sabores.map((sabor, i) => <button key={sabor} type="button" onClick={() => escolher(sabor)} aria-label={`Remover sabor ${sabor}`}>
              <span>Sabor {i + 1}: {sabor}</span><span aria-hidden="true">×</span>
            </button>)}
          </div>}
          {usaAbasSabores && <div className="sal-sabores-abas" role="group" aria-label="Categoria dos sabores">
            {ABAS_SABOR_SALAO.map(([id, nome]) => <button key={id} type="button" aria-pressed={abaSabor === id} onClick={() => { setAbaSabor(id); setTermoEtapa(""); setAvisoSabor("") }}>{nome}</button>)}
          </div>}
          <div style={{ padding: "8px 16px", display: "flex", flexWrap: "wrap", gap: 6, flexShrink: 0 }}>
            {etapas.map((e, i) => {
              if (etapaSaboresPizza && e.tipo === "sabores") return null
              const opcionalAindaNaoDecidida = (e.tipo === "adicionais" && selecao.adicionais === undefined) || (e.tipo === "adicional_opcional" && selecao.adicionalOpcional === undefined)
              if (opcionalAindaNaoDecidida) return null
              const resumo = e.tipo === "borda" && selecao.bordas?.length ? selecao.bordas.join(" + ") : resumoEtapa(e, selecao)
              if (!resumo) return null
              return <button key={e.tipo} onClick={() => setEtapaVisivel(i)} style={{ height: 32, padding: "0 10px", fontSize: 11.5, borderRadius: 10, fontFamily: FONT, cursor: "pointer", border: "1px solid var(--surface-secondary)", background: "var(--surface)", color: "var(--foreground-secondary)" }}>{e.titulo}: {resumo} ✎</button>
            })}
          </div>
          {mostrarPerguntaOpcional ? (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}><div style={{ ...card, width: "100%", maxWidth: 360, display: "grid", gap: 14, textAlign: "center" }}><p style={{ margin: 0, fontSize: 20, fontWeight: 900, color: "var(--foreground)" }}>{perguntaOpcional}</p><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}><button onClick={() => responderOpcional(true)} disabled={salvandoItem} style={{ ...btnPrimario, ...(salvandoItem ? btnDesabilitado : {}) }}>Sim</button><button onClick={() => responderOpcional(false)} disabled={salvandoItem} style={{ ...btnSecundario, ...(salvandoItem ? btnDesabilitado : {}) }}>Não</button></div></div></div>
          ) : (
            <>
              {etapaTemBusca && <div style={{ position: "relative", padding: "0 16px 4px", flexShrink: 0 }}><Search size={16} aria-hidden="true" style={{ position: "absolute", left: 28, top: 16, color: "var(--foreground-muted)" }} /><input type="search" inputMode="search" style={{ ...input, paddingLeft: 36 }} placeholder="Buscar sabor…" value={termoEtapa} onChange={(e) => setTermoEtapa(e.target.value)} aria-label="Buscar sabor" /></div>}
              <div style={{ flex: 1, overflowY: "auto", padding: "4px 16px 16px", display: "grid", gap: 8, alignContent: "start" }}>
                {opcoesEtapaFiltradas.length === 0 && <p style={{ fontSize: 13, color: "var(--foreground-muted)", textAlign: "center" }}>Nenhum sabor encontrado.</p>}
                {opcoesEtapaFiltradas.map((o) => {
                  const sel = estaEscolhida(o.valor)
                  const noLimite = etapaAtual.tipo === "borda" && !sel && (selecao.bordas?.length ?? 0) >= etapaAtual.maxEscolhas
                  const imagem = imagemEscolhaSalao(menu, etapaAtual.tipo, o.valor, produtoAberto.categoria)
                  const precoSabor = etapaSaboresPizza ? precoSaborNaEtapa(o.valor) : undefined
                  return <button className="sal-catalogo-escolha" key={o.valor || "__sem__"} onClick={() => !o.esgotado && escolher(o.valor)} disabled={o.esgotado || noLimite} aria-pressed={sel} style={{ ...card, minHeight: 48, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, textAlign: "left", cursor: o.esgotado ? "not-allowed" : "pointer", opacity: o.esgotado ? 0.45 : 1, borderColor: sel ? "var(--primary)" : "var(--surface-secondary)", background: sel ? "color-mix(in srgb, var(--primary) 12%, transparent)" : "var(--surface)" }}>{imagem && <Image className="sal-arte" src={imagem} alt="" height={44} width={44} loading="lazy" unoptimized />}<span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}><span style={{ fontSize: 14, fontWeight: 800, color: "var(--foreground)" }}>{o.label}{o.esgotado ? " · esgotado" : ""}</span>{!o.esgotado && o.ingredientes ? <span style={{ fontSize: 11.5, color: "var(--foreground-muted)", lineHeight: 1.35, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{o.ingredientes}</span> : null}</span><span style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>{precoSabor !== undefined ? <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--brand-text)" }}>{money(precoSabor / 100)}</span> : o.extra !== undefined ? <span style={{ fontSize: 12.5, fontWeight: 800, color: "var(--brand-text)" }}>{etapaAtual.tipo === "tamanho_item" ? "" : "+"}{money(o.extra)}</span> : null}{sel ? <span style={{ fontSize: 14, color: "var(--primary)" }}>✓</span> : null}</span></button>
                })}
              </div>
            </>
          )}
          <div className="sal-action-footer">
            {erroSalvar && <p role="alert" style={{ fontSize: 12.5, color: "var(--danger)", margin: 0, textAlign: "center" }}>{erroSalvar}</p>}
            {etapaSaboresPizza && avisoSabor && <p role="status">{avisoSabor}</p>}
            {!mostrarPerguntaOpcional && bloqueio && <p role="status" aria-live="polite" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--attention-text)", margin: 0, textAlign: "center" }}>{bloqueio}</p>}
            <div className="sal-montagem-acoes">
              <button onClick={voltarEtapa} disabled={salvandoItem} style={{ ...btnSecundario, ...(salvandoItem ? btnDesabilitado : {}) }}>{etapaVisivel > 0 ? "Voltar" : "Cancelar item"}</button>
              {!mostrarPerguntaOpcional && <>
                {itemProjetado && <span className="sal-montagem-preco" aria-label="Valor do produto" aria-live="polite"><ShoppingBag size={17} aria-hidden="true" />{money(itemProjetado.price)}</span>}
                <button onClick={avancarEtapa} disabled={!!bloqueio || salvandoItem} style={{ ...btnPrimario, ...(bloqueio || salvandoItem ? btnDesabilitado : {}) }}>
                  {salvandoItem ? "Salvando…" : etapaOpcional ? rotuloCtaOpcional : etapaSaboresPizza ? (produtoAberto.tamanhoPizza === "MINI" ? "Adicionar mini" : "Confirmar pizza") : etapaVisivel < etapas.length - 1 ? `Continuar para ${etapas[etapaVisivel + 1].titulo.toLowerCase()}` : "Adicionar"}
                  {quantidadeOpcional > 0 && <span className="sal-contador-opcoes">{quantidadeOpcional}</span>}
                </button>
              </>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function PedidoReview({ comanda, rodada, tokenEdicao, camposCliente, onAtualizado, onAbrirProdutos, onEnviado }: {
  comanda: Comanda; rodada: Rodada; tokenEdicao: string; camposCliente: CamposClienteSalao | null
  onAtualizado: (comanda: Comanda) => void
  onAbrirProdutos: (campos: CamposClienteSalao, indiceSubstituicao: number | null) => void
  onEnviado: (pedidoNumero?: number, pedidoId?: string, comanda?: Comanda) => void
}) {
  const [itens, setItens] = useState<ItemApp[]>(rodada.itens)
  const [erroSalvar, setErroSalvar] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [erroEnviar, setErroEnviar] = useState<string | null>(rodada.erroUltimaTentativa || null)
  const [cliente, setCliente] = useState(camposCliente?.cliente ?? comanda.cliente ?? "")
  const pedidoInicial = rodada.numero === 1 && comanda.status === "aberta"
  const [identificando, setIdentificando] = useState(camposCliente?.identificando === true)
  const [mesa, setMesa] = useState(camposCliente?.mesa ?? comanda.mesa ?? "")
  const [observacao, setObservacao] = useState(camposCliente?.observacao ?? comanda.observacao ?? "")
  const [mesaOcupada, setMesaOcupada] = useState(false)
  const mesaRef = useRef<HTMLInputElement>(null)
  const [erroCliente, setErroCliente] = useState<string | null>(null)
  const [salvandoItens, setSalvandoItens] = useState(false)
  const [alteracaoPendente, setAlteracaoPendente] = useState(false)
  const salvandoItensRef = useRef(false)
  const alteracaoPendenteRef = useRef(false)
  const enviandoRef = useRef(false)
  const clientRequestIdRef = useRef<string | null>(null)

  const salvar = useCallback(async (novosItens: ItemApp[]) => {
    if (salvandoItensRef.current || enviandoRef.current) return
    salvandoItensRef.current = true
    alteracaoPendenteRef.current = true
    setSalvandoItens(true)
    setAlteracaoPendente(true)
    setItens(novosItens)
    setErroSalvar(null)
    try {
      const r = await fetch(urlItensRodada(comanda.id, rodada), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tokenEdicao, itens: novosItens.map((i) => ({ kind: i.kind, name: i.name, detail: i.detail, price: i.price, qty: i.qty, ...(i.pizzaSelection ? { pizzaSelection: i.pizzaSelection } : {}), ...(i.simpleSelection ? { simpleSelection: i.simpleSelection } : {}) })) }) })
      const data = await r.json().catch(() => null)
      if (!r.ok || !data?.ok) {
        setErroSalvar(data?.error || "Não foi possível salvar agora.")
        return
      }
      if (data.comanda) onAtualizado(data.comanda)
      const confirmados = data.rodada?.itens ?? data.comanda?.itens
      if (Array.isArray(confirmados)) setItens(confirmados)
      alteracaoPendenteRef.current = false
      setAlteracaoPendente(false)
    } catch {
      setErroSalvar("Não foi possível confirmar a alteração. Tente salvar novamente antes de enviar.")
    } finally {
      salvandoItensRef.current = false
      setSalvandoItens(false)
    }
  }, [comanda.id, rodada, tokenEdicao, onAtualizado])

  function mudarQuantidade(i: number, delta: number) { const novos = itens.map((item, idx) => (idx === i ? { ...item, qty: item.qty + delta } : item)).filter((item) => item.qty > 0); void salvar(novos) }
  function removerItem(i: number) { const novos = itens.filter((_, idx) => idx !== i); void salvar(novos) }

  function voltarParaProdutos(indice: number | null = null) {
    if (salvandoItensRef.current || enviandoRef.current || alteracaoPendenteRef.current) return
    onAbrirProdutos({ cliente, mesa, observacao, identificando }, indice)
  }

  async function enviarParaCozinha() {
    if (enviandoRef.current || salvandoItensRef.current || alteracaoPendenteRef.current || itens.length === 0) return
    const clienteFinal = cliente.trim()
    if (!clienteFinal) { setErroCliente("Informe o nome do cliente."); return }
    enviandoRef.current = true
    setEnviando(true)
    setErroEnviar(null)
    setErroCliente(null)
    setMesaOcupada(false)
    const mesaFinal = mesa.trim()
    const observacaoFinal = observacao.trim()
    try {
      if (clienteFinal !== comanda.cliente?.trim() || (pedidoInicial &&
          (mesaFinal !== (comanda.mesa || "") || observacaoFinal !== (comanda.observacao || "")))) {
        const rCliente = await fetch(`/api/salao/comandas/${comanda.id}/cliente`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cliente: clienteFinal, tokenEdicao, ...(pedidoInicial ? { mesa: mesaFinal, observacao: observacaoFinal } : {}) }) })
        const dataCliente = await rCliente.json().catch(() => null)
        if (!rCliente.ok || !dataCliente?.ok) {
          if (dataCliente?.code === "mesa_ocupada") {
            setMesaOcupada(true)
          } else setErroCliente(dataCliente?.error || "Não foi possível salvar os dados agora.")
          return
        }
        if (dataCliente.comanda) onAtualizado(dataCliente.comanda)
      }
      if (!clientRequestIdRef.current) clientRequestIdRef.current = gerarClientRequestId()
      const r = await fetch(urlEnviarRodada(comanda.id, rodada), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientRequestId: clientRequestIdRef.current, tokenEdicao }) })
      const data = await r.json().catch(() => null)
      if (!r.ok || !data?.ok) { setErroEnviar(data?.error || "Não foi possível enviar agora."); return }
      onEnviado(data.pedidoNumero ?? data.numero, typeof data.pedidoId === "string" ? data.pedidoId : undefined, data.comanda)
    } catch { setErroEnviar("Não foi possível enviar agora. Verifique a conexão.") }
    finally { enviandoRef.current = false; setEnviando(false) }
  }

  const controlesBloqueados = salvandoItens || enviando
  const total = itens.reduce((s, i) => s + i.price * i.qty, 0)
  return (
    <div className="sal-shell">
      <EstiloSalao />
      <div className="sal-revisao-topo sal-sacola-topo">
        {pedidoInicial && identificando
          ? <button type="button" disabled={enviando} onClick={() => setIdentificando(false)}>‹ Voltar à revisão</button>
          : <button type="button" disabled={controlesBloqueados || alteracaoPendente} onClick={() => voltarParaProdutos()}>‹ Voltar ao cardápio</button>}
        <h1>{pedidoInicial && identificando ? "Identificar cliente" : "Revisar pedido"}</h1>
        <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--foreground-secondary)" }}>{identificacaoMesa(comanda)} · {rotuloRodada(rodada)}</p>
      </div>
      <div className="sal-stage-body" style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        {(!pedidoInicial || !identificando) && <div style={{ ...card, display: "grid", gap: 8 }}>
          {itens.map((item, i) => (
            <div key={i} className="sal-revisao-item">
              <div className="sal-figura-item">
                <SalaoArteSacola item={item} />
                <div><strong>{item.name}</strong><DetalhesItemSalao item={item} /><span className="sal-revisao-preco">{money(item.price * item.qty)}</span></div>
              </div>
              <div className="sal-revisao-acoes">
                <button onClick={() => mudarQuantidade(i, -1)} disabled={controlesBloqueados} aria-label={`Diminuir ${item.name}`}>−</button>
                <span>{item.qty}</span>
                <button onClick={() => mudarQuantidade(i, 1)} disabled={controlesBloqueados} aria-label={`Aumentar ${item.name}`}>+</button>
                <button onClick={() => voltarParaProdutos(i)} disabled={controlesBloqueados || alteracaoPendente} aria-label={`Substituir ${item.name}`}>Substituir</button>
                <button onClick={() => removerItem(i)} disabled={controlesBloqueados} aria-label={`Remover ${item.name}`}>Remover</button>
              </div>
            </div>
          ))}
        </div>}
        {alteracaoPendente && salvandoItens && <p role="status" style={{ fontSize: 12.5, margin: 0 }}>Salvando alterações…</p>}
        {erroSalvar && <p role="alert" style={{ fontSize: 12.5, color: "var(--danger)", margin: 0 }}>{erroSalvar}</p>}
        {alteracaoPendente && !salvandoItens && <button onClick={() => void salvar(itens)} style={btnSecundario}>Tentar salvar alterações</button>}
        {(!pedidoInicial || !identificando) && <button onClick={() => voltarParaProdutos()} disabled={controlesBloqueados || alteracaoPendente} style={{ ...btnSecundario, ...(controlesBloqueados || alteracaoPendente ? btnDesabilitado : {}) }}>Adicionar mais itens</button>}
        {pedidoInicial && identificando && <ul aria-label="Itens confirmados" style={{ ...card, margin: 0, paddingLeft: 28 }}>
          {itens.map((item, i) => <li key={i}><span>{item.name}</span>{item.qty > 1 ? ` ×${item.qty}` : ""}</li>)}
        </ul>}
        {(!pedidoInicial || identificando) && <div style={{ ...card, display: "grid", gap: 6 }}>
          <label htmlFor="sal-cliente-final" style={rotulo}>Nome do cliente</label>
          <input id="sal-cliente-final" style={input} placeholder="Ex.: Ana" disabled={enviando} maxLength={80} value={cliente} onChange={(e) => { setCliente(e.target.value); setErroCliente(null) }} />
          <p style={{ margin: 0, fontSize: 12, color: "var(--foreground-muted)" }}>Obrigatório para registrar o pedido.</p>
          {erroCliente && <p role="alert" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--danger)", margin: 0 }}>{erroCliente}</p>}
          {pedidoInicial && <>
            <label htmlFor="sal-mesa-final" style={{ ...rotulo, marginTop: 8 }}>Mesa (opcional)</label>
            <input id="sal-mesa-final" ref={mesaRef} style={input} placeholder="Número da mesa" maxLength={20}
              value={mesa} disabled={enviando} aria-invalid={mesaOcupada} aria-describedby={mesaOcupada ? "sal-mesa-erro" : undefined}
              onChange={(e) => { setMesa(e.target.value); setMesaOcupada(false) }} />
            {mesaOcupada && <div id="sal-mesa-erro" role="alert" style={{ display: "grid", gap: 8 }}>
              <p style={{ margin: 0, color: "var(--danger)", fontSize: 13 }}>Esta mesa já possui uma comanda aberta. Seu pedido foi mantido.</p>
              <button type="button" onClick={() => mesaRef.current?.select()} style={btnSecundario}>Escolher outra mesa</button>
              <button type="button" onClick={() => { setMesa(""); setMesaOcupada(false) }} style={btnSecundario}>Continuar sem mesa</button>
            </div>}
            <label htmlFor="sal-observacao-final" style={{ ...rotulo, marginTop: 8 }}>Observação (opcional)</label>
            <input id="sal-observacao-final" style={input} placeholder="Ex.: servir junto" maxLength={240}
              value={observacao} disabled={enviando} onChange={(e) => setObservacao(e.target.value)} />
          </>}
        </div>}
      </div>
      <div className="sal-action-footer sal-sacola-footer">
        {erroEnviar && <p role="alert" aria-live="assertive" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--danger)", margin: 0 }}>{erroEnviar}</p>}
        <SalaoResumoSacola total={total}>
        {pedidoInicial && !identificando
          ? <button type="button" onClick={() => setIdentificando(true)} disabled={itens.length === 0 || controlesBloqueados || alteracaoPendente} style={{ ...btnPrimario, ...(itens.length === 0 || controlesBloqueados || alteracaoPendente ? btnDesabilitado : {}) }}>Continuar</button>
          : <button onClick={enviarParaCozinha} disabled={itens.length === 0 || controlesBloqueados || alteracaoPendente || cliente.trim().length === 0} style={{ ...btnPrimario, ...(itens.length === 0 || controlesBloqueados || alteracaoPendente || cliente.trim().length === 0 ? btnDesabilitado : {}) }}>{enviando ? "Registrando…" : erroEnviar ? "Tentar novamente" : pedidoInicial ? "Concluir pedido" : "Enviar para cozinha"}</button>}
        </SalaoResumoSacola>
      </div>
    </div>
  )
}

const FILTROS_COMANDAS = [
  ["all", "Todas"], ["waiting", "Aguardando"], ["kitchen", "Na cozinha"], ["served", "Servidas"], ["closed", "Concluídas"],
] as const

type FiltroComanda = typeof FILTROS_COMANDAS[number][0]
type SeloComanda = Exclude<FiltroComanda, "all"> | "draft" | "error" | "unconfirmed"

const ROTULOS_SELO_COMANDA: Record<SeloComanda, string> = {
  waiting: "Aguardando", kitchen: "Na cozinha", served: "Servida", closed: "Concluída", draft: "Rascunho",
  error: "Atenção", unconfirmed: "Atualização pendente",
}

function seloComanda(comanda: Comanda): SeloComanda {
  if (comanda.status === "fechada") return "closed"
  const rodadas = comanda.rodadas ?? []
  const ativa = rodadaAtiva(comanda)
  if (ativa?.status === "falha_envio") return "error"
  if (ativa?.status === "enviando") return "waiting"
  const enviadas = rodadas.filter((r) => r.status === "enviada")
  const validas = enviadas.filter((r) => r.pedidoStatus !== "cancelado")
  if (validas.some((r) => r.pedidoStatus === "novo")) return "waiting"
  if (validas.some((r) => r.pedidoStatus === "em_preparo" || r.pedidoStatus === "saiu_entrega")) return "kitchen"
  if (validas.some((r) => !r.pedidoStatus)) return "unconfirmed"
  if (ativa?.itens.length || !enviadas.length) return "draft"
  if (validas.length && validas.every((r) => r.pedidoStatus === "entregue")) return "served"
  return "error"
}

function correspondeBuscaComanda(comanda: Comanda, busca: string): boolean {
  if (!busca) return true
  const numero = busca.match(/^(?:(mesa|comanda)\s*#?\s*|#\s*)?(\d+)$/u)
  if (numero) {
    const prefixo = numero[1] ?? (busca.startsWith("#") ? "comanda" : undefined)
    const valor = numero[2].replace(/^0+(?=\d)/, "")
    const mesa = comanda.mesa?.trim()
    const ehMesa = !!mesa && /^\d+$/.test(mesa) && mesa.replace(/^0+(?=\d)/, "") === valor
    return (prefixo !== "comanda" && ehMesa) || (prefixo !== "mesa" && String(comanda.numero) === valor)
  }
  const texto = norm([comanda.cliente, comanda.mesa, comanda.complemento, comanda.mesa ? `mesa ${comanda.mesa}` : "", `comanda ${comanda.numero}`].filter(Boolean).join(" "))
  return busca.split(" ").every((palavra) => texto.includes(palavra))
}

function PedidosAbertosList({ comandas, testeDesde, onMostrarNovas, onMostrarTodas, filtro, onFiltrar, busca, onBuscar, onAbrirComanda }: {
  comandas: Comanda[]; testeDesde: number | null; onMostrarNovas: () => void; onMostrarTodas: () => void; filtro: FiltroComanda; onFiltrar: (filtro: FiltroComanda) => void
  busca: string; onBuscar: (busca: string) => void; onAbrirComanda: (id: string) => void
}) {
  const abertas = useMemo(() => {
    return comandas.filter((comanda) => (filtro === "closed" ? comanda.status === "fechada" : comanda.status !== "fechada") && (testeDesde === null || Date.parse(comanda.abertaEm) >= testeDesde))
      .sort((a, b) => prioridadeOrdenacao(a) - prioridadeOrdenacao(b) || new Date(a.abertaEm).getTime() - new Date(b.abertaEm).getTime())
      .map((comanda) => ({ comanda, selo: seloComanda(comanda) }))
  }, [comandas, testeDesde, filtro])
  const buscaNormalizada = norm(busca.trim()).replace(/\s+/g, " ")
  const visiveis = abertas.filter(({ comanda, selo }) => (filtro === "all" || selo === filtro) && correspondeBuscaComanda(comanda, buscaNormalizada))
  return (
    <section className="sl-paridade sl-page sal-comandas" aria-labelledby="sal-comandas-titulo">
      <div className="sl-heading"><h1 id="sal-comandas-titulo">Comandas</h1><p>Abra um bilhete para conferir o pedido.</p></div>
      {testeDesde === null ? <button type="button" className="sal-sec-link" onClick={onMostrarNovas}>Ver só as novas</button>
        : <div className="sal-filtro-teste"><p role="status">Só comandas abertas a partir de agora, nesta aba. A cozinha e o caixa não mudaram.</p>
          <button type="button" className="sal-sec-link" onClick={onMostrarTodas}>Mostrar todas</button></div>}
      {(abertas.length > 0 || busca) && (
        <div className="sl-search sl-comanda-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" maxLength={80} placeholder="Mesa, comanda ou nome" aria-label="Buscar comanda"
            value={busca} onChange={(e) => onBuscar(e.currentTarget.value)} />
        </div>
      )}
      <nav className="sl-filters" aria-label="Filtrar comandas">
        {FILTROS_COMANDAS.map(([id, rotulo]) => {
          const quantidade = id === "closed"
            ? comandas.filter(c => c.status === "fechada" && (testeDesde === null || Date.parse(c.abertaEm) >= testeDesde)).length
            : filtro === "closed"
              ? comandas.filter(c => c.status !== "fechada" && (testeDesde === null || Date.parse(c.abertaEm) >= testeDesde) && (id === "all" || seloComanda(c) === id)).length
              : (id === "all" ? abertas.length : abertas.filter(({ selo }) => selo === id).length)
          return (
            <button key={id} type="button" data-stage={id} className="sl-filter" aria-pressed={filtro === id}
              aria-label={`${rotulo}, ${quantidade} ${quantidade === 1 ? "comanda" : "comandas"}`}
              onClick={() => onFiltrar(id)}>
              <span>{rotulo}</span><strong className="sl-filter-count">{quantidade}</strong>
            </button>
          )
        })}
      </nav>
      {visiveis.length === 0 ? <p role="status" className="sal-comandas-vazio">{buscaNormalizada ? "Nenhuma comanda encontrada." : filtro === "all" ? "Nenhum pedido aberto no momento." : filtro === "closed" ? "Nenhuma comanda concluída." : "Nenhuma comanda neste filtro."}</p>
        : <div className="sl-list">{visiveis.map(({ comanda, selo }) => <ComandaCard key={comanda.id} comanda={comanda} selo={selo} onAbrir={() => onAbrirComanda(comanda.id)} />)}</div>}
      <p className="sl-view-switch"><Link href="/salao/operacao" className="sal-sec-link"><ChefHat size={16} aria-hidden="true" /> Abrir fila da cozinha</Link></p>
    </section>
  )
}

function resumoVisualRodada(r: Rodada): { rotulo: string; orientacao: string | null; cor: string } {
  if (r.status === "falha_envio") return { rotulo: "Falha ao enviar", orientacao: null, cor: "var(--danger)" }
  if (r.status === "enviando") return { rotulo: "Enviando para cozinha", orientacao: null, cor: "var(--foreground-secondary)" }
  if (r.status === "rascunho") return { rotulo: "Montando novo pedido", orientacao: null, cor: "var(--foreground-secondary)" }
  const estado = descreverStatusPedidoSalao(r.pedidoStatus)
  const cor = estado.tom === "perigo" ? "var(--danger)" : estado.tom === "sucesso" ? "var(--success)" : estado.tom === "atencao" ? "var(--attention-text)" : "var(--foreground-secondary)"
  return { rotulo: estado.rotulo, orientacao: estado.orientacao, cor }
}

function ComandaCard({ comanda, selo, onAbrir }: { comanda: Comanda; selo: SeloComanda; onAbrir: () => void }) {
  const rodadas = (comanda.rodadas ?? []).filter((r) => r.status !== "rascunho" || r.itens.length > 0).slice().sort((a, b) => a.numero - b.numero)
  const itens = rodadas.flatMap((r) => r.itens)
  const quantidadeItens = itens.reduce((soma, item) => soma + item.qty, 0)
  const produtos = itens.map((item) => item.name + (item.detail ? ` · ${item.detail}` : "")).join(" • ")
  const resumoEstados = [...new Set(rodadas.map((rodada) => resumoVisualRodada(rodada).rotulo))]
  // Estrutura visual do piloto: identidade, prévia dos itens e rodapé.
  // Itens, contagem, preço e estado são os oficiais, não os exemplos do piloto.
  return (
    <button type="button" onClick={onAbrir} className="sl-comanda">
      <div className="sl-ticket-top">
        <div>
          <small>Comanda #{comanda.numero}</small>
          <strong>{identificacaoCliente(comanda)}</strong>
          <small>{identificacaoMesa(comanda)}</small>
        </div>
        <span className="sl-ticket-stage" data-stage={selo}>{ROTULOS_SELO_COMANDA[selo]}</span>
      </div>
      {quantidadeItens > 0 && <div className="sl-ticket-body">
        <span>{quantidadeItens} {quantidadeItens === 1 ? "item" : "itens"}</span>
        <small className="sl-ticket-preview">{produtos}</small>
      </div>}
      {resumoEstados.length > 0 && <span className="sl-sr">{resumoEstados.map((estado) => <span key={estado}>{estado}</span>)}</span>}
      <div className="sl-ticket-foot">
        <div className="sl-ticket-amount"><small>Total parcial</small><strong>{money(comanda.totalParcial ?? 0)}</strong></div>
        <span className="sl-card-detail"><ReceiptText size={16} aria-hidden="true" /><span>Ver bilhete</span></span>
      </div>
    </button>
  )
}

function DetalhesItemSalao({ item }: { item: ItemApp }) {
  if (!item.detail) return null
  const partes = item.detail.split(/\s+·\s+/)
  return <>{partes.map((parte, i) => {
    const match = item.kind === "pizza" ? /^(bordas?|adiciona(?:is|l))\s*:?\s+(.+)$/iu.exec(parte) : null
    const tipo = match ? (/^borda/i.test(match[1]) ? "bordas" : "adicionais") : null
    return <span className="sal-bilhete-opcoes" key={i}>{tipo && <b data-tipo={tipo}>{tipo === "bordas" ? "Bordas" : "Adicionais"}</b>}{match ? match[2] : parte}</span>
  })}</>
}

function ComandaDetail({ comanda, onVoltar, onAtualizado, onAdicionarItens, onContinuarPedido, onRevisarETentarNovamente, onEditarOficial, edicaoSalva, equipeAutorizada, onExcluirDaTela, onCozinha }: { comanda: Comanda; onVoltar: () => void; onAtualizado: () => void; onAdicionarItens: () => void | Promise<void>; onContinuarPedido: () => void; onRevisarETentarNovamente: () => void; onEditarOficial: (rodadaId: string) => void; edicaoSalva: boolean; equipeAutorizada: boolean; onExcluirDaTela: () => void; onCozinha: (rodadaId: string, status: StatusCozinhaConfirmado) => void }) {
  const rodadas = comanda.rodadas || []
  const [expandidas, setExpandidas] = useState<Set<string>>(() => { const ultima = rodadas[rodadas.length - 1]; return new Set(ultima ? [ultima.id] : []) })
  const [processandoAcao, setProcessandoAcao] = useState(false)
  const [fechando, setFechando] = useState(false)
  const fechandoRef = useRef(false)
  const [recebendo, setRecebendo] = useState(false)
  const painelRecebimentoRef = useRef<HTMLDivElement>(null)
  const botaoReceberRef = useRef<HTMLButtonElement>(null)
  const restaurarFocoReceber = useRef(false)
  const router = useRouter()
  const sessaoExpirada = useCallback(() => router.replace("/salao/login"), [router])
  useEffect(() => {
    if (recebendo) painelRecebimentoRef.current?.focus()
    else if (restaurarFocoReceber.current) { restaurarFocoReceber.current = false; botaoReceberRef.current?.focus() }
  }, [recebendo])
  const fechado = comanda.status === "fechada" && comanda.conta?.status !== "fechando"
  const [confirmarExcluir, setConfirmarExcluir] = useState(false)
  const registrosCancelamento = useCancelamentosSalao(comanda.id,
    !fechado && rodadas.some(r => r.status === "enviada" && r.pedidoStatus === "entregue"))
  const [erroConta, setErroConta] = useState<string | null>(null)
  function alternarExpandido(id: string) { setExpandidas((atual) => { const novo = new Set(atual); if (novo.has(id)) novo.delete(id); else novo.add(id); return novo }) }
  const ativa = rodadaAtiva(comanda)
  const [erroAcao, setErroAcao] = useState("")
  async function acaoPrincipal() {
    if (processandoAcao) return
    setProcessandoAcao(true)
    setErroAcao("")
    try {
      if (!ativa) { await onAdicionarItens(); return }
      if (ativa.status === "falha_envio") onRevisarETentarNovamente()
      if (ativa.status === "rascunho") onContinuarPedido()
    } catch {
      setErroAcao("Não consegui abrir o complemento. Confira a comanda e tente de novo.")
      void onAtualizado()
    } finally { setProcessandoAcao(false) }
  }
  async function pedirConta() {
    if (fechandoRef.current) return
    fechandoRef.current = true
    setFechando(true)
    setErroConta(null)
    try {
      const r = await fetch(`/api/salao/comandas/${encodeURIComponent(comanda.id)}/fechar`, {
        method: "POST", credentials: "same-origin",
      })
      const data = await r.json().catch(() => null)
      if (r.status === 401) { sessaoExpirada(); return }
      if (r.status === 409) {
        // Outro aparelho pode já ter registrado o pagamento. Só leitura aqui:
        // retomada no bilhete usa a forma e o valor que o servidor já guardou.
        const consulta = await fetch(`/api/salao/comandas/${encodeURIComponent(comanda.id)}/pagamento`, {
          cache: "no-store", credentials: "same-origin",
        })
        if (consulta.status === 401) { sessaoExpirada(); return }
        const atual = await consulta.json().catch(() => null)
        const estado = atual?.comanda?.conta?.status
        if (consulta.ok && atual?.ok === true && atual.comanda.id === comanda.id
            && (estado === "conta_solicitada" || estado === "fechando" || estado === "fechada")) {
          setRecebendo(true)
          return
        }
      }
      if (!r.ok || data?.ok !== true) { setErroConta(data?.error || "Não foi possível pedir a conta agora."); return }
      setRecebendo(true)
    } catch { setErroConta("Não foi possível pedir a conta agora. Verifique a conexão.") }
    finally { fechandoRef.current = false; setFechando(false) }
  }
  async function retomarItens() {
    if (fechandoRef.current) return
    fechandoRef.current = true
    setFechando(true)
    setErroConta(null)
    try {
      const r = await fetch(`/api/salao/comandas/${encodeURIComponent(comanda.id)}/conta`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "reabrir" }),
      })
      const data = await r.json().catch(() => null)
      if (!r.ok || data?.ok !== true) { setErroConta(data?.error || "Não consegui liberar a comanda para itens."); return }
      await onAtualizado()
    } catch { setErroConta("Não consegui liberar a comanda para itens. Tente novamente.") }
    finally { fechandoRef.current = false; setFechando(false) }
  }
  const contaAberta = !comanda.conta || comanda.conta.status === "aberta"
  const temRodadaEditavel = rodadas.some(podeEditarRodadaOficial)
  const rodadasAtivas = rodadas.filter(r => r.status === "enviada" && r.pedidoId && r.pedidoStatus !== "cancelado")
  const podeReceber = !fechado && (comanda.conta?.status === "fechando" || (
    comanda.status === "enviada" && !ativa && rodadasAtivas.length > 0 &&
    rodadasAtivas.every(r => r.pedidoStatus === "em_preparo" || r.pedidoStatus === "saiu_entrega" || r.pedidoStatus === "entregue")
  ))
  const rotuloAcao = !ativa ? "Adicionar itens" : ativa.status === "enviando" ? "Enviando para cozinha…" : ativa.status === "falha_envio" ? "Revisar e tentar novamente" : ativa.itens.length ? "Editar pedido" : "Continuar pedido"
  const acaoDesabilitada = processandoAcao || ativa?.status === "enviando"
  return (
    <div className="sal-shell sl-paridade sl-page" data-salao-page="sent">
      <EstiloSalao />
      <div style={{ padding: "14px 16px 10px", borderBottom: "1px solid var(--surface)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between" }}><button onClick={onVoltar} style={{ background: "none", border: "none", color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 800, cursor: "pointer", minHeight: 44 }} disabled={recebendo || fechando}>‹ Voltar às comandas</button></div>
      <main className="sal-bilhete sal-comandas">
        <header className="sl-ticket-heading"><div className="sl-heading"><h1>Bilhete da comanda</h1><p>Comanda #{comanda.numero}</p></div></header>
        <div className="sl-summary">
        <div className="sl-ticket-meta sl-ticket-person">
          <span className="sl-ticket-profile"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.1"/><path d="M5.8 19a6.2 5.3 0 0 1 12.4 0H5.8Z"/></svg></span>
          <div className="sl-ticket-identity"><strong>{identificacaoCliente(comanda)}</strong><span className="sl-ticket-table">{identificacaoMesa(comanda)}</span></div>
          <time className="sl-ticket-registered" dateTime={comanda.abertaEm}>{new Date(comanda.abertaEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}<br />{new Date(comanda.abertaEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time>
        </div>
        <span className="sal-selo" style={{ width: "fit-content" }} data-stage={seloComanda(comanda)}>{ROTULOS_SELO_COMANDA[seloComanda(comanda)]}</span>
        {edicaoSalva && <div role="status" className="sal-registro" style={{ ...card, display: "flex", alignItems: "center", gap: 8, color: "var(--success)" }}>
          <CheckCircle2 size={18} aria-hidden="true" /><strong>Alterações salvas</strong>
        </div>}
        {comanda.observacao && <p style={{ ...card, fontSize: 13, margin: 0 }}><strong>Observação: </strong>{comanda.observacao}</p>}
        {registrosCancelamento.falhou && <button type="button" className="sal-sec-link" onClick={registrosCancelamento.tentarNovamente}>Tentar carregar cancelamentos</button>}
        {rodadas.map((r) => {
          const aberta = expandidas.has(r.id)
          const visual = resumoVisualRodada(r)
          const horario = r.enviadaEm ? new Date(r.enviadaEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : null
          return (
            <section key={r.id} className="sl-round sal-bilhete-rodada">
              <button type="button" onClick={() => alternarExpandido(r.id)} aria-expanded={aberta}
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", minHeight: 44 }}>
                <span style={{ fontSize: 14, fontWeight: 900, color: "var(--foreground)" }}>{rotuloRodada(r)}{horario ? ` · ${horario}` : ""}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: visual.cor }}>{visual.rotulo}</span>
                  {aberta ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                </span>
              </button>
              {!fechado && <SalaoImprimirPedido comandaId={comanda.id} rodada={r} disabled={recebendo || fechando}
                confirmarCozinha={r.pedidoStatus === "novo" || !r.pedidoStatus} onCozinha={status => onCozinha(r.id, status)} />}
              {registrosCancelamento.estado?.canceladas.includes(r.id)
                ? <p role="status" style={{ margin: 0 }}>Cancelamento registrado. Caixa não alterado.</p>
                : registrosCancelamento.estado?.podeRegistrar && r.status === "enviada" && r.pedidoId && r.pedidoStatus !== "cancelado" &&
                  (comanda.status === "fechada" || r.pedidoStatus === "entregue") && !recebendo && !fechando &&
                  <CancelarConcluidoSalao endpoint={registrosCancelamento.endpoint} rodadaId={r.id} onRegistrado={registrosCancelamento.registrar} />}
              {equipeAutorizada && comanda.conta?.status === "aberta" && comanda.status !== "fechada"
                && r.pedidoId && r.status === "enviada" && (r.pedidoStatus === "novo" || r.pedidoStatus === "em_preparo" || r.pedidoStatus === "saiu_entrega")
                && <Link className="sal-sec-link" prefetch={false} href={`/pedidos?pedido=${encodeURIComponent(r.pedidoId)}`}>Cancelar no Atendimento</Link>}
              {aberta && <>
                <ul>{r.itens.map((item, i) => <li key={i} className="sl-lineitem"><div className="sl-item-info"><SalaoArteSacola item={item} /><div><strong>{item.qty}× {item.name}</strong><DetalhesItemSalao item={item} /></div></div><strong>{money(item.price * item.qty)}</strong></li>)}</ul>
                {r.observacao && r.observacao !== comanda.observacao && <p style={{ margin: 0, fontSize: 12 }}><strong>Observação: </strong>{r.observacao}</p>}
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 900, borderTop: "1px solid var(--surface-secondary)", paddingTop: 8 }}><span style={{ color: "var(--foreground-secondary)" }}>Subtotal</span><span>{money(r.subtotal)}</span></div>
                {visual.orientacao && <p style={{ margin: 0, fontSize: 12, color: "var(--foreground-secondary)" }}>{visual.orientacao}</p>}
                {!fechado && podeEditarRodadaOficial(r) && <button type="button" onClick={() => onEditarOficial(r.id)}
                  disabled={processandoAcao || fechando || recebendo} style={btnSecundario}>Editar pedido</button>}


              </>}
            </section>
          )
        })}
        </div>
        {recebendo && <div ref={painelRecebimentoRef} tabIndex={-1}>
          <ReceberContaSalao comandaId={comanda.id} dentroDoBilhete
            onSessaoExpirada={sessaoExpirada}
            onVoltar={() => { restaurarFocoReceber.current = true; setRecebendo(false); onAtualizado() }}
            onFechada={onVoltar}
            onExcluirDaTela={onExcluirDaTela} />
        </div>}
      </main>
      {fechado && !recebendo && <div className="sal-action-footer">
        <strong>Pedido realizado com sucesso</strong>
        {confirmarExcluir
          ? <><p>Este bilhete sai só desta tela. A venda continua registrada no caixa.</p>
              <button type="button" onClick={onExcluirDaTela} style={btnPrimario}>Confirmar exclusão da tela</button>
              <button type="button" onClick={() => setConfirmarExcluir(false)} style={btnSecundario}>Voltar sem excluir</button></>
          : <button type="button" onClick={() => setConfirmarExcluir(true)} style={btnSecundario}>Excluir da tela</button>}
      </div>}
      {!fechado && !recebendo && <div className="sal-action-footer">
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 900 }}><span style={{ color: "var(--foreground-secondary)" }}>Total parcial</span><span>{money(comanda.totalParcial ?? 0)}</span></div>
        {contaAberta && comanda.status !== "fechada" && (ativa || !temRodadaEditavel) && <button onClick={acaoPrincipal} disabled={acaoDesabilitada || fechando} style={{ ...btnPrimario, ...(acaoDesabilitada || fechando ? btnDesabilitado : {}) }}>{rotuloAcao}</button>}
        {comanda.conta?.status === "conta_solicitada" && <button type="button" onClick={retomarItens} disabled={fechando} style={btnSecundario}>Reabrir para adicionar itens</button>}
        {erroAcao && <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{erroAcao}</p>}
        {erroConta && <p role="alert" aria-live="assertive" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--danger)", margin: 0, textAlign: "center" }}>{erroConta}</p>}
        {podeReceber && <button ref={botaoReceberRef} onClick={pedirConta} disabled={fechando || processandoAcao} className="sl-button sl-receive-button"
          style={{ ...btnSecundario, ...(fechando || processandoAcao ? btnDesabilitado : {}) }}>
          <Coins size={17} aria-hidden="true" />
          {fechando ? "Preparando conta…" : "Receber pagamento"}
        </button>}
      </div>}
    </div>
  )
}


function podeEditarRodadaOficial(rodada: Rodada): boolean {
  return rodada.edicaoOficialDisponivel === true && rodada.status === "enviada"
    && rodada.pedidoStatus === "novo" && !!rodada.pedidoId
}
