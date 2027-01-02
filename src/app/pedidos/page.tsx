"use client"
import MapaEntregasAtendimento, { useMapaEntregasAtendimento } from "./MapaEntregasAtendimento";
import { PAGAMENTO_SALAO_EM_ABERTO } from "@/lib/salaoCozinhaAutomatica"
import { COR_CANCELADO } from "@/lib/corCancelado"
import { useEffect, useEffectEvent, useState, useRef, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import { leituraComPrazo } from "./leituraComPrazo"
import { MapPinned, ReceiptText, X } from "lucide-react"
import Link from "next/link"
import Image from "next/image"
import { menuIllustration } from "@/app/cardapio/menuIllustrations"
import type { PedidoSnapshotItem } from "@/lib/pedidoSnapshot"
import ConfirmDialog from '@/components/ConfirmDialog'
import { useDialogA11y } from '@/components/useDialogA11y'
import PanelShell from "@/components/PanelShell"
import {
  calcularIntervaloPorIdade,
  aplicarJitter,
  PIX_AUTO_CHECK_INTERVAL_SEM_PENDENTE_MS,
} from "@/lib/pixAutoCheckConfig"
import LimpezaOperacionalGate, { limpezaOperacionalAtiva } from "@/components/LimpezaOperacionalPainel"
import NovoPedidoManual from "./NovoPedidoManual"
import { BuscaHistoricoPedidos, buscaLocalDeSalao } from "./BuscaHistoricoPedidos"
import { SeloPremio } from "./SeloPremio"
import { premioDoPedido, type PedidoComPremio } from "@/lib/premioDoPedido"
import stylesAcessoSalao from "./acesso-salao.module.css"
import ControleWhatsAppPedidos from "./ControleWhatsAppPedidos"
import RoboNovoModal from "@/components/RoboNovoModal"
import AtualizacaoAutomatica from "@/components/AtualizacaoAutomatica"
import { PainelPacote } from "@/lib/chefbot-pacote/integracao/ui/PainelPacote"
import ResumoOperacionalPedido, { MarcasPagamentoPedido, rotuloReservaMotoboy } from "./ResumoOperacionalPedido"
import { adaptarCardapioParaMontagem, type MenuManual } from "@/lib/montagemManual"
import {
  LIMIAR_ENTREGA_MIN,
  idadeDaEtapaMinutos,
  type Pendencia,
  type OpcaoResolucao,
  type RegistroLimpeza,
} from "@/lib/limpezaOperacionalPedidos"
import { estadoVistoDoPedido, pixPendenteParaAceite, PROXIMA_ETAPA_ATENDIMENTO, type PedidoEstadoVisto } from "@/lib/pedidoAcaoAtendente"
import { mapearFamiliasVisiveis, selecionarPedidosPainel, selecionarProximaAcaoFamilia } from "@/lib/pedidoComandaPainel"
import { iniciarPollingVisivel } from "@/lib/pollingVisivel"
import { ESCALONAMENTO_TTL_MS, ehApenasPedidoDeAtendimento } from "@/lib/escalonamento"
import { chaveExpedienteOperacional } from "@/lib/expedienteOperacional"
import { calcularMediaPreparoMinutos, contarPedidosOperacionais, contarPizzasVendidas } from "@/lib/pedidosMetricas"
import { entregadoresPreviaFicticia, pedidosPainelPreviaFicticia, previaFicticiaLocalNaUrlAtual } from "@/lib/previaFicticiaLocal"
import {
  interpretarRespostaPedidos,
  MENSAGEM_FALHA_CARGA_PEDIDOS,
  type ResultadoCargaPedidos,
} from "@/lib/pedidosPainelCarga"

function whatsappLink(telefoneBruto: string, mensagem?: string): string {
  let numero = (telefoneBruto || "").replace(/\D/g, "")
  if (numero && !numero.startsWith("55")) numero = "55" + numero
  const texto = mensagem ? `?text=${encodeURIComponent(mensagem)}` : ""
  return `https://wa.me/${numero}${texto}`
}

type Status = "novo" | "em_preparo" | "saiu_entrega" | "entregue" | "cancelado"
type FiltroPedidos = Status | "todos" | "tempo_real" | "arquivados"
type Pedido = PedidoComPremio & {
  id: string
  numero?: number
  cliente: string
  telefone: string
  itens: string[]
  total: number
  status: Status
  horario: string
  data?: string
  endereco: string
  escalonado?: boolean
  horarioEscalonado?: number
  cancelamentoSolicitado?: boolean
  observacao?: string
  pagamento?: string
  troco?: string
  pixConfirmado?: boolean
  // Marca real de dinheiro/cartão recebidos (Lucas, 2027-01-01), gravada
  // por /api/orders/receber-pagamento. Sem ela, é "ao receber".
  dinheiroRecebidoEm?: string
  cartaoRecebidoEm?: string
  pix?: {
    status?: string
    confirmadoPor?: string
    confirmadoEm?: string
    confirmadoPorNome?: string
    valorEsperado?: number
    evidencia?: { motivos?: string[] }
    provider?: string
    providerPaymentId?: string
    criadoEm?: string
  }
  tipoEntrega?: string
  horarioInicio?: string
  horarioEntrega?: string
  preparoIniciadoEm?: string
  preparoConcluidoEm?: string
  pizzasCount?: number
  snapshotOficial?: {
    itens?: Array<Partial<PedidoSnapshotItem>>
  }
  bairro?: string
  taxaEntrega?: number
  reservaCozinhaEm?: string
  saidaSemPino?: true
  entregador?: { nome?: string }
  referencia?: string
  isArchived?: boolean
  archivedAt?: string
  archivedBy?: string
  archivedReason?: string
  origem?: string
  // Metadados SOMENTE de apresentação, derivados no GET /api/orders a partir
  // dos pedidoIds oficiais gravados na própria comanda. Nunca controlam preço,
  // pagamento, impressão ou status individual das rodadas.
  comandaId?: string
  comandaNumero?: number
  rodadaNumero?: number
  comandaMesa?: string
  comandaComplemento?: string
  // Edição de pedido pelo cliente antes da aceitação (ver AGENTS.md).
  editStatus?: "none" | "editing" | "edited"
  editExpiresAt?: string
  changesSummary?: string[]
  // Limpeza operacional (ver src/lib/limpezaOperacionalPedidos.ts).
  statusAtualizadoEm?: string
  limpezaOperacional?: RegistroLimpeza
}

function pedidoPrecisaAtualizacaoTemporal(
  pedido: Pick<Pedido, "editStatus" | "editExpiresAt" | "escalonado" | "horarioEscalonado">,
  agora: number,
): boolean {
  if (pedido.editStatus === "editing" && pedido.editExpiresAt) {
    const expiraEm = Date.parse(pedido.editExpiresAt)
    if (Number.isFinite(expiraEm) && expiraEm <= agora) return true
  }
  return Boolean(
    pedido.escalonado &&
    pedido.horarioEscalonado &&
    agora - pedido.horarioEscalonado >= ESCALONAMENTO_TTL_MS
  )
}

type SessaoAtiva = {
  phone: string
  telefone?: string
  ultimaTs?: number
  lastMessageAt?: string | number
  updatedAt?: string | number
  timestamp?: string | number
  createdAt?: string | number
  novaMsgManual?: boolean
  manual?: boolean
  postOrderPriority?: boolean
  conversationAlert?: boolean
  customerName?: string
  lastDigits?: string
  ultimaMensagem?: string
  stepLabel?: string
  step: string
  cart?: string[]
  resumoRapido?: {
    cliente?: string
    itens: string[]
    total: number
    pendencias: string[]
  }
}

type Entregador = { id: string; nome: string; telefone: string; ativo: boolean }

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>
}

type WakeLockSentinelCompat = { release: () => Promise<void> }
type NavigatorCompat = Navigator & {
  setAppBadge?: (conteudo?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
  wakeLock?: { request: (tipo: "screen") => Promise<WakeLockSentinelCompat> }
}
type ScreenOrientationCompat = ScreenOrientation & {
  lock?: (orientacao: "portrait") => Promise<void>
}
type WindowAudioCompat = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext
}

const FILTROS_PEDIDOS: readonly FiltroPedidos[] = [
  "novo",
  "em_preparo",
  "saiu_entrega",
  "entregue",
  "cancelado",
  "todos",
  "tempo_real",
  "arquivados",
]

function isFiltroPedidos(valor: string | null): valor is FiltroPedidos {
  return valor !== null && FILTROS_PEDIDOS.includes(valor as FiltroPedidos)
}

function lerFiltroInicial(): FiltroPedidos {
  if (typeof window === "undefined") return "novo"
  const filtro = new URLSearchParams(window.location.search).get("filtro")
  return isFiltroPedidos(filtro) ? filtro : "novo"
}

function lerMuteInicial(): boolean {
  if (typeof window === "undefined") return false
  return localStorage.getItem("chefebot-mute") === "true"
}

function lerConversasVistas(): Record<string, number> {
  if (typeof window === "undefined") return {}
  try {
    const raw = localStorage.getItem("tempoRealSeenConversas")
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((item): item is [string, number] => typeof item[1] === "number"),
    )
  } catch {
    return {}
  }
}

function agoraEmMs(): number {
  return Date.now()
}

function Row({ label, value, missing }: { label: string; value: string; missing?: boolean }) {
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
      <span style={{ fontSize: 11, fontWeight: 800, color: "var(--foreground-muted)", minWidth: 72, flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 700, color: missing ? "var(--danger)" : "var(--foreground-secondary)" }}>{value || "—"}</span>
    </div>
  )
}

function DetalheDadoRow({ label, value, missing }: { label: string; value: string; missing?: boolean }) {
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
      <span style={{ fontSize: 11, fontWeight: 800, color: "var(--foreground-muted)", minWidth: 72, flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 700, color: missing ? "var(--danger)" : "var(--foreground-secondary)" }}>{value || "—"}</span>
    </div>
  )
}

function pedidoEmEdicao(p: Pick<Pedido, "editStatus" | "editExpiresAt">): boolean {
  if (p.editStatus !== "editing") return false
  if (!p.editExpiresAt) return false
  return new Date(p.editExpiresAt).getTime() > Date.now()
}
function pedidoFoiEditado(p: Pick<Pedido, "editStatus">): boolean {
  return p.editStatus === "edited"
}

// Cadência adaptativa da auto-verificação de Pix Mercado Pago (Guardião Pix
// — evolução do Nível 6.4). Todos os números vêm de pixAutoCheckConfig.ts —
// nenhum valor mágico aqui. 0-2min: intervalo inicial configurável (10s por
// padrão); 2-5min: 20s; acima de 5min: 30s; sem nenhum Pix MP pendente: 2min.

function ReservaMotoboyDetalhe({ pedido, semPino }: { pedido: Pedido; semPino: boolean }) {
  const rotulo = rotuloReservaMotoboy(pedido)
  if (pedido.saidaSemPino && pedido.status === "saiu_entrega") {
    return <span style={{ fontSize: 12, color: "var(--info)", fontWeight: 750 }}>Em rota pelo endereço, cliente no mapa aguardando localização</span>
  }
  // Saiu sem motoboy acionado: o cliente abre o mapa com a rota até a casa dele.
  if (pedido.status === "saiu_entrega" && !pedido.entregador?.nome && !isPedidoRetirada(pedido) && !isPedidoDineIn(pedido)) {
    return <span style={{ fontSize: 12, color: "var(--info)", fontWeight: 750 }}>Saiu sem motoboy acionado, cliente no mapa aguardando localização</span>
  }
  if (semPino && (pedido.status === "em_preparo" || pedido.status === "saiu_entrega")) {
    return <span style={{ fontSize: 12, color: "var(--attention-text)", fontWeight: 750 }}>Pino a confirmar. O pedido precisa de um ponto válido no mapa para iniciar a rota.</span>
  }
  return rotulo ? <span style={{ fontSize: 12, color: "var(--info)", fontWeight: 750 }}>{rotulo} · Aguardando saída</span> : null
}

const NEXT_STATUS = PROXIMA_ETAPA_ATENDIMENTO
const ACTION_LABEL: Record<Status, string> = {
  novo: "Começar a fazer", em_preparo: "Saiu para entrega", saiu_entrega: "Confirmar entrega", entregue: "", cancelado: "",
}
function isPedidoDineIn(p: Pick<Pedido, "tipoEntrega" | "endereco">): boolean {
  return p.tipoEntrega === "dine_in" || p.endereco === "Consumo no local"
}
function isPedidoRetirada(p: Pick<Pedido, "tipoEntrega" | "endereco">): boolean {
  return !isPedidoDineIn(p) && (!p.tipoEntrega || p.tipoEntrega === "pickup" || p.tipoEntrega === "retirada" || p.endereco === "Retirada na loja")
}
// Origem da confirmação do Pix (auditoria). Pedidos antigos sem pix.confirmadoPor
// caem no rótulo genérico de sempre.
function labelPixConfirmado(p: Pick<Pedido, "pix">): string {
  const por = p.pix?.confirmadoPor
  if (por === "comprovante") return "✓ validado por comprovante"
  if (por === "webhook") return "✓ confirmado pelo banco"
  if (por === "manual") return "✓ confirmado manualmente"
  return "✓ confirmado"
}
// Etapa 2E: comprovante avaliado por avaliarEvidenciaPix sem evidencia forte o
// suficiente para aprovacao automatica. Nao aparece pixConfirmado — fica pendente
// de conferencia manual pela Kellyne.
function labelPixRevisaoOuSuspeito(p: Pick<Pedido, "pix">): string | null {
  if (p.pix?.status === "em_revisao") return "🔍 Pix em revisão"
  if (p.pix?.status === "suspeito") return "⚠️ Pix suspeito"
  return null
}
function motivoResumidoPix(p: Pick<Pedido, "pix">): string | undefined {
  return p.pix?.evidencia?.motivos?.[0]
}
// Reaproveita dados já existentes (status em_revisao/suspeito/comprovante_recebido
// ou qualquer evidência já registrada pelo bot) para sinalizar "comprovante
// recebido, mas ainda não validado" — não é um estado novo, só uma leitura
// diferente do mesmo pix.status/pix.evidencia que já existe hoje.
function pixTemComprovanteNaoValidado(p: Pick<Pedido, "pix" | "pixConfirmado">): boolean {
  if (p.pixConfirmado) return false
  const status = p.pix?.status
  if (status === "em_revisao" || status === "suspeito" || status === "comprovante_recebido") return true
  const ev = p.pix?.evidencia
  return !!(ev && ev.motivos?.length)
}
function formatarValorReais(v?: number): string {
  return typeof v === "number" && Number.isFinite(v) ? `R$ ${v.toFixed(2).replace(".", ",")}` : "—"
}
function formatarDataHoraBR(iso?: string): string {
  if (!iso) return "—"
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return "—"
    const data = d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
    const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })
    return `${data} às ${hora}`
  } catch { return "—" }
}
// Mesmo critério de elegibilidade usado no backend (elegivelParaReconciliacao
// em mercadoPagoReconciliacao.ts) — só para decidir a cadência da
// auto-verificação (Nível 6.4), nunca para confirmar nada aqui no frontend.
function temPixMercadoPagoPendente(lista: Pick<Pedido, "pix" | "pixConfirmado">[]): boolean {
  return lista.some(p =>
    p.pix?.provider === "mercadopago" &&
    !!p.pix?.providerPaymentId &&
    p.pix?.status !== "confirmado" &&
    p.pixConfirmado !== true
  )
}
function pixMercadoPagoPendentes(lista: Pick<Pedido, "pix" | "pixConfirmado">[]): Pick<Pedido, "pix" | "pixConfirmado">[] {
  return lista.filter(p =>
    p.pix?.provider === "mercadopago" &&
    !!p.pix?.providerPaymentId &&
    p.pix?.status !== "confirmado" &&
    p.pixConfirmado !== true
  )
}
// Próximo intervalo da auto-verificação (Guardião Pix): entre todos os Pix
// Mercado Pago ainda pendentes, usa o intervalo do MAIS URGENTE (o mais
// jovem), calculado por calcularIntervaloPorIdade (mesma cadência de
// pixAutoCheckConfig.ts usada pelo backend). Pedidos legados sem
// pix.criadoEm (criados antes desta mudança) usam a camada intermediária
// (20s) — nem tão agressivo quanto assumir "recém-criado", nem tão lento
// quanto o piso de 30s, já que não há como saber a idade real.
function calcularProximoIntervaloAutoVerificacaoPix(lista: Pick<Pedido, "pix" | "pixConfirmado">[], agora: number): number {
  const pendentes = pixMercadoPagoPendentes(lista)
  if (pendentes.length === 0) return PIX_AUTO_CHECK_INTERVAL_SEM_PENDENTE_MS

  const intervalos = pendentes.map(p => {
    const criadoEm = p.pix?.criadoEm
    if (!criadoEm) return 20_000
    const criado = new Date(criadoEm).getTime()
    if (!Number.isFinite(criado)) return 20_000
    return calcularIntervaloPorIdade(Math.max(0, agora - criado))
  })
  return aplicarJitter(Math.min(...intervalos))
}
function getActionLabel(p: Pedido): string {
  if (p.status === "em_preparo") {
    if (isPedidoDineIn(p)) return "Pronto para servir"
    if (isPedidoRetirada(p)) return "Pronto para retirada"
  }
  if (p.status === "saiu_entrega") {
    if (isPedidoDineIn(p)) return "Pedido servido"
    if (isPedidoRetirada(p)) return "Cliente retirou"
  }
  return ACTION_LABEL[p.status]
}
function getStatusLabel(p: Pedido): string {
  if (p.status === "saiu_entrega") {
    if (isPedidoDineIn(p)) return "Pronto para servir"
    if (isPedidoRetirada(p)) return "Pronto para retirada"
  }
  return STATUS_COLOR[p.status].label
}
const STATUS_OPTS: { value: Status; label: string }[] = [
  { value: "novo", label: "Novo" },
  { value: "em_preparo", label: "Fazendo" },
  { value: "saiu_entrega", label: "Na rua" },
  { value: "entregue", label: "Entregue" },
  { value: "cancelado", label: "Cancelado" },
]

const STATUS_COLOR: Record<Status, { accent: string; accentSoft: string; accentBg: string; accentBorder: string; cardBg: string; cardBorder: string; glow: string; btnBg: string; btnFg: string; label: string }> = {
  novo:         { accent: "var(--primary)", accentSoft: "var(--primary)", accentBg: "color-mix(in srgb, var(--primary) 15%, transparent)", accentBorder: "color-mix(in srgb, var(--primary) 50%, transparent)",  cardBg: "linear-gradient(180deg,color-mix(in srgb, var(--primary) 12%, transparent),color-mix(in srgb, var(--primary) 2%, transparent) 30%,var(--background) 65%)", cardBorder: "1.5px solid color-mix(in srgb, var(--primary) 55%, transparent)",  glow: "cbGlowO", btnBg: "linear-gradient(180deg,var(--primary),var(--primary))", btnFg: "var(--foreground)",    label: "Novo" },
  em_preparo:   { accent: "var(--primary)", accentSoft: "var(--primary)", accentBg: "color-mix(in srgb, var(--primary) 12%, transparent)", accentBorder: "color-mix(in srgb, var(--primary) 45%, transparent)", cardBg: "linear-gradient(180deg,color-mix(in srgb, var(--primary) 10%, transparent),color-mix(in srgb, var(--primary) 2%, transparent) 30%,var(--background) 65%)",  cardBorder: "1.5px solid color-mix(in srgb, var(--primary) 40%, transparent)",  glow: "cbGlowY", btnBg: "var(--primary)",                              btnFg: "var(--background)", label: "Fazendo" },
  saiu_entrega: { accent: "var(--info)", accentSoft: "var(--info)", accentBg: "color-mix(in srgb, var(--info) 12%, transparent)",  accentBorder: "color-mix(in srgb, var(--info) 45%, transparent)",  cardBg: "linear-gradient(180deg,color-mix(in srgb, var(--info) 10%, transparent),color-mix(in srgb, var(--info) 2%, transparent) 30%,var(--info-soft) 65%)",  cardBorder: "1.5px solid color-mix(in srgb, var(--info) 40%, transparent)",  glow: "cbGlowB", btnBg: "var(--info)",                              btnFg: "var(--background)", label: "Na rua" },
  entregue:     { accent: "var(--success)", accentSoft: "var(--success)", accentBg: "color-mix(in srgb, var(--success) 12%, transparent)",   accentBorder: "color-mix(in srgb, var(--success) 40%, transparent)",    cardBg: "linear-gradient(180deg,color-mix(in srgb, var(--success) 10%, transparent),color-mix(in srgb, var(--success) 2%, transparent) 30%,var(--success-soft) 65%)",    cardBorder: "1.5px solid color-mix(in srgb, var(--success) 35%, transparent)",  glow: "cbGlowG", btnBg: "var(--success)",                              btnFg: "var(--background)", label: "Entregue" },
  // Cancelado é informação, não alarme: vermelho suave da regra comum.
  cancelado:    { accent: COR_CANCELADO.texto, accentSoft: COR_CANCELADO.texto, accentBg: COR_CANCELADO.fundo, accentBorder: COR_CANCELADO.borda, cardBg: COR_CANCELADO.fundo, cardBorder: `1.5px solid ${COR_CANCELADO.borda}`, glow: "cbGlowR", btnBg: "var(--danger)", btnFg: "var(--foreground)", label: "Cancelado" },
}

function getItemIcon(item: string): string {
  const n = item.toLowerCase()
  if (n.includes("pizza") || n.includes("calabresa") || n.includes("mussarela") || (n.includes("frango") && n.includes("pizza"))) return "🍕"
  if (n.includes("hambur") || n.includes("x-burg") || n.includes("xburg") || n.includes("lanche") || n.includes("hot dog") || n.includes("cachorro")) return "🍔"
  if (n.includes("coca") || n.includes("pepsi") || n.includes("refri") || n.includes("guaraná") || n.includes("guarana") || n.includes("fanta") || n.includes("sprite") || n.includes("bebida")) return "🥤"
  if (n.includes("suco") || n.includes("vitamina") || n.includes("açaí") || n.includes("acai") || n.includes("smoothie")) return "🧃"
  if (n.includes("massa") || n.includes("macarr") || n.includes("espaguete") || n.includes("lasanha") || n.includes("nhoque")) return "🍝"
  if (n.includes("frango") || n.includes("porção") || n.includes("porcao") || n.includes("asa") || n.includes("coxinha")) return "🍗"
  if (n.includes("batata") || n.includes("frita")) return "🍟"
  if (n.includes("calzone")) return "🥙"
  if (n.includes("sobremesa") || n.includes("torta") || n.includes("bolo") || n.includes("doce") || n.includes("pudim")) return "🍰"
  if (n.includes("agua") || n.includes("água") || n.includes("mineral")) return "💧"
  return "🍽️"
}

function getUserInfo(): { name: string; role: string } | null {
  if (typeof document === "undefined") return null
  try {
    const cookies = document.cookie.split(";")
    for (const c of cookies) {
      const trimmed = c.trim()
      if (trimmed.startsWith("auth-user=")) {
        const raw = trimmed.substring("auth-user=".length)
        let decoded = raw
        try { decoded = decodeURIComponent(raw) } catch {}
        return JSON.parse(decoded)
      }
    }
  } catch {}
  return null
}

function tempoDesde(horario: string, horarioInicio?: string, now?: number): number {
  try {
    const base = horarioInicio || horario
    const [h, m] = base.split(":").map(Number)
    const agora = now ? new Date(now) : new Date()
    const t = new Date(agora); t.setHours(h, m, 0, 0)
    return Math.max(0, Math.floor((agora.getTime() - t.getTime()) / 60000))
  } catch { return 0 }
}

function timerDash(mins: number, meta: number = 40): { dash: number; color: string } {
  const CIRC = 131.9
  const progress = Math.min(mins / meta, 1)
  const color = progress < 0.5 ? "var(--success)" : progress < 0.85 ? "var(--primary)" : "var(--danger)"
  return { dash: CIRC * (1 - progress), color }
}

function parseHybridPayment(pagamento: string): { metodo: string; valor: number }[] | null {
  if (!pagamento || !pagamento.includes("+")) return null
  const partes = pagamento.split("+").map(s => s.trim())
  const resultado: { metodo: string; valor: number }[] = []
  for (const parte of partes) {
    const match = parte.match(/^(.+?)\s*\(R\$\s*([\d,.]+)\)$/)
    if (!match) return null
    const metodo = match[1].trim()
    const valor = parseFloat(match[2].replace(".", "").replace(",", "."))
    resultado.push({ metodo, valor })
  }
  return resultado.length >= 2 ? resultado : null
}

function imprimirPedidoSilencioso(id: string) {
  if (typeof window === "undefined") return

  const iframe = document.createElement("iframe")
  iframe.src = `/pedidos/${id}/imprimir?auto=1&embedded=1`
  iframe.style.position = "fixed"
  iframe.style.right = "0"
  iframe.style.bottom = "0"
  iframe.style.width = "0"
  iframe.style.height = "0"
  iframe.style.border = "0"
  iframe.style.opacity = "0"
  iframe.setAttribute("aria-hidden", "true")

  document.body.appendChild(iframe)

  const remover = () => {
    setTimeout(() => {
      try { iframe.remove() } catch {}
    }, 1000)
  }

  iframe.onload = () => {
    try {
      iframe.contentWindow?.addEventListener("afterprint", remover)
    } catch {}
  }

  setTimeout(remover, 30000)
}

const consultaDesktopPedidos = "(min-width: 1024px)"
const desktopPedidos = () => typeof window.matchMedia === "function" && window.matchMedia(consultaDesktopPedidos).matches
const inscreverDesktopPedidos = (atualizar: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {}
  const consulta = window.matchMedia(consultaDesktopPedidos)
  consulta.addEventListener?.("change", atualizar)
  return () => consulta.removeEventListener?.("change", atualizar)
}
const escritorioNaoConfirmado = () => false

export default function PedidosPage() {
  // Prévia fictícia local/dev (Lucas): ?previa=ficticia mostra o painel com
  // pedidos de mentira, sem login. Em produção é sempre falso: /api/orders
  // continua exigindo login e redirecionando para /login como antes.
  const [previaFicticia] = useState(() => previaFicticiaLocalNaUrlAtual())
  const mapaEntregasHabilitado = useMapaEntregasAtendimento()
  const mostraMapa = useSyncExternalStore(inscreverDesktopPedidos, desktopPedidos, escritorioNaoConfirmado)
  const [semPinoNoMapa,setSemPinoNoMapa] = useState<readonly string[]>([])
  const router = useRouter()
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [roboNovo, setRoboNovo] = useState<boolean | null>(null)
  const roboNovoRef = useRef<boolean | null>(null)
  const aoSaberRoboNovo = (ativo: boolean) => { setRoboNovo(ativo); roboNovoRef.current = ativo }
  const [filtro, setFiltro] = useState<Status | "todos" | "tempo_real" | "arquivados">("novo")
  const [sessoes, setSessoes] = useState<SessaoAtiva[]>([])
  // Visto-até por telefone: guarda o timestamp da última mensagem que a Kellyne
  // já viu. "Visto" é por timestamp, não só por telefone — assim uma NOVA mensagem
  // no mesmo telefone (ts maior) volta a destacar mesmo após a conversa ter sido aberta.
  const [seenConversas, setSeenConversas] = useState<Record<string, number>>({})
  // Fonte única de verdade: usada tanto no sort (subir ao topo) quanto no
  // render do badge verde. Garante que "sobe" e "mostra bolinha" nunca divirjam.
  const getPhoneKey = (s: SessaoAtiva) => s.phone || s.telefone || ""
  const getSessaoTs = (s: SessaoAtiva) => {
    const raw =
      s.ultimaTs ?? s.lastMessageAt ?? s.updatedAt ?? s.timestamp ?? s.createdAt ?? 0
    if (typeof raw === "number") return raw
    const parsed = Date.parse(raw)
    return Number.isNaN(parsed) ? 0 : parsed
  }
  const temNovaMsgNaoVista = (s: SessaoAtiva) => {
    const ultimaTs = getSessaoTs(s)
    const vistoAte = seenConversas[getPhoneKey(s)] ?? 0
    return Boolean(s.novaMsgManual && ultimaTs > vistoAte)
  }
  // Marca a conversa como vista até o ts atual da sessão (e persiste em localStorage).
  // Idempotente: se nada novo a marcar, devolve o estado anterior (sem re-render/loop).
  const marcarConversaComoVista = (s: SessaoAtiva) => {
    const phone = getPhoneKey(s)
    if (!phone) return
    const ts = getSessaoTs(s)
    setSeenConversas(prev => {
      const atual = prev[phone] ?? 0
      if (ts <= atual) return prev
      const next = { ...prev, [phone]: ts }
      try { localStorage.setItem("tempoRealSeenConversas", JSON.stringify(next)) } catch {}
      return next
    })
  }
  const [assumindoSessao, setAssumindoSessao] = useState<string | null>(null)
  const [devolvendoSessaoBot, setDevolvendoSessaoBot] = useState<string | null>(null)
  const [revivendoConversa, setRevivendoConversa] = useState<string | null>(null)
  const [mensagemHumana, setMensagemHumana] = useState<Record<string, string>>({})
  const [enviandoMensagem, setEnviandoMensagem] = useState<string | null>(null)
  const [erroEnvioMensagem, setErroEnvioMensagem] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  // Falha EXPLÍCITA da carga de pedidos. Enquanto isto for null a tela se
  // comporta como sempre; quando é preenchido, o atendente vê que o
  // problema é de ACESSO aos pedidos — nunca "não há pedidos".
  const [erroCarga, setErroCarga] = useState<Extract<ResultadoCargaPedidos<never>, { tipo: "erro" }> | null>(null)
  const [jaCarregouPedidos, setJaCarregouPedidos] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [userName, setUserName] = useState("Kellyne")
  const [atualizando, setAtualizando] = useState<ReadonlySet<string>>(() => new Set())
  const atualizandoRef = useRef(new Set<string>())
  const [_manuais, setManuais] = useState<Record<string, boolean>>({})
  const [detailId, setDetailId] = useState<string | null>(null)
  const [busca, setBusca] = useState("")
  // A busca global acha também o que já saiu da lista ativa. Esse bilhete é
  // carregado à parte, só para consulta, e vale enquanto a mesma busca estiver
  // na tela; o detailId continua restrito aos pedidos ativos.
  const buscaGlobal = !previaFicticia && filtro !== "tempo_real" && !!busca.trim() && !buscaLocalDeSalao(busca)
  const [consultaBilhete, setConsultaBilhete] = useState<{ id: string; busca: string; pedido?: Pedido; erro?: string } | null>(null)
  const bilheteConsultado = buscaGlobal && consultaBilhete?.busca === busca.trim() ? consultaBilhete : null
  const fecharDetalhe = () => { setConsultaBilhete(null); setDetailId(null) }
  const pedidoVinculadoRef = useRef<string | null>(null)
  const filtroDetalheAutomaticoRef = useRef<FiltroPedidos | null>(null)
  const [avisoPedidoVinculado, setAvisoPedidoVinculado] = useState(false)
  // ESC/armadilha de foco na sacola de detalhe do pedido (mobile). O
  // conteúdo é de LEITURA primeiro (status, itens, pagamento) e só depois
  // ação — focoNoContainer evita que o foco pule direto para o 1º botão
  // condicional (ex.: "VERIFICAR PAGAMENTO") antes do atendente ler o resto.
  // travarScroll:false porque este mesmo estado também controla o <aside>
  // inline do desktop (cb-detail-col, não é overlay — ver comentário perto
  // do bottom sheet abaixo); nele travar o scroll do body impedia rolar até
  // o fim do bilhete. O bottom sheet do mobile (que é overlay de verdade)
  // trava o scroll por CSS logo abaixo, só em telas < 768px.
  const detalheRef = useDialogA11y(!!detailId || !!bilheteConsultado, fecharDetalhe, { focoNoContainer: true, travarScroll: false })
  const [cardUrgenciaFechado, setCardUrgenciaFechado] = useState(false)
  const [toast, setToast] = useState<{ text: string; expires: number; erro?: boolean } | null>(null)
  const [now, setNow] = useState(0)
  const [leavingId, setLeavingId] = useState<string | null>(null)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showInstallBanner, setShowInstallBanner] = useState(false)
  const [flashId, setFlashId] = useState<string | null>(null)
  const [entregadores, setEntregadores] = useState<{ estado: "carregando" | "pronto" | "erro" | "demorou"; lista: Entregador[]; pinoPendente?: boolean }>({ estado: "carregando", lista: [] })
  const consultaEntregadores = useRef<AbortController | null>(null)
  useEffect(() => () => consultaEntregadores.current?.abort(), [])
  const [reconciliandoPix, setReconciliandoPix] = useState(false)
  const reconciliandoPixRef = useRef(false)
  const [ultimaVerificacaoPix, setUltimaVerificacaoPix] = useState("")
  const [modalEntrega, setModalEntrega] = useState<{pedidoId: string; proxStatus: Status; estadoVisto: PedidoEstadoVisto; modo?: "avancar"; limpeza?: { motivo: Pendencia["motivo"]; acao: OpcaoResolucao["acao"] }} | null>(null)
  function fecharEscolhaEntregador() {
    if (modalEntrega && atualizandoRef.current.has(modalEntrega.pedidoId)) return
    consultaEntregadores.current?.abort()
    consultaEntregadores.current = null
    setModalEntrega(null)
  }

  // ESC/armadilha de foco: selecionar entregador é uma lista de escolha
  // única, então o foco inicial no 1º nome (padrão do hook) já é o
  // comportamento certo — o atendente pode confirmar com Enter direto.
  const modalEntregaRef = useDialogA11y(!!modalEntrega, () => fecharEscolhaEntregador(), { focoNoContainer: true })
  const [muteado, setMuteado] = useState(false)
  // Montagem manual de pedido. O cardápio é buscado sob demanda, só quando
  // o atendente abre o fluxo — o painel não paga polling de cardápio o dia
  // inteiro por causa de uma tela que quase sempre está fechada.
  const [novoPedidoAberto, setNovoPedidoAberto] = useState(false)
  const [menuManual, setMenuManual] = useState<MenuManual | null>(null)
  const [carregandoMenu, setCarregandoMenu] = useState(false)
  const [erroMenu, setErroMenu] = useState<string | null>(null)
  const [modalLimpar, setModalLimpar] = useState(false)
  const [limpando, setLimpando] = useState(false)
  const [pedidosArquivados, setPedidosArquivados] = useState<Pedido[]>([])
  const [carregandoArquivados, setCarregandoArquivados] = useState(true)
  const [erroArquivados, setErroArquivados] = useState(false)
  const [tentativaArquivados, setTentativaArquivados] = useState(0)
  const [modalArquivarExpediente, setModalArquivarExpediente] = useState(false)
  const [arquivandoExpediente, setArquivandoExpediente] = useState(false)
  const [modalAlterarStatus, setModalAlterarStatus] = useState<string | null>(null)
  const [cancelandoId, setCancelandoId] = useState<string | null>(null)
  const [confirmPixModal, setConfirmPixModal] = useState<string | null>(null)
  const [pixChecklist, setPixChecklist] = useState({ conferiu: false, valorBate: false, clienteCorreto: false })
  const [pixSenha, setPixSenha] = useState("")
  const [pixSenhaVisivel, setPixSenhaVisivel] = useState(false)
  const [pixConfirmando, setPixConfirmando] = useState(false)
  const [pixErro, setPixErro] = useState<string | null>(null)
  const [modalEditarPagamento, setModalEditarPagamento] = useState<string | null>(null)
  // ESC/armadilha de foco no formulário de troca de pagamento (não tinha
  // nenhum dos dois; o Tab passeava pelo painel atrás do backdrop).
  const editarPagamentoRef = useDialogA11y(!!modalEditarPagamento, () => setModalEditarPagamento(null))
  const [formEditarPagamento, setFormEditarPagamento] = useState<{ pagamento: string; troco: string }>({ pagamento: "", troco: "" })
  const [salvandoEdicaoPagamento, setSalvandoEdicaoPagamento] = useState(false)
  const [erroEdicaoPagamento, setErroEdicaoPagamento] = useState<string | null>(null)
  const pixSenhaInputRef = useRef<HTMLInputElement | null>(null)
  // Acessibilidade do modal de segurança financeira (mesmo hook usado nos
  // demais diálogos do painel): foco inicial, Tab preso dentro do modal,
  // Escape chama fecharVerificacaoPix — que já recusa fechar sozinho
  // enquanto pixConfirmando é true, então nenhuma checagem extra é
  // necessária aqui. Substituiu um useEffect próprio que duplicava
  // exatamente essa lógica.
  const pixModalRef = useDialogA11y(!!confirmPixModal, fecharVerificacaoPix)
  const [finalizarModal, setFinalizarModal] = useState<string | null>(null)
  const [simpleToast, setSimpleToast] = useState("")
  const [arquivandoConversa, setArquivandoConversa] = useState<string | null>(null)
  const [sessaoAtiva, setSessaoAtiva] = useState<string | null>(null)
  const [historicoMsgs, setHistoricoMsgs] = useState<{autor:string;texto:string;ts?:number}[]>([])

  type PedidoCombinadoRascunho = {
    cliente: string; telefone: string; tipoEntrega: "delivery" | "retirada" | "dine_in" | ""
    endereco: string; bairro: string; referencia: string; itens: string[]
    total: number; pagamento: string; troco: string; observacao: string
  }
  type MensagemRelevante = { autor: "cliente" | "atendente" | "bot"; texto: string; ts?: number }

  const [modalPedidoCombinado, setModalPedidoCombinado] = useState(false)
  // ESC/armadilha de foco na revisão do pedido combinado (Salão). O
  // conteúdo é revisão antes de agir (itens, dados, pendências), então o
  // foco inicial vai para o contêiner — não para "Criar pedido" nem para
  // "Voltar", que teriam peso desigual dependendo de qual vem primeiro no
  // DOM conforme pendências existirem ou não.
  const pedidoCombinadoRef = useDialogA11y(modalPedidoCombinado, () => setModalPedidoCombinado(false), { focoNoContainer: true })
  const [pedidoCombinadoPhone, setPedidoCombinadoPhone] = useState<string | null>(null)
  const [pedidoCombinadoRascunho, setPedidoCombinadoRascunho] = useState<PedidoCombinadoRascunho | null>(null)
  const [pedidoCombinadoPendencias, setPedidoCombinadoPendencias] = useState<string[]>([])
  const [pedidoCombinadoConversa, setPedidoCombinadoConversa] = useState<MensagemRelevante[]>([])
  const [carregandoPedidoCombinado, setCarregandoPedidoCombinado] = useState(false)
  const [criandoPedidoCombinado, setCriandoPedidoCombinado] = useState(false)

  const prevIdsRef = useRef<string[]>([])
  const pedidosRef = useRef<Pedido[]>([])
  const revisaoPedidosRef = useRef<number | null>(null)
  const expedientePedidosRef = useRef<string | null>(null)
  const piscarRef = useRef<NodeJS.Timeout | null>(null)
  const somRepetidoRef = useRef<NodeJS.Timeout | null>(null)
  const tituloOriginalRef = useRef(typeof document !== "undefined" ? document.title : "Pedidos")
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null)
  const flashTimerRef = useRef<NodeJS.Timeout | null>(null)
  const leaveTimerRef = useRef<NodeJS.Timeout | null>(null)
  const muteadoRef = useRef(false)
  const prevPixRef = useRef<Record<string, boolean>>({})
  const simpleToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const historicoBottomRef = useRef<HTMLDivElement>(null)
  const sendInFlightRef = useRef(false)
  const pendingHumanMessageIdsRef = useRef(new Map<string, string>())
  const chatMsgAreaRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)
  const prevMsgCountRef = useRef(0)
  const shouldScrollOnOpenRef = useRef(false)
  const [novasMsgCount, setNovasMsgCount] = useState(0)

  const tocarSomNormal = () => {
    if (muteadoRef.current) return
    try {
      const audio = new Audio("/pavlov.mp3")
      audio.play().catch(() => {
        try {
          const Ctx = window.AudioContext || (window as WindowAudioCompat).webkitAudioContext
          if (!Ctx) return
          const ctx = new Ctx()
          const bipe = (freq: number, delay: number) => setTimeout(() => {
            try {
              const osc = ctx.createOscillator(); const gain = ctx.createGain()
              osc.connect(gain); gain.connect(ctx.destination); osc.type = "square"
              osc.frequency.value = freq
              gain.gain.setValueAtTime(0.4, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18)
              osc.start(); osc.stop(ctx.currentTime + 0.18)
            } catch {}
          }, delay)
          bipe(880, 0); bipe(880, 200); bipe(1175, 400)
        } catch {}
      })
    } catch {}
    if (navigator.vibrate) navigator.vibrate([120, 80, 120, 80, 150])
  }

  const tocarSomUrgente = () => {
    if (muteadoRef.current) return
    try {
      const Ctx = window.AudioContext || (window as WindowAudioCompat).webkitAudioContext
      if (!Ctx) return
      const ctx = new Ctx()
      const bipe = (delay: number) => setTimeout(() => {
        try {
          const osc = ctx.createOscillator(); const gain = ctx.createGain()
          osc.connect(gain); gain.connect(ctx.destination); osc.type = "sawtooth"
          osc.frequency.value = 1200
          gain.gain.setValueAtTime(0.6, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14)
          osc.start(); osc.stop(ctx.currentTime + 0.14)
        } catch {}
      }, delay)
      bipe(0); bipe(180); bipe(360); bipe(540)
    } catch {}
    if (navigator.vibrate) navigator.vibrate([150, 50, 150, 50, 150, 50, 200])
  }

  const tocarSomPix = () => {
    if (muteadoRef.current) return
    try {
      const Ctx = window.AudioContext || (window as WindowAudioCompat).webkitAudioContext
      if (!Ctx) return
      const ctx = new Ctx()
      ;[523, 659, 784, 1047].forEach((freq, i) => setTimeout(() => {
        try {
          const osc = ctx.createOscillator(); const gain = ctx.createGain()
          osc.connect(gain); gain.connect(ctx.destination); osc.type = "sine"
          osc.frequency.value = freq
          gain.gain.setValueAtTime(0.3, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2)
          osc.start(); osc.stop(ctx.currentTime + 0.2)
        } catch {}
      }, i * 160))
    } catch {}
    if (navigator.vibrate) navigator.vibrate([60, 40, 60, 40, 80])
  }

  const tocarSomEntrega = () => {
    if (muteadoRef.current) return
    try {
      const Ctx = window.AudioContext || (window as WindowAudioCompat).webkitAudioContext
      if (!Ctx) return
      const ctx = new Ctx()
      ;[[523, 0], [392, 320]].forEach(([freq, delay]) => setTimeout(() => {
        try {
          const osc = ctx.createOscillator(); const gain = ctx.createGain()
          osc.connect(gain); gain.connect(ctx.destination); osc.type = "sine"
          osc.frequency.value = freq
          gain.gain.setValueAtTime(0.3, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35)
          osc.start(); osc.stop(ctx.currentTime + 0.35)
        } catch {}
      }, delay))
    } catch {}
    if (navigator.vibrate) navigator.vibrate([150, 80, 250])
  }

  const iniciarPiscar = () => {
    if (piscarRef.current) return
    let e = false
    piscarRef.current = setInterval(() => { e = !e; document.title = e ? "🚨 URGENTE!" : tituloOriginalRef.current }, 800)
  }
  const pararPiscar = () => { if (piscarRef.current) { clearInterval(piscarRef.current); piscarRef.current = null } document.title = tituloOriginalRef.current }
  const iniciarSomRepetido = () => { if (somRepetidoRef.current) return; somRepetidoRef.current = setInterval(() => tocarSomUrgente(), 3000) }
  const pararSomRepetido = () => { if (somRepetidoRef.current) { clearInterval(somRepetidoRef.current); somRepetidoRef.current = null } }

  // O painel mantém a mesma cadência de 3s, mas o caminho ocioso lê apenas
  // uma revisão minúscula do Redis. O array completo de pedidos só é baixado
  // quando a revisão muda ou quando uma expiração local exige a limpeza
  // preguiçosa já existente (edição/escalonamento/virada de expediente).
  const carregarPedidosCompleto = async (revisaoLida: number | null) => {
    if (previaFicticia) return
    let resultado: ResultadoCargaPedidos<Pedido>
    try {
      resultado = await leituraComPrazo(async signal => interpretarRespostaPedidos<Pedido>(await fetch("/api/orders?operacional=true", { signal })))
    } catch {
      resultado = { tipo: "erro", motivo: "sem_resposta", status: null }
    }

    if (resultado.tipo === "nao_autenticado") {
      revisaoPedidosRef.current = null
      try {
        await Promise.race([
          fetch("/api/auth/logout", { method: "POST" }),
          new Promise(resolve => setTimeout(resolve, 3000)),
        ])
      } catch {}
      router.push("/login?callbackUrl=/pedidos")
      return
    }

    if (resultado.tipo === "erro") {
      // Falha da revisão ou da carga completa nunca se disfarça de lista vazia.
      // Zeramos o baseline para o próximo ciclo voltar automaticamente ao GET
      // completo, preservando o comportamento de recuperação anterior.
      revisaoPedidosRef.current = null
      console.error("[pedidos] falha ao carregar a lista:", resultado.motivo, resultado.status ?? "sem status")
      setErroCarga(resultado)
      setLoading(false)
      return
    }

    const data = resultado.pedidos
    setErroCarga(null)
    const novosIds = data.map((p: Pedido) => p.id)
    const anteriores = prevIdsRef.current
    if (anteriores.length > 0) {
      const chegaram = data.filter((p: Pedido) => !anteriores.includes(p.id))
      if (chegaram.length > 0) { const temEsc = roboNovoRef.current === false && chegaram.some((p: Pedido) => p.escalonado); if (temEsc) { tocarSomUrgente(); iniciarPiscar(); iniciarSomRepetido() } else { tocarSomNormal() } }
      data.forEach((p: Pedido) => { if (p.pixConfirmado && prevPixRef.current[p.id] === false) tocarSomPix(); prevPixRef.current[p.id] = !!p.pixConfirmado })
    } else {
      data.forEach((p: Pedido) => { prevPixRef.current[p.id] = !!p.pixConfirmado })
    }
    prevIdsRef.current = novosIds
    pedidosRef.current = data
    revisaoPedidosRef.current = revisaoLida
    try { expedientePedidosRef.current = chaveExpedienteOperacional(Date.now()) } catch { expedientePedidosRef.current = null }
    setPedidos(data); setLoading(false); setJaCarregouPedidos(true)
    // Se o motoboy reservou enquanto este bilhete estava aberto, a lista
    // atualizada também fecha os controles que ficaram para trás.
    setDetailId(aberto => aberto && !novosIds.includes(aberto) ? null : aberto)
    setModalEntrega(aberto => aberto && !novosIds.includes(aberto.pedidoId) ? null : aberto)
    setModalAlterarStatus(aberto => aberto && !novosIds.includes(aberto) ? null : aberto)
    if (roboNovoRef.current !== false || !data.some((p: Pedido) => p.escalonado && p.status === "novo")) { pararPiscar(); pararSomRepetido() }
  }

  const carregarPedidos = async () => {
    if (previaFicticia) return
    const agora = Date.now()
    let revisaoAtual: number | null = null

    try {
      revisaoAtual = await leituraComPrazo(async signal => {
        const respostaRevisao = await fetch("/api/orders?revisao=true", { cache: "no-store", signal })
        if (!respostaRevisao.ok) return null
        const payload: unknown = await respostaRevisao.json()
        const valor = (payload as { revisao?: unknown } | null)?.revisao
        return typeof valor === "number" && Number.isFinite(valor) ? valor : null
      }, 4000)
    } catch {
      // Fallback abaixo: se a sonda leve falhar, fazemos o GET completo.
    }

    const expiracaoPendente = pedidosRef.current.some((pedido) => pedidoPrecisaAtualizacaoTemporal(pedido, agora))
    let virouExpediente = false
    try {
      virouExpediente = expedientePedidosRef.current !== null &&
        expedientePedidosRef.current !== chaveExpedienteOperacional(agora)
    } catch {}

    const precisaCargaCompleta =
      revisaoPedidosRef.current === null ||
      revisaoAtual === null ||
      revisaoAtual !== revisaoPedidosRef.current ||
      expiracaoPendente ||
      virouExpediente

    if (!precisaCargaCompleta) return

    // Guardamos exatamente a revisão lida ANTES da carga pesada. Se uma nova
    // escrita acontecer durante o GET completo, a próxima sonda de 3s verá
    // uma revisão maior e fará outra carga — nenhuma mudança fica mascarada.
    await carregarPedidosCompleto(revisaoAtual)
  }

  useEffect(() => {
    const tituloOriginal = tituloOriginalRef.current
    if (previaFicticia) {
      const ficticios = pedidosPainelPreviaFicticia() as Pedido[]
      queueMicrotask(() => {
        setPedidos(ficticios)
        pedidosRef.current = ficticios
        prevIdsRef.current = ficticios.map(p => p.id)
        setLoading(false)
        setJaCarregouPedidos(true)
        setErroCarga(null)
        setIsAdmin(false)
        setUserName("Lucas (prévia)")
        muteadoRef.current = true
        setMuteado(true)
        setNow(agoraEmMs())
        setCarregandoArquivados(false)
      })
      const tickPrevia = setInterval(() => setNow(agoraEmMs()), 1000)
      return () => { clearInterval(tickPrevia); document.title = tituloOriginal }
    }
    const user = getUserInfo()
    if (user) queueMicrotask(() => { setIsAdmin(user.role === "admin" || user.role === "dev"); setUserName(user.name || "Kellyne") })
    const savedMute = localStorage.getItem("chefebot-mute") === "true"
    if (savedMute) { muteadoRef.current = true; queueMicrotask(() => setMuteado(true)) }
    queueMicrotask(() => setNow(agoraEmMs()))
    const solicitarNotificacao = async () => {
      if (!("Notification" in window)) return;
      if (Notification.permission === "default") {
        const perm = await Notification.requestPermission();
        if (perm === "granted") { new Notification("ChefeBot ativado! 🍕", { body: "Você vai receber alertas de novos pedidos.", icon: "/icon-192.png" }); }
      }
    };
    solicitarNotificacao();
    const inscreverPush = async () => {
      try {
        if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
        const reg = await navigator.serviceWorker.ready;
        const existing = await reg.pushManager.getSubscription();
        if (existing) return;
        const res = await fetch("/api/push");
        const { publicKey } = await res.json();
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
        await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "subscribe", subscription: sub }) });
      } catch {}
    };
    inscreverPush();
    try { screen.orientation && (screen.orientation as ScreenOrientationCompat).lock?.("portrait").catch(() => {}) } catch {}
    const handleInstall = (event: Event) => { const e = event as BeforeInstallPromptEvent; e.preventDefault(); setInstallPrompt(e); const jaInstalou = window.matchMedia("(display-mode: standalone)").matches; if (!jaInstalou) setShowInstallBanner(true); };
    window.addEventListener("beforeinstallprompt", handleInstall);
    let wakeLock: WakeLockSentinelCompat | null = null;
    const ativarWakeLock = async () => { try { wakeLock = await (navigator as NavigatorCompat).wakeLock?.request("screen") ?? null; } catch {} };
    ativarWakeLock();
    const handleVisibility = () => { if (document.visibilityState === "visible") ativarWakeLock(); };
    document.addEventListener("visibilitychange", handleVisibility);
    const pararPollingPedidos = iniciarPollingVisivel({ executar: carregarPedidos, intervaloMs: 3000, pausarOculto: false })
    const tick = setInterval(() => setNow(agoraEmMs()), 1000)
    return () => { if (wakeLock) wakeLock.release(); document.removeEventListener("visibilitychange", handleVisibility); window.removeEventListener("beforeinstallprompt", handleInstall); pararPollingPedidos(); clearInterval(tick); if (piscarRef.current) clearInterval(piscarRef.current); if (somRepetidoRef.current) clearInterval(somRepetidoRef.current); document.title = tituloOriginal }
  }, [router, previaFicticia])

  useEffect(() => {
    if (previaFicticia) { queueMicrotask(() => { setPedidosArquivados([]); setCarregandoArquivados(false); setErroArquivados(false) }); return }
    if (filtro !== "arquivados") return
    let atual = true
    queueMicrotask(() => {
      if (!atual) return
      setCarregandoArquivados(true)
      setErroArquivados(false)
    })
    void leituraComPrazo(async signal => {
      const resposta = await fetch("/api/orders?arquivados=true", { signal, cache: "no-store" })
      if (!resposta.ok) throw new Error("Arquivados indisponíveis")
      const dados: unknown = await resposta.json()
      if (!Array.isArray(dados)) throw new Error("Arquivados inválidos")
      return dados as Pedido[]
    }).then(
      pedidos => { if (atual) setPedidosArquivados(pedidos) },
      () => { if (atual) setErroArquivados(true) },
    ).finally(() => { if (atual) setCarregandoArquivados(false) })
    return () => { atual = false }
  }, [filtro, tentativaArquivados])

  useEffect(() => {
    if (previaFicticia) { queueMicrotask(() => setSessoes([])); return }
    if (filtro !== "tempo_real") return
    const carregarSessoes = () => {
      return fetch(`/api/sessoes-ativas?t=${agoraEmMs()}`, { cache: "no-store" })
        .then(r => r.ok ? r.json() : [])
        .then(d => {
          if (Array.isArray(d)) {
            setSessoes(d)
          } else {
            setSessoes([])
          }
        })
        .catch(() => {})
    }
    return iniciarPollingVisivel({ executar: carregarSessoes, intervaloMs: 3000, pausarOculto: true })
  }, [filtro])

  // Hidrata o "visto-até" do localStorage no mount, para que após F5 uma
  // mensagem já aberta não reapareça como nova.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("tempoRealSeenConversas")
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === "object") queueMicrotask(() => setSeenConversas(parsed))
      }
    } catch {}
  }, [])

  // Se a conversa aberta recebe nova mensagem, marca como vista automaticamente
  // (Kellyne está olhando aquela conversa). Roda com valores frescos de sessoes/
  // sessaoAtiva; marcarConversaComoVista é idempotente, então não gera loop.
  useEffect(() => {
    if (!sessaoAtiva) return
    const ativa = sessoes.find(s => getPhoneKey(s) === sessaoAtiva)
    if (ativa) queueMicrotask(() => marcarConversaComoVista(ativa))
  }, [sessoes, sessaoAtiva])

  useEffect(() => {
    if (filtro !== "tempo_real") {
      queueMicrotask(() => {
        setSessaoAtiva(null)
        setHistoricoMsgs([])
      })
    }
  }, [filtro])

  // Reseta o estado de scroll toda vez que a conversa aberta muda,
  // independente do caminho que ativou a mudança (onClick, "Assumir agora", etc.)
  useEffect(() => {
    if (!sessaoAtiva) return
    shouldScrollOnOpenRef.current = true
    isNearBottomRef.current = true
    prevMsgCountRef.current = 0
    queueMicrotask(() => setNovasMsgCount(0))
  }, [sessaoAtiva])

  const carregarHistoricoConversa = async (phone: string) => {
    if (previaFicticia) return
    try {
      const r = await fetch(`/api/pedido-combinado?phone=${encodeURIComponent(phone)}`)
      if (r.ok) {
        const data = await r.json()
        setHistoricoMsgs(data.conversa ?? [])
      }
    } catch {}
  }

  useEffect(() => {
    if (!sessaoAtiva || filtro !== "tempo_real") return
    return iniciarPollingVisivel({ executar: () => carregarHistoricoConversa(sessaoAtiva), intervaloMs: 3000, pausarOculto: true })
  }, [sessaoAtiva, filtro])

  useEffect(() => {
    const currentCount = historicoMsgs.length

    if (currentCount === 0) {
      return
    }

    // Scroll de abertura: só dispara quando sessaoAtiva mudou explicitamente.
    // Nunca acionado por polling com array vazio ou qualquer outra fonte.
    if (shouldScrollOnOpenRef.current) {
      shouldScrollOnOpenRef.current = false
      prevMsgCountRef.current = currentCount
      setNovasMsgCount(0)
      requestAnimationFrame(() => {
        historicoBottomRef.current?.scrollIntoView({ behavior: "auto" })
      })
      return
    }

    const prevCount = prevMsgCountRef.current
    const delta = currentCount - prevCount
    prevMsgCountRef.current = currentCount

    // Polling sem mensagem nova ou histórico encolheu: não mexe no scroll
    if (delta <= 0) {
      return
    }

    if (isNearBottomRef.current) {
      historicoBottomRef.current?.scrollIntoView({ behavior: "smooth" })
      setNovasMsgCount(0)
    } else {
      setNovasMsgCount(c => c + delta)
    }
  }, [historicoMsgs])

  const limparHistorico = async () => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    setLimpando(true)
    try {
      const r = await fetch("/api/orders", { method: "DELETE" })
      if (r.ok) setPedidos(prev => prev.filter(p => p.status !== "entregue"))
    } catch {}
    setLimpando(false); setModalLimpar(false)
  }

  const arquivarExpediente = async () => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    setArquivandoExpediente(true)
    try {
      const r = await fetch("/api/arquivar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ todos: true }) })
      if (r.ok) {
        const data = await r.json().catch(() => ({}))
        // Remove pedidos não-finalizados da lista ativa sem recarregar a página.
        // Pedido em edição do cliente NÃO é arquivado no servidor — continua na fila.
        setPedidos(prev => prev.filter(p => p.status === "entregue" || p.status === "cancelado" || pedidoEmEdicao(p)))
        setModalArquivarExpediente(false)
        showSimpleToast(data.mantidosEditando > 0
          ? "Pedidos arquivados. Pedido em edição do cliente ficou na fila."
          : "Pedidos não resolvidos arquivados com sucesso.")
      }
    } catch {}
    setArquivandoExpediente(false)
  }

  const toggleMute = () => {
    const novo = !muteadoRef.current; muteadoRef.current = novo; setMuteado(novo); localStorage.setItem("chefebot-mute", String(novo))
  }

  // Conciliador de Pix Mercado Pago (Nivel 6.2A/6.3B) — chama a rota admin
  // já validada em produção (POST /api/admin/mercadopago/reconciliar-pix).
  // Nunca confirma nada no frontend: a decisão inteira (approved + valor +
  // txid batendo) continua no backend, em mercadoPagoReconciliacao.ts —
  // aqui só disparamos a chamada e reagimos ao resultado. `manual` controla
  // só a apresentação: clique no botão mostra o resumo em alert (mesmo
  // comportamento já validado); a verificação automática do painel aberto
  // nunca interrompe com alert, só atualiza a lista quando confirmou algo.
  // `reconciliandoPixRef` (não só o state) evita duas chamadas concorrentes
  // — manual e automática compartilham o mesmo guard.
  const executarReconciliacaoPix = async (manual: boolean) => {
    if (previaFicticia) return false // trava interna, sem aviso na tela
    if (reconciliandoPixRef.current) return false
    reconciliandoPixRef.current = true
    setReconciliandoPix(true)
    try {
      const r = await fetch("/api/admin/mercadopago/reconciliar-pix", { method: "POST" })
      const data = await r.json().catch(() => null)
      if (r.ok && data) {
        const resumo = `${data.verificados} verificados, ${data.confirmados} confirmados, ${data.pendentes} pendentes, ${data.ignorados} ignorados, ${data.erros} erros.`
        setUltimaVerificacaoPix(resumo)
        if (manual) alert(`Pix Mercado Pago verificado:\n${resumo}`)
        if (typeof data.confirmados === "number" && data.confirmados > 0) carregarPedidos()
        return true
      } else if (manual) {
        alert("Não foi possível verificar os pagamentos Pix Mercado Pago.")
      }
    } catch {
      if (manual) alert("Erro de conexão ao verificar pagamentos Pix Mercado Pago.")
    } finally {
      reconciliandoPixRef.current = false
      setReconciliandoPix(false)
    }
    return false
  }

  const reconciliarPixMercadoPago = () => executarReconciliacaoPix(true)

  // Guardião Pix — desde a cadeia server-side via QStash (pixGuardiaoScheduler.ts,
  // iniciada assim que o Pix Mercado Pago é criado), esta chamada do painel é
  // REDUNDÂNCIA, não o caminho principal: a verificação 10s/20s/30s continua
  // avançando sozinha mesmo com o painel fechado. Mantida aqui só como camada
  // extra (nunca um timer separado por pagamento). Best-effort: nunca mostra
  // alert, nunca bloqueia a UI; só atualiza o texto de "última verificação"
  // quando recuperou algo, reaproveitando o mesmo espaço já existente no painel.
  const executarGuardiaoPixPainel = async () => {
    if (previaFicticia) return
    try {
      const r = await fetch("/api/admin/mercadopago/guardiao-pix", { method: "POST" })
      const data = await r.json().catch(() => null)
      if (r.ok && data?.recuperacoesBemSucedidas > 0) {
        setUltimaVerificacaoPix(prev => `${prev} · Guardião recuperou ${data.recuperacoesBemSucedidas} pagamento(s).`)
        carregarPedidos()
      }
    } catch {
      // Best-effort: falha do Guardião nunca deve afetar a auto-verificação normal.
    }
  }

  // pedidosRef espelha o state `pedidos` para a auto-verificação (efeito
  // abaixo) ler a lista sempre atual sem precisar reagendar o loop a cada
  // atualização (o polling normal de /api/orders roda a cada 3s).
  useEffect(() => { pedidosRef.current = pedidos }, [pedidos])

  // Auto-verificação (Guardião Pix — evolução do Nível 6.3B/6.4): sem
  // webhook configurado no painel MP e sem cron frequente (Vercel Hobby não
  // comporta), o próprio painel aberto assume o papel de gatilho. Só para
  // admin/dev, só depois do painel carregar, pausa quando a aba está oculta
  // (document.hidden) e nunca sobrepõe uma verificação já em andamento
  // (guard compartilhado com o botão manual acima). O webhook continua
  // sendo o caminho prioritário — este polling é fallback/conciliação.
  //
  // Cadência adaptativa (pixAutoCheckConfig.ts): 0-2min desde a criação do
  // Pix → intervalo inicial configurável (10s por padrão, rollback via
  // PIX_AUTO_CHECK_INITIAL_INTERVAL_MS=20000); 2-5min → 20s; acima de 5min →
  // 30s; sem nenhum Pix MP pendente → 2 minutos. Um único timer para TODOS
  // os pagamentos pendentes (nunca um timer por pagamento): usa o intervalo
  // do mais urgente entre eles. Guardião Pix roda no mesmo ciclo (nunca um
  // timer concorrente separado) para detectar e recuperar travamentos.
  // Reavaliado a cada ciclo via setTimeout auto-reagendado (não setInterval
  // fixo), sempre olhando pedidosRef.current no momento do agendamento —
  // nunca precisa recriar o loop quando a lista muda.
  useEffect(() => {
    if (previaFicticia || !isAdmin || loading) return
    let cancelado = false
    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const agendarProxima = () => {
      if (cancelado) return
      const intervalo = calcularProximoIntervaloAutoVerificacaoPix(pedidosRef.current, Date.now())
      timeoutId = setTimeout(rodar, intervalo)
    }
    const rodar = async () => {
      if (!document.hidden) {
        await executarReconciliacaoPix(false)
        if (temPixMercadoPagoPendente(pedidosRef.current)) await executarGuardiaoPixPainel()
      }
      agendarProxima()
    }

    rodar()
    return () => { cancelado = true; if (timeoutId) clearTimeout(timeoutId) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, loading])

  const assumirConversa = async (phone: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    try { await fetch("/api/assumir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ telefone: phone }) }); setManuais(prev => ({ ...prev, [phone]: true })) } catch {}
  }

  const assumirSessao = async (phone: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    setAssumindoSessao(phone)
    try {
      const r = await fetch("/api/assumir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ telefone: phone }) })
      if (r.ok) {
        setSessoes(prev => prev.map(s => s.phone === phone ? { ...s, manual: true, postOrderPriority: false } : s))
      }
    } catch {}
    setAssumindoSessao(null)
  }

  const devolverSessaoParaBot = async (phone: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    setDevolvendoSessaoBot(phone)
    try {
      await fetch("/api/devolver-para-bot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ telefone: phone }) })
      setSessoes(prev => prev.map(s => s.phone === phone ? { ...s, manual: false } : s))
    } catch {}
    setDevolvendoSessaoBot(null)
  }

  const reviverConversa = async (phone: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    if (!confirm("Reviver conversa e devolver para o robô?")) return
    setRevivendoConversa(phone)
    try {
      await fetch("/api/conversas/reviver", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) })
      setSessoes(prev => prev.map(s => s.phone === phone ? { ...s, manual: false } : s))
    } catch {}
    setRevivendoConversa(null)
  }

  const arquivarConversa = async (phone: string, step: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    const ehPix = step === 'aguardando_pix'
    if (ehPix && !confirm('Esta conversa está aguardando comprovante de Pix.\nDeseja mesmo arquivá-la?')) return
    setArquivandoConversa(phone)
    try {
      const r = await fetch('/api/arquivar-conversa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefone: phone, force: ehPix }),
      })
      if (r.ok) {
        setSessoes(prev => prev.filter(s => s.phone !== phone))
        if (sessaoAtiva === phone) setSessaoAtiva(null)
      }
    } catch {}
    setArquivandoConversa(null)
  }

  const enviarMensagemHumana = async (phone: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    // Trava síncrona: bloqueia envios duplicados (ex.: Enter apertado 2x rápido)
    // antes de qualquer await ou atualização de estado assíncrona.
    if (sendInFlightRef.current) return
    const texto = (mensagemHumana[phone] || "").trim()
    if (!texto) return
    const chaveTentativa = `${phone}\u0000${texto}`
    const clientMessageId = pendingHumanMessageIdsRef.current.get(chaveTentativa)
      ?? (typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
    pendingHumanMessageIdsRef.current.set(chaveTentativa, clientMessageId)
    sendInFlightRef.current = true
    setEnviandoMensagem(phone)
    setErroEnvioMensagem(prev => ({ ...prev, [phone]: "" }))
    try {
      const r = await fetch("/api/conversas/enviar-mensagem-humana", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, text: texto, senderName: userName || "Kellyne", clientMessageId }),
      })
      const data = await r.json()
      if (data.ok) {
        setMensagemHumana(prev => ({ ...prev, [phone]: "" }))
        isNearBottomRef.current = true
        setNovasMsgCount(0)
        if (data.status === "queued") {
          setErroEnvioMensagem(prev => ({ ...prev, [phone]: "Mensagem enfileirada; aguardando confirmação." }))
          return
        }
        pendingHumanMessageIdsRef.current.delete(chaveTentativa)
        setHistoricoMsgs(prev => [...prev, { autor: "atendente", texto: `[${userName || "Kellyne"}] ${texto}`, ts: Date.now() }])
      } else {
        if (data.status === "failed") pendingHumanMessageIdsRef.current.delete(chaveTentativa)
        setErroEnvioMensagem(prev => ({ ...prev, [phone]: data.error || "Erro ao enviar." }))
      }
    } catch {
      setErroEnvioMensagem(prev => ({ ...prev, [phone]: "Erro de rede ao enviar." }))
    } finally {
      sendInFlightRef.current = false
      setEnviandoMensagem(null)
    }
  }

  const abrirPedidoCombinado = async (phone: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    setCarregandoPedidoCombinado(true)
    setPedidoCombinadoPhone(phone)
    try {
      const r = await fetch(`/api/pedido-combinado?phone=${encodeURIComponent(phone)}`)
      if (r.ok) {
        const data = await r.json()
        setPedidoCombinadoRascunho(data.rascunho)
        setPedidoCombinadoPendencias(data.pendencias)
        setPedidoCombinadoConversa(data.conversa ?? [])
        setModalPedidoCombinado(true)
      }
    } catch {}
    setCarregandoPedidoCombinado(false)
  }

  const criarPedidoCombinado = async () => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    if (!pedidoCombinadoRascunho || !pedidoCombinadoPhone) return
    const r = pedidoCombinadoRascunho
    setCriandoPedidoCombinado(true)
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cliente: r.cliente,
          telefone: r.telefone,
          tipoEntrega: r.tipoEntrega || 'delivery',
          endereco: r.endereco,
          bairro: r.bairro || undefined,
          referencia: r.referencia || undefined,
          itens: r.itens,
          total: r.total,
          pagamento: r.pagamento || undefined,
          troco: r.troco || undefined,
          observacao: r.observacao || undefined,
        }),
      })
      if (res.ok) {
        // Limpa sessão manual sem enviar mensagem
        await fetch(`/api/pedido-combinado?phone=${encodeURIComponent(pedidoCombinadoPhone)}`, { method: 'DELETE' })
        setSessoes(prev => prev.filter(s => s.phone !== pedidoCombinadoPhone))
        const novoPedido = await res.json()
        setPedidos(prev => [novoPedido, ...prev])
        setModalPedidoCombinado(false)
        setPedidoCombinadoRascunho(null)
        setPedidoCombinadoPhone(null)
        setFiltro("novo")
        setSimpleToast("Pedido criado e enviado para a cozinha!")
        if (simpleToastTimerRef.current) clearTimeout(simpleToastTimerRef.current)
        simpleToastTimerRef.current = setTimeout(() => setSimpleToast(""), 3000)
      }
    } catch {}
    setCriandoPedidoCombinado(false)
  }

  const marcarResolvido = async (phone: string, pedidoId: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    try {
      await fetch("/api/resolver", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) })
      setManuais(prev => ({ ...prev, [phone]: false }))
      setPedidos(prev => prev.map(p => p.id === pedidoId ? { ...p, escalonado: false, status: "em_preparo" } : p))
      pararPiscar()
    } catch {}
  }

  // `limpeza` acompanha a transição quando ela vem da resolução de uma
  // pendência operacional: o motivo é gravado no mesmo PATCH que muda o
  // status, sem uma segunda escrita concorrente sobre o array de pedidos.
  const avancarStatus = async (
    id: string,
    novoStatus: Status,
    entregador?: { id: string },
    limpeza?: { motivo: Pendencia["motivo"]; acao: OpcaoResolucao["acao"] },
    opcoes?: { modo?: "avancar"; silent?: boolean; estadoVisto?: PedidoEstadoVisto; escolhaEntregaConfirmada?: boolean },
  ) => {
    if (previaFicticia) return false // trava interna, sem aviso na tela
    if (atualizandoRef.current.has(id)) return false
    const pedido = pedidos.find(p => p.id === id)
    if (!pedido) return false
    const prevStatus = pedido.status
    if (novoStatus === "saiu_entrega" && prevStatus !== "saiu_entrega" && !opcoes?.escolhaEntregaConfirmada && !isPedidoDineIn(pedido) && !isPedidoRetirada(pedido)) {
      abrirEscolhaEntregador(id, opcoes?.estadoVisto ?? estadoVistoDoPedido(pedido), opcoes?.modo, limpeza)
      return false
    }
    const F2S: Record<string, Status> = { novo: "novo", em_preparo: "em_preparo", saiu_entrega: "saiu_entrega", entregue: "entregue" }
    const willLeave = filtro !== "todos" && F2S[filtro] === prevStatus
    atualizandoRef.current.add(id)
    setAtualizando(new Set(atualizandoRef.current))
    const estadoVisto = opcoes?.estadoVisto ?? estadoVistoDoPedido(pedido)
    const avisar = (text: string, erro = false) => {
      const duracao = erro ? 8500 : 5000
      setToast({ text, expires: agoraEmMs() + duracao, erro })
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
      toastTimerRef.current = setTimeout(() => setToast(null), duracao)
    }
    let erroSeguro = "Não consegui confirmar a atualização. Confira o estado atual antes de repetir."
    try {
      const r = await fetch("/api/orders", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: novoStatus, estadoVisto, entregador, ...(limpeza ? { limpeza } : {}),
          ...(opcoes?.modo ? { modo: opcoes.modo } : {}), ...(opcoes?.silent ? { silent: true } : {}) }),
      })
      const data = await r.json().catch(() => null)
      if (!r.ok) {
        if (r.status === 409 && typeof data?.error === "string") erroSeguro = data.error
        throw new Error(erroSeguro)
      }
      if (!data || data.status !== novoStatus) throw new Error(erroSeguro)
      // A fila e o detalhe só avançam quando o servidor confirma. Uma
      // consulta concorrente que já mostrou outra versão não é sobrescrita.
      setPedidos(prev => prev.map(p => {
        if (p.id !== id || p.status !== estadoVisto.status || (p.statusAtualizadoEm ?? null) !== estadoVisto.atualizadoEm) return p
        return { ...p, status: data.status, statusAtualizadoEm: data.statusAtualizadoEm, ...(limpeza ? { limpezaOperacional: data.limpezaOperacional } : {}) }
      }))
      if (willLeave) { setLeavingId(id); if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current); leaveTimerRef.current = setTimeout(() => setLeavingId(null), 350) }
      else { setFlashId(id); if (flashTimerRef.current) clearTimeout(flashTimerRef.current); flashTimerRef.current = setTimeout(() => setFlashId(null), 750) }
      setModalEntrega(modal => modal?.pedidoId === id ? null : modal)
      setModalAlterarStatus(aberto => aberto === id ? null : aberto)
      if (novoStatus === "entregue" && !opcoes?.silent) tocarSomEntrega()
      avisar(data.avisoOperacional ? `⚠️ ${data.avisoOperacional}` : opcoes?.silent
        ? "Pedido finalizado internamente. Nenhuma mensagem foi enviada."
        : `${pedido.cliente.split(" ")[0]} → ${getStatusLabel({ ...pedido, status: novoStatus })}`)
      // O direito de impressão é concedido uma única vez pelo servidor.
      if (data.podeImprimirAutomaticamente) imprimirPedidoSilencioso(id)
      return true
    } catch {
      avisar(erroSeguro, true)
      void carregarPedidosCompleto(null)
      return false
    } finally {
      atualizandoRef.current.delete(id)
      setAtualizando(new Set(atualizandoRef.current))
    }
  }

  async function carregarEntregadores(pedidoId: string) {
    if (previaFicticia) { setEntregadores({ estado: "pronto", lista: entregadoresPreviaFicticia() }); return }
    consultaEntregadores.current?.abort()
    const consulta = new AbortController()
    consultaEntregadores.current = consulta
    setEntregadores({ estado: "carregando", lista: [] })
    const prazo = window.setTimeout(() => {
      if (consulta !== consultaEntregadores.current || consulta.signal.aborted) return
      consulta.abort()
      consultaEntregadores.current = null
      setEntregadores({ estado: "demorou", lista: [] })
    }, 8_000)
    consulta.signal.addEventListener("abort", () => window.clearTimeout(prazo), { once: true })
    try {
      const resposta = await fetch(`/api/entregadores?pedidoId=${encodeURIComponent(pedidoId)}`, { cache: "no-store", signal: consulta.signal })
      if (!resposta.ok) throw new Error("Lista indisponível")
      const lista: unknown = await resposta.json()
      if (!Array.isArray(lista) || !lista.every(e => e && typeof e.id === "string" && typeof e.nome === "string" && typeof e.telefone === "string" && typeof e.ativo === "boolean")) throw new Error("Lista inválida")
      if (consulta === consultaEntregadores.current && !consulta.signal.aborted) setEntregadores({ estado: "pronto", lista: lista.filter((e: Entregador) => e.ativo), pinoPendente: resposta.headers.get("X-Chefe-Pino-Pendente") === "1" })
    } catch {
      if (consulta === consultaEntregadores.current && !consulta.signal.aborted) setEntregadores({ estado: "erro", lista: [] })
    } finally {
      window.clearTimeout(prazo)
      if (consulta === consultaEntregadores.current) consultaEntregadores.current = null
    }
  }

  function abrirEscolhaEntregador(pedidoId: string, estadoVisto: PedidoEstadoVisto, modo?: "avancar", limpeza?: { motivo: Pendencia["motivo"]; acao: OpcaoResolucao["acao"] }) {
    setDetailId(null)
    setModalAlterarStatus(null)
    setModalEntrega({ pedidoId, proxStatus: "saiu_entrega", estadoVisto, limpeza, modo })
    void carregarEntregadores(pedidoId)
  }

  function confirmarEscolhaEntregador(entregador?: Entregador) {
    if (!modalEntrega || entregadores.estado !== "pronto" || atualizandoRef.current.has(modalEntrega.pedidoId)) return
    if (entregador && !entregadores.lista.some(e => e.id === entregador.id)) return
    // A API confere o cadastro ativo, define o destinatário e gera o link no servidor.
    void avancarStatus(modalEntrega.pedidoId, modalEntrega.proxStatus, entregador ? { id: entregador.id } : undefined, modalEntrega.limpeza, { modo: modalEntrega.modo, estadoVisto: modalEntrega.estadoVisto, escolhaEntregaConfirmada: true })
  }

  // Fila, comanda e detalhe usam a mesma entrada para o avanço normal.
  const acionarEtapaPrincipal = async (pedido: Pedido, fecharDetalhe = false) => {
    const destino = NEXT_STATUS[pedido.status]
    if (!destino || pedidoEmEdicao(pedido) || pixPendenteParaAceite(pedido) || atualizandoRef.current.has(pedido.id)) return
    const estadoVisto = estadoVistoDoPedido(pedido)
    if (destino === "saiu_entrega" && !isPedidoDineIn(pedido) && !isPedidoRetirada(pedido)) {
      abrirEscolhaEntregador(pedido.id, estadoVisto, "avancar")
      return
    }
    const atualizado = await avancarStatus(pedido.id, destino, undefined, undefined, { modo: "avancar", estadoVisto })
    if (atualizado && fecharDetalhe) setDetailId(aberto => aberto === pedido.id ? null : aberto)
  }

  // Resolução de uma pendência do gate de limpeza operacional. A ação de
  // "verificar pagamento" NÃO grava registro de propósito: ela só consulta o
  // Mercado Pago. Se o Pix tiver entrado, o pedido sai do motivo de pagamento
  // sozinho na próxima classificação — e o que sobrar (falta de aceite) é uma
  // pendência legítima, diferente. É assim que se evita cancelar um pedido
  // que já foi pago.
  const resolverPendenciaOperacional = async (pendencia: Pendencia, opcao: OpcaoResolucao) => {
    if (opcao.acao === "verificou_pagamento") {
      if (!await executarReconciliacaoPix(false)) throw new Error("falha ao verificar Pix")
      void carregarPedidos()
      return
    }
    if (!opcao.status) return
    const limpeza = { motivo: pendencia.motivo, acao: opcao.acao }
    const pedido = pedidos.find(p => p.id === pendencia.pedidoId)
    if (!pedido || pedido.status !== pendencia.status || pedidoEmEdicao(pedido)) {
      void carregarPedidosCompleto(null)
      throw new Error("pedido mudou")
    }
    const estadoVisto = estadoVistoDoPedido(pedido)
    if (opcao.acao === "avancou" && opcao.status === "saiu_entrega" && pendencia.modalidade === "delivery") {
      abrirEscolhaEntregador(pedido.id, estadoVisto, "avancar", limpeza)
      return false // abrir a escolha não resolve nem esconde a pendência
    }
    const ok = await avancarStatus(pedido.id, opcao.status as Status, undefined, limpeza,
      { estadoVisto, ...(opcao.acao === "avancou" ? { modo: "avancar" as const } : {}) })
    if (!ok) throw new Error("falha ao resolver pendência")
  }

  async function abrirNovoPedido() {
    if (previaFicticia) return // trava interna, sem aviso na tela
    setErroMenu(null)
    // Cardápio já em mãos: abre direto, sem nova requisição.
    if (menuManual) { setNovoPedidoAberto(true); return }
    setCarregandoMenu(true)
    try {
      const r = await fetch("/api/cardapio", { cache: "no-store" })
      if (!r.ok) throw new Error("cardapio indisponivel")
      const data = await r.json()
      // Adaptador validado em vez de cast: uma resposta corrompida é recusada
      // AQUI, com a tela ainda fechada, em vez de quebrar no meio do
      // atendimento (ver adaptarCardapioParaMontagem).
      const validado = adaptarCardapioParaMontagem(data)
      if (!validado) throw new Error("cardapio malformado")
      setMenuManual(validado)
      setNovoPedidoAberto(true)
    } catch {
      // Degrada com aviso em vez de abrir um fluxo sem catálogo: montar um
      // pedido sem cardápio produziria itens que o servidor recusaria.
      setErroMenu("Não consegui carregar o cardápio agora. Tente de novo.")
    } finally {
      setCarregandoMenu(false)
    }
  }

  // The mobile shortcut from another operational tab only opens a form.
  // No request here can create an order or send the Salão link by itself.
  const abrirManualPorAtalho = useEffectEvent(() => { void abrirNovoPedido() })

  const cancelarPedido = async (id: string) => {
    setCancelandoId(id)
    const atualizado = await avancarStatus(id, "cancelado")
    setCancelandoId(null)
    if (atualizado) setDetailId(aberto => aberto === id ? null : aberto)
  }

  // Atualizar é somente leitura. Não há promessa de reverter notificações,
  // impressão, pagamento, atribuição, fidelidade ou conclusão já produzidos.
  const consultarPedidoConfirmado = () => {
    void carregarPedidosCompleto(null)
  }

  const pedidosVisiveis = roboNovo === false ? pedidos : pedidos.filter(p => !ehApenasPedidoDeAtendimento(p))
  const escalonados = roboNovo === false ? pedidos.filter(p => p.escalonado && p.status === "novo") : []
  const emAberto = pedidosVisiveis.filter(p => !["entregue", "cancelado"].includes(p.status)).length
  const totalPedidos = contarPedidosOperacionais(pedidosVisiveis)
  const pizzasVendidas = contarPizzasVendidas(pedidosVisiveis)
  const contagemPorStatus = (s: Status) => pedidosVisiveis.filter(p => p.status === s).length

  // A unidade visual do Salão é a COMANDA. Cada rodada continua sendo um
  // Pedido real separado por baixo; este helper só mantém a família junta na
  // lista e faz filtro/busca operarem sobre a comanda inteira. Delivery e
  // retirada continuam individuais.
  const pedidosFiltrados = selecionarPedidosPainel(pedidosVisiveis, filtro, buscaGlobal ? "" : busca)
  const familiasSalaoVisiveis = mapearFamiliasVisiveis(pedidosFiltrados)

  const detalhePedido = bilheteConsultado ? bilheteConsultado.pedido ?? null : pedidos.find(p => p.id === detailId) || null

  const abrirResultadoBusca = async (id: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    if (pedidos.some(p => p.id === id)) {
      setConsultaBilhete(null)
      setDetailId(id)
      return
    }
    const termo = busca.trim()
    const concluir = (resultado: { pedido?: Pedido; erro?: string }) =>
      setConsultaBilhete(atual => atual?.id === id && atual.busca === termo ? { id, busca: termo, ...resultado } : atual)
    setConsultaBilhete({ id, busca: termo })
    try {
      concluir(await leituraComPrazo(async signal => {
        const resposta = await fetch("/api/orders/busca", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }), cache: "no-store", signal,
        })
        if (resposta.status === 401) return { erro: "Sua sessão expirou. Entre novamente no painel." }
        if (resposta.status === 404) return { erro: "Este pedido não está mais disponível." }
        if (!resposta.ok) throw new Error("Bilhete indisponível")
        const { pedido } = await resposta.json() as { pedido?: Pedido }
        if (pedido?.id !== id || !Array.isArray(pedido.itens)) throw new Error("Bilhete inválido")
        return { pedido }
      }))
    } catch {
      concluir({ erro: "Não consegui abrir o pedido. Tente de novo." })
    }
  }

  useEffect(() => {
    if ("setAppBadge" in navigator) {
      const navegador = navigator as NavigatorCompat
      if (emAberto > 0) navegador.setAppBadge?.(emAberto);
      else navegador.clearAppBadge?.();
    }
  }, [emAberto])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const filtroParam = params.get("filtro");
    const pedidoVinculado = params.get("pedido");
    if (pedidoVinculado && /^[a-zA-Z0-9_-]{1,120}$/.test(pedidoVinculado)) pedidoVinculadoRef.current = pedidoVinculado;
    if (isFiltroPedidos(filtroParam)) queueMicrotask(() => setFiltro(filtroParam));
    const abrir = params.get("abrir");
    if (abrir === "novo") {
      const destino = new URL(window.location.href);
      destino.searchParams.delete("abrir");
      window.history.replaceState(window.history.state, "", destino);
      queueMicrotask(() => abrirManualPorAtalho());
    }
    // Navegar para /pedidos?acao=pausar nunca pode executar uma ação sensível.
    // Só a confirmação explícita no controle envia o POST autenticado.
  }, [])

  useEffect(() => {
    const id = pedidoVinculadoRef.current
    if (!id || !jaCarregouPedidos || erroCarga) return
    const vinculado = pedidos.find((p) => p.id === id)
    queueMicrotask(() => {
      if (pedidoVinculadoRef.current !== id) return
      pedidoVinculadoRef.current = null
      if (vinculado) {
        setFiltro(vinculado.status)
        setDetailId(vinculado.id)
      } else {
        setAvisoPedidoVinculado(true)
      }
      const destino = new URL(window.location.href)
      destino.searchParams.delete("pedido")
      window.history.replaceState(window.history.state, "", destino)
    })
  }, [pedidos, jaCarregouPedidos, erroCarga])

  useEffect(() => {
    if (!jaCarregouPedidos || erroCarga || !window.matchMedia("(min-width: 1024px)").matches) return
    // O bilhete aberto por Conversas tem prioridade sobre a seleção padrão.
    if (pedidoVinculadoRef.current || filtroDetalheAutomaticoRef.current === filtro) return
    filtroDetalheAutomaticoRef.current = filtro
    if (filtro === "tempo_real" || filtro === "arquivados" || busca.trim()) return
    const primeiro = filtro === "novo"
      ? pedidosFiltrados.reduce<Pedido | undefined>((atual, p) => {
          const tempo = (pedido: Pedido) => Number.parseInt(pedido.id, 10) || Date.parse(pedido.horario) || 0
          return !atual || tempo(p) > tempo(atual) ? p : atual
        }, undefined)
      : pedidosFiltrados[0]
    if (!primeiro) return
    queueMicrotask(() => setDetailId((atual) => atual && pedidosFiltrados.some(p => p.id === atual) ? atual : primeiro.id))
  }, [busca, erroCarga, filtro, jaCarregouPedidos, pedidosFiltrados])

  const toastVisible = !!toast && toast.expires > now
  const tempoMedioPreparo = calcularMediaPreparoMinutos(pedidos)

  const steps = [
    { key: "novo" as Status, stepLabel: "Novos", count: contagemPorStatus("novo") },
    { key: "em_preparo" as Status, stepLabel: "Em preparo", count: contagemPorStatus("em_preparo") },
    { key: "saiu_entrega" as Status, stepLabel: "Em saída", count: contagemPorStatus("saiu_entrega") },
    { key: "entregue" as Status, stepLabel: "Finalizados", count: contagemPorStatus("entregue") },
    { key: "cancelado" as Status, stepLabel: "Cancelados", count: contagemPorStatus("cancelado") },
  ]

  if (loading) return (
    <div style={{ minHeight: "100vh", background: "var(--background)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ textAlign: "center" }}><div style={{ fontSize: 36, marginBottom: 12 }}>🍕</div><p style={{ color: "var(--foreground-secondary)", fontSize: 14, fontFamily: "'Archivo', sans-serif" }}>Carregando...</p></div>
    </div>
  )

  // Falha na PRIMEIRA carga: sem nenhum pedido em tela, mostrar o painel vazio
  // seria mentir para quem está atendendo. Estado explícito, com recarga
  // manual — e o polling de 3s continua rodando por baixo, então a tela se
  // recupera sozinha assim que o backend voltar.
  if (erroCarga && !jaCarregouPedidos) return (
    <div style={{ minHeight: "100vh", background: "var(--background)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Archivo', sans-serif" }}>
      <div style={{ textAlign: "center", maxWidth: 340, padding: "0 24px" }}>
        <div style={{ fontSize: 36, marginBottom: 12 }}>⚠️</div>
        <p style={{ color: "var(--danger)", fontSize: 15, fontWeight: 800, margin: "0 0 8px" }}>
          Painel sem acesso aos pedidos
        </p>
        <p style={{ color: "var(--foreground-secondary)", fontSize: 13, fontWeight: 600, margin: "0 0 6px", lineHeight: 1.5 }}>
          {MENSAGEM_FALHA_CARGA_PEDIDOS}
        </p>
        <p style={{ color: "var(--foreground-muted)", fontSize: 12, fontWeight: 700, margin: "0 0 20px" }}>
          Código: {erroCarga.motivo}{erroCarga.status ? ` · ${erroCarga.status}` : ""}
        </p>
        <button
          onClick={() => { setErroCarga(null); setLoading(true); void carregarPedidos() }}
          style={{
            background: "color-mix(in srgb, var(--primary) 15%, transparent)",
            border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)",
            borderRadius: 12,
            color: "var(--brand-text)",
            fontSize: 13,
            fontWeight: 800,
            padding: "10px 24px",
            cursor: "pointer",
          }}
        >
          Tentar de novo
        </button>
      </div>
    </div>
  )

  const showSimpleToast = (msg: string) => {
    setSimpleToast(msg); if (simpleToastTimerRef.current) clearTimeout(simpleToastTimerRef.current)
    simpleToastTimerRef.current = setTimeout(() => setSimpleToast(""), 3500)
  }

  const abrirVerificacaoPix = (id: string) => {
    // Cliente editando: atendente não confirma Pix do valor antigo.
    const pedido = pedidos.find(p => p.id === id)
    if (pedido && pedidoEmEdicao(pedido)) {
      showSimpleToast("Cliente editando o pedido. Aguarde ele concluir para conferir o Pix.")
      return
    }
    setPixChecklist({ conferiu: false, valorBate: false, clienteCorreto: false })
    setPixSenha("")
    setPixSenhaVisivel(false)
    setPixErro(null)
    setConfirmPixModal(id)
  }
  // Declaração de função (hoisted) em vez de const: precisa ser referenciável
  // por useDialogA11y logo acima de confirmPixModal, antes deste ponto do
  // arquivo — ver o comentário junto de pixModalRef.
  function resetarVerificacaoPix() {
    setConfirmPixModal(null)
    setPixChecklist({ conferiu: false, valorBate: false, clienteCorreto: false })
    setPixSenha("")
    setPixSenhaVisivel(false)
    setPixErro(null)
  }
  function fecharVerificacaoPix() {
    if (pixConfirmando) return
    resetarVerificacaoPix()
  }
  const checklistCompleto = pixChecklist.conferiu && pixChecklist.valorBate && pixChecklist.clienteCorreto
  const podeConfirmarPix = checklistCompleto && pixSenha.length > 0 && !pixConfirmando

  const confirmarPixManual = async (id: string) => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    if (!podeConfirmarPix) return
    // Modal aberto antes de a edição começar: barra aqui também (o
    // servidor revalida com 409 cliente_editando — fonte da verdade).
    const pedidoAtual = pedidos.find(p => p.id === id)
    if (pedidoAtual && pedidoEmEdicao(pedidoAtual)) {
      setPixSenha("")
      setPixErro("O cliente está editando este pedido. Aguarde ele concluir ou o tempo de edição expirar.")
      void carregarPedidosCompleto(null)
      return
    }
    setPixConfirmando(true)
    setPixErro(null)
    try {
      const r = await fetch("/api/orders/confirmar-pix-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, senha: pixSenha }),
      })
      const data = await r.json().catch(() => ({}))
      if (r.ok) {
        setPedidos(prev => prev.map(p => p.id === id ? {
          ...p,
          pixConfirmado: true,
          pix: { ...p.pix, status: "confirmado", confirmadoPor: data.confirmadoPor || "manual", confirmadoEm: data.confirmadoEm, confirmadoPorNome: data.confirmadoPorNome },
        } : p))
        showSimpleToast(data.avisoOperacional
          ? `⚠️ ${data.avisoOperacional}`
          : `PAGAMENTO CONFIRMADO COM SEGURANÇA — ${formatarValorReais(data.valorConfirmado)} foi registrado como recebido.`)
        setPixConfirmando(false)
        resetarVerificacaoPix()
        return
      }
      if (r.status === 409 && data.code === "cliente_editando") {
        setPixSenha("")
        setPixErro(data.error || "O cliente está editando este pedido. Aguarde ele concluir.")
        setPixConfirmando(false)
        void carregarPedidosCompleto(null)
        return
      }
      if (r.status === 409) {
        // Corrida com a confirmação automática (webhook/conciliador): ela venceu,
        // então só refletimos o estado real e fechamos — nunca duplicamos.
        setPedidos(prev => prev.map(p => p.id === id && data.pedido ? { ...p, ...data.pedido } : p))
        setPixErro(data.error || "Este pagamento já foi confirmado.")
        setPixConfirmando(false)
        setTimeout(resetarVerificacaoPix, 1800)
        return
      }
      if (r.status === 401) {
        setPixErro(data.error || "Senha incorreta. O pagamento não foi confirmado.")
        setPixConfirmando(false)
        return
      }
      setPixErro(data.error || "Não foi possível confirmar agora. Verifique a conexão e tente novamente.")
      setPixConfirmando(false)
    } catch {
      setPixErro("Não foi possível confirmar agora. Verifique a conexão e tente novamente.")
      setPixConfirmando(false)
    }
  }

  const inputStyle: React.CSSProperties = { width: "100%", height: 46, background: "var(--surface)", border: "1px solid var(--surface-secondary)", borderRadius: 12, padding: "0 14px", color: "var(--foreground)", fontSize: 14, fontFamily: "'Archivo', sans-serif", outline: "none", boxSizing: "border-box" }
  const labelStyle: React.CSSProperties = { display: "block", fontSize: 11, fontWeight: 900, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".8px", marginBottom: 6 }
  const pagamentoJaConfirmadoClient = (p: Pick<Pedido, "pixConfirmado" | "pix">): boolean =>
    p.pixConfirmado === true || p.pix?.status === "confirmado"

  // Dinheiro/cartão recebidos (Lucas, 2027-01-01): um toque grava a marca
  // real no servidor; o cliente vê pago_total/Ver pedido no polling.
  // Idempotente no servidor — toque repetido não muda o carimbo.
  const marcarPagamentoRecebido = async (id: string, metodo: "dinheiro" | "cartao") => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    try {
      const r = await fetch("/api/orders/receber-pagamento", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, metodo }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok || !data?.ok) {
        showSimpleToast(data?.error || "Não foi possível marcar como recebido agora.")
        return
      }
      setPedidos(prev => prev.map(p => p.id === id
        ? { ...p, ...(metodo === "dinheiro" ? { dinheiroRecebidoEm: data.recebidoEm } : { cartaoRecebidoEm: data.recebidoEm }) }
        : p))
      showSimpleToast(metodo === "dinheiro" ? "Dinheiro marcado como recebido." : "Cartão marcado como recebido.")
    } catch {
      showSimpleToast("Não foi possível marcar como recebido. Verifique a conexão e tente novamente.")
    }
  }

  const abrirEditarPagamento = (p: Pedido) => {
    setModalEditarPagamento(p.id)
    setFormEditarPagamento({ pagamento: p.pagamento || "", troco: p.troco || "" })
    setErroEdicaoPagamento(null)
  }
  const fecharEditarPagamento = () => {
    if (salvandoEdicaoPagamento) return
    setModalEditarPagamento(null)
    setErroEdicaoPagamento(null)
  }
  const salvarEdicaoPagamento = async () => {
    if (previaFicticia) return // trava interna, sem aviso na tela
    if (!modalEditarPagamento || salvandoEdicaoPagamento) return
    setSalvandoEdicaoPagamento(true)
    setErroEdicaoPagamento(null)
    try {
      const r = await fetch(`/api/pedido-app/${modalEditarPagamento}/editar-pagamento-admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formEditarPagamento),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok || !data?.ok) {
        setErroEdicaoPagamento(data?.error || "Não foi possível salvar agora. Tente de novo.")
        setSalvandoEdicaoPagamento(false)
        return
      }
      setPedidos(prev => prev.map(p => p.id === modalEditarPagamento ? {
        ...p,
        pagamento: data.pagamento ?? p.pagamento,
        troco: data.troco,
        pix: data.pix ?? (data.pixSubstituido ? undefined : p.pix),
      } : p))
      showSimpleToast("Forma de pagamento atualizada.")
      setSalvandoEdicaoPagamento(false)
      setModalEditarPagamento(null)
    } catch {
      setErroEdicaoPagamento("Não foi possível salvar agora. Verifique a conexão e tente de novo.")
      setSalvandoEdicaoPagamento(false)
    }
  }

  const finalizarPedidoSilencioso = async (id: string) => {
    if (await avancarStatus(id, "entregue", undefined, undefined, { silent: true })) {
      setFinalizarModal(aberto => aberto === id ? null : aberto)
      setDetailId(aberto => aberto === id ? null : aberto)
    }
  }

  const renderDetalhe = (p: Pedido, somenteConsulta = false) => {
    const premio = premioDoPedido(p)
    const mins = p.status === "saiu_entrega"
      ? idadeDaEtapaMinutos(p, now)
      : tempoDesde(p.horario, p.horarioInicio, now)
    const meta = p.status === "saiu_entrega" ? LIMIAR_ENTREGA_MIN : 40
    const { dash, color: ringColor } = timerDash(mins, meta)
    const sc = STATUS_COLOR[p.status]
    const isDone = p.status === "entregue"
    const isCanceled = p.status === "cancelado"
    const isDineInDetail = p.tipoEntrega === "dine_in" || p.endereco === "Consumo no local"
    const nextStatus = NEXT_STATUS[p.status]
    const firstName = p.cliente.split(" ")[0]
    const pagamento = p.pagamento || ""
    const isPix = pagamento.toLowerCase().includes("pix")
    const hibridoParts = parseHybridPayment(pagamento)
    const payDot = isPix ? "var(--success)" : pagamento.toLowerCase().includes("cart") ? "var(--info)" : "var(--primary)"
    const isRetirada = !isDineInDetail && (!p.tipoEntrega || p.tipoEntrega === "pickup" || p.tipoEntrega === "retirada" || p.endereco === "Retirada na loja")
    const emEdicaoDetail = pedidoEmEdicao(p)
    const foiEditadoDetail = pedidoFoiEditado(p)
    return (
      <>
        {/* Cabeçalho */}
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 7 }}>
            <span style={{ alignSelf: "flex-start", background: sc.accentBg, color: sc.accent, fontSize: 11, fontWeight: 900, letterSpacing: "1.2px", padding: "5px 10px", borderRadius: 8, textTransform: "uppercase", border: `1px solid ${sc.accentBorder}` }}>{getStatusLabel(p)}</span>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, letterSpacing: "-0.6px", lineHeight: 1.1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.numero != null ? `#${p.numero} · ` : ""}{p.cliente}</h2>
            <span style={{ fontSize: 12, color: "var(--foreground-secondary)", fontWeight: 600 }}>{somenteConsulta ? `Recebido em ${[p.data, p.horario].filter(Boolean).join(" às ")}` : p.status === "saiu_entrega" ? `Na rua há ${mins} min` : `Recebido às ${p.horario} · há ${mins} min`}</span>
            {premio && <SeloPremio premio={premio} />}
            <ReservaMotoboyDetalhe pedido={p} semPino={semPinoNoMapa.includes(p.id)} />
          </div>
          {!somenteConsulta && <div style={{ position: "relative", width: 50, height: 50, flexShrink: 0 }}>
            <svg width="50" height="50" viewBox="0 0 50 50" style={{ transform: "rotate(-90deg)", display: "block" }}>
              <circle cx="25" cy="25" r="21" fill="none" stroke="var(--surface-secondary)" strokeWidth="4" />
              <circle cx="25" cy="25" r="21" fill="none" stroke={isDone ? "var(--success)" : ringColor} strokeWidth="4" strokeLinecap="round" strokeDasharray="131.9" strokeDashoffset={isDone ? 0 : dash} style={{ transition: "stroke-dashoffset 1s linear, stroke .4s" }} />
            </svg>
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <span style={{ fontSize: 16, fontWeight: 900, lineHeight: 1, color: isDone ? "var(--success)" : ringColor }}>{mins}</span>
              <span style={{ fontSize: 7.5, fontWeight: 800, color: "var(--foreground-secondary)", letterSpacing: "1px" }}>MIN</span>
            </div>
          </div>}
        </div>

        {emEdicaoDetail && (
          <div style={{ background: "color-mix(in srgb, var(--info) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--info) 30%, transparent)", borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 13, fontWeight: 900, color: "var(--info)" }}>✎ Cliente editando o pedido</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--foreground-secondary)" }}>O cliente está alterando este pedido. Aguarde a finalização para revisar e aceitar.</span>
            {p.editExpiresAt && <span style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Edição expira em alguns minutos</span>}
          </div>
        )}
        {!emEdicaoDetail && foiEditadoDetail && (
          <div style={{ background: "var(--attention-surface)", border: "1px solid var(--attention-border)", borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 900, color: "var(--attention-text)" }}>✎ Pedido alterado pelo cliente</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--foreground-secondary)" }}>Revise as alterações antes de aceitar.</span>
            {p.changesSummary && p.changesSummary.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 4 }}>
                <span style={{ fontSize: 10, fontWeight: 900, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".5px" }}>Alterações realizadas</span>
                {p.changesSummary.map((linha, i) => (
                  <span key={i} style={{ fontSize: 12, fontWeight: 700, color: "var(--foreground)" }}>• {linha}</span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Informações completas */}
        <div style={{ background: "var(--surface)", borderRadius: 14, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          {p.telefone && p.telefone !== "App" && (
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Telefone</span>
              <span style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)" }}>{p.telefone}</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Tipo</span>
            <span style={{ fontSize: 13, fontWeight: 800, color: isDineInDetail ? "var(--attention)" : isRetirada ? "var(--text-primary)" : "var(--info)" }}>{isDineInDetail ? "Consumo no local 🍽️" : isRetirada ? "Retirada na loja" : "Delivery"}</span>
          </div>
          {!isRetirada && !isDineInDetail && (
            <>
              {p.bairro && <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Bairro</span><span style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground)" }}>{p.bairro}</span></div>}
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Endereço</span>
                <span style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground)", textAlign: "right", maxWidth: "60%" }}>{p.endereco}</span>
              </div>
              {p.referencia && <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Referência</span><span style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground)", textAlign: "right", maxWidth: "60%" }}>{p.referencia}</span></div>}
              {p.taxaEntrega != null && p.taxaEntrega > 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Taxa entrega</span><span style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground)" }}>R$ {p.taxaEntrega.toFixed(2).replace(".", ",")}</span></div>}
            </>
          )}
        </div>

        {/* Itens */}
        <div style={{ background: sc.accentBg, borderRadius: 14, padding: "12px 13px" }}>
          <span style={{ fontSize: 10, fontWeight: 900, textTransform: "uppercase", letterSpacing: "1px", color: "var(--foreground-secondary)", display: "block", marginBottom: 8 }}>Pedido</span>
          {p.itens.map((item, i) => (
            <div key={i}>
              {i > 0 && <div style={{ height: 1, background: "rgba(var(--overlay-rgb), 0.04)", margin: "6px 0" }} />}
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(var(--overlay-rgb), 0.06)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 17 }}>
                  {(() => {
                    const snapshotItens = p.snapshotOficial?.itens
                    const selecao = snapshotItens?.length === p.itens.length ? snapshotItens[i]?.selecao : undefined
                    const chave = selecao && ("productId" in selecao ? selecao.productId : selecao.flavorIds.length === 1 ? selecao.flavorIds[0] : undefined)
                    const arte = menuIllustration(chave || undefined)
                    return arte ? <Image src={arte} alt="" width={36} height={36} unoptimized style={{ objectFit: "contain" }} /> : getItemIcon(item)
                  })()}
                </div>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: "var(--foreground)", overflowWrap: "anywhere" }}>{item}</span>
              </div>
            </div>
          ))}
          {p.observacao && <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: "var(--brand-text)", background: "color-mix(in srgb, var(--primary) 8%, transparent)", borderRadius: 8, padding: "6px 10px" }}>Obs: {p.observacao}</div>}
        </div>

        {/* Pagamento detalhado */}
        {hibridoParts ? (
          <div style={{ background: "color-mix(in srgb, var(--primary) 7%, transparent)", border: "1px solid color-mix(in srgb, var(--primary) 20%, transparent)", borderRadius: 12, padding: "12px 14px" }}>
            <div style={{ fontSize: 10, fontWeight: 900, color: "var(--foreground-secondary)", textTransform: "uppercase", letterSpacing: ".8px", marginBottom: 8 }}>Pagamento Misto</div>
            {hibridoParts.map((pp, i) => {
              const ehPix = /pix/i.test(pp.metodo)
              const revisaoOuSuspeito = ehPix ? labelPixRevisaoOuSuspeito(p) : null
              return (
                <div key={i} style={{ marginBottom: 4 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 800, color: "var(--brand-text)" }}>
                    <span>{pp.metodo}</span><span>R$ {pp.valor.toFixed(2).replace(".", ",")}</span>
                  </div>
                  {ehPix && (
                    <div style={{ marginTop: 2 }}>
                      {p.pixConfirmado ? (
                        <span style={{ fontSize: 11, color: "var(--success)", fontWeight: 800 }}>{labelPixConfirmado(p)}</span>
                      ) : revisaoOuSuspeito ? (
                        <span style={{ fontSize: 11, color: p.pix?.status === "suspeito" ? "var(--danger)" : "var(--attention-text)", fontWeight: 800 }}>{revisaoOuSuspeito}</span>
                      ) : (
                        <span style={{ fontSize: 11, color: "var(--attention-text)", fontWeight: 800 }}>⏳ Aguardando confirmação</span>
                      )}
                      {!p.pixConfirmado && !revisaoOuSuspeito && motivoResumidoPix(p) && (
                        <div style={{ marginTop: 2, fontSize: 11, fontWeight: 700, color: "var(--foreground-secondary)" }}>{motivoResumidoPix(p)}</div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            {p.troco && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, color: "var(--foreground-secondary)", marginTop: 6 }}>
                <span>Troco</span><span>{p.troco === "Sem troco" ? "Sem troco" : p.troco}</span>
              </div>
            )}
            <div style={{ borderTop: "1px solid color-mix(in srgb, var(--primary) 15%, transparent)", marginTop: 6, paddingTop: 6, display: "flex", justifyContent: "space-between", fontSize: 16, fontWeight: 900, color: "var(--brand-text)" }}>
              <span>Total</span><span>R$ {p.total.toFixed(2).replace(".", ",")}</span>
            </div>
          </div>
        ) : isPix && !isCanceled ? (
          p.pixConfirmado ? (
            p.pix?.confirmadoPor === "manual" ? (
              <div style={{ background: "color-mix(in srgb, var(--success) 10%, transparent)", border: "1.5px solid color-mix(in srgb, var(--success) 35%, transparent)", borderRadius: 14, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="4" stroke="var(--success)" strokeWidth="2"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" stroke="var(--success)" strokeWidth="2" strokeLinecap="round"/><path d="M9 12l2 2 4-4" stroke="var(--success)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  <span style={{ fontSize: 12, fontWeight: 900, color: "var(--success)", textTransform: "uppercase", letterSpacing: ".6px" }}>Pagamento confirmado manualmente</span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 900, color: "var(--foreground)" }}>{formatarValorReais(p.pix?.valorEsperado ?? p.total)}</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--foreground-secondary)", lineHeight: 1.5 }}>
                  Confirmado manualmente por <strong>{p.pix?.confirmadoPorNome || "atendente"}</strong> em {formatarDataHoraBR(p.pix?.confirmadoEm)}.
                </div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "var(--foreground-muted)" }}>Origem: painel /pedidos · Pedido {p.numero != null ? `#${p.numero}` : p.id}</div>
              </div>
            ) : (
              <div style={{ background: "color-mix(in srgb, var(--success) 10%, transparent)", border: "1.5px solid color-mix(in srgb, var(--success) 35%, transparent)", borderRadius: 14, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 2l7 3v6c0 5-3.2 8.4-7 9.7C8.2 19.4 5 16 5 11V5l7-3z" stroke="var(--success)" strokeWidth="2" strokeLinejoin="round"/><path d="M9 12l2 2 4-4" stroke="var(--success)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  <span style={{ fontSize: 12, fontWeight: 900, color: "var(--success)", textTransform: "uppercase", letterSpacing: ".6px" }}>Pagamento confirmado automaticamente</span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 900, color: "var(--foreground)" }}>{formatarValorReais(p.pix?.valorEsperado ?? p.total)}</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--foreground-secondary)" }}>
                  {p.pix?.confirmadoPor === "comprovante" ? "Confirmado por comprovante validado." : "Mercado Pago confirmou a entrada deste valor."}
                  {p.pix?.confirmadoEm ? ` ${formatarDataHoraBR(p.pix.confirmadoEm)}.` : ""}
                </div>
              </div>
            )
          ) : (
            <div style={{ background: "var(--attention-surface)", border: "1.5px solid var(--attention-border)", borderRadius: 14, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="var(--attention-text)" strokeWidth="2"/><path d="M12 7v6l4 2" stroke="var(--attention-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                <span style={{ fontSize: 13, fontWeight: 900, color: "var(--attention-text)", textTransform: "uppercase", letterSpacing: ".6px" }}>PIX ainda não confirmado</span>
              </div>
              <div style={{ fontSize: 13, fontWeight: 800, color: "var(--attention-text)", lineHeight: 1.5 }}>Não libere este pedido antes de conferir a entrada do dinheiro.</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, background: "rgba(var(--overlay-rgb), 0.04)", borderRadius: 10, padding: "10px 12px" }}>
                <Row label="Valor esperado" value={formatarValorReais(p.pix?.valorEsperado ?? p.total)} />
                <Row label="Cliente" value={p.cliente} />
                <Row label="Pedido" value={p.numero != null ? `#${p.numero}` : p.id} />
                <Row label="Provider" value={p.pix?.provider === "mercadopago" ? "Mercado Pago" : "Pix manual"} />
                <Row label="Criado às" value={p.horario} />
                <Row label="Status atual" value="Ainda não confirmado pelo sistema" />
              </div>
              {pixTemComprovanteNaoValidado(p) && (
                <div style={{ background: p.pix?.status === "suspeito" ? "color-mix(in srgb, var(--danger) 12%, transparent)" : "color-mix(in srgb, var(--attention-text) 12%, transparent)", border: `1px solid ${p.pix?.status === "suspeito" ? "var(--danger)" : "var(--attention-border)"}`, borderRadius: 10, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 3 }}>
                  <span style={{ fontSize: 12, fontWeight: 900, color: p.pix?.status === "suspeito" ? "var(--danger)" : "var(--attention-text)", textTransform: "uppercase", letterSpacing: ".4px" }}>Comprovante recebido</span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--foreground-secondary)" }}>Confira no banco ou Mercado Pago se o dinheiro realmente entrou.</span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: "var(--foreground-muted)" }}>Comprovante não é confirmação de pagamento.</span>
                </div>
              )}
              {!somenteConsulta && !isDone && !emEdicaoDetail && (
                <>
                  <button onClick={() => abrirVerificacaoPix(p.id)} style={{ height: 48, border: "none", borderRadius: 12, background: "var(--attention-text)", color: "var(--background)", fontSize: 14, fontWeight: 900, letterSpacing: ".2px" }}>
                    VERIFICAR PAGAMENTO
                  </button>
                  <span style={{ fontSize: 10, fontWeight: 800, color: "var(--foreground-muted)", textAlign: "center", textTransform: "uppercase", letterSpacing: ".4px" }}>Ação manual de exceção</span>
                </>
              )}
            </div>
          )
        ) : (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "var(--foreground-secondary)" }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: payDot, flexShrink: 0 }} />
                {pagamento || "Pagamento não informado"}
              </div>

            </div>
          </div>
        )}

        {/* Verificar pagamento — pagamento misto com Pix ainda não confirmado (breakdown acima não é alterado) */}
        {!somenteConsulta && hibridoParts && isPix && !p.pixConfirmado && !isDone && !isCanceled && !emEdicaoDetail && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <button onClick={() => abrirVerificacaoPix(p.id)} style={{ height: 46, border: "1px solid var(--attention-border)", borderRadius: 14, background: "var(--attention-surface)", color: "var(--attention-text)", fontSize: 14, fontWeight: 900, flexShrink: 0 }}>
              VERIFICAR PAGAMENTO
            </button>
            <span style={{ fontSize: 10, fontWeight: 800, color: "var(--foreground-muted)", textAlign: "center", textTransform: "uppercase", letterSpacing: ".4px" }}>Ação manual de exceção</span>
          </div>
        )}

        {/* Dinheiro/cartão recebidos (Lucas, 2027-01-01): selo verde com
            peso quando já recebido; botão limpo, sem vidro, para marcar.
            Vale também depois de entregue — é quando o dinheiro chega.
            Cancelado e cliente editando: nada aqui. */}
        {!isCanceled && !emEdicaoDetail && (/dinheiro/i.test(pagamento) || /cart|crédito|credito|débito|debito/i.test(pagamento)) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {/dinheiro/i.test(pagamento) && (p.dinheiroRecebidoEm ? (
              <span style={{ fontSize: 13, color: "var(--success)", fontWeight: 800 }}>✓ Dinheiro recebido</span>
            ) : !somenteConsulta && (
              <button onClick={() => marcarPagamentoRecebido(p.id, "dinheiro")} style={{ height: 44, border: "1.5px solid var(--success)", borderRadius: 12, background: "var(--surface)", color: "var(--success)", fontSize: 14, fontWeight: 800 }}>
                Marcar dinheiro como recebido
              </button>
            ))}
            {/cart|crédito|credito|débito|debito/i.test(pagamento) && (p.cartaoRecebidoEm ? (
              <span style={{ fontSize: 13, color: "var(--success)", fontWeight: 800 }}>✓ Cartão recebido</span>
            ) : !somenteConsulta && (
              <button onClick={() => marcarPagamentoRecebido(p.id, "cartao")} style={{ height: 44, border: "1.5px solid var(--success)", borderRadius: 12, background: "var(--surface)", color: "var(--success)", fontSize: 14, fontWeight: 800 }}>
                Marcar cartão como recebido
              </button>
            ))}
          </div>
        )}

        <div className="po-detail__total" aria-label="Total do pedido">
          <span>Total do pedido</span>
          <strong>{isPix && p.pixConfirmado && <MarcasPagamentoPedido pagamento={pagamento} somentePix />}{formatarValorReais(p.total)}</strong>
        </div>

        {/* Editar forma de pagamento — só antes de qualquer confirmação real do dinheiro */}
        {!somenteConsulta && !isDone && !isCanceled && !emEdicaoDetail && !p.comandaId && pagamento !== PAGAMENTO_SALAO_EM_ABERTO && !pagamentoJaConfirmadoClient(p) && !p.dinheiroRecebidoEm && !p.cartaoRecebidoEm && (
          <button onClick={() => abrirEditarPagamento(p)} style={{ height: 40, border: "1px solid var(--surface-secondary)", borderRadius: 12, background: "transparent", color: "var(--foreground-secondary)", fontSize: 13, fontWeight: 800 }}>
            Editar forma de pagamento
          </button>
        )}

        {/* Alterar status dropdown — indisponível enquanto o cliente edita */}
        {!somenteConsulta && !isDone && !isCanceled && !emEdicaoDetail && (
          <div>
            {modalAlterarStatus === p.id ? (
              <div style={{ background: "var(--surface)", border: "1px solid var(--surface-secondary)", borderRadius: 14, overflow: "hidden" }}>
                <div style={{ padding: "10px 14px", fontSize: 11, fontWeight: 900, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".8px" }}>Alterar status</div>
                {STATUS_OPTS.map(opt => (
                  <button key={opt.value} onClick={() => avancarStatus(p.id, opt.value)} disabled={p.status === opt.value} style={{ width: "100%", padding: "12px 14px", background: p.status === opt.value ? STATUS_COLOR[opt.value].accentBg : "transparent", border: "none", borderTop: "1px solid var(--surface-secondary)", color: p.status === opt.value ? STATUS_COLOR[opt.value].accent : "var(--foreground-secondary)", fontSize: 14, fontWeight: 800, textAlign: "left", cursor: p.status === opt.value ? "default" : "pointer" }}>
                    {opt.label} {p.status === opt.value && "· atual"}
                  </button>
                ))}
                <button onClick={() => setModalAlterarStatus(null)} style={{ width: "100%", padding: "12px 14px", background: "transparent", border: "none", borderTop: "1px solid var(--surface-secondary)", color: "var(--foreground-muted)", fontSize: 13, fontWeight: 800, textAlign: "center" }}>Cancelar</button>
              </div>
            ) : (
              <button onClick={() => setModalAlterarStatus(p.id)} style={{ width: "100%", height: 44, border: "1px solid var(--surface-secondary)", borderRadius: 12, background: "transparent", color: "var(--foreground-secondary)", fontSize: 13, fontWeight: 800 }}>Alterar status</button>
            )}
          </div>
        )}

        {/* Ação principal: mesma verificação e despacho que os cartões da fila. */}
        {!somenteConsulta && !isDone && !isCanceled && nextStatus && !pixPendenteParaAceite(p) && (
          <button
            onClick={() => void acionarEtapaPrincipal(p, true)}
            disabled={atualizando.has(p.id) || emEdicaoDetail}
            title={emEdicaoDetail ? "Aguarde o cliente concluir a edição" : undefined}
            style={{ height: 58, border: "none", borderRadius: 16, background: emEdicaoDetail ? "var(--surface-secondary)" : sc.btnBg, color: emEdicaoDetail ? "var(--foreground-muted)" : sc.btnFg, fontSize: 17, fontWeight: 900, letterSpacing: "-0.2px", flexShrink: 0, opacity: atualizando.has(p.id) ? 0.6 : 1, cursor: emEdicaoDetail ? "not-allowed" : "pointer" }}
          >
            {emEdicaoDetail ? "Aguarde o cliente concluir" : getActionLabel(p)}
          </button>
        )}
        {isDone && <div style={{ height: 54, borderRadius: 16, background: "color-mix(in srgb, var(--success) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--success) 30%, transparent)", color: "var(--success)", fontSize: 15, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>Entregue · tudo certo ✓</div>}

        {/* Finalizar no detalhe — bloqueado durante edição do cliente */}
        {!somenteConsulta && !isDone && !isCanceled && !emEdicaoDetail && (
          <button disabled={atualizando.has(p.id) || pixPendenteParaAceite(p)} onClick={() => { setDetailId(null); setFinalizarModal(p.id) }} style={{ height: 44, border: "1px solid rgba(var(--overlay-rgb), 0.07)", borderRadius: 14, background: "transparent", color: "var(--foreground-muted)", fontSize: 13, fontWeight: 800, flexShrink: 0 }}>
            Finalizar pedido
          </button>
        )}

        {/* WhatsApp */}
        {p.telefone && p.telefone !== "App" && (
          <button onClick={() => previaFicticia ? undefined : window.open(whatsappLink(p.telefone), "_blank")} style={{ height: 46, border: "1px solid var(--border)", borderRadius: 14, background: "transparent", color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, flexShrink: 0 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--success)" }} />
            Falar com {firstName} no WhatsApp
          </button>
        )}

        {/* Cancelar — bloqueado durante edição do cliente (mesma regra do aceite) */}
        {!somenteConsulta && !isDone && !isCanceled && !emEdicaoDetail && (
          <button onClick={() => cancelarPedido(p.id)} disabled={cancelandoId === p.id} style={{ height: 46, border: "1px solid color-mix(in srgb, var(--danger) 35%, transparent)", borderRadius: 14, background: "color-mix(in srgb, var(--danger) 6%, transparent)", color: "var(--danger)", fontSize: 14, fontWeight: 800, flexShrink: 0, opacity: cancelandoId === p.id ? 0.6 : 1 }}>
            {cancelandoId === p.id ? "Cancelando..." : "Cancelar pedido"}
          </button>
        )}

        {/* Imprimir pedido — bloqueado antes do aceite enquanto o cliente edita, para nunca imprimir uma versão desatualizada */}
        {!somenteConsulta && !emEdicaoDetail && (
          <button onClick={() => window.open(`/pedidos/${p.id}/imprimir`, "_blank")} style={{ height: 44, border: "1px solid rgba(var(--overlay-rgb), 0.1)", borderRadius: 14, background: "transparent", color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, flexShrink: 0 }}>
            🖨️ Imprimir pedido
          </button>
        )}


      </>
    )
  }

  const avisoBilheteConsultado = bilheteConsultado && !bilheteConsultado.pedido && (
    <div className="po-detail__empty">
      {bilheteConsultado.erro ? <>
        <strong role="alert">{bilheteConsultado.erro}</strong>
        <button type="button" className="po-card__detalhes" onClick={() => void abrirResultadoBusca(bilheteConsultado.id)}>Tentar de novo</button>
      </> : <strong role="status">Abrindo o pedido…</strong>}
    </div>
  )

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800;900&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        html, body { margin: 0; padding: 0; background: var(--background); }
        button { cursor: pointer; font-family: 'Archivo', sans-serif; }
        @keyframes cbPulse { 0%{box-shadow:0 0 0 0 color-mix(in srgb, var(--success) 55%, transparent)} 70%{box-shadow:0 0 0 7px color-mix(in srgb, var(--success) 1%, transparent)} 100%{box-shadow:0 0 0 0 color-mix(in srgb, var(--success) 1%, transparent)} }
        @keyframes cbRedPulse { 0%{box-shadow:0 0 0 0 color-mix(in srgb, var(--danger) 50%, transparent)} 70%{box-shadow:0 0 0 7px color-mix(in srgb, var(--danger) 1%, transparent)} 100%{box-shadow:0 0 0 0 color-mix(in srgb, var(--danger) 1%, transparent)} }
        @keyframes cbUrgentGlow { 0%,100%{border-color:color-mix(in srgb, var(--danger) 45%, transparent)} 50%{border-color:color-mix(in srgb, var(--danger) 90%, transparent)} }
        @keyframes cbGlowO { 0%,100%{box-shadow:0 0 0 0 color-mix(in srgb, var(--primary) 15%, transparent)} 50%{box-shadow:0 0 0 10px color-mix(in srgb, var(--primary) 4%, transparent)} }
        @keyframes cbGlowY { 0%,100%{box-shadow:0 0 0 0 color-mix(in srgb, var(--primary) 15%, transparent)} 50%{box-shadow:0 0 0 10px color-mix(in srgb, var(--primary) 4%, transparent)} }
        @keyframes cbGlowB { 0%,100%{box-shadow:0 0 0 0 color-mix(in srgb, var(--info) 15%, transparent)} 50%{box-shadow:0 0 0 10px color-mix(in srgb, var(--info) 4%, transparent)} }
        @keyframes cbGlowG { 0%,100%{box-shadow:0 0 0 0 color-mix(in srgb, var(--success) 15%, transparent)} 50%{box-shadow:0 0 0 10px color-mix(in srgb, var(--success) 4%, transparent)} }
        @keyframes cbGlowR { 0%,100%{box-shadow:0 0 0 0 color-mix(in srgb, var(--danger) 15%, transparent)} 50%{box-shadow:0 0 0 10px color-mix(in srgb, var(--danger) 4%, transparent)} }
        @keyframes cbCardIn { from{opacity:0;transform:translateY(16px) scale(.97)} to{opacity:1;transform:none} }
        @keyframes cbCardOut { to{opacity:0;transform:translateX(48px) scale(.96)} }
        @keyframes cbFlash { 0%{transform:scale(1)} 30%{transform:scale(1.012);box-shadow:0 0 0 3px color-mix(in srgb, var(--primary) 55%, transparent)} 100%{transform:scale(1);box-shadow:0 0 0 0 color-mix(in srgb, var(--primary) 1%, transparent)} }
        @keyframes cbToastIn { from{opacity:0;transform:translateY(14px)} to{opacity:1;transform:none} }
        @keyframes cbSheetUp { from{transform:translateY(100%)} to{transform:none} }
        @keyframes cbFadeIn { from{opacity:0} to{opacity:1} }
        @keyframes cbCancelGlow { 0%,100%{border-color:color-mix(in srgb, var(--danger) 30%, transparent)} 50%{border-color:color-mix(in srgb, var(--danger) 70%, transparent)} }
        @keyframes cbShimmer { 0%{background-position:-200% 0} 100%{background-position:200% 0} }
        @keyframes cbWait { 0%,100%{opacity:1} 50%{opacity:.35} }
        .cb-header { background:var(--background); border-bottom:1px solid var(--surface); padding:calc(env(safe-area-inset-top) + 12px) 16px 12px; }
        @media (max-width: 767px) { .cb-header .cb-desktop-action { display: none; } }
        .cb-metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; margin-bottom:10px; }
        .cb-main { padding:12px 16px; display:flex; flex-direction:column; gap:14px; }
        .cbBusca::placeholder { color: var(--border-strong); }
        .cbBusca:focus { border-color: var(--brand-text) !important; box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 10%, transparent); }
        .cbInput:focus { border-color: var(--brand-text) !important; outline: none; }
        .cbPipeScroll { display:flex; gap:4px; overflow-x:auto; scrollbar-width:none; flex:1; }
        .cbPipeScroll::-webkit-scrollbar { display:none; }
        .cb-workspace { display:flex; flex:1; min-height:0; overflow:hidden; }
        .cb-list-col { flex:1; overflow-y:auto; padding:12px 16px; display:flex; flex-direction:column; gap:10px; }
        .cb-list-col.cb-chat-mode { padding:0 !important; gap:0 !important; overflow:hidden !important; }
        .cb-detail-col { display:none; }
        .po-fila{--po-largura-bilhete:clamp(310px,31vw,420px);display:grid;grid-template-columns:minmax(0,1fr);align-items:start}
        .po-fila .po-controles{grid-column:1;grid-row:1;position:sticky;top:env(safe-area-inset-top,0px);z-index:10;min-width:0;background:var(--background);padding:8px 16px}
        .po-fila .cb-workspace{grid-column:1/-1;grid-row:2}
        .po-fila .po-painel-mapa{display:none}
        .po-fila--conversas{display:flex;flex-direction:column;flex:1;min-height:0;align-items:stretch}
        .po-fila--conversas .po-controles{position:static;flex:none}
        .po-erro-arquivados{background:var(--surface);padding:16px;border-radius:12px}
        .po-erro-arquivados button{padding:8px;color:var(--brand-text);font-weight:750}
        @media(min-width:768px){.po-fila .po-controles{padding-inline:24px}}
        @media(min-width:1024px){
          .po-fila.po-painel-rota:not(.po-fila--conversas){grid-template-columns:minmax(0,1fr) var(--po-largura-bilhete)}
          .po-fila.po-painel-rota:not(.po-fila--conversas) .po-painel-mapa{display:block;grid-column:2;grid-row:1;margin:8px 24px 0 0}
        }
        .cb-mob-sheet-wrap { display:block; }
        .cb-row:active { opacity:.85; }
        /* ── Chat layout ── */
        /* Só no modo conversa: fixa a altura da viewport para o container, fazendo
           a lista de mensagens rolar (flex-1/min-h-0/overflow) e o composer ficar
           sempre fixo no rodapé. Não afeta a listagem normal de pedidos. */
        html:has(.cb-chat-mode),body:has(.cb-chat-mode) { overflow:hidden; height:100%; }
        /* Telas estreitas usam o detalhe em modal; a coluna lateral
           só aparece quando há espaço para manter a fila utilizável. */
        /* Bottom sheet do detalhe do pedido é overlay de verdade só no
           mobile/tablet (< 1024px); nessa faixa trava o scroll do fundo enquanto
           está aberto. No desktop o detalhe é o <aside> inline (não é
           overlay) e o body precisa continuar rolando — ver useDialogA11y
           com travarScroll:false acima. */
        @media (max-width: 1023px) {
          html:has(.cb-mob-sheet-wrap),body:has(.cb-mob-sheet-wrap) { overflow:hidden; }
        }
        .ps-content:has(.cb-chat-mode) { display:flex; flex-direction:column; height:100svh; min-height:0; overflow:hidden; }
        .ps-content:has(.cb-chat-mode) .cb-header { flex-shrink:0; }
        .cb-chat-root { display:flex; flex:1; min-height:0; overflow:hidden; }
        .cb-chat-left { display:flex; flex-direction:column; overflow:hidden; width:100%; }
        .cb-chat-left-inner { flex:1; overflow-y:auto; }
        .cb-chat-right { display:none; flex-direction:column; flex:1; overflow:hidden; min-height:0; }
        .cb-chat-right.cb-mob-visible { display:flex; }
        .cb-mob-back { display:inline-flex; }
        .cb-chat-msg-area { flex:1; overflow-y:auto; padding:12px 14px; display:flex; flex-direction:column; gap:6px; }
        .cb-chat-msg-area::-webkit-scrollbar { width:4px; }
        .cb-chat-msg-area::-webkit-scrollbar-thumb { background:var(--border); border-radius:2px; }
        .cb-chat-left-inner::-webkit-scrollbar { width:3px; }
        .cb-chat-left-inner::-webkit-scrollbar-thumb { background:var(--surface); border-radius:2px; }
        .cb-chat-item { width:100%; text-align:left; background:transparent; border:none; border-bottom:1px solid var(--surface); padding:10px 14px; cursor:pointer; display:flex; align-items:center; gap:10px; transition:background .1s; }
        .cb-chat-item:hover { background:rgba(var(--overlay-rgb), 0.03); }
        .cb-chat-item.cb-chat-item-active { background:var(--background); border-left:3px solid var(--primary); padding-left:11px; }
        @keyframes cb-pulse-urgent { 0%,100%{background:color-mix(in srgb, var(--primary) 4%, transparent)} 50%{background:color-mix(in srgb, var(--primary) 11%, transparent)} }
        .cb-chat-item.cb-chat-item-urgente { animation:cb-pulse-urgent 2s ease-in-out infinite; border-left:3px solid var(--primary); padding-left:11px; }
        .cb-chat-item.cb-chat-item-urgente:hover { background:color-mix(in srgb, var(--primary) 9%, transparent) !important; }
        .cb-chat-item.cb-chat-item-alerta { border-left:3px solid var(--primary); padding-left:11px; }
        .cb-chat-item.cb-chat-item-alerta:hover { background:color-mix(in srgb, var(--primary) 7%, transparent) !important; }
        @keyframes cb-pulse-nova-msg { 0%,100%{background:color-mix(in srgb, var(--success) 4%, transparent)} 50%{background:color-mix(in srgb, var(--success) 11%, transparent)} }
        .cb-chat-item.cb-chat-item-nova-msg { animation:cb-pulse-nova-msg 1.8s ease-in-out infinite; border-left:3px solid var(--success); padding-left:11px; }
        .cb-chat-item.cb-chat-item-nova-msg:hover { background:color-mix(in srgb, var(--success) 9%, transparent) !important; }
        .cb-assumir-btn { background:var(--primary); color:var(--background); border:none; border-radius:5px; padding:3px 8px; font-size:9px; font-weight:900; cursor:pointer; white-space:nowrap; flex-shrink:0; line-height:1.4; }
        .cb-assumir-btn:hover { background:var(--primary); }
        .cb-assumir-btn:disabled { opacity:.65; cursor:default; }
        .cb-chat-textarea { width:100%; background:var(--background); border:1px solid var(--surface-secondary); border-radius:10px; padding:9px 12px; color:var(--foreground); font-size:13px; resize:none; font-family:inherit; outline:none; box-sizing:border-box; line-height:1.4; }
        .cb-chat-textarea:focus { border-color:var(--brand-text); }
        @media (min-width: 768px) {
          .cb-header { border-bottom:1px solid var(--surface); padding:24px 28px 20px; position:static; }
          .cb-metrics { grid-template-columns:repeat(5,minmax(0,1fr)); }
          .cb-list-col { padding:16px 24px; }
          .cb-chat-left { width:280px; min-width:240px; flex-shrink:0; border-right:1px solid var(--surface); display:flex !important; }
          .cb-chat-right { display:flex !important; }
          .cb-mob-back { display:none !important; }
        }
        @media (min-width: 1024px) {
          .cb-detail-col { display:flex; flex-direction:column; width:var(--po-largura-bilhete,clamp(310px,31vw,420px)); flex-shrink:0; border-left:1px solid var(--surface); background:var(--background); overflow-y:auto; padding:16px 20px 32px; gap:12px; }
          .cb-mob-sheet-wrap { display:none !important; }
        }
      `}</style>

      {/* Painel já tem dados em tela, mas a última atualização falhou. Os
          pedidos mostrados podem estar desatualizados — dizer isso é melhor
          que deixar a operação confiando numa tela congelada em silêncio. */}
      {erroCarga && jaCarregouPedidos && (
        <div role="status" style={{ position: "sticky", top: 0, zIndex: 60, background: "var(--attention-surface)", borderBottom: "1px solid var(--attention-border)", padding: "8px 16px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, fontWeight: 900, color: "var(--attention-text)" }}>⚠️ Lista desatualizada</span>
          <span style={{ fontSize: 12, fontWeight: 600, color: "var(--foreground-secondary)", flex: 1, minWidth: 160 }}>
            {MENSAGEM_FALHA_CARGA_PEDIDOS}
          </span>
          <button
            onClick={() => { setErroCarga(null); void carregarPedidos() }}
            style={{ background: "transparent", border: "1px solid var(--attention-border)", borderRadius: 8, color: "var(--attention-text)", fontSize: 12, fontWeight: 800, padding: "5px 12px" }}
          >
            Tentar de novo
          </button>
        </div>
      )}

      {novoPedidoAberto && menuManual && (
        <NovoPedidoManual
          menu={menuManual}
          onFechar={() => setNovoPedidoAberto(false)}
          onCriado={() => {
            setNovoPedidoAberto(false)
            // O pedido entra no painel como qualquer outro canal e imprime no
            // aceite, pelas regras que já existem — nada especial aqui.
            carregarPedidos()
            setToast({ text: `Pedido criado ✓`, expires: agoraEmMs() + 5000 })
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
            toastTimerRef.current = setTimeout(() => setToast(null), 5000)
          }}
        />
      )}

      {/* Gate de limpeza operacional — bloqueante enquanto houver pendência, e
          só na visão de pedidos ativos: em "arquivados" e "tempo real" a
          operadora está fazendo outra coisa. Ativo por padrão; false explícito é rollback. */}
      {!previaFicticia && limpezaOperacionalAtiva() && (
        <LimpezaOperacionalGate
          pedidos={pedidosVisiveis}
          onResolver={resolverPendenciaOperacional}
          ativo={filtro !== "arquivados" && filtro !== "tempo_real" && !modalEntrega}
        />
      )}

      <PanelShell
        pedidosCount={emAberto}
        onNovoPedido={abrirNovoPedido}
        showSalaoNav
        acaoAberta={novoPedidoAberto ? "novo" : undefined}
        carregandoNovo={carregandoMenu}
        conversasCount={escalonados.length}
        conversasUrgent={escalonados.some(p => Math.floor((now - (p.horarioEscalonado || parseInt(p.id))) / 60000) >= 8)}
      >
        {roboNovo === true && <PainelPacote />}

        {/* ── HEADER ── */}
        <header className="cb-header">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: "-0.4px", lineHeight: 1.1 }}>Pedidos</div>

            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                className="cb-desktop-action"
                onClick={abrirNovoPedido}
                disabled={carregandoMenu}
                title="Montar um pedido de telefone ou balcão"
                style={{ fontSize: 11, fontWeight: 900, color: "var(--background)", background: "var(--primary)", border: "1px solid var(--primary)", padding: "6px 12px", borderRadius: 16, cursor: carregandoMenu ? "default" : "pointer", opacity: carregandoMenu ? 0.6 : 1 }}
              >
                {carregandoMenu ? "Abrindo…" : "+ Novo pedido"}
              </button>
              <button onClick={toggleMute} title={muteado ? "Sons desativados" : "Sons ativados"} style={{ fontSize: 15, lineHeight: 1, background: muteado ? "color-mix(in srgb, var(--danger) 10%, transparent)" : "transparent", border: `1px solid ${muteado ? "color-mix(in srgb, var(--danger) 35%, transparent)" : "var(--surface-secondary)"}`, padding: "5px 8px", borderRadius: 16 }}>{muteado ? "🔇" : "🔊"}</button>
              {isAdmin && <button onClick={() => router.push("/admin")} style={{ fontSize: 11, fontWeight: 800, color: "var(--foreground-secondary)", background: "transparent", border: "1px solid var(--surface-secondary)", padding: "6px 10px", borderRadius: 16 }}>Admin</button>}
              {isAdmin && <button onClick={reconciliarPixMercadoPago} disabled={reconciliandoPix} title={ultimaVerificacaoPix ? `Última verificação: ${ultimaVerificacaoPix}` : "Consulta a API do Mercado Pago para confirmar Pix pendentes"} style={{ fontSize: 11, fontWeight: 800, color: "var(--foreground-secondary)", background: "transparent", border: "1px solid var(--surface-secondary)", padding: "6px 10px", borderRadius: 16, opacity: reconciliandoPix ? 0.6 : 1, cursor: reconciliandoPix ? "not-allowed" : "pointer" }}>{reconciliandoPix ? "Verificando..." : "Verificar pagamentos Pix Mercado Pago"}</button>}
              <button onClick={() => previaFicticia ? undefined : fetch("/api/auth/logout", { method: "POST" }).then(() => router.push("/login"))} style={{ fontSize: 11, fontWeight: 800, color: "var(--foreground-muted)", background: "transparent", border: "1px solid var(--border)", padding: "6px 10px", borderRadius: 16 }}>Sair</button>
            </div>
          </div>

          {avisoPedidoVinculado && <p role="status" style={{ color: "var(--foreground-secondary)", fontSize: 12 }}>Esse pedido não está na fila atual. Você pode procurar pelo número no histórico.</p>}
          {erroMenu && (
            <p role="status" aria-live="polite" style={{ fontSize: 11.5, fontWeight: 800, color: "var(--attention-text)", margin: "0 0 10px" }}>
              {erroMenu}
            </p>
          )}

          <Link href={previaFicticia ? "/configuracoes?previa=ficticia&de=/pedidos" : "/pedidos/mapa"} prefetch={false} className={stylesAcessoSalao.atalho} style={{ textDecoration: "none", marginInlineEnd: 8 }}>
            <MapPinned size={17} aria-hidden="true" /> {previaFicticia ? "Ponto da pizzaria" : "Mapa de entrega"}
          </Link>
          {!previaFicticia && <ControleWhatsAppPedidos onRoboNovo={aoSaberRoboNovo} />}
          {!previaFicticia && <RoboNovoModal />}
          {!previaFicticia && <AtualizacaoAutomatica />}

          <details className="po-historico">
            <summary>Histórico e números</summary>
            {/* Métricas operacionais: pedidos e pizzas são grandezas separadas. */}
            <div className="cb-metrics">
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "10px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: "var(--foreground)" }}>{totalPedidos}</div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 2 }}>Pedidos</div>
            </div>
            <div style={{ background: "color-mix(in srgb, var(--primary) 6%, var(--surface))", border: "1px solid color-mix(in srgb, var(--primary) 28%, transparent)", borderRadius: 12, padding: "10px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: "var(--brand-text)" }}>{pizzasVendidas}</div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brand-text)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 2 }}>Pizzas</div>
            </div>
            <div style={{ background: emAberto > 0 ? "var(--background)" : "var(--surface)", border: `1px solid ${emAberto > 0 ? "color-mix(in srgb, var(--primary) 50%, transparent)" : "var(--border)"}`, borderRadius: 12, padding: "10px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: emAberto > 0 ? "var(--brand-text)" : "var(--border-strong)" }}>{emAberto}</div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: emAberto > 0 ? "var(--brand-text)" : "var(--border-strong)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 2 }}>Em aberto</div>
            </div>
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "10px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: "var(--success)" }}>{contagemPorStatus("entregue")}</div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 2 }}>Entregues</div>
            </div>
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: "10px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: "var(--info)" }}>{tempoMedioPreparo !== null ? `${tempoMedioPreparo}` : "—"}<span style={{ fontSize: 10, fontWeight: 700, marginLeft: 2 }}>{tempoMedioPreparo !== null ? "m" : ""}</span></div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 2 }}>⏱ Média preparo</div>
            </div>
          </div>

            <div className="po-historico__acoes">
              <button type="button" onClick={() => setFiltro("tempo_real")}>Tempo real · {sessoes.length}</button>
              <button type="button" onClick={() => setModalArquivarExpediente(true)}>Arquivar não resolvidos do expediente</button>
              <button type="button" onClick={() => setModalLimpar(true)}>Arquivar entregues</button>
            </div>
          </details>

        </header>
        <div className={`po-fila${mapaEntregasHabilitado ? " po-painel-rota" : ""}${filtro === "tempo_real" ? " po-fila--conversas" : ""}`}>
          <div className="po-controles">
          {/* Busca */}
          <div style={{ position: "relative", marginBottom: 8 }}>
            <input className="cbBusca" type="search" aria-label="Buscar pedidos" maxLength={80} placeholder="Buscar por nome, telefone, bairro ou #número..." value={busca} onChange={e => setBusca(e.target.value)} style={{ width: "100%", height: 44, background: "var(--surface)", border: "1px solid var(--surface-secondary)", borderRadius: 12, padding: "0 40px 0 14px", color: "var(--foreground)", fontSize: 13, fontWeight: 700, fontFamily: "'Archivo', sans-serif", outline: "none", boxSizing: "border-box" }} />
            {busca ? <button aria-label="Limpar busca" onClick={() => setBusca("")} style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--foreground-muted)", fontSize: 18, lineHeight: 1, padding: "4px", cursor: "pointer" }}>×</button>
              : <svg style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="7" stroke="var(--border-strong)" strokeWidth="2.2"/><path d="M16.5 16.5l3.5 3.5" stroke="var(--border-strong)" strokeWidth="2.2" strokeLinecap="round"/></svg>}
          </div>
          <nav className="cbPipeScroll po-filtros" aria-label="Filtrar pedidos">
            <button type="button" aria-pressed={filtro === "todos"} onClick={() => setFiltro("todos")}>Todos</button>
            {steps.map((s) => {
              const sc = STATUS_COLOR[s.key]
              const ativo = filtro === s.key
              const cancelados = s.key === "cancelado"
              const semCancelados = cancelados && s.count === 0
              return <button key={s.key} type="button" onClick={() => setFiltro(s.key)} aria-pressed={ativo}
                style={{ color: semCancelados ? "var(--foreground-secondary)" : sc.accent, background: !semCancelados && (ativo || cancelados) ? sc.accentBg : "var(--surface-secondary)" }}>
                {s.stepLabel}<b>{s.count}</b>
              </button>
            })}
            <button type="button" aria-pressed={filtro === "arquivados"} onClick={() => setFiltro("arquivados")}>Arquivados</button>
          </nav>
          </div>
          {mapaEntregasHabilitado && <div className="po-painel-mapa"><MapaEntregasAtendimento numeros={new Map(pedidos.filter(p=>typeof p.numero==="number").map(p=>[p.id,p.numero!]))} informarSemPino={setSemPinoNoMapa} somenteSemPino={!mostraMapa || filtro === "tempo_real"} /></div>}

        {/* ── CONTEÚDO ── */}
        <div className="cb-workspace">
        <main className={`cb-list-col${filtro === "tempo_real" ? " cb-chat-mode" : ""}`}>

        {buscaGlobal ? (
          <BuscaHistoricoPedidos busca={busca} abrirPedido={id => void abrirResultadoBusca(id)} abertoId={bilheteConsultado?.id ?? detailId} />
        ) : <>

        {/* Install Banner */}
        {showInstallBanner && (
          <div style={{ padding: "0 0 2px" }}>
            <div style={{ padding: "14px 16px", background: "linear-gradient(135deg,color-mix(in srgb, var(--primary) 15%, transparent),color-mix(in srgb, var(--primary) 5%, transparent))", border: "1.5px solid color-mix(in srgb, var(--primary) 40%, transparent)", borderRadius: 18, display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 32, flexShrink: 0 }}>🍕</span>
              <div style={{ flex: 1, minWidth: 0 }}><p style={{ margin: 0, fontSize: 14, fontWeight: 900, color: "var(--foreground)" }}>Instalar ChefeBot</p><p style={{ margin: "2px 0 0", fontSize: 11, fontWeight: 700, color: "var(--foreground-secondary)" }}>Acesse mais rápido pela tela inicial</p></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, flexShrink: 0 }}>
                <button onClick={async () => { if (installPrompt) { installPrompt.prompt(); const r = await installPrompt.userChoice; if (r.outcome === "accepted") setShowInstallBanner(false); } }} style={{ border: "none", background: "var(--primary)", color: 'var(--primary-foreground)', fontSize: 12, fontWeight: 900, padding: "8px 14px", borderRadius: 10 }}>Instalar</button>
                <button onClick={() => setShowInstallBanner(false)} style={{ border: "none", background: "transparent", color: "var(--foreground-muted)", fontSize: 11, fontWeight: 800, padding: "4px 0" }}>Agora não</button>
              </div>
            </div>
          </div>
        )}
        {/* Urgência */}
        {escalonados.length > 0 && !cardUrgenciaFechado && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "color-mix(in srgb, var(--danger) 6%, transparent)", border: "1px solid color-mix(in srgb, var(--danger) 35%, transparent)", borderLeft: "3px solid var(--danger)", borderRadius: 10, animation: "cbUrgentGlow 1.6s infinite" }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--danger)", flexShrink: 0, animation: "cbRedPulse 1.6s infinite" }} />
            <span style={{ fontSize: 11, fontWeight: 900, color: "var(--danger)", textTransform: "uppercase", letterSpacing: "1px", flexShrink: 0 }}>🚨 URGENTE</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--foreground)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {escalonados.length === 1 ? `${escalonados[0].cliente.split(" ")[0]} quer falar` : `${escalonados.length} conversas aguardando`}
            </span>
            <button onClick={() => { assumirConversa(escalonados[0].telefone); setCardUrgenciaFechado(true) }} style={{ height: 26, padding: "0 10px", border: "none", borderRadius: 7, background: "var(--danger)", color: "var(--foreground)", fontSize: 11, fontWeight: 900, flexShrink: 0 }}>Assumir</button>
            <button onClick={() => setCardUrgenciaFechado(true)} style={{ height: 26, width: 26, border: "1px solid color-mix(in srgb, var(--danger) 25%, transparent)", borderRadius: 7, background: "transparent", color: "var(--danger)", fontSize: 16, fontWeight: 900, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
          </div>
        )}

        {/* Arquivados */}
        {filtro === "arquivados" && (
          <>
            {carregandoArquivados ? (
              <div style={{ background: "var(--surface)", border: "1px dashed var(--border)", borderRadius: 20, padding: "36px 20px", textAlign: "center" }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "var(--foreground-muted)" }}>Carregando...</span>
              </div>
            ) : erroArquivados ? (
              <div role="alert" className="po-erro-arquivados">
                <p>Não consegui carregar os pedidos arquivados.</p>
                <button type="button" onClick={() => { setCarregandoArquivados(true); setTentativaArquivados(n => n + 1) }}>Tentar de novo</button>
              </div>
            ) : pedidosArquivados.length === 0 ? (
              <div style={{ background: "var(--surface)", border: "1px dashed var(--border)", borderRadius: 20, padding: "36px 20px", textAlign: "center" }}>
                <span style={{ fontSize: 32, display: "block", marginBottom: 8 }}>📦</span>
                <span style={{ fontSize: 15, fontWeight: 900, color: "var(--foreground-secondary)", display: "block" }}>Nenhum pedido arquivado.</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: "var(--foreground-muted)", display: "block", marginTop: 4 }}>Pedidos arquivados ficam aqui para consulta.</span>
              </div>
            ) : pedidosArquivados.map(p => {
              const sc = STATUS_COLOR[p.status] || STATUS_COLOR["cancelado"]
              const firstName = p.cliente.split(" ")[0]
              const archivedDate = p.archivedAt ? new Date(p.archivedAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : ""
              const motivo = p.archivedReason === "fim_expediente" ? "Fim de expediente" : p.archivedReason === "manual" ? "Arquivado manualmente" : "Arquivado"
              return (
                <article key={p.id} style={{ background: "color-mix(in srgb, var(--attention) 5%, transparent)", border: "1px solid color-mix(in srgb, var(--attention) 20%, transparent)", borderRadius: 20, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8, opacity: 0.85 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      {p.numero != null && <span style={{ fontSize: 10, fontWeight: 900, color: "var(--foreground-muted)", marginRight: 6 }}>#{p.numero}</span>}
                      <span style={{ fontSize: 16, fontWeight: 900, color: "var(--foreground-secondary)" }}>{firstName}</span>
                      <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 800, color: sc.accent, background: sc.accentBg, padding: "2px 6px", borderRadius: 6, border: `1px solid ${sc.accentBorder}` }}>{sc.label}</span>
                    </div>
                    <span style={{ fontSize: 9, fontWeight: 800, color: "var(--attention)", background: "color-mix(in srgb, var(--attention) 12%, transparent)", padding: "3px 8px", borderRadius: 8 }}>📦 {motivo}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--foreground-muted)", fontWeight: 700 }}>
                    {p.itens.slice(0, 2).join(", ")}{p.itens.length > 2 ? "..." : ""}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--border-strong)", fontWeight: 700 }}>
                    <span>Arquivado: {archivedDate}</span>
                    <span>R$ {p.total.toFixed(2).replace(".", ",")}</span>
                  </div>
                </article>
              )
            })}
          </>
        )}

        {/* ── Tempo real: layout de chat em duas colunas ── */}
        {filtro === "tempo_real" && (
          <div className="cb-chat-root">

            {/* ── Coluna esquerda: lista de sessões ── */}
            <div className={`cb-chat-left${sessaoAtiva ? " cb-mob-hidden" : ""}`}>
              <div style={{ padding: "10px 14px 8px", borderBottom: "1px solid var(--background)", flexShrink: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 900, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".5px" }}>
                  ⚡ Conversas · {sessoes.length}
                </div>
              </div>
              <div className="cb-chat-left-inner">
                {sessoes.length === 0 ? (
                  <div style={{ padding: "40px 16px", textAlign: "center" }}>
                    <div style={{ fontSize: 26, marginBottom: 8 }}>⚡</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "var(--border-strong)" }}>Nenhuma conversa ativa</div>
                  </div>
                ) : [...sessoes].sort((a, b) => {
                    // 1. Nova mensagem não vista: sobe ao topo imediatamente
                    const aNova = temNovaMsgNaoVista(a) ? 1 : 0;
                    const bNova = temNovaMsgNaoVista(b) ? 1 : 0;
                    if (bNova !== aNova) return bNova - aNova;
                    // 2. Urgente: precisa de humano imediato (botão Assumir agora)
                    const aUrgente = (a.postOrderPriority && !a.manual) ? 1 : 0;
                    const bUrgente = (b.postOrderPriority && !b.manual) ? 1 : 0;
                    if (bUrgente !== aUrgente) return bUrgente - aUrgente;
                    // 3. Alerta: 2ª confusão consecutiva, bot ainda conduz
                    const aAlerta = (a.conversationAlert && !a.manual && !a.postOrderPriority) ? 1 : 0;
                    const bAlerta = (b.conversationAlert && !b.manual && !b.postOrderPriority) ? 1 : 0;
                    if (bAlerta !== aAlerta) return bAlerta - aAlerta;
                    // 4. Já assumido, aguardando
                    if (Number(!!b.manual) !== Number(!!a.manual)) return Number(!!b.manual) - Number(!!a.manual);
                    // Tiebreaker: conversa mais recente primeiro
                    return (b.ultimaTs ?? 0) - (a.ultimaTs ?? 0);
                  }).map(s => {
                  const displayName = s.customerName || `…${s.lastDigits}`
                  const initial = ((s.customerName || s.lastDigits || "?")[0]).toUpperCase()
                  const isActive = sessaoAtiva === s.phone
                  const hasNovaMsg = temNovaMsgNaoVista(s)
                  return (
                    <button
                      key={s.phone}
                      style={{ position: "relative" }}
                      className={`cb-chat-item${isActive ? " cb-chat-item-active" : ""}${s.postOrderPriority && !s.manual ? " cb-chat-item-urgente" : s.conversationAlert && !s.manual ? " cb-chat-item-alerta" : hasNovaMsg ? " cb-chat-item-nova-msg" : ""}`}
                      onClick={() => { setSessaoAtiva(s.phone); marcarConversaComoVista(s); isNearBottomRef.current = true; prevMsgCountRef.current = 0; setNovasMsgCount(0) }}
                    >
                      {hasNovaMsg && (
                        <span
                          title="Nova mensagem"
                          style={{ position: "absolute", right: 12, bottom: 10, zIndex: 20, minWidth: 20, height: 20, borderRadius: 10, background: "var(--success)", color: "var(--foreground)", fontSize: 11, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 5px", lineHeight: 1, boxShadow: "0 1px 4px rgba(0,0,0,.4)" }}
                        >
                          1
                        </span>
                      )}
                      <div style={{ width: 38, height: 38, borderRadius: "50%", flexShrink: 0, background: s.manual ? "color-mix(in srgb, var(--danger) 13%, transparent)" : s.postOrderPriority ? "color-mix(in srgb, var(--primary) 13%, transparent)" : "color-mix(in srgb, var(--primary) 10%, transparent)", border: `1.5px solid ${s.manual ? "color-mix(in srgb, var(--danger) 30%, transparent)" : s.postOrderPriority ? "color-mix(in srgb, var(--primary) 30%, transparent)" : "color-mix(in srgb, var(--primary) 25%, transparent)"}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 900, color: s.manual ? "var(--danger)" : s.postOrderPriority ? "var(--brand-text)" : "var(--brand-text)" }}>
                        {initial}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 3 }}>
                          <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 900, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</span>
                          {s.postOrderPriority && !s.manual ? (
                            <button
                              className="cb-assumir-btn"
                              disabled={assumindoSessao === s.phone}
                              onClick={e => { e.stopPropagation(); setSessaoAtiva(s.phone); assumirSessao(s.phone) }}
                            >
                              {assumindoSessao === s.phone ? "..." : "Assumir e responder"}
                            </button>
                          ) : s.conversationAlert && !s.manual ? (
                            <span style={{ fontSize: 9, fontWeight: 900, color: "var(--brand-text)", background: "color-mix(in srgb, var(--primary) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)", padding: "2px 7px", borderRadius: 5, flexShrink: 0, whiteSpace: "nowrap" }}>
                              ⚠ Atenção
                            </span>
                          ) : hasNovaMsg ? (
                            <span style={{ fontSize: 10, fontWeight: 900, color: "var(--success)", background: "color-mix(in srgb, var(--success) 12%, transparent)", border: "1px solid color-mix(in srgb, var(--success) 40%, transparent)", padding: "2px 8px", borderRadius: 5, flexShrink: 0, whiteSpace: "nowrap" }}>
                              ● Nova mensagem
                            </span>
                          ) : (
                            <span style={{ fontSize: 9, fontWeight: 900, color: s.manual ? "var(--danger)" : "var(--success)", background: s.manual ? "color-mix(in srgb, var(--danger) 8%, transparent)" : "color-mix(in srgb, var(--success) 8%, transparent)", border: `1px solid ${s.manual ? "color-mix(in srgb, var(--danger) 25%, transparent)" : "color-mix(in srgb, var(--success) 20%, transparent)"}`, padding: "2px 7px", borderRadius: 5, flexShrink: 0, whiteSpace: "nowrap" }}>
                              {s.manual ? "Em atendimento" : "Bot atendendo"}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: hasNovaMsg ? "var(--success)" : "var(--foreground-muted)", fontWeight: hasNovaMsg ? 800 : 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingRight: hasNovaMsg ? 28 : 0 }}>
                          {s.ultimaMensagem || s.stepLabel || "—"}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* ── Coluna direita: conversa aberta ── */}
            <div className={`cb-chat-right${sessaoAtiva ? " cb-mob-visible" : ""}`}>
              {!sessaoAtiva ? (
                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontSize: 32 }}>💬</div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: "var(--border-strong)" }}>Selecione uma conversa</div>
                </div>
              ) : (() => {
                const s = sessoes.find(x => x.phone === sessaoAtiva)
                if (!s) return (
                  <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ color: "var(--border-strong)", fontSize: 13, fontWeight: 700 }}>Conversa encerrada</span>
                  </div>
                )
                const displayName = s.customerName || `…${s.lastDigits}`
                const initial = ((s.customerName || s.lastDigits || "?")[0]).toUpperCase()
                const canSend = s.manual && !!(mensagemHumana[s.phone] || "").trim()

                return (
                  <>
                    {/* Header da conversa */}
                    <div style={{ padding: "10px 12px", borderBottom: "1px solid var(--background)", display: "flex", alignItems: "center", gap: 8, flexShrink: 0, background: "var(--background)" }}>
                      <button className="cb-mob-back" onClick={() => setSessaoAtiva(null)} style={{ background: "none", border: "none", color: "var(--brand-text)", fontSize: 20, lineHeight: 1, padding: "0 4px", cursor: "pointer", flexShrink: 0 }}>←</button>
                      <div style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, background: s.manual ? "color-mix(in srgb, var(--danger) 13%, transparent)" : s.postOrderPriority ? "color-mix(in srgb, var(--primary) 13%, transparent)" : "color-mix(in srgb, var(--primary) 10%, transparent)", border: `1.5px solid ${s.manual ? "color-mix(in srgb, var(--danger) 30%, transparent)" : s.postOrderPriority ? "color-mix(in srgb, var(--primary) 30%, transparent)" : "color-mix(in srgb, var(--primary) 25%, transparent)"}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 900, color: s.manual ? "var(--danger)" : s.postOrderPriority ? "var(--brand-text)" : "var(--brand-text)" }}>
                        {initial}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 900, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: s.manual ? "var(--danger)" : s.postOrderPriority ? "var(--brand-text)" : "var(--success)" }}>
                          {s.manual ? "Atendimento humano" : s.postOrderPriority ? "Bot respondendo · pós-pedido" : "Robô atendendo"} · {s.stepLabel}
                        </div>
                      </div>
                      {/* Botões de ação — Arquivar sempre na 1ª posição para garantir visibilidade */}
                      {s.manual ? (
                        <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                          <button onClick={() => arquivarConversa(s.phone, s.step)} disabled={arquivandoConversa === s.phone} title="Arquivar conversa. Histórico preservado." style={{ height: 30, padding: "0 9px", border: "1px solid color-mix(in srgb, var(--danger) 35%, transparent)", borderRadius: 8, background: "color-mix(in srgb, var(--danger) 9%, transparent)", color: "var(--danger)", fontSize: 11, fontWeight: 800 }}>
                            {arquivandoConversa === s.phone ? "..." : "📦 Arquivar"}
                          </button>
                          <button onClick={() => abrirPedidoCombinado(s.phone)} disabled={carregandoPedidoCombinado && pedidoCombinadoPhone === s.phone} style={{ height: 30, padding: "0 9px", border: "none", borderRadius: 8, background: "var(--success)", color: "var(--background)", fontSize: 11, fontWeight: 900 }}>
                            {carregandoPedidoCombinado && pedidoCombinadoPhone === s.phone ? "..." : "🧾 Pedido"}
                          </button>
                          <button onClick={() => devolverSessaoParaBot(s.phone)} disabled={devolvendoSessaoBot === s.phone} style={{ height: 30, padding: "0 9px", border: "none", borderRadius: 8, background: "var(--info)", color: "var(--foreground)", fontSize: 11, fontWeight: 900 }}>
                            {devolvendoSessaoBot === s.phone ? "..." : "🤖 Robô"}
                          </button>
                          <button onClick={() => reviverConversa(s.phone)} disabled={revivendoConversa === s.phone} title="Reativa o bot. Não envia mensagem ao cliente." style={{ height: 30, padding: "0 8px", border: "1px solid color-mix(in srgb, var(--primary) 35%, transparent)", borderRadius: 8, background: "color-mix(in srgb, var(--primary) 8%, transparent)", color: "var(--brand-text)", fontSize: 11, fontWeight: 800 }}>
                            {revivendoConversa === s.phone ? "..." : "🔄"}
                          </button>
                        </div>
                      ) : s.postOrderPriority ? (
                        <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                          <button onClick={() => arquivarConversa(s.phone, s.step)} disabled={arquivandoConversa === s.phone} title="Arquivar conversa. Histórico preservado." style={{ height: 30, padding: "0 9px", border: "1px solid color-mix(in srgb, var(--danger) 35%, transparent)", borderRadius: 8, background: "color-mix(in srgb, var(--danger) 9%, transparent)", color: "var(--danger)", fontSize: 11, fontWeight: 800 }}>
                            {arquivandoConversa === s.phone ? "..." : "📦 Arquivar"}
                          </button>
                          <button onClick={() => assumirSessao(s.phone)} disabled={assumindoSessao === s.phone} style={{ height: 30, padding: "0 12px", border: "2px solid var(--primary)", borderRadius: 8, background: "var(--primary)", color: 'var(--primary-foreground)', fontSize: 11, fontWeight: 900, boxShadow: "0 0 10px color-mix(in srgb, var(--primary) 40%, transparent)" }}>
                            {assumindoSessao === s.phone ? "..." : "Assumir e responder"}
                          </button>
                        </div>
                      ) : (
                        <button onClick={() => arquivarConversa(s.phone, s.step)} disabled={arquivandoConversa === s.phone} title="Arquivar conversa. Histórico preservado." style={{ height: 30, padding: "0 9px", border: "1px solid color-mix(in srgb, var(--danger) 35%, transparent)", borderRadius: 8, background: "color-mix(in srgb, var(--danger) 9%, transparent)", color: "var(--danger)", fontSize: 11, fontWeight: 800, flexShrink: 0 }}>
                          {arquivandoConversa === s.phone ? "..." : "📦 Arquivar"}
                        </button>
                      )}
                    </div>

                    {/* Resumo rápido compacto (só quando há dados relevantes) */}
                    {s.manual && s.resumoRapido && (s.resumoRapido.cliente || s.resumoRapido.itens.length > 0 || s.resumoRapido.total > 0) && (
                      <div style={{ padding: "6px 14px", background: "color-mix(in srgb, var(--primary) 4%, transparent)", borderBottom: "1px solid var(--background)", display: "flex", alignItems: "center", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
                        {s.resumoRapido.cliente && <span style={{ fontSize: 11, fontWeight: 800, color: "var(--foreground-secondary)" }}>{s.resumoRapido.cliente}</span>}
                        {s.resumoRapido.itens.length > 0 && <span style={{ fontSize: 11, color: "var(--foreground-muted)" }}>· {s.resumoRapido.itens.slice(0, 2).join(", ")}{s.resumoRapido.itens.length > 2 ? `... +${s.resumoRapido.itens.length - 2}` : ""}</span>}
                        {s.resumoRapido.total > 0 && <span style={{ fontSize: 11, fontWeight: 900, color: "var(--success)", marginLeft: "auto" }}>R$ {s.resumoRapido.total.toFixed(2).replace(".", ",")}</span>}
                        {s.resumoRapido.pendencias.length > 0 && <span style={{ fontSize: 10, fontWeight: 900, color: "var(--brand-text)" }}>⚠ {s.resumoRapido.pendencias.length} pendência{s.resumoRapido.pendencias.length > 1 ? "s" : ""}</span>}
                      </div>
                    )}

                    {/* Área de mensagens */}
                    <div
                      ref={chatMsgAreaRef}
                      className="cb-chat-msg-area"
                      onScroll={() => {
                        const el = chatMsgAreaRef.current
                        if (!el) return
                        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120
                        isNearBottomRef.current = nearBottom
                        if (nearBottom && novasMsgCount > 0) setNovasMsgCount(0)
                      }}
                    >
                      {historicoMsgs.length === 0 ? (
                        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", paddingBottom: 8 }}>
                          {s.ultimaMensagem ? (
                            <>
                              <div style={{ fontSize: 10, fontWeight: 700, color: "var(--border-strong)", textAlign: "center", marginBottom: 8 }}>Histórico não disponível · última mensagem recebida</div>
                              <div style={{ background: "var(--background)", border: "1px solid var(--surface-secondary)", borderRadius: 14, borderBottomLeftRadius: 4, padding: "9px 13px", maxWidth: "78%", alignSelf: "flex-start" }}>
                                <div style={{ fontSize: 13, color: "var(--foreground-secondary)", lineHeight: 1.5 }}>{s.ultimaMensagem}</div>
                              </div>
                            </>
                          ) : (
                            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                              <span style={{ fontSize: 12, color: "var(--border-strong)", fontWeight: 700 }}>Sem mensagens registradas</span>
                            </div>
                          )}
                        </div>
                      ) : historicoMsgs.map((msg, i) => {
                        const isCliente = msg.autor === "cliente"
                        const isAtendente = msg.autor === "atendente"
                        const textoLimpo = isAtendente ? (msg.texto || "").replace(/^\[.*?\]\s*/, "") : (msg.texto || "")
                        const ts = msg.ts ? new Date(msg.ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""
                        return (
                          <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: isCliente ? "flex-start" : "flex-end" }}>
                            {!isCliente && (
                              <span style={{ fontSize: 9, fontWeight: 700, color: isAtendente ? "var(--brand-text)" : "var(--foreground-muted)", marginBottom: 2, paddingRight: 4 }}>
                                {isAtendente ? (userName || "Atendente") : "🤖 Bot"}
                              </span>
                            )}
                            <div style={{ maxWidth: "76%", background: isCliente ? "var(--background)" : isAtendente ? "color-mix(in srgb, var(--primary) 15%, transparent)" : "var(--info-soft)", border: `1px solid ${isCliente ? "var(--surface-secondary)" : isAtendente ? "color-mix(in srgb, var(--primary) 30%, transparent)" : "var(--info-soft)"}`, borderRadius: 14, borderBottomLeftRadius: isCliente ? 4 : 14, borderBottomRightRadius: isCliente ? 14 : 4, padding: "8px 12px" }}>
                              <div style={{ fontSize: 13, color: isCliente ? "var(--foreground-secondary)" : isAtendente ? "var(--foreground)" : "var(--info)", lineHeight: 1.5, wordBreak: "break-word" }}>{textoLimpo}</div>
                            </div>
                            {ts && <span style={{ fontSize: 9, color: "var(--border-strong)", fontWeight: 600, marginTop: 2, paddingLeft: isCliente ? 4 : 0, paddingRight: isCliente ? 0 : 4 }}>{ts}</span>}
                          </div>
                        )
                      })}
                      {novasMsgCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            historicoBottomRef.current?.scrollIntoView({ behavior: "smooth" })
                            isNearBottomRef.current = true
                            setNovasMsgCount(0)
                          }}
                          style={{
                            position: "sticky",
                            bottom: 10,
                            alignSelf: "center",
                            background: "var(--whatsapp)",
                            color: 'var(--whatsapp-foreground)',
                            border: 0,
                            borderRadius: 20,
                            padding: "5px 14px",
                            fontSize: 12,
                            fontWeight: 900,
                            cursor: "pointer",
                            boxShadow: "0 2px 10px rgba(0,0,0,.4)",
                            userSelect: "none",
                            zIndex: 5,
                            fontFamily: "inherit",
                          }}
                        >
                          {novasMsgCount === 1 ? "1 nova mensagem" : `${novasMsgCount} novas mensagens`} ↓
                        </button>
                      )}
                      <div ref={historicoBottomRef} />
                    </div>

                    {/* Carrinho (barra compacta) */}
                    {s.cart && s.cart.length > 0 && (
                      <div style={{ padding: "5px 14px", borderTop: "1px solid var(--background)", background: "var(--background)", fontSize: 11, color: "var(--foreground-muted)", fontWeight: 600, flexShrink: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        🛒 {s.cart.join(" · ")}
                      </div>
                    )}

                    {/* Input de resposta */}
                    {s.manual ? (
                      <div style={{ padding: "10px 12px", borderTop: "1px solid var(--background)", display: "flex", gap: 8, alignItems: "flex-end", flexShrink: 0, background: "var(--background)" }}>
                        <div style={{ flex: 1 }}>
                          <textarea
                            className="cb-chat-textarea"
                            value={mensagemHumana[s.phone] || ""}
                            onChange={e => setMensagemHumana(prev => ({ ...prev, [s.phone]: e.target.value }))}
                            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (sendInFlightRef.current || enviandoMensagem === s.phone) return; enviarMensagemHumana(s.phone) } }}
                            placeholder={`Responder como ${userName || "Kellyne"}… (Enter para enviar)`}
                            rows={2}
                          />
                          {erroEnvioMensagem[s.phone] && (
                            <span style={{ color: "var(--danger)", fontSize: 11, fontWeight: 600, display: "block", marginTop: 3 }}>{erroEnvioMensagem[s.phone]}</span>
                          )}
                        </div>
                        <button
                          onClick={() => enviarMensagemHumana(s.phone)}
                          disabled={enviandoMensagem === s.phone || !canSend}
                          style={{ width: 42, height: 42, border: "none", borderRadius: 10, flexShrink: 0, background: enviandoMensagem === s.phone || !canSend ? "var(--surface-secondary)" : "var(--whatsapp)", color: enviandoMensagem === s.phone || !canSend ? "var(--border-strong)" : "var(--foreground)", display: "flex", alignItems: "center", justifyContent: "center", transition: "background .15s", cursor: enviandoMensagem === s.phone || !canSend ? "not-allowed" : "pointer" }}
                        >
                          {enviandoMensagem === s.phone
                            ? <span style={{ fontSize: 10, fontWeight: 900 }}>...</span>
                            : <svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M22 2L11 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><path d="M22 2L15 22l-4-9-9-4 20-7z" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                          }
                        </button>
                      </div>
                    ) : (
                      <div style={{ padding: "10px 12px", borderTop: "1px solid var(--background)", background: "var(--background)", flexShrink: 0, textAlign: "center" }}>
                        {s.postOrderPriority ? (
                          <span style={{ fontSize: 12, color: "var(--brand-text)", fontWeight: 700 }}>Bot respondendo · clique em Atender se precisar intervir</span>
                        ) : (
                          <button onClick={() => assumirSessao(s.phone)} disabled={assumindoSessao === s.phone} style={{ height: 30, padding: "0 16px", border: "1px solid color-mix(in srgb, var(--foreground-secondary) 15%, transparent)", borderRadius: 8, background: "color-mix(in srgb, var(--foreground-secondary) 6%, transparent)", color: "var(--foreground-secondary)", fontSize: 12, fontWeight: 700 }}>
                            {assumindoSessao === s.phone ? "..." : "Assumir e responder"}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )
              })()}
            </div>

          </div>
        )}

        {/* Lista */}
          {filtro !== "tempo_real" && filtro !== "arquivados" && pedidosFiltrados.length === 0 && (
            <div style={{ background: "var(--surface)", border: "1px dashed var(--border)", borderRadius: 20, padding: "36px 20px", textAlign: "center" }}>
              <span style={{ fontSize: 17, fontWeight: 900, color: "var(--foreground-secondary)", display: "block" }}>Nada por aqui</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--foreground-secondary)", display: "block", marginTop: 4 }}>Nenhum pedido nesse estado agora.</span>
            </div>
          )}

          {filtro !== "tempo_real" && filtro !== "arquivados" && pedidosFiltrados.map(pedido => {
            const sc = STATUS_COLOR[pedido.status]
            const minsDesde = tempoDesde(pedido.horario, undefined, now)
            const minsPrep = tempoDesde(pedido.horario, pedido.horarioInicio, now)
            const minsRua = pedido.status === "saiu_entrega" ? idadeDaEtapaMinutos(pedido, now) : 0
            const isDineIn = pedido.tipoEntrega === "dine_in" || pedido.endereco === "Consumo no local"
            const nextStatus = NEXT_STATUS[pedido.status]
            const isDone = pedido.status === "entregue"
            const isCanceled = pedido.status === "cancelado"
            const isNovo = pedido.status === "novo"
            const timerMins = isNovo ? minsDesde : pedido.status === "saiu_entrega" ? minsRua : minsPrep
            const timerColor = isNovo
              ? (minsDesde < 3 ? "var(--success)" : minsDesde < 7 ? "var(--primary)" : "var(--danger)")
              : isDone
                ? "var(--success)"
                : pedido.status === "saiu_entrega"
                  ? (timerMins < 10 ? "var(--success)" : timerMins < LIMIAR_ENTREGA_MIN ? "var(--primary)" : "var(--danger)")
                  : minsPrep < 20 ? "var(--success)" : minsPrep < 34 ? "var(--primary)" : "var(--danger)"
            const pagamento = pedido.pagamento || ""
            const isPix = pagamento.toLowerCase().includes("pix")
            const hibridoParts = parseHybridPayment(pagamento)
            const pixPendente = pixPendenteParaAceite(pedido)
            const pixEmRevisaoOuSuspeito = isPix && !pedido.pixConfirmado && labelPixRevisaoOuSuspeito(pedido)
            const isRetirada = !isDineIn && (!pedido.tipoEntrega || pedido.tipoEntrega === "pickup" || pedido.tipoEntrega === "retirada" || pedido.endereco === "Retirada na loja")
            const emEdicao = pedidoEmEdicao(pedido)
            const foiEditado = pedidoFoiEditado(pedido)
            const familiaSalao = pedido.comandaId ? familiasSalaoVisiveis.get(pedido.comandaId) : undefined
            const indiceFamilia = familiaSalao ? familiaSalao.findIndex(p => p.id === pedido.id) : -1
            const primeiraDaFamilia = !!familiaSalao && indiceFamilia === 0
            const ultimaDaFamilia = !!familiaSalao && indiceFamilia === familiaSalao.length - 1
            const totalFamilia = familiaSalao?.reduce((soma, p) => soma + p.total, 0) ?? 0
            const localFamilia = pedido.comandaMesa
              ? `Mesa ${pedido.comandaMesa}${pedido.comandaComplemento ? ` · ${pedido.comandaComplemento}` : ""}`
              : "Sem mesa"

            const familiaPermiteAcao = filtro !== "entregue" && filtro !== "cancelado"
            const alvoAcaoFamilia = familiaSalao && familiaPermiteAcao
              ? selecionarProximaAcaoFamilia(familiaSalao, filtro)
              : undefined
            const alvoNextStatusFamilia = alvoAcaoFamilia
              ? NEXT_STATUS[alvoAcaoFamilia.status]
              : null
            const alvoEmEdicaoFamilia = alvoAcaoFamilia ? pedidoEmEdicao(alvoAcaoFamilia) : false
            const alvoPixPendenteFamilia = !!alvoAcaoFamilia && !alvoEmEdicaoFamilia && pixPendenteParaAceite(alvoAcaoFamilia)
            const alvoScFamilia = alvoAcaoFamilia ? STATUS_COLOR[alvoAcaoFamilia.status] : null
            const alvoRotuloFamilia = alvoAcaoFamilia?.rodadaNumero === 1
              ? "Pedido inicial"
              : `Complemento ${alvoAcaoFamilia?.rodadaNumero ?? ""}`
            let rowBorder = sc.accentBorder
            if (pedido.escalonado) rowBorder = "color-mix(in srgb, var(--danger) 70%, transparent)"
            if (pedido.cancelamentoSolicitado) rowBorder = "color-mix(in srgb, var(--danger) 50%, transparent)"
            if (isDone) rowBorder = "color-mix(in srgb, var(--success) 30%, transparent)"
            if (isCanceled) rowBorder = COR_CANCELADO.borda

            let rowAnim = `cbCardIn .35s ease both`
            if (flashId === pedido.id) rowAnim = "cbFlash .7s ease"
            if (leavingId === pedido.id) rowAnim = "cbCardOut .3s ease both"

            const isSelected = detailId === pedido.id

            return (
              <div key={pedido.id} style={{ display: "contents" }}>
                {primeiraDaFamilia && familiaSalao && (
                  <div
                    aria-label={`Comanda ${pedido.comandaNumero ?? ""} de ${pedido.cliente}`}
                    style={{
                      padding: "10px 13px",
                      background: "color-mix(in srgb, var(--primary) 7%, var(--surface))",
                      border: "1.5px solid color-mix(in srgb, var(--primary) 34%, transparent)",
                      borderBottom: "none",
                      borderRadius: "14px 14px 0 0",
                      marginBottom: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                        <span style={{ fontSize: 11, fontWeight: 900, color: "var(--brand-text)", textTransform: "uppercase", letterSpacing: ".55px", flexShrink: 0 }}>
                          Comanda {pedido.comandaNumero != null ? `#${pedido.comandaNumero}` : ""}
                        </span>
                        <span style={{ fontSize: 13, fontWeight: 900, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {pedido.cliente}
                        </span>
                      </div>
                      <div style={{ marginTop: 3, fontSize: 10.5, fontWeight: 700, color: "var(--foreground-muted)" }}>
                        {localFamilia} · {familiaSalao.length} {familiaSalao.length === 1 ? "pedido" : "pedidos"}
                      </div>
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 900, color: "var(--foreground-secondary)", flexShrink: 0 }}>
                      R$ {totalFamilia.toFixed(2).replace(".", ",")}
                    </span>
                  </div>
                )}
              <article
                key={pedido.id}
                className="cb-row"
                onClick={() => setDetailId(pedido.id === detailId ? null : pedido.id)}
                style={{
                  background: isSelected ? "var(--background)" : "var(--background)",
                  border: familiaSalao ? "none" : `1px solid ${isSelected || pedido.escalonado || pedido.cancelamentoSolicitado ? rowBorder : "transparent"}`,
                  boxShadow: familiaSalao ? undefined : "0 3px 14px rgba(var(--overlay-rgb), .09)",
                  borderLeft: familiaSalao ? "1.5px solid color-mix(in srgb, var(--primary) 34%, transparent)" : undefined,
                  borderRight: familiaSalao ? "1.5px solid color-mix(in srgb, var(--primary) 34%, transparent)" : undefined,
                  borderTop: familiaSalao ? "1px solid var(--surface-secondary)" : undefined,
                  borderBottom: familiaSalao && (!ultimaDaFamilia || !!alvoAcaoFamilia) ? "none" : (familiaSalao ? "1.5px solid color-mix(in srgb, var(--primary) 34%, transparent)" : undefined),
                  borderRadius: familiaSalao
                    ? (ultimaDaFamilia && !alvoAcaoFamilia ? "0 0 14px 14px" : 0)
                    : 14,
                  marginTop: undefined,
                  padding: familiaSalao ? "11px 13px" : 14,
                  display: "flex",
                  flexDirection: "column",
                  gap: 0,
                  animation: rowAnim,
                  cursor: "pointer",
                  transition: "border-color .15s, background .15s",
                }}
              >
                {!familiaSalao ? (
                  <ResumoOperacionalPedido
                    id={pedido.id} numero={pedido.numero} cliente={pedido.cliente}
                    entrega={isDineIn ? "local" : isRetirada ? "retirada" : "delivery"}
                    bairro={pedido.bairro} itens={pedido.itens}
                    quantidade={pedido.snapshotOficial?.itens?.length
                      ? pedido.snapshotOficial.itens.reduce((soma, item) => soma + Math.max(1, Number(item.quantidade) || 1), 0)
                      : undefined}
                    status={pixEmRevisaoOuSuspeito || (pixPendente ? (hibridoParts ? "Aguardando Pix parcial" : "Aguardando Pix") : getStatusLabel(pedido))}
                    tomStatus={pixPendente || pixEmRevisaoOuSuspeito ? "var(--attention-text)" : sc.accent}
                    reservaMotoboy={pedido.status === "saiu_entrega" && !isDineIn && !isRetirada && (pedido.saidaSemPino || !pedido.entregador?.nome) ? "Rota até a casa do cliente" : rotuloReservaMotoboy(pedido)}
                    semPino={(pedido.status === "em_preparo" || pedido.status === "saiu_entrega") && semPinoNoMapa.includes(pedido.id)}
                    origem={pedido.origem === "site" || pedido.origem === "app" ? "Site" : pedido.origem === "painel" ? "Painel" : pedido.origem === "whatsapp" ? "WhatsApp" : undefined}
                    premio={premioDoPedido(pedido)}
                    editando={emEdicao} alterado={foiEditado} cancelamentoSolicitado={pedido.cancelamentoSolicitado}
                    pagamento={pagamento} total={pedido.total} horario={pedido.horario}
                    troco={!isDone && !isCanceled && pedido.troco ? pedido.troco : undefined}
                    tempo={!isDone && !isCanceled ? {
                      minutos: timerMins, cor: timerColor, meta: isNovo ? 7 : pedido.status === "saiu_entrega" ? LIMIAR_ENTREGA_MIN : 40,
                      rotulo: isNovo ? "Aguardando aceite" : pedido.status === "em_preparo" ? "Em preparo" : isRetirada ? "Aguardando retirada" : isDineIn ? "Aguardando serviço" : "Na rua",
                    } : undefined}
                    aberto={isSelected} verDetalhes={() => setDetailId(isSelected ? null : pedido.id)}
                    acao={pedido.escalonado ? (
                      <button type="button" onClick={() => { assumirConversa(pedido.telefone); setCardUrgenciaFechado(true) }}
                        style={{ padding: "0 10px", border: 0, borderRadius: 10, background: "var(--danger)", color: "var(--on-danger)", fontWeight: 800 }}>Assumir conversa</button>
                    ) : pixPendente && !emEdicao ? (
                      <button type="button" onClick={() => abrirVerificacaoPix(pedido.id)} title="Ação manual de exceção"
                        style={{ padding: "0 10px", border: 0, borderRadius: 10, background: "var(--attention-surface)", color: "var(--attention-text)", fontWeight: 800 }}>Conferir Pix</button>
                    ) : !isDone && !isCanceled && nextStatus && (!pixPendente || emEdicao) ? (
                      <button type="button" onClick={() => void acionarEtapaPrincipal(pedido)}
                        disabled={atualizando.has(pedido.id) || emEdicao} title={emEdicao ? "Aguarde o cliente concluir a edição" : undefined}
                        style={{ padding: "0 10px", border: 0, borderRadius: 10, background: emEdicao ? "var(--surface-secondary)" : sc.btnBg, color: emEdicao ? "var(--foreground-muted)" : sc.btnFg, fontWeight: 850 }}>
                        {atualizando.has(pedido.id) ? "Atualizando…" : emEdicao ? "Em edição" : getActionLabel(pedido)}
                      </button>
                    ) : undefined}
                  />
                ) : (
                  <div style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                      <strong style={{ flex: 1, color: "var(--brand-text)", fontSize: 13 }}>
                        {pedido.rodadaNumero === 1 ? "Pedido inicial" : `Complemento ${pedido.rodadaNumero ?? indiceFamilia + 1}`}
                      </strong>
                      <span style={{ color: sc.accent, background: sc.accentBg, borderRadius: 7, padding: "3px 7px", fontWeight: 800, fontSize: 11 }}>
                        {pixEmRevisaoOuSuspeito || (pixPendente ? (hibridoParts ? "Aguardando Pix parcial" : "Aguardando Pix") : getStatusLabel(pedido))}
                      </span>
                      <button type="button" className="po-card__detalhes" onClick={e => { e.stopPropagation(); setDetailId(isSelected ? null : pedido.id) }} aria-expanded={isSelected}>Detalhes</button>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 800, fontSize: 12 }}>
                      <span>{pedido.itens.length} {pedido.itens.length === 1 ? "item" : "itens"}</span>
                      <span>·</span><span>R${pedido.total.toFixed(2).replace(".", ",")}</span>
                      <span style={{ marginInlineStart: "auto", color: timerColor }}>{timerMins}m</span>
                    </div>
                    {emEdicao && <p style={{ margin: 0, color: "var(--info)", fontSize: 12 }}>Edição em andamento. Aguarde para aceitar.</p>}
                    {!emEdicao && foiEditado && <p style={{ margin: 0, color: "var(--attention-text)", fontSize: 12 }}>✎ Alterado pelo cliente</p>}
                  </div>
                )}
              </article>
              {ultimaDaFamilia && familiaSalao && alvoAcaoFamilia && alvoScFamilia && (
                <div
                  onClick={e => e.stopPropagation()}
                  style={{ display: "flex", justifyContent: "flex-end", padding: "9px 12px 11px", background: "var(--background)", borderLeft: "1.5px solid color-mix(in srgb, var(--primary) 34%, transparent)", borderRight: "1.5px solid color-mix(in srgb, var(--primary) 34%, transparent)", borderBottom: "1.5px solid color-mix(in srgb, var(--primary) 34%, transparent)", borderTop: "1px solid var(--surface-secondary)", borderRadius: "0 0 14px 14px" }}
                >
                  {alvoAcaoFamilia.escalonado ? (
                    <button onClick={() => { assumirConversa(alvoAcaoFamilia.telefone); setCardUrgenciaFechado(true) }} style={{ width: "min(100%, 320px)", height: 34, padding: "0 16px", border: "none", borderRadius: 9, background: "var(--danger)", color: "var(--foreground)", fontSize: 12, fontWeight: 900 }}>🚨 Assumir conversa · {alvoRotuloFamilia}</button>
                  ) : alvoPixPendenteFamilia ? (
                    <button onClick={() => abrirVerificacaoPix(alvoAcaoFamilia.id)} style={{ width: "min(100%, 320px)", height: 34, padding: "0 16px", border: "1px solid var(--attention-border)", borderRadius: 9, background: "var(--attention-surface)", color: "var(--attention-text)", fontSize: 12, fontWeight: 900 }}>VERIFICAR PAGAMENTO · {alvoRotuloFamilia}</button>
                  ) : alvoNextStatusFamilia ? (
                    <button
                      onClick={() => void acionarEtapaPrincipal(alvoAcaoFamilia)}
                      disabled={atualizando.has(alvoAcaoFamilia.id) || alvoEmEdicaoFamilia}
                      style={{ width: "min(100%, 320px)", height: 34, padding: "0 16px", border: "none", borderRadius: 9, background: alvoEmEdicaoFamilia ? "var(--surface-secondary)" : alvoScFamilia.btnBg, color: alvoEmEdicaoFamilia ? "var(--foreground-muted)" : alvoScFamilia.btnFg, fontSize: 12, fontWeight: 900, opacity: atualizando.has(alvoAcaoFamilia.id) ? 0.6 : 1, cursor: alvoEmEdicaoFamilia ? "not-allowed" : "pointer" }}
                    >
                      {atualizando.has(alvoAcaoFamilia.id) ? "Atualizando…" : alvoEmEdicaoFamilia ? `Edição em andamento · ${alvoRotuloFamilia}` : `${getActionLabel(alvoAcaoFamilia)} · ${alvoRotuloFamilia}`}
                    </button>
                  ) : null}
                </div>
              )}
              </div>
            )
          })}
        </>}
        </main>

        {filtro !== "tempo_real" && (
          <aside className="cb-detail-col" aria-label="Detalhes do pedido">
            {detalhePedido ? renderDetalhe(detalhePedido, !!bilheteConsultado) : bilheteConsultado ? avisoBilheteConsultado : (
              <div className="po-detail__empty">
                <span><ReceiptText size={42} strokeWidth={1.65} aria-hidden="true" /></span>
                <strong>Nenhum pedido selecionado</strong>
                <p>Escolha um pedido da fila para abrir o bilhete.</p>
              </div>
            )}
          </aside>
        )}
        </div>

        </div>
      </PanelShell>

      {/* Toast */}
      {toastVisible && (
        <div className="painel-toast" role={toast?.erro ? "alert" : "status"} style={{ position: "fixed", bottom: 96, left: 0, right: 0, margin: "0 auto", width: "calc(100% - 32px)", maxWidth: 343, background: "var(--surface)", border: "1px solid var(--surface-elevated)", borderRadius: 16, padding: "12px 12px 12px 16px", display: "flex", alignItems: "center", gap: 12, animation: "cbToastIn .25s ease both", zIndex: toast?.erro ? 4010 : 50, boxShadow: "0 12px 32px rgba(0,0,0,.55)" }}>
          <span style={{ flex: 1, fontSize: 14, fontWeight: 800, letterSpacing: "-0.2px" }}>{toast?.text}</span>
          <button onClick={consultarPedidoConfirmado} style={{ border: "none", background: "color-mix(in srgb, var(--primary) 16%, transparent)", color: "var(--brand-text)", fontWeight: 900, fontSize: 14, padding: "11px 14px", borderRadius: 11, flexShrink: 0 }}>Atualizar pedidos</button>
        </div>
      )}

      {/* Simple Toast */}
      {simpleToast && (
        <div style={{ position: "fixed", bottom: 96, left: 0, right: 0, margin: "0 auto", width: "calc(100% - 32px)", maxWidth: 343, background: "var(--surface)", border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)", borderRadius: 16, padding: "14px 16px", animation: "cbToastIn .25s ease both", zIndex: 50, boxShadow: "0 12px 32px rgba(0,0,0,.55)" }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: "var(--brand-text)" }}>{simpleToast}</span>
        </div>
      )}

      {/* Bottom sheet detalhe — mobile only (desktop usa o <aside> inline
          acima, que não é um overlay e por isso não leva role="dialog"). */}
        {(detalhePedido || bilheteConsultado) && (
          <div className="cb-mob-sheet-wrap">
            <div onClick={fecharDetalhe} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", zIndex: 60, animation: "cbFadeIn .2s ease both" }} />
            <div ref={detalheRef} role="dialog" aria-modal="true" aria-label={`Detalhe do pedido${detalhePedido?.numero != null ? ` #${detalhePedido.numero}` : ""}`} tabIndex={-1} style={{ position: "fixed", bottom: 0, left: 0, right: 0, margin: "0 auto", maxWidth: 375, background: "var(--background)", border: "1px solid var(--surface-secondary)", borderBottom: "none", borderRadius: "26px 26px 0 0", zIndex: 61, animation: "cbSheetUp .32s cubic-bezier(.2,.9,.3,1) both", padding: "10px 20px 26px", display: "flex", flexDirection: "column", gap: 12, maxHeight: "88vh", overflowY: "auto", outline: "none" }}>
              <div className="po-detail__close-row"><button type="button" onClick={fecharDetalhe} aria-label="Fechar detalhes"><X size={27} aria-hidden="true" /></button></div>
              {detalhePedido ? renderDetalhe(detalhePedido, !!bilheteConsultado) : avisoBilheteConsultado}
            </div>
          </div>
        )}

        {/* A lista é atualizada ao abrir; erro nunca significa lista vazia. */}
        {modalEntrega && (
          <>
            <div onClick={fecharEscolhaEntregador} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.62)", zIndex: 60, animation: "cbFadeIn .2s ease both" }} />
            <div ref={modalEntregaRef} role="dialog" aria-modal="true" aria-labelledby="entrega-modal-titulo" tabIndex={-1} style={{ position: "fixed", bottom: 0, left: 0, right: 0, margin: "0 auto", maxWidth: 420, background: "var(--background)", border: "1px solid var(--surface-secondary)", borderBottom: "none", borderRadius: "26px 26px 0 0", zIndex: 61, animation: "cbSheetUp .32s cubic-bezier(.2,.9,.3,1) both", padding: "16px 18px max(16px, env(safe-area-inset-bottom))", maxHeight: "84dvh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 9 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <h2 id="entrega-modal-titulo" style={{ margin: 0, fontSize: 19, fontWeight: 900 }}>Selecionar entregador</h2>
                <button type="button" disabled={atualizando.has(modalEntrega.pedidoId)} onClick={fecharEscolhaEntregador} aria-label="Cancelar seleção de entregador" style={{ minWidth: 44, minHeight: 44, borderRadius: 12, border: "1px solid var(--border)", background: "transparent", color: "var(--foreground)" }}><X size={21} aria-hidden="true" /></button>
              </div>
              <p style={{ margin: "0 0 3px", fontSize: 13, color: "var(--foreground-secondary)" }}>O link da entrega vai para o WhatsApp cadastrado da pessoa que você escolher.</p>
              {entregadores.estado === "carregando" && <p role="status">Buscando entregadores ativos…</p>}
              {(entregadores.estado === "erro" || entregadores.estado === "demorou") && <div role="alert" style={{ display: "grid", gap: 8 }}>
                <p style={{ margin: 0, color: "var(--danger-text)" }}>{entregadores.estado === "demorou" ? "A lista demorou para carregar. O pedido não mudou." : "Não consegui carregar os entregadores. O pedido não mudou."}</p>
                <button type="button" onClick={() => void carregarEntregadores(modalEntrega.pedidoId)} style={{ minHeight: 44, borderRadius: 11, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--foreground)", fontWeight: 800 }}>Tentar novamente</button>
              </div>}
              {entregadores.estado === "pronto" && <>
                {entregadores.lista.length === 0 && <p role="status" style={{ margin: 0, color: "var(--foreground-secondary)" }}>{entregadores.pinoPendente ? "Sem pino confirmado pelo cliente. Nenhum entregador pode ser selecionado neste pedido." : "Nenhum entregador ativo. Confira os cadastros da loja."}</p>}
                {entregadores.lista.map(e => <button type="button" key={e.id} disabled={atualizando.has(modalEntrega.pedidoId)} onClick={() => confirmarEscolhaEntregador(e)} style={{ minHeight: 51, border: "1px solid var(--surface-secondary)", borderRadius: 13, background: "var(--surface)", color: "var(--foreground)", fontSize: 16, fontWeight: 800, textAlign: "left", padding: "0 13px" }}>{e.nome}</button>)}
                <button type="button" disabled={atualizando.has(modalEntrega.pedidoId)} onClick={() => confirmarEscolhaEntregador()} style={{ minHeight: 44, border: 0, borderRadius: 10, background: "transparent", color: "var(--foreground-secondary)", fontSize: 13, fontWeight: 750 }}>Sair sem enviar link · cliente vê a rota até a casa</button>
              </>}
            </div>
          </>
        )}

        {/* Confirmação: arquivar entregues — decisão de sim/não, resolvida
            sem rolar (ver @/components/ConfirmDialog). */}
        <ConfirmDialog
          aberto={modalLimpar}
          titulo="Arquivar todos os pedidos entregues?"
          descricao="Pedidos em aberto não são afetados."
          confirmarLabel="Sim, arquivar"
          tom="perigo"
          ocupado={limpando}
          ocupadoLabel="Arquivando..."
          onConfirmar={limparHistorico}
          onCancelar={() => setModalLimpar(false)}
        />

        {/* Confirmação: arquivar não resolvidos. */}
        <ConfirmDialog
          aberto={modalArquivarExpediente}
          titulo="Arquivar os pedidos não resolvidos?"
          descricao="Pendentes, em preparo, na rua, aguardando Pix e conversas abertas vão para a aba Arquivados. Entregues e cancelados não são afetados, e nenhum dado é apagado."
          confirmarLabel="Sim, arquivar"
          tom="atencao"
          ocupado={arquivandoExpediente}
          ocupadoLabel="Arquivando..."
          onConfirmar={arquivarExpediente}
          onCancelar={() => setModalArquivarExpediente(false)}
        />

      {/* Editar forma de pagamento (administrativo) — troca controlada, nunca confirma Pix sozinha */}
      {modalEditarPagamento && (() => {
        const pedidoModal = pedidos.find(p => p.id === modalEditarPagamento)
        const dinheiroSelecionado = /dinheiro/i.test(formEditarPagamento.pagamento)
        return (
          <div ref={editarPagamentoRef} role="dialog" aria-modal="true" aria-label="Editar forma de pagamento" style={{ position: "fixed", inset: 0, zIndex: 3200, background: "rgba(var(--overlay-rgb), 0.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
            <div style={{ background: "var(--surface)", borderRadius: 18, padding: 20, width: "100%", maxWidth: 380, display: "flex", flexDirection: "column", gap: 12 }}>
              <p style={{ fontSize: 16, fontWeight: 900, margin: 0, color: "var(--foreground)" }}>Editar forma de pagamento</p>
              {pedidoModal && (
                <p style={{ fontSize: 12.5, color: "var(--foreground-secondary)", margin: 0 }}>
                  Pedido {pedidoModal.numero != null ? `#${pedidoModal.numero}` : pedidoModal.id} · {pedidoModal.cliente} · R$ {pedidoModal.total.toFixed(2).replace(".", ",")}
                </p>
              )}
              <div>
                <label style={labelStyle}>Forma de pagamento</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {["Pix", "Dinheiro", "Cartão", "Misto"].map(opt => (
                    <button
                      key={opt}
                      onClick={() => setFormEditarPagamento(f => ({ ...f, pagamento: opt }))}
                      style={{ height: 36, padding: "0 14px", border: `1px solid ${formEditarPagamento.pagamento === opt ? "var(--primary)" : "var(--surface-secondary)"}`, borderRadius: 10, background: formEditarPagamento.pagamento === opt ? "color-mix(in srgb, var(--primary) 15%, transparent)" : "transparent", color: "var(--foreground)", fontSize: 12, fontWeight: 900 }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
              {dinheiroSelecionado && (
                <div>
                  <label style={labelStyle}>Troco</label>
                  <input className="cbInput" value={formEditarPagamento.troco} onChange={e => setFormEditarPagamento(f => ({ ...f, troco: e.target.value }))} placeholder="Sem troco, ou troco para quanto" style={inputStyle} />
                </div>
              )}
              {erroEdicaoPagamento && (
                <p role="alert" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--danger)", margin: 0 }}>{erroEdicaoPagamento}</p>
              )}
              <p style={{ fontSize: 11, color: "var(--foreground-muted)", margin: 0 }}>
                Trocar para Pix cria uma cobrança pendente nova — nunca confirma o pagamento sozinho.
              </p>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={fecharEditarPagamento} disabled={salvandoEdicaoPagamento} style={{ flex: 1, height: 46, border: "1px solid var(--surface-secondary)", borderRadius: 12, background: "transparent", color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 800 }}>Cancelar</button>
                <button
                  onClick={salvarEdicaoPagamento}
                  disabled={salvandoEdicaoPagamento || !formEditarPagamento.pagamento.trim() || (dinheiroSelecionado && !formEditarPagamento.troco.trim())}
                  style={{ flex: 2, height: 46, border: "none", borderRadius: 12, background: "var(--primary)", color: "var(--background)", fontSize: 14, fontWeight: 900, opacity: (salvandoEdicaoPagamento || !formEditarPagamento.pagamento.trim() || (dinheiroSelecionado && !formEditarPagamento.troco.trim())) ? 0.5 : 1 }}
                >
                  {salvandoEdicaoPagamento ? "Salvando..." : "Salvar"}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Modal de segurança — Verificar pagamento Pix manualmente */}
      {confirmPixModal && (() => {
        const pedidoModal = pedidos.find(p => p.id === confirmPixModal)
        if (!pedidoModal) return null
        const valorEsperado = pedidoModal.pix?.valorEsperado ?? pedidoModal.total
        const valorFormatado = formatarValorReais(valorEsperado)
        const checklistItens: Array<{ chave: keyof typeof pixChecklist; texto: string }> = [
          { chave: "conferiu", texto: "Conferi a entrada do dinheiro no banco ou Mercado Pago." },
          { chave: "valorBate", texto: `O valor recebido é exatamente ${valorFormatado}.` },
          { chave: "clienteCorreto", texto: `O pagamento corresponde ao cliente ${pedidoModal.cliente} e a este pedido.` },
        ]
        const faltando: string[] = []
        if (!checklistCompleto) faltando.push("marcar os três itens do checklist")
        if (!pixSenha) faltando.push("digitar sua senha")
        return (
          <>
            <div onClick={fecharVerificacaoPix} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.8)", zIndex: 300, animation: "cbFadeIn .2s ease both" }} />
            <div
              ref={pixModalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="pix-modal-titulo"
              style={{
                position: "fixed", inset: 0, zIndex: 301, display: "flex", alignItems: "flex-end", justifyContent: "center",
                padding: 0,
              }}
            >
              <div style={{
                width: "100%", maxWidth: 560, maxHeight: "92vh", overflowY: "auto",
                background: "var(--background)", border: "1.5px solid var(--attention-border)",
                borderBottom: "none", borderRadius: "26px 26px 0 0",
                animation: "cbSheetUp .32s cubic-bezier(.2,.9,.3,1) both",
                padding: "22px 22px 32px", display: "flex", flexDirection: "column", gap: 18,
                boxSizing: "border-box",
              }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ width: 44, height: 5, borderRadius: 3, background: "var(--surface-elevated)", margin: "0 auto" }} />
                  <button
                    onClick={fecharVerificacaoPix}
                    aria-label="Fechar sem confirmar"
                    disabled={pixConfirmando}
                    style={{ position: "absolute", top: 16, right: 16, width: 36, height: 36, border: "none", borderRadius: 10, background: "rgba(var(--overlay-rgb), 0.06)", color: "var(--foreground-secondary)", fontSize: 18, fontWeight: 900, cursor: pixConfirmando ? "not-allowed" : "pointer" }}
                  >✕</button>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 8, textAlign: "center" }}>
                  <div style={{ fontSize: 32, lineHeight: 1 }} aria-hidden="true">⚠️</div>
                  <h2 id="pix-modal-titulo" style={{ margin: 0, fontSize: 24, fontWeight: 900, letterSpacing: "-0.6px", lineHeight: 1.15 }}>O DINHEIRO JÁ ENTROU NA CONTA?</h2>
                  <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "var(--attention-text)" }}>Este Pix ainda NÃO foi confirmado pelo banco.</p>
                </div>

                <div style={{ background: "var(--attention-surface)", border: "1.5px solid var(--attention-border)", borderRadius: 14, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 900, color: "var(--attention-text)", lineHeight: 1.5 }}>Não confirme apenas porque o cliente enviou um comprovante.</p>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--attention-text)", lineHeight: 1.5 }}>Abra o banco ou Mercado Pago e confira se o valor realmente entrou antes de continuar.</p>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "var(--surface)", border: "1px solid var(--surface-secondary)", borderRadius: 14, padding: "14px 16px" }}>
                  <Row label="Pedido" value={pedidoModal.numero != null ? `#${pedidoModal.numero}` : pedidoModal.id} />
                  <Row label="Cliente" value={pedidoModal.cliente} />
                  <Row label="Pagamento" value="Pix" />
                  <Row label="Provider" value={pedidoModal.pix?.provider === "mercadopago" ? "Mercado Pago" : "Pix manual"} />
                  <Row label="Status" value="Ainda não confirmado" />
                  <Row label="Pedido criado às" value={pedidoModal.horario} />
                  <div style={{ borderTop: "1px solid var(--surface-secondary)", marginTop: 4, paddingTop: 10, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                    <span style={{ fontSize: 11, fontWeight: 900, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".6px" }}>Valor esperado</span>
                    <span style={{ fontSize: 34, fontWeight: 900, letterSpacing: "-0.8px", color: "var(--foreground)" }}>{valorFormatado}</span>
                  </div>
                </div>

                <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 12 }}>
                  <legend style={{ fontSize: 12, fontWeight: 900, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".6px", padding: 0, marginBottom: 2 }}>Checklist obrigatório</legend>
                  {checklistItens.map(item => (
                    <label key={item.chave} style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer", padding: "4px 0" }}>
                      <input
                        type="checkbox"
                        checked={pixChecklist[item.chave]}
                        onChange={e => setPixChecklist(prev => ({ ...prev, [item.chave]: e.target.checked }))}
                        style={{ width: 22, height: 22, marginTop: 1, flexShrink: 0, accentColor: "var(--attention-text)" }}
                      />
                      <span style={{ fontSize: 14, fontWeight: 700, color: "var(--foreground)", lineHeight: 1.5 }}>{item.texto}</span>
                    </label>
                  ))}
                </fieldset>

                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label htmlFor="pix-senha-input" style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground)", lineHeight: 1.5 }}>
                    Digite sua senha para autorizar esta confirmação financeira.
                  </label>
                  <div style={{ position: "relative" }}>
                    <input
                      id="pix-senha-input"
                      ref={pixSenhaInputRef}
                      type={pixSenhaVisivel ? "text" : "password"}
                      value={pixSenha}
                      onChange={e => setPixSenha(e.target.value)}
                      autoComplete="current-password"
                      placeholder="Sua senha"
                      style={{ width: "100%", height: 50, background: "var(--surface)", border: "1px solid var(--surface-secondary)", borderRadius: 12, padding: "0 48px 0 14px", color: "var(--foreground)", fontSize: 15, boxSizing: "border-box", outline: "none" }}
                    />
                    <button
                      type="button"
                      onClick={() => setPixSenhaVisivel(v => !v)}
                      aria-label={pixSenhaVisivel ? "Ocultar senha" : "Mostrar senha"}
                      style={{ position: "absolute", right: 6, top: 6, height: 38, width: 38, border: "none", borderRadius: 8, background: "transparent", color: "var(--foreground-secondary)", fontSize: 13, fontWeight: 800 }}
                    >{pixSenhaVisivel ? "🙈" : "👁️"}</button>
                  </div>
                </div>

                <div aria-live="assertive" role="status">
                  {pixErro && (
                    <div style={{ background: "color-mix(in srgb, var(--danger) 12%, transparent)", border: "1px solid var(--danger)", borderRadius: 12, padding: "10px 14px", fontSize: 13, fontWeight: 800, color: "var(--danger)" }}>
                      {pixErro}
                    </div>
                  )}
                </div>

                {!checklistCompleto || !pixSenha ? (
                  <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: "var(--foreground-muted)", textAlign: "center" }}>
                    Falta {faltando.join(" e ")} para liberar a confirmação.
                  </p>
                ) : null}

                <button
                  onClick={() => confirmarPixManual(confirmPixModal)}
                  disabled={!podeConfirmarPix}
                  aria-disabled={!podeConfirmarPix}
                  style={{
                    height: 60, border: "none", borderRadius: 16,
                    background: podeConfirmarPix ? "var(--danger)" : "var(--surface-secondary)",
                    color: podeConfirmarPix ? "var(--foreground)" : "var(--foreground-muted)",
                    fontSize: 16, fontWeight: 900, letterSpacing: "-0.2px",
                    cursor: podeConfirmarPix ? "pointer" : "not-allowed",
                    transition: "background .15s, color .15s",
                  }}
                >
                  {pixConfirmando ? "Confirmando..." : `CONFIRMAR ${valorFormatado} COMO RECEBIDO`}
                </button>
                <button onClick={fecharVerificacaoPix} disabled={pixConfirmando} style={{ height: 46, border: "none", background: "transparent", color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 800, cursor: pixConfirmando ? "not-allowed" : "pointer" }}>
                  Voltar e conferir novamente
                </button>
              </div>
            </div>
          </>
        )
      })()}

      {/* Modal Finalizar Pedido */}
      {/* Confirmação: finalizar pedido em silêncio. */}
      <ConfirmDialog
        aberto={!!finalizarModal}
        titulo="Finalizar pedido?"
        descricao="O pedido é marcado como finalizado no painel. Nenhuma mensagem é enviada ao cliente."
        confirmarLabel="Finalizar"
        ocupado={!!finalizarModal && atualizando.has(finalizarModal)}
        ocupadoLabel="Finalizando..."
        tom="sucesso"
        onConfirmar={() => { if (finalizarModal) finalizarPedidoSilencioso(finalizarModal) }}
        onCancelar={() => setFinalizarModal(null)}
      />

      {/* Modal Pedido Combinado */}
      {modalPedidoCombinado && pedidoCombinadoRascunho && (
        <>
          <div onClick={() => { setModalPedidoCombinado(false) }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.75)", zIndex: 70, animation: "cbFadeIn .2s ease both" }} />
          <div ref={pedidoCombinadoRef} role="dialog" aria-modal="true" aria-labelledby="pedido-combinado-titulo" tabIndex={-1} style={{ position: "fixed", bottom: 0, left: 0, right: 0, margin: "0 auto", maxWidth: 480, background: "var(--background)", border: "1px solid var(--surface-secondary)", borderBottom: "none", borderRadius: "26px 26px 0 0", zIndex: 71, animation: "cbSheetUp .32s cubic-bezier(.2,.9,.3,1) both", padding: "12px 20px 36px", display: "flex", flexDirection: "column", gap: 14, maxHeight: "90vh", overflowY: "auto", outline: "none" }}>
            <div style={{ width: 44, height: 5, borderRadius: 3, background: "var(--surface-elevated)", margin: "0 auto 4px", flexShrink: 0 }} />
            <p id="pedido-combinado-titulo" style={{ margin: 0, fontSize: 18, fontWeight: 900, letterSpacing: "-0.3px", flexShrink: 0 }}>Revise o pedido antes de enviar para a cozinha</p>

            {/* Itens */}
            <div style={{ background: "var(--background)", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 10, fontWeight: 800, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".8px" }}>Itens</span>
              {pedidoCombinadoRascunho.itens.length === 0 ? (
                <span style={{ fontSize: 13, color: "var(--danger)", fontWeight: 700 }}>Nenhum item</span>
              ) : pedidoCombinadoRascunho.itens.map((item, i) => (
                <div key={i} style={{ fontSize: 13, fontWeight: 700, color: "var(--foreground-secondary)" }}>{getItemIcon(item)} {item}</div>
              ))}
              {pedidoCombinadoRascunho.total > 0 && (
                <div style={{ marginTop: 4, paddingTop: 8, borderTop: "1px solid var(--surface)", fontSize: 14, fontWeight: 900, color: "var(--foreground)" }}>Total: R$ {pedidoCombinadoRascunho.total.toFixed(2).replace(".", ",")}</div>
              )}
            </div>

            {/* Dados do pedido */}
            <div style={{ background: "var(--background)", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 7 }}>
              <span style={{ fontSize: 10, fontWeight: 800, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".8px" }}>Dados</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <Row label="Cliente" value={pedidoCombinadoRascunho.cliente} missing={!pedidoCombinadoRascunho.cliente} />
                <Row label="Tipo" value={pedidoCombinadoRascunho.tipoEntrega === "delivery" ? "🛵 Entrega" : pedidoCombinadoRascunho.tipoEntrega === "retirada" ? "🏪 Retirada" : pedidoCombinadoRascunho.tipoEntrega === "dine_in" ? "🍽️ Consumo no local" : ""} missing={!pedidoCombinadoRascunho.tipoEntrega} />
                {pedidoCombinadoRascunho.tipoEntrega === "delivery" && <Row label="Endereço" value={[pedidoCombinadoRascunho.endereco, pedidoCombinadoRascunho.bairro].filter(Boolean).join(", ")} missing={!pedidoCombinadoRascunho.endereco} />}
                <Row label="Pagamento" value={pedidoCombinadoRascunho.pagamento} missing={!pedidoCombinadoRascunho.pagamento} />
                {pedidoCombinadoRascunho.troco && <Row label="Troco para" value={pedidoCombinadoRascunho.troco} />}
                {pedidoCombinadoRascunho.observacao && <Row label="Obs." value={pedidoCombinadoRascunho.observacao} />}
              </div>
            </div>

            {/* Pendencias */}
            {pedidoCombinadoPendencias.length > 0 && (
              <div style={{ background: "color-mix(in srgb, var(--danger) 6%, transparent)", border: "1px solid color-mix(in srgb, var(--danger) 30%, transparent)", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 10, fontWeight: 800, color: "var(--danger)", textTransform: "uppercase", letterSpacing: ".8px" }}>Informações que faltam</span>
                {pedidoCombinadoPendencias.map((p, i) => (
                  <div key={i} style={{ fontSize: 13, fontWeight: 700, color: "var(--danger)", display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 10 }}>●</span> {p}
                  </div>
                ))}
                <p style={{ margin: "4px 0 0", fontSize: 12, fontWeight: 600, color: "var(--danger)" }}>Volte para a conversa para pegar as informações que faltam.</p>
              </div>
            )}

            {/* Histórico da conversa */}
            {pedidoCombinadoConversa.length > 0 && (
              <div style={{ background: "var(--background)", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 10, fontWeight: 800, color: "var(--foreground-muted)", textTransform: "uppercase", letterSpacing: ".8px" }}>Histórico da conversa</span>
                {pedidoCombinadoConversa.map((m, i) => (
                  <div key={i} style={{ fontSize: 12, color: m.autor === "atendente" ? "var(--info)" : "var(--foreground-secondary)", fontWeight: 600 }}>
                    <span style={{ fontWeight: 800, color: m.autor === "atendente" ? "var(--info)" : "var(--foreground-secondary)" }}>{m.autor === "atendente" ? "Atendente" : "Cliente"}: </span>{m.texto}
                  </div>
                ))}
              </div>
            )}

            {/* Botões */}
            {pedidoCombinadoPendencias.length === 0 && (
              <button
                onClick={criarPedidoCombinado}
                disabled={criandoPedidoCombinado}
                style={{ height: 56, border: "none", borderRadius: 16, background: criandoPedidoCombinado ? "var(--success-soft)" : "var(--success)", color: "var(--background)", fontSize: 16, fontWeight: 900, opacity: criandoPedidoCombinado ? 0.7 : 1 }}
              >{criandoPedidoCombinado ? "Criando..." : "✅ Criar pedido"}</button>
            )}
            <button
              onClick={() => { setModalPedidoCombinado(false) }}
              disabled={criandoPedidoCombinado}
              style={{ height: 46, border: "none", background: "transparent", color: "var(--foreground-secondary)", fontSize: 14, fontWeight: 800 }}
            >← Voltar para conversa</button>
          </div>
        </>
      )}

      {/* OLD_SIDEBAR - REMOVED */}
      {false && <aside style={{ display: "none" }}>
        <div style={{ fontSize: 9, fontWeight: 900, textTransform: "uppercase", letterSpacing: "1.2px", color: "var(--border-strong)", marginBottom: 4 }}>Dashboard</div>

        {/* Métricas */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <div style={{ background: "var(--surface)", border: "1px solid var(--surface)", borderRadius: 11, padding: "11px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: "var(--foreground)" }}>{totalPedidos}</div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--border-strong)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 3 }}>Pedidos</div>
            </div>
            <div style={{ background: emAberto > 0 ? "var(--background)" : "var(--surface)", border: `1px solid ${emAberto > 0 ? "color-mix(in srgb, var(--primary) 45%, transparent)" : "var(--surface)"}`, borderRadius: 11, padding: "11px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: emAberto > 0 ? "var(--brand-text)" : "var(--border-strong)" }}>{emAberto}</div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: emAberto > 0 ? "var(--brand-text)" : "var(--border-strong)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 3 }}>Em aberto</div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <div style={{ background: "var(--surface)", border: "1px solid var(--surface)", borderRadius: 11, padding: "11px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: "var(--success)" }}>{pedidos.filter(p => p.status === "entregue").length}</div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--border-strong)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 3 }}>Entregues</div>
            </div>
            <div style={{ background: "var(--surface)", border: "1px solid var(--surface)", borderRadius: 11, padding: "11px 10px" }}>
              <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-1px", lineHeight: 1, color: "var(--info)" }}>{tempoMedioPreparo !== null ? `${tempoMedioPreparo}` : "--"}<span style={{ fontSize: 11, fontWeight: 700, marginLeft: 2 }}>{tempoMedioPreparo !== null ? "m" : ""}</span></div>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--border-strong)", textTransform: "uppercase", letterSpacing: ".5px", marginTop: 3 }}>⏱ Média</div>
            </div>
          </div>
        </div>

        {/* Divisor */}
        <div style={{ height: 1, background: "var(--surface)", margin: "4px 0" }} />

        {/* Navegação */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <button
            onClick={() => router.push("/conversas")}
            style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", borderRadius: 12, border: escalonados.length > 0 ? "1px solid color-mix(in srgb, var(--danger) 35%, transparent)" : "1px solid var(--surface)", background: escalonados.length > 0 ? "color-mix(in srgb, var(--danger) 5%, transparent)" : "var(--surface)", cursor: "pointer", fontFamily: "'Archivo', sans-serif" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="14" rx="5" stroke={escalonados.length > 0 ? "var(--danger)" : "var(--foreground-muted)"} strokeWidth="2.2"/><circle cx="8.5" cy="11" r="1.4" fill={escalonados.length > 0 ? "var(--danger)" : "var(--foreground-muted)"}/><circle cx="12" cy="11" r="1.4" fill={escalonados.length > 0 ? "var(--danger)" : "var(--foreground-muted)"}/><circle cx="15.5" cy="11" r="1.4" fill={escalonados.length > 0 ? "var(--danger)" : "var(--foreground-muted)"}/></svg>
            <span style={{ flex: 1, fontSize: 13, fontWeight: 800, color: escalonados.length > 0 ? "var(--danger)" : "var(--foreground-secondary)", textAlign: "left" }}>Conversas</span>
            {escalonados.length > 0 && <span style={{ minWidth: 20, height: 20, borderRadius: 10, background: "var(--danger)", color: "var(--foreground)", fontSize: 11, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{escalonados.length}</span>}
          </button>
          <button
            onClick={() => router.push("/cardapio")}
            style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", borderRadius: 12, border: "1px solid var(--surface)", background: "var(--surface)", cursor: "pointer", fontFamily: "'Archivo', sans-serif" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="7" height="7" rx="2" stroke="var(--foreground-muted)" strokeWidth="2.2"/><rect x="13" y="4" width="7" height="7" rx="2" stroke="var(--foreground-muted)" strokeWidth="2.2"/><rect x="4" y="13" width="7" height="7" rx="2" stroke="var(--foreground-muted)" strokeWidth="2.2"/><rect x="13" y="13" width="7" height="7" rx="2" stroke="var(--foreground-muted)" strokeWidth="2.2"/></svg>
            <span style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)", textAlign: "left" }}>Cardápio</span>
          </button>
        </div>
      </aside>}
    </>
  )
}
