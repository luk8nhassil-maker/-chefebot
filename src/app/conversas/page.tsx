"use client"
import { useEffect, useLayoutEffect, useState, useRef } from "react"
import ConfirmDialog from '@/components/ConfirmDialog'
import { useRouter } from "next/navigation"
import PanelShell from "@/components/PanelShell"
import { pedidosPainelPreviaFicticia, previaFicticiaLocalNaUrlAtual } from "@/lib/previaFicticiaLocal"
import { buscaConversa, combinaContato, dadosRascunho, idPedidoExato, telefoneBrasil, textoAudio } from "./operacao"
import { FiltroPeriodo } from "@/components/TelaSimples"
import { inicioDoPeriodo, PERIODOS, type Periodo } from "@/lib/periodo"

type StatusConversa = 'aguardando' | 'humano' | 'robo' | 'finalizado'

export type ConversaRecente = {
  phone: string
  nome: string
  ultimaMensagem: string
  ultimaTs: number
  status: StatusConversa
  mensagensCount: number
}

const STATUS_COLOR: Record<StatusConversa, string> = {
  aguardando: "var(--danger)",
  humano: "var(--brand-text)",
  robo: "var(--info)",
  finalizado: "var(--foreground-secondary)",
}

const STATUS_LABEL: Record<StatusConversa, string> = {
  aguardando: "Na fila",
  humano: "Em atendimento",
  robo: "Com o bot",
  finalizado: "Finalizado",
}

function formatRelTs(ts?: number): string {
  if (!ts) return ""
  const diff = Date.now() - ts
  if (diff < 60000) return "agora"
  if (diff < 3600000) return `${Math.floor(diff / 60000)}min`
  return new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
}

type Pedido = {
  id: string
  numero?: number
  cliente: string
  telefone: string
  status: string
  horario: string
  escalonado?: boolean
  horarioEscalonado?: number
  resolvidoConversas?: boolean
  itens: string[]
  pagamento?: string
  pixConfirmado?: boolean
  total?: number
}

function getTimestampEspera(p: Pedido): number {
  return p.horarioEscalonado || parseInt(p.id) || Date.now()
}

function minEsperando(ts: number, now: number): number {
  return Math.max(0, Math.floor((now - ts) / 60000))
}

type Urgency = "normal" | "atencao" | "urgente" | "critico"

function getUrgency(min: number): Urgency {
  if (min >= 15) return "critico"
  if (min >= 8) return "urgente"
  if (min >= 4) return "atencao"
  return "normal"
}

const UC: Record<Urgency, string> = { normal: "var(--success)", atencao: "var(--primary)", urgente: "var(--danger)", critico: "var(--danger)" }

function labelEspera(min: number, u: Urgency): string {
  if (u === "critico") return `Crítico · ${min}min`
  if (u === "urgente") return `Urgente · ${min}min`
  if (min === 0) return "Agora mesmo"
  return `${min}min esperando`
}

function temPixPendente(p: Pedido): boolean {
  return !!(p.pagamento && p.pagamento.toLowerCase().includes("pix") && !p.pixConfirmado && (p.total || 0) > 0)
}

function getInitials(name?: string | null): string {
  if (!name) return "?"
  const parts = name.trim().split(" ")
  if (parts.length >= 2) return ((parts[0][0] ?? "") + (parts[1][0] ?? "")).toUpperCase() || "?"
  return (parts[0][0] || "?").toUpperCase()
}

function formatTs(ts?: number): string {
  if (!ts) return ""
  return new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
}

function ss(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : fallback
}

// Defesa em segunda camada: mesmo com a API normalizando o phone (camada 1),
// o telefone pode chegar aqui como number (proxy/serialização intermediária)
// ou vir de um registro antigo só com o campo "telefone". Nunca aceitar só
// string — e nunca deixar cair em "" (string vazia é falsy e quebra a
// comparação de seleção `conversaSelecionada === c.phone`).
export function normalizarTelefone(val: unknown): string {
  if (typeof val === "number" && Number.isFinite(val)) return String(val)
  if (typeof val === "string") return val.trim()
  return ""
}

export function normalizarConversa(raw: unknown): ConversaRecente | null {
  const c = (raw ?? {}) as Record<string, unknown>
  const validStatuses: StatusConversa[] = ["aguardando", "humano", "robo", "finalizado"]
  const phone = normalizarTelefone(c.phone) || normalizarTelefone(c.telefone)
  if (!phone) return null
  return {
    phone,
    nome: ss(c.nome) || phone,
    ultimaMensagem: ss(c.ultimaMensagem),
    ultimaTs: typeof c.ultimaTs === "number" ? c.ultimaTs : 0,
    status: validStatuses.includes(c.status as StatusConversa)
      ? (c.status as StatusConversa)
      : "finalizado",
    mensagensCount: typeof c.mensagensCount === "number" ? c.mensagensCount : 0,
  }
}

function normalizarMensagem(raw: unknown): { autor: string; texto: string; ts?: number } {
  const m = (raw ?? {}) as Record<string, unknown>
  return {
    autor: ss(m.autor) || "bot",
    texto: ss(m.texto),
    ts: typeof m.ts === "number" ? m.ts : undefined,
  }
}

function msgTexto(msg: { autor: string; texto?: string | null }): string {
  const t = msg.texto ?? ""
  if (msg.autor === "atendente") return t.replace(/^\[.*?\]\s*/, "")
  return t
}

function msgSenderLabel(msg: { autor: string; texto?: string | null }): string {
  if (msg.autor === "atendente") {
    const m = (msg.texto ?? "").match(/^\[(.*?)\]/)
    return m ? m[1] : "Atendente"
  }
  if (msg.autor === "bot") return "Bot"
  return ""
}

export default function ConversasPage() {
  const router = useRouter()
  // Prévia fictícia local/dev: conversas de mentira, sem API/login/WhatsApp.
  const [previaFicticia] = useState(() => previaFicticiaLocalNaUrlAtual())
  const [pedidos, setPedidos] = useState<Pedido[]>(() => previaFicticia
    ? pedidosPainelPreviaFicticia().map((p, i) => ({ ...p, escalonado: i === 0, horarioEscalonado: i === 0 ? Date.now() - 6 * 60_000 : undefined }))
    : [])
  const [loading, setLoading] = useState(!previaFicticia)
  const [now, setNow] = useState(0)
  const [confirmando, setConfirmando] = useState<Pedido | null>(null)
  const [confirmandoContato, setConfirmandoContato] = useState<{phone: string; nome: string} | null>(null)
  const [finalizando, setFinalizando] = useState<string | null>(null)
  const [toast, setToast] = useState("")
  const [busca, setBusca] = useState("")
  const [filtroInbox, setFiltroInbox] = useState<StatusConversa | "todas">("todas")
  const [acaoContato, setAcaoContato] = useState<string | null>(null)
  const [falhaInbox, setFalhaInbox] = useState(false)
  const [resumoPedido, setResumoPedido] = useState<{ phone: string; resultado?: NonNullable<ReturnType<typeof dadosRascunho>>; erro?: string } | null>(null)
  const [pedidoVinculado, setPedidoVinculado] = useState<string | null>(null)
  const linkConsumido = useRef(false)
  const [periodo, setPeriodo] = useState<Periodo | null>(null)
  const buscaRef = useRef<HTMLInputElement>(null)
  const consultaResumo = useRef<AbortController | null>(null)
  const emAcao = useRef(false)

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Chat state
  const [conversaSelecionada, setConversaSelecionada] = useState<string | null>(null)
  const [historico, setHistorico] = useState<{
    phone: string; mensagens: ReturnType<typeof normalizarMensagem>[]; erro: boolean
    cursor: string | null; anteriores: boolean; aviso?: string
  } | null>(null)
  const [rascunhos, setRascunhos] = useState(new Map<string, { texto: string }>())
  const [enviosEmCurso, setEnviosEmCurso] = useState(new Set<string>())
  const [avisosEnvio, setAvisosEnvio] = useState(new Map<string, string>())
  const bloqueiosEnvioRef = useRef(new Set<string>())
  const recarregarHistoricoRef = useRef<{ phone: string; recarregar: () => void; anteriores: () => void } | null>(null)
  const listaMensagensRef = useRef<HTMLDivElement>(null)
  const scrollHistoricoRef = useRef<{ phone: string; altura: number; topo: number } | null>(null)
  const historicoBottomRef = useRef<HTMLDivElement>(null)
  const pendingMessageIdsRef = useRef(new Map<string, string>())

  const historicoAtual = historico?.phone === conversaSelecionada ? historico : null
  const rascunho = conversaSelecionada ? rascunhos.get(conversaSelecionada) : undefined
  const mensagem = rascunho?.texto ?? ""
  const enviando = !!conversaSelecionada && enviosEmCurso.has(conversaSelecionada)
  const avisoEnvio = conversaSelecionada ? avisosEnvio.get(conversaSelecionada) : undefined

  function editarMensagem(phone: string, texto: string) {
    setRascunhos(prev => {
      const proximos = new Map(prev)
      if (texto) proximos.set(phone, { texto })
      else proximos.delete(phone)
      return proximos
    })
  }

  function ajustarAvisoEnvio(phone: string, texto: string) {
    setAvisosEnvio(prev => {
      const proximos = new Map(prev)
      if (texto) proximos.set(phone, texto)
      else proximos.delete(phone)
      return proximos
    })
  }

  // Recentes: all conversations from last 30 min (conversa:* TTL)
  const [conversasRecentes, setConversasRecentes] = useState<ConversaRecente[]>(() => previaFicticia ? [
    { phone: "5500000000000", nome: "Cliente fictício", ultimaMensagem: "Oi, quero uma pizza grande", ultimaTs: Date.now() - 6 * 60_000, status: "aguardando", mensagensCount: 3 },
    { phone: "5500000000001", nome: "Cliente fictício 2", ultimaMensagem: "Obrigado!", ultimaTs: Date.now() - 18 * 60_000, status: "robo", mensagensCount: 5 },
    { phone: "5500000000002", nome: "Cliente fictício 3", ultimaMensagem: "Já chegou, valeu", ultimaTs: Date.now() - 34 * 60_000, status: "finalizado", mensagensCount: 4 },
  ] : [])

  async function carregarRecentes() {
    if (previaFicticia) return
    try {
      const r = await fetch("/api/conversas/recentes")
      if (r.ok) {
        const json = await r.json()
        if (!Array.isArray(json)) { setFalhaInbox(true); return }
        const normalizadas = json.map(normalizarConversa).filter((c): c is ConversaRecente => c !== null)
        setConversasRecentes(normalizadas)
        setFalhaInbox(false)
      } else setFalhaInbox(true)
    } catch { setFalhaInbox(true) }
  }

  function carregar() {
    if (previaFicticia) return
    fetch("/api/orders")
      .then(r => { if (r.status === 401) { router.push("/login?callbackUrl=/conversas"); return null } return r.json() })
      .then(data => { if (data) { setPedidos(Array.isArray(data) ? data : []); setLoading(false) } })
      .catch(() => setLoading(false))
  }

  useEffect(() => {
    carregar()
    queueMicrotask(() => setNow(Date.now()))
    // Atualiza a lista só enquanto a aba está visível, e imediatamente ao
    // voltar para ela — mesmo padrão de src/app/cliente/pedidos/page.tsx.
    function talvezCarregar() {
      if (document.visibilityState === 'visible') carregar()
    }
    const ivData = setInterval(talvezCarregar, 15000)
    const ivTime = setInterval(() => setNow(Date.now()), 30000)
    document.addEventListener('visibilitychange', talvezCarregar)
    return () => { clearInterval(ivData); clearInterval(ivTime); document.removeEventListener('visibilitychange', talvezCarregar) }
  }, [router])

  useEffect(() => {
    queueMicrotask(() => { void carregarRecentes() })
    function talvezCarregarRecentes() {
      if (document.visibilityState === 'visible') carregarRecentes()
    }
    const iv = setInterval(talvezCarregarRecentes, 20000)
    document.addEventListener('visibilitychange', talvezCarregarRecentes)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', talvezCarregarRecentes) }
  }, [])

  // Poll history for selected conversation. A conversa permanece aberta enquanto
  // selecionada — mesmo que saia da lista de recentes (ex.: finalizada ou após 30 min),
  // garantindo leitura do histórico sem fechar sozinha. Só consulta com a aba
  // visível, e atualiza imediatamente ao voltar para ela.
  useEffect(() => {
    if (!conversaSelecionada) return
    const phone = conversaSelecionada
    if (previaFicticia) {
      const agora = Date.now()
      queueMicrotask(() => setHistorico({ phone, erro: false, cursor: null, anteriores: false, mensagens: [
        { autor: "cliente", texto: "Oi, quero uma pizza grande", ts: agora - 6 * 60_000 },
        { autor: "bot", texto: "Oi! Peça pelo cardápio digital.", ts: agora - 5 * 60_000 },
      ] }))
      return
    }
    let ativo = true
    let tentativa: AbortController | null = null
    let tipoEmCurso: "recentes" | "anteriores" | null = null
    let versao: string | undefined
    let pagina: NonNullable<typeof historico> = { phone, mensagens: [], erro: false, cursor: null, anteriores: false }

    const publicar = (novos: Partial<typeof pagina>) => {
      pagina = { ...pagina, ...novos }
      setHistorico(pagina)
    }

    async function carregarHistorico(destino: string, substituir = false, anteriores = false) {
      if (!ativo || (tentativa && (!substituir || tipoEmCurso === "anteriores")) || (anteriores && !pagina.cursor)) return
      tentativa?.abort()
      const pedido = new AbortController()
      tentativa = pedido
      tipoEmCurso = anteriores ? "anteriores" : "recentes"
      if (anteriores) publicar({ anteriores: true, aviso: undefined })
      let recarregarSemCursor = false
      try {
        const r = await fetch("/api/conversas/historico", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: pedido.signal,
          body: JSON.stringify({ phone: destino, ...(anteriores ? { antes: pagina.cursor } : versao ? { versao } : {}) }),
        })
        if (!ativo || pedido.signal.aborted) return
        if (anteriores && r.status === 409) {
          versao = undefined
          recarregarSemCursor = true
          return
        }
        if (!r.ok) throw new Error("Histórico indisponível")
        const data = await r.json()
        if (!ativo || pedido.signal.aborted) return
        if (!anteriores) versao = typeof data.versao === "string" ? data.versao : undefined
        if (data.inalterado) {
          if (pagina.erro) publicar({ erro: false })
          return
        }
        const msgs = (Array.isArray(data.mensagens) ? data.mensagens : []).map(normalizarMensagem) as typeof pagina.mensagens
        const cursor = typeof data.proximo === "string" ? data.proximo : null
        if (anteriores) {
          const lista = listaMensagensRef.current
          if (lista) scrollHistoricoRef.current = { phone: destino, altura: lista.scrollHeight, topo: lista.scrollTop }
          publicar({ mensagens: [...msgs, ...pagina.mensagens], cursor, erro: false, anteriores: false, aviso: undefined })
        } else {
          // Preserve pages already loaded only if the new server window overlaps
          // the end of the existing view; a disconnected window must not imply continuity.
          const anterioresJaVistos = pagina.mensagens
          let sobreposicao = Math.min(anterioresJaVistos.length, msgs.length)
          const iguais = (a: typeof msgs[number], b: typeof msgs[number]) => a.autor === b.autor && a.ts === b.ts && a.texto === b.texto
          while (sobreposicao && !msgs.slice(0, sobreposicao).every((m, i) => iguais(anterioresJaVistos[anterioresJaVistos.length - sobreposicao + i], m))) sobreposicao--
          if (sobreposicao && anterioresJaVistos.length > sobreposicao) {
            publicar({ mensagens: [...anterioresJaVistos, ...msgs.slice(sobreposicao)], erro: false })
          } else {
            publicar({ mensagens: msgs, cursor, erro: false, anteriores: false })
          }
        }
      } catch {
        if (ativo && !pedido.signal.aborted) publicar(anteriores
          ? { anteriores: false, aviso: "Não foi possível abrir as mensagens anteriores. Tente de novo." }
          : { erro: true })
      } finally {
        if (tentativa === pedido) {
          tentativa = null
          tipoEmCurso = null
          if (recarregarSemCursor && ativo) {
            publicar({ mensagens: [], cursor: null, anteriores: false, aviso: "O histórico mudou. Atualizando as mensagens mais recentes…" })
            void carregarHistorico(destino)
          }
        }
      }
    }

    function talvezCarregarHistorico() {
      if (document.visibilityState === 'visible') carregarHistorico(phone)
    }
    recarregarHistoricoRef.current = { phone, recarregar: () => {
      if (document.visibilityState === 'visible') void carregarHistorico(phone, true)
    }, anteriores: () => void carregarHistorico(phone, true, true) }
    queueMicrotask(talvezCarregarHistorico)
    const iv = setInterval(talvezCarregarHistorico, 12000)
    document.addEventListener('visibilitychange', talvezCarregarHistorico)
    return () => {
      ativo = false
      tentativa?.abort()
      recarregarHistoricoRef.current = null
      clearInterval(iv)
      document.removeEventListener('visibilitychange', talvezCarregarHistorico)
    }
  }, [conversaSelecionada])

  useLayoutEffect(() => {
    const anterior = scrollHistoricoRef.current
    if (anterior?.phone === historicoAtual?.phone && anterior && listaMensagensRef.current) {
      listaMensagensRef.current.scrollTop = anterior.topo + listaMensagensRef.current.scrollHeight - anterior.altura
      scrollHistoricoRef.current = null
    }
  }, [historicoAtual])

  const historicoVisivel = Boolean(historicoAtual)
  useEffect(() => {
    // Só ao trocar de conversa; carregar páginas antigas não desloca o leitor.
    historicoBottomRef.current?.scrollIntoView({ behavior: "auto" })
  }, [conversaSelecionada, historicoVisivel])

  function showToast(msg: string) {
    setToast(msg); if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(""), 3500)
  }

  async function enviarMensagem() {
    if (previaFicticia) return // trava interna, sem aviso na tela
    const phone = conversaSelecionada
    const texto = rascunho?.texto.trim()
    if (!phone || !texto || bloqueiosEnvioRef.current.has(phone)) return
    const chaveTentativa = `${phone}\u0000${texto}`
    const clientMessageId = pendingMessageIdsRef.current.get(chaveTentativa)
      ?? (typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)
    pendingMessageIdsRef.current.set(chaveTentativa, clientMessageId)
    bloqueiosEnvioRef.current.add(phone)
    setEnviosEmCurso(prev => new Set(prev).add(phone))
    ajustarAvisoEnvio(phone, "")
    try {
      const r = await fetch("/api/conversas/enviar-mensagem-humana", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, text: texto, senderName: "Kellyne", clientMessageId }),
      })
      const data = await r.json()
      if (r.ok && data.ok && (data.status === "queued" || data.status === "delivered")) {
        // Só limpa o rascunho enviado; se a pessoa já rascunhou outra
        // resposta (mesmo para este contato), a nova versão fica intacta.
        setRascunhos(prev => {
          if (prev.get(phone) !== rascunho) return prev
          const proximos = new Map(prev)
          proximos.delete(phone)
          return proximos
        })
        if (data.status === "queued") {
          ajustarAvisoEnvio(phone, "Mensagem enfileirada; aguardando confirmação.")
        } else {
          pendingMessageIdsRef.current.delete(chaveTentativa)
          // Histórico confirmado pelo servidor, sem eco otimista duplicado.
          const consultaAtiva = recarregarHistoricoRef.current
          if (consultaAtiva?.phone === phone) consultaAtiva.recarregar()
        }
      } else {
        if (data.status === "failed") pendingMessageIdsRef.current.delete(chaveTentativa)
        ajustarAvisoEnvio(phone, data.error || "Erro ao enviar mensagem.")
      }
    } catch {
      ajustarAvisoEnvio(phone, "Não consegui confirmar o envio. Confira o histórico antes de tentar novamente.")
    } finally {
      bloqueiosEnvioRef.current.delete(phone)
      setEnviosEmCurso(prev => {
        const proximos = new Set(prev)
        proximos.delete(phone)
        return proximos
      })
    }
  }

  async function acionarContato(acao: "assumir" | "devolver-para-bot" | "arquivar-conversa", phone: string) {
    if (previaFicticia) return // trava interna, sem aviso na tela
    if (emAcao.current) return
    emAcao.current = true
    setAcaoContato(phone)
    try {
      const r = await fetch(`/api/${acao}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telefone: phone }),
      })
      const data = await r.json()
      if (!r.ok || data.ok !== true) {
        showToast(data.aviso === "aguardando_pix" ? "Confira o Pix pendente antes de finalizar." : "Não foi possível atualizar esta conversa.")
        return
      }
      await carregarRecentes()
      showToast(acao === "assumir" ? "Você assumiu a conversa." : acao === "devolver-para-bot" ? "Conversa devolvida ao bot." : "Atendimento finalizado.")
    } catch { showToast("Não foi possível atualizar esta conversa.") }
    finally { emAcao.current = false; setAcaoContato(null) }
  }

  async function consultarRascunho(phone: string) {
    if (previaFicticia) return // trava interna, sem aviso na tela
    consultaResumo.current?.abort()
    const request = new AbortController()
    consultaResumo.current = request
    setResumoPedido({ phone })
    try {
      const response = await fetch(`/api/pedido-combinado?phone=${encodeURIComponent(phone)}`, { signal: request.signal, cache: "no-store" })
      const resultado = response.ok ? dadosRascunho(await response.json(), phone) : null
      if (!request.signal.aborted) setResumoPedido(resultado ? { phone, resultado } : { phone, erro: response.status === 401 ? "Sem permissão para ver este rascunho." : "Não foi possível consultar o rascunho." })
    } catch {
      if (!request.signal.aborted) setResumoPedido({ phone, erro: "Não foi possível consultar o rascunho." })
    }
  }

  async function finalizarAtendimento(p: Pedido) {
    if (previaFicticia) { setConfirmando(null); return }
    setFinalizando(p.id); setConfirmando(null)
    try {
      const r = await fetch("/api/finalizar-atendimento", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: p.id, telefone: p.telefone }),
      })
      if (r.ok) {
        setPedidos(prev => {
          const ePuro = p.itens?.[0] === "Cliente precisa de atendimento humano"
          if (ePuro) return prev.filter(x => x.id !== p.id)
          if (p.escalonado) return prev.map(x => x.id === p.id ? { ...x, escalonado: false } : x)
          return prev.map(x => x.id === p.id ? { ...x, resolvidoConversas: true } : x)
        })
        await carregarRecentes()
        showToast("Atendimento finalizado.")
      } else { showToast("Não foi possível finalizar o atendimento.") }
    } catch { showToast("Não foi possível finalizar o atendimento.") }
    setFinalizando(null)
  }

  const fila = pedidos
    .filter(p => p.escalonado && p.status === "novo")
    .sort((a, b) => getTimestampEspera(a) - getTimestampEspera(b))

  useEffect(() => {
    if (linkConsumido.current || loading) return
    const id = idPedidoExato(new URLSearchParams(window.location.search).get("pedido"))
    const pedido = id ? pedidos.find(p => p.id === id) : undefined
    if (!pedido) return
    linkConsumido.current = true
    const phone = telefoneBrasil(pedido.telefone)
    if (phone) queueMicrotask(() => { setConversaSelecionada(phone); setPedidoVinculado(pedido.id) })
  }, [loading, pedidos])

  useEffect(() => () => consultaResumo.current?.abort(), [conversaSelecionada])

  const maxEsperaMin = fila.length > 0 ? minEsperando(getTimestampEspera(fila[0]), now) : 0
  const pedidosDoContato = conversaSelecionada
    ? pedidos.filter(p => combinaContato(p.telefone, conversaSelecionada))
    : []
  const pedidoSelecionado = pedidosDoContato.find(p => p.id === pedidoVinculado)
    ?? pedidosDoContato.find(p => p.escalonado && p.status === "novo")
    ?? pedidosDoContato.find(p => !["entregue", "cancelado"].includes(p.status))
    ?? null
  const pedidosParaAbrir = pedidosDoContato
    .filter(p => idPedidoExato(p.id) && !(p.itens?.length === 1 && p.itens[0] === "Cliente precisa de atendimento humano"))
    .sort((a, b) => Number(b.id === pedidoVinculado) - Number(a.id === pedidoVinculado))
    .slice(0, 3)
  const resumoAtual = resumoPedido?.phone === conversaSelecionada ? resumoPedido : null

  // O painel abre com base no que foi clicado (conversaSelecionada), não na
  // permanência na lista de recentes. Se a conversa já saiu de recentes (ex.:
  // finalizada ou após 30 min), monta-se um registro de fallback somente-leitura
  // para que o histórico ainda abra.
  const conversaRecenteSelecionada: ConversaRecente | null = conversaSelecionada
    ? conversasRecentes.find(c => combinaContato(c.phone, conversaSelecionada)) ?? {
        phone: conversaSelecionada,
        nome: pedidosDoContato[0]?.cliente || conversaSelecionada,
        ultimaMensagem: "",
        ultimaTs: 0,
        status: "finalizado" as StatusConversa,
        mensagensCount: 0,
      }
    : null

  // Vale a última mensagem da conversa, que é a data guardada na lista.
  const desde = periodo ? inicioDoPeriodo(periodo) : 0
  const recentesBusca = conversasRecentes.filter(c => (!desde || c.ultimaTs >= desde) && (filtroInbox === "todas" || c.status === filtroInbox) && buscaConversa(c.nome, c.phone, busca))
  const resumoStatus: Record<StatusConversa, string> = {
    aguardando: "Aguardando alguém da equipe assumir.",
    humano: "A equipe está cuidando da conversa.",
    robo: "O bot está cuidando da conversa.",
    finalizado: "Atendimento encerrado. O histórico continua disponível.",
  }

  const aguardandoCount = conversasRecentes.filter(c => c.status === 'aguardando').length
  const humanoCount = conversasRecentes.filter(c => c.status === 'humano').length

  if (loading) return (
    <div style={{ height: "100svh", background: "var(--background)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Archivo', sans-serif" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 32, marginBottom: 10 }}>💬</div>
        <p style={{ color: "var(--foreground-muted)", fontSize: 13, fontWeight: 700, margin: 0 }}>Carregando…</p>
      </div>
    </div>
  )

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800;900&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        html, body { margin: 0; padding: 0; background: var(--background); }
        button { cursor: pointer; font-family: 'Archivo', sans-serif; border: none; }
        @keyframes cbPulse { 0%{opacity:1} 50%{opacity:.4} 100%{opacity:1} }
        @keyframes cbFadeIn { from{opacity:0;transform:translateY(5px)} to{opacity:1;transform:none} }
        @keyframes cbSheetUp { from{transform:translateY(100%)} to{transform:none} }

        /* Override ps-content */
        .ps-content {
          overflow: hidden !important;
          padding-bottom: 0 !important;
          display: flex !important;
          flex-direction: column !important;
          background:
            radial-gradient(ellipse 55% 45% at 96% 4%, color-mix(in srgb, var(--primary) 9%, transparent) 0%, transparent 65%),
            radial-gradient(ellipse 38% 30% at 4% 96%, color-mix(in srgb, var(--primary) 7%, transparent) 0%, transparent 60%),
            var(--background) !important;
        }

        /* ── Chat root ── */
        .cv-root {
          display: flex;
          flex-direction: row;
          background: var(--background);
          border-radius: 0;
          overflow: hidden;
          height: calc(100svh - 82px - env(safe-area-inset-bottom) - var(--sinal-altura, 0px));
        }
        @media (min-width: 768px) {
          .cv-root {
            margin: 16px;
            border-radius: 32px;
            box-shadow:
              0 24px 80px rgba(0,0,0,.72),
              0 4px 24px rgba(0,0,0,.42),
              0 0 0 1px rgba(var(--overlay-rgb), 0.05);
            height: calc(100vh - 32px - var(--sinal-altura, 0px));
          }
        }
        @media (min-width: 1024px) {
          .cv-root { margin: 12px 16px 12px 8px; height: calc(100dvh - 24px - var(--sinal-altura, 0px)); }
        }

        /* ── Left column ── */
        .cv-left {
          display: flex;
          flex-direction: column;
          width: 100%;
          background: var(--background);
          overflow: hidden;
          flex-shrink: 0;
          position: relative;
          z-index: 1;
        }
        @media (min-width: 768px) {
          .cv-left { width: 300px; border-radius: 32px 0 0 32px; }
        }
        @media (min-width: 1024px) {
          .cv-left { width: 320px; }
        }

        /* ── Right column ── */
        .cv-right {
          display: none;
          flex-direction: column;
          flex: 1;
          background: var(--background);
          overflow: hidden;
        }
        @media (min-width: 768px) {
          .cv-right { display: flex !important; border-radius: 0 32px 32px 0; }
        }

        /* Mobile toggle */
        .cv-left.cv-mob-hidden { display: none !important; }
        .cv-right.cv-mob-visible { display: flex !important; }
        @media (min-width: 768px) {
          .cv-left.cv-mob-hidden { display: flex !important; }
          .cv-right { display: flex !important; }
        }

        /* ── List header — sem sombra (remove a linha abaixo da busca) ── */
        .cv-list-header {
          padding: 20px 16px 14px;
          background: transparent;
          flex-shrink: 0;
          position: relative;
          z-index: 1;
        }

        /* ── Título "Conversas" — força cor clara (inline style usa dark) ── */
        .cv-list-header > div > div:first-child > div:first-child {
          color: var(--brand-text) !important;
          font-size: clamp(18px, 1.6vw, 24px) !important;
          letter-spacing: -0.5px !important;
        }
        .cv-list-header > div > div:first-child > div:last-child {
          color: var(--border-strong) !important;
        }

        /* ── Search ── */
        .cv-search {
          width: 100%; height: 40px;
          background: rgba(var(--overlay-rgb), 0.07);
          border: none;
          border-radius: 22px;
          padding: 0 14px 0 38px;
          color: var(--brand-text); font-size: 13px; font-weight: 600;
          font-family: 'Archivo', sans-serif;
          box-shadow: 0 1px 4px rgba(0,0,0,.35) inset;
          transition: box-shadow .15s;
        }
        .cv-search::placeholder { color: var(--border-strong); }
        .cv-search:focus { outline: none; box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--primary) 30%, transparent), 0 1px 4px rgba(0,0,0,.35) inset; }

        /* ── List scroll area ── */
        .cv-list-scroll {
          flex: 1;
          overflow-y: auto;
          padding: 4px 0 8px;
        }
        .cv-list-scroll::-webkit-scrollbar { width: 3px; }
        .cv-list-scroll::-webkit-scrollbar-track { background: transparent; }
        .cv-list-scroll::-webkit-scrollbar-thumb { background: var(--surface-secondary); border-radius: 2px; }

        /* ── Section label ── */
        .cv-section-label {
          font-size: 10px; font-weight: 900; letter-spacing: .7px;
          text-transform: uppercase; color: var(--border-strong);
          padding: 14px 20px 5px;
        }

        /* ── Conversation items ── */
        .cv-item {
          display: flex; align-items: center; gap: 12px;
          padding: 12px 14px;
          margin: 3px 10px;
          border-radius: 16px;
          cursor: pointer;
          transition: background .14s, box-shadow .14s, transform .1s;
          animation: cbFadeIn .22s ease both;
        }
        .cv-item:hover {
          background: rgba(var(--overlay-rgb), 0.06);
          box-shadow: 0 3px 14px rgba(0,0,0,.3);
          transform: translateY(-1px);
        }
        .cv-item.cv-item-active {
          background: rgba(var(--overlay-rgb), 0.09);
          box-shadow:
            0 6px 20px color-mix(in srgb, var(--primary) 16%, transparent),
            0 2px 6px rgba(0,0,0,.3);
        }
        .cv-item-avatar {
          width: 44px; height: 44px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          font-size: 14px; font-weight: 900; flex-shrink: 0;
          letter-spacing: -0.5px;
        }
        .cv-item-body { flex: 1; min-width: 0; }
        .cv-item-name {
          font-size: 13.5px; font-weight: 800; color: var(--brand-text);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .cv-item-preview {
          font-size: 12px; font-weight: 600; color: var(--foreground-muted);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          margin-top: 2px;
        }
        .cv-item-meta {
          display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex-shrink: 0;
        }
        .cv-item-time { font-size: 11px; font-weight: 700; color: var(--border-strong); }

        /* ── Empty states ── */
        .cv-list-empty { padding: 44px 24px; text-align: center; }
        .cv-no-select {
          flex: 1; display: flex; flex-direction: column;
          align-items: center; justify-content: center;
          color: var(--foreground-muted); gap: 12px;
        }

        /* ── Chat header ── */
        .cv-chat-header {
          display: flex; align-items: center; gap: 12px;
          padding: 16px 20px;
          background: var(--surface);
          flex-shrink: 0;
          min-height: 72px;
          position: relative; z-index: 1;
          box-shadow: 0 3px 16px rgba(0,0,0,.35);
        }
        .cv-chat-header-avatar {
          width: 42px; height: 42px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          font-size: 14px; font-weight: 900; flex-shrink: 0;
        }
        .cv-chat-header-info { flex: 1; min-width: 0; }
        .cv-chat-header-name {
          font-size: 14px; font-weight: 900; color: var(--brand-text);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .cv-chat-header-sub { font-size: 11px; font-weight: 700; color: var(--foreground-muted); margin-top: 2px; }
        .cv-chat-header-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

        /* Header buttons */
        .cv-btn-wa {
          display: flex; align-items: center; gap: 5px;
          height: 36px; padding: 0 13px;
          background: var(--whatsapp); border-radius: 22px;
          color: var(--foreground); font-family: 'Archivo', sans-serif;
          font-size: 12px; font-weight: 900; text-decoration: none;
          box-shadow: 0 2px 8px color-mix(in srgb, var(--whatsapp) 30%, transparent);
          transition: opacity .15s, transform .1s;
        }
        .cv-btn-wa:hover { opacity: .92; transform: translateY(-1px); }
        .cv-btn-wa:active { opacity: .8; transform: none; }
        .cv-btn-bot {
          height: 36px; padding: 0 12px;
          background: color-mix(in srgb, var(--info) 10%, transparent);
          border: 1.5px solid color-mix(in srgb, var(--info) 25%, transparent);
          border-radius: 22px; color: var(--info);
          font-size: 12px; font-weight: 900;
          transition: opacity .15s;
        }
        .cv-btn-bot:disabled { opacity: .4; }
        .cv-btn-fin {
          height: 36px; padding: 0 12px;
          background: transparent;
          border: 1.5px solid rgba(var(--overlay-rgb), 0.12);
          border-radius: 22px; color: var(--foreground-muted);
          font-size: 12px; font-weight: 800;
          transition: background .15s;
        }
        .cv-btn-fin:hover:not(:disabled) { background: rgba(var(--overlay-rgb), 0.06); }
        .cv-btn-fin:disabled { opacity: .4; }
        .cv-btn-back {
          height: 36px; width: 36px;
          background: transparent; border: none;
          color: var(--foreground-muted); font-size: 18px;
          display: flex; align-items: center; justify-content: center;
          border-radius: 50%; flex-shrink: 0;
          transition: background .12s;
        }
        .cv-btn-back:hover { background: rgba(var(--overlay-rgb), 0.06); }
        @media (min-width: 768px) {
          .cv-btn-back { display: none !important; }
        }

        /* ── Messages area (única região rolável) ── */
        .cv-msgs {
          flex: 1; overflow-y: auto;
          padding: 20px 20px 12px;
          display: flex; flex-direction: column; gap: 10px;
          background: var(--background);
        }
        .cv-msgs::-webkit-scrollbar { width: 3px; }
        .cv-msgs::-webkit-scrollbar-track { background: transparent; }
        .cv-msgs::-webkit-scrollbar-thumb { background: var(--surface-secondary); border-radius: 2px; }

        /* Message rows */
        .cv-msg-row { display: flex; flex-direction: column; max-width: 74%; gap: 3px; }
        .cv-msg-row.cv-row-client { align-self: flex-start; }
        .cv-msg-row.cv-row-atendente { align-self: flex-end; align-items: flex-end; }
        .cv-msg-row.cv-row-bot { align-self: flex-end; align-items: flex-end; }

        /* Bubbles */
        .cv-bubble {
          padding: 10px 16px; border-radius: 22px;
          font-size: 13px; font-weight: 600; line-height: 1.55;
          word-break: break-word;
        }
        .cv-bubble-client {
          background: var(--surface-secondary); color: var(--foreground);
          border-bottom-left-radius: 6px;
        }
        .cv-bubble-atendente {
          background: linear-gradient(135deg, var(--primary) 0%, var(--primary) 100%);
          color: var(--foreground);
          border-bottom-right-radius: 6px;
          box-shadow: 0 3px 10px color-mix(in srgb, var(--primary) 28%, transparent);
        }
        .cv-bubble-bot {
          background: var(--info-soft); color: var(--info);
          border-bottom-right-radius: 6px;
        }

        /* Sender label + time */
        .cv-msg-sender { font-size: 10.5px; font-weight: 700; color: var(--border-strong); padding: 0 4px; }
        .cv-msg-time { font-size: 10.5px; font-weight: 700; color: var(--surface-elevated); padding: 0 4px; }
        .cv-older-history {
          align-self: center; flex: none; min-height: 40px; padding: 0 12px;
          border: 0; border-radius: 9px; background: var(--surface);
          color: var(--text-primary); font-size: 12px; font-weight: 700;
        }
        .cv-older-history:disabled { opacity: .55; }
        .cv-msgs-empty {
          flex: 1; display: flex; align-items: center; justify-content: center;
          color: var(--border-strong); font-size: 13px; font-weight: 700;
        }

        /* ── Input area ── */
        .cv-input-wrap {
          display: flex; align-items: flex-end; gap: 10px;
          padding: 14px 18px calc(14px + env(safe-area-inset-bottom));
          background: var(--surface);
          flex-shrink: 0;
          box-shadow: 0 -3px 16px rgba(0,0,0,.3);
        }
        @media (min-width: 768px) {
          .cv-input-wrap { padding: 14px 18px; }
        }

        /* Textarea */
        .cv-textarea {
          flex: 1; min-height: 44px; max-height: 110px;
          background: var(--surface-secondary);
          border: none;
          border-radius: 24px;
          padding: 11px 18px;
          color: var(--brand-text); font-size: 13.5px; font-weight: 600;
          font-family: 'Archivo', sans-serif; resize: none;
          line-height: 1.45;
          box-shadow: 0 1px 4px rgba(0,0,0,.35) inset;
          transition: box-shadow .15s;
        }
        .cv-textarea::placeholder { color: var(--border-strong); }
        .cv-textarea:focus {
          outline: none;
          box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--primary) 25%, transparent), 0 1px 4px rgba(0,0,0,.35) inset;
        }

        /* Send button */
        .cv-send-btn {
          width: 46px; height: 46px; border-radius: 50%; flex-shrink: 0;
          background: linear-gradient(135deg, var(--primary) 0%, var(--danger) 100%);
          color: var(--foreground);
          display: flex; align-items: center; justify-content: center;
          box-shadow: 0 4px 14px color-mix(in srgb, var(--primary) 40%, transparent);
          transition: opacity .15s, transform .1s, box-shadow .15s;
        }
        .cv-send-btn:hover:not(:disabled) {
          opacity: .95;
          transform: translateY(-1px);
          box-shadow: 0 6px 18px color-mix(in srgb, var(--primary) 50%, transparent);
        }
        .cv-send-btn:active:not(:disabled) { transform: scale(.92); box-shadow: 0 2px 8px color-mix(in srgb, var(--primary) 30%, transparent); }
        .cv-send-btn:disabled { background: var(--surface-secondary); color: var(--border-strong); box-shadow: none; }

        /* ── Status badges ── */
        .cv-badge-fila {
          font-size: 10px; font-weight: 900; padding: 3px 8px; border-radius: 20px;
          background: color-mix(in srgb, var(--danger) 12%, transparent); color: var(--danger);
          border: 1px solid color-mix(in srgb, var(--danger) 25%, transparent);
          white-space: nowrap;
        }
        .cv-badge-atend {
          font-size: 10px; font-weight: 900; padding: 3px 8px; border-radius: 20px;
          background: color-mix(in srgb, var(--success) 10%, transparent); color: var(--success);
          border: 1px solid color-mix(in srgb, var(--success) 25%, transparent);
          white-space: nowrap;
        }
        .cv-badge-pix {
          font-size: 10px; font-weight: 900; padding: 3px 7px; border-radius: 20px;
          background: var(--attention-surface); color: var(--attention-text);
          white-space: nowrap;
        }
        .cv-dot {
          width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0;
          animation: cbPulse 1.8s ease-in-out infinite;
        }

        .cv-inbox-title { margin: 0 0 12px; color: var(--foreground); font-size: 23px; font-weight: 850; }
        .cv-search-wrap { display:flex; align-items:center; gap:8px; min-height:44px; padding:0 11px; border-radius:12px; color:var(--foreground-secondary); background:var(--surface); box-shadow:0 3px 12px color-mix(in srgb,var(--foreground) 12%,transparent); }
        .cv-search-wrap .cv-search { font-size:16px; padding:0; min-width:0; background:transparent; box-shadow:none; border-radius:0; color:var(--foreground); }
        .cv-search-wrap .cv-search:focus { box-shadow:none; }
        .cv-search-wrap:focus-within { outline:2px solid var(--focus-ring, var(--brand-text)); outline-offset:2px; }
        .cv-search-wrap .cv-search::-webkit-search-cancel-button { -webkit-appearance:none; }
        .cv-search-wrap svg { flex:none; }
        .cv-search-wrap button { flex:none; min-width:40px; min-height:44px; margin-right:-7px; font-size:20px; background:transparent; color:inherit; }
        .cv-filtros, .cv-context-tools { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0 0; }
        .cv-filtros button, .cv-context-tools :is(a,button), .cv-order-draft button { min-height:40px; display:inline-flex; align-items:center; padding:0 8px; border-radius:8px; background:var(--surface-secondary); color:var(--foreground-secondary); font-size:12px; font-weight:750; border:0; }
        .cv-filtros button[aria-pressed=true] { background:var(--primary); color:#21190d; }
        .cv-filtros button>span { margin-inline-start:4px; }
        .cv-filtro-desc { margin:8px 0 0; font-size:12px; color:var(--foreground-secondary); }
        .cv-item { text-align:start; }
        .cv-status-label { font-size:10px; font-weight:800; border-radius:7px; padding:3px 6px; white-space:nowrap; }
        .cv-context { border-bottom:1px solid var(--border); padding:9px 16px; flex:none; max-height:34dvh; overflow:auto; }
        .cv-context-line { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 9px; color:var(--foreground-secondary); font-size:12px; }
        .cv-order-draft { border-radius:10px; background:var(--surface); color:var(--foreground); padding:9px 11px; font-size:12px; margin-top:6px; }
        .cv-order-draft :is(p,ul) { margin:5px 0; }
        .cv-order-draft ul { padding-inline-start:17px; }
        .cv-chat-actions { margin:0; padding:8px 14px; flex:none; }
        .cv-chat-actions button:disabled { opacity:.55; }
        .cv-chat-header-info { min-width:0; }
        .cv-chat-header .cv-btn-wa { display:grid; place-items:center; height:44px; width:44px; padding:0; flex:none; background:color-mix(in srgb,var(--success) 14%,var(--surface)); color:var(--success); }
        .cv-bubble-client { background:var(--surface-secondary); color:var(--foreground); }
        .cv-bubble-bot { background:color-mix(in srgb,var(--info) 17%,var(--surface)); color:var(--foreground); }
        .cv-bubble-atendente { background:color-mix(in srgb,var(--primary) 23%,var(--surface)); box-shadow:none; color:var(--foreground); }
        .cv-msg-time { color:var(--foreground-secondary); }
        .cv-bubble :is(details,p) { margin:4px 0 0; }
        .cv-bubble summary { cursor:pointer; font-weight:750; }
        @media (prefers-reduced-motion: reduce) { .cv-root * { animation:none !important; } }
      `}</style>

      <PanelShell
        conversasCount={aguardandoCount + humanoCount}
        conversasUrgent={aguardandoCount > 0}
      >
        <div className="cv-root">

          {/* ── LEFT COLUMN: conversation list ── */}
          <div className={`cv-left${conversaSelecionada ? " cv-mob-hidden" : ""}`}>

            {/* List header */}
            <div className="cv-list-header">
              <h1 className="cv-inbox-title">Conversas</h1>
              <div className="cv-search-wrap">
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
                <input ref={buscaRef} className="cv-search" type="search" aria-label="Buscar por nome ou telefone"
                  placeholder="Nome ou telefone" value={busca} onChange={e => setBusca(e.target.value)} />
                {busca && <button type="button" aria-label="Limpar busca" onClick={() => { setBusca(""); buscaRef.current?.focus() }}>×</button>}
              </div>
              <div className="cv-filtros" role="group" aria-label="Filtrar conversas">
                {(["todas", "aguardando", "humano", "robo", "finalizado"] as const).map(filtro => (
                  <button key={filtro} type="button" aria-pressed={filtroInbox === filtro} onClick={() => setFiltroInbox(filtro)}>
                    {filtro === "todas" ? "Todas" : filtro === "finalizado" ? "Finalizadas" : STATUS_LABEL[filtro]}
                    {filtro === "aguardando" && aguardandoCount > 0 && <> <span>{aguardandoCount}</span></>}
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 10 }}><FiltroPeriodo atual={periodo} aoEscolher={setPeriodo} aoVerTudo={() => setPeriodo(null)} /></div>
              <p className="cv-filtro-desc">{filtroInbox === "todas" ? "Todas as conversas, com a fila primeiro." : resumoStatus[filtroInbox]}{periodo && ` Com mensagem ${PERIODOS[periodo].texto}.`}</p>
              {falhaInbox && <p role="status" className="cv-filtro-desc">Não foi possível atualizar a caixa. Tentando novamente…</p>}

              {/* Compact metrics */}
              {aguardandoCount > 0 && maxEsperaMin > 0 && (
                <div style={{ marginTop: 10, fontSize: 11, fontWeight: 700, color: maxEsperaMin >= 8 ? "var(--danger)" : "var(--foreground-secondary)" }}>
                  Aguardando há {maxEsperaMin}min (mais antigo)
                </div>
              )}
            </div>

            {/* List scroll */}
            <div className="cv-list-scroll">
              {recentesBusca.map(c => {
                const isActive = combinaContato(conversaSelecionada, c.phone)
                const cor = STATUS_COLOR[c.status]
                const pedidoC = pedidos.find(p => combinaContato(p.telefone, c.phone) && !["entregue", "cancelado"].includes(p.status))
                const pixPendente = pedidoC ? temPixPendente(pedidoC) : false
                return (
                  <button
                    type="button" key={c.phone} aria-pressed={isActive}
                    className={`cv-item${isActive ? " cv-item-active" : ""}`}
                    onClick={() => { const phone = telefoneBrasil(c.phone); if (phone) { setConversaSelecionada(phone); setPedidoVinculado(null) } }}
                  >
                    <span className="cv-item-avatar" aria-hidden="true" style={{ background: `color-mix(in srgb, ${cor} 12%, transparent)`, color: cor }}>
                      {getInitials(c.nome)}
                    </span>
                    <span className="cv-item-body">
                      <span className="cv-item-name">{c.nome}</span>
                      <span className="cv-item-preview">{c.ultimaMensagem}</span>
                    </span>
                    <span className="cv-item-meta">
                      <span className="cv-item-time">{formatRelTs(c.ultimaTs)}</span>
                      <span className="cv-status-label" style={{ color: cor, background: `color-mix(in srgb, ${cor} 10%, transparent)` }}>{STATUS_LABEL[c.status]}</span>
                      {pixPendente && <span className="cv-badge-pix">Pix pendente</span>}
                    </span>
                  </button>
                )
              })}

              {/* Empty states */}
              {recentesBusca.length === 0 && !falhaInbox && (
                <div className="cv-list-empty">
                  {busca ? (
                    <>
                      <div style={{ fontSize: 26, marginBottom: 8 }}>🔍</div>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)" }}>Nenhum resultado para &quot;{busca}&quot;{periodo && ` ${PERIODOS[periodo].texto}`}</div>
                    </>
                  ) : periodo ? (
                    <div style={{ fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)" }}>Nenhuma conversa {PERIODOS[periodo].texto}. Toque em Tudo para ver as outras.</div>
                  ) : (
                    <>
                      <div style={{ fontSize: 30, marginBottom: 10 }}>✅</div>
                      <div style={{ fontSize: 14, fontWeight: 900, color: "var(--success)", marginBottom: 6 }}>Nenhuma conversa recente</div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--foreground-secondary)", lineHeight: 1.6 }}>
                        As conversas dos últimos 30 minutos aparecem aqui automaticamente.
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── RIGHT COLUMN: open conversation ── */}
          <div className={`cv-right${conversaSelecionada ? " cv-mob-visible" : ""}`}>
            {!conversaRecenteSelecionada ? (
              <div className="cv-no-select">
                <div style={{ fontSize: 36 }}>💬</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "var(--foreground-secondary)" }}>
                  {conversaSelecionada ? "Carregando…" : "Selecione uma conversa"}
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--foreground-secondary)", textAlign: "center", maxWidth: 240 }}>
                  {!conversaSelecionada && "Escolha um cliente na lista ao lado para ver o histórico."}
                </div>
              </div>
            ) : (
              <>
                {/* Chat header */}
                {(() => {
                  const nomeHeader = pedidoSelecionado?.cliente ?? conversaRecenteSelecionada.nome
                  const cor = STATUS_COLOR[conversaRecenteSelecionada.status]
                  return (
                    <div className="cv-chat-header">
                      <button className="cv-btn-back" onClick={() => setConversaSelecionada(null)} aria-label="Voltar">
                        ←
                      </button>
                      <div className="cv-chat-header-avatar" style={{ background: `color-mix(in srgb, ${cor} 9%, transparent)`, color: cor, border: `1.5px solid color-mix(in srgb, ${cor} 27%, transparent)` }}>
                        {getInitials(nomeHeader)}
                      </div>
                      <div className="cv-chat-header-info">
                        <div className="cv-chat-header-name">{nomeHeader}</div>
                        <div className="cv-chat-header-sub">{conversaRecenteSelecionada.phone}</div>
                      </div>
                      <div className="cv-chat-header-actions">
                        {telefoneBrasil(conversaRecenteSelecionada.phone) && <a
                          href={`https://wa.me/${telefoneBrasil(conversaRecenteSelecionada.phone)}`}
                          target="_blank" rel="noopener noreferrer" className="cv-btn-wa" aria-label="Abrir esta conversa no WhatsApp" title="Abrir no WhatsApp">
                          <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                            <path d="M21 11.8a9 9 0 0 1-13.4 7.9L3 21l1.3-4.5A9 9 0 1 1 21 11.8Z" />
                            <path d="m9 7 1.2 2.7-1 1a7 7 0 0 0 3.7 3.5l1.1-1.1 2.6 1.2c0 1-1.1 2.2-2.2 2.2-3.7-.1-7.4-4-7.4-7.4C7 8 8 7 9 7Z" fill="currentColor" stroke="none" />
                          </svg>
                        </a>}
                      </div>
                    </div>
                  )
                })()}

                {/* PIX warning strip */}
                {pedidoSelecionado && temPixPendente(pedidoSelecionado) && (
                  <div style={{ background: "var(--attention-surface)", borderBottom: "1px solid var(--attention-border)", padding: "8px 18px", fontSize: 12, fontWeight: 800, color: "var(--attention-text)", flexShrink: 0 }}>
                    ⚠ Pix pendente de confirmação neste pedido
                  </div>
                )}

                <div className="cv-context">
                  <div className="cv-context-line">
                    <strong style={{ color: STATUS_COLOR[conversaRecenteSelecionada.status] }}>{STATUS_LABEL[conversaRecenteSelecionada.status]}</strong>
                    <span>{resumoStatus[conversaRecenteSelecionada.status]}</span>
                  </div>
                  {(pedidosParaAbrir.length > 0 || conversaRecenteSelecionada.status !== "finalizado") && <div className="cv-context-tools">
                    {pedidosParaAbrir.map(p => <a key={p.id} href={`/pedidos?pedido=${encodeURIComponent(p.id)}`}>Ver pedido #{p.numero ?? p.id}</a>)}
                    {conversaRecenteSelecionada.status !== "finalizado" && <button type="button" onClick={() => consultarRascunho(conversaRecenteSelecionada.phone)} disabled={!!resumoAtual && !resumoAtual.resultado && !resumoAtual.erro}>
                      Ver rascunho do pedido
                    </button>}
                  </div>}
                  {resumoAtual && <div className="cv-order-draft" aria-live="polite">
                    <strong>Rascunho da conversa</strong>
                    {resumoAtual.erro ? <p>{resumoAtual.erro}</p> : resumoAtual.resultado ? <>
                      {resumoAtual.resultado.itens.length > 0 ? <ul>{resumoAtual.resultado.itens.map((item, i) => <li key={i}>{item}</li>)}</ul> : <p>Nenhum item registrado nesta conversa.</p>}
                      {resumoAtual.resultado.pendencias.length > 0 && <p><strong>Falta conferir:</strong> {resumoAtual.resultado.pendencias.join(" · ")}</p>}
                      <p>Só para conferência. Nenhum pedido é criado aqui.</p>
                    </> : <p>Consultando…</p>}
                    <button type="button" onClick={() => { consultaResumo.current?.abort(); setResumoPedido(null) }}>Fechar rascunho</button>
                  </div>}
                </div>

                {/* Messages area */}
                <div className="cv-msgs" ref={listaMensagensRef}>
                  {historicoAtual?.cursor && <button type="button" className="cv-older-history" disabled={historicoAtual.anteriores}
                    onClick={() => recarregarHistoricoRef.current?.anteriores()}>
                    {historicoAtual.anteriores ? "Carregando…" : "Ver mensagens anteriores"}
                  </button>}
                  {historicoAtual?.aviso && <p role="status" className="cv-msgs-empty">{historicoAtual.aviso}</p>}
                  {!historicoAtual ? (
                    <div className="cv-msgs-empty" role="status">Carregando conversa…</div>
                  ) : historicoAtual.erro && historicoAtual.mensagens.length === 0 ? (
                    <div className="cv-msgs-empty">Não foi possível carregar o histórico. Tentando novamente…</div>
                  ) : historicoAtual.mensagens.length === 0 ? (
                    <div className="cv-msgs-empty">Sem histórico de mensagens disponível</div>
                  ) : (
                    historicoAtual.mensagens.map((msg, i) => {
                      const isClient = msg.autor === "cliente"
                      const isBot = msg.autor === "bot"
                      const rowClass = isClient ? "cv-row-client" : isBot ? "cv-row-bot" : "cv-row-atendente"
                      const bubbleClass = isClient ? "cv-bubble-client" : isBot ? "cv-bubble-bot" : "cv-bubble-atendente"
                      const sender = isClient ? conversaRecenteSelecionada.nome : msgSenderLabel(msg)
                      const audio = textoAudio(msg.autor, msg.texto)
                      return (
                        <div key={i} className={`cv-msg-row ${rowClass}`}>
                          {sender && <span className="cv-msg-sender">{sender}</span>}
                          <div className={`cv-bubble ${bubbleClass}`}>{audio ? <>
                            <strong>Mensagem de voz</strong>
                            {audio.transcricao ? <details><summary>Ler transcrição</summary>{audio.transcricao}</details> : <p>Ouça no WhatsApp.</p>}
                          </> : msgTexto(msg)}</div>
                          {msg.ts && <span className="cv-msg-time">{formatTs(msg.ts)}</span>}
                        </div>
                      )
                    })
                  )}
                  <div ref={historicoBottomRef} />
                </div>

                {conversaRecenteSelecionada.status !== "finalizado" && <div className="cv-context-tools cv-chat-actions">
                  {conversaRecenteSelecionada.status !== "humano" ? (
                    <button type="button" disabled={!!acaoContato} onClick={() => acionarContato("assumir", conversaRecenteSelecionada.phone)}>Assumir atendimento</button>
                  ) : <>
                    <button type="button" disabled={!!acaoContato} onClick={() => acionarContato("devolver-para-bot", conversaRecenteSelecionada.phone)}>Devolver ao bot</button>
                    {pedidoSelecionado
                      ? <button type="button" disabled={!!acaoContato || finalizando === pedidoSelecionado.id} onClick={() => setConfirmando(pedidoSelecionado)}>Finalizar atendimento</button>
                      : <button type="button" disabled={!!acaoContato} onClick={() => setConfirmandoContato({ phone: conversaRecenteSelecionada.phone, nome: conversaRecenteSelecionada.nome })}>Finalizar atendimento</button>}
                  </>}
                </div>}
                {avisoEnvio && <p className="cv-msgs-empty" role="status">{avisoEnvio}</p>}

                {/* Message input — only when human is handling */}
                {conversaRecenteSelecionada.status === 'humano' && (
                  <div className="cv-input-wrap">
                    <textarea
                      className="cv-textarea"
                      placeholder="Digite sua mensagem…"
                      value={mensagem}
                      rows={1}
                      onChange={e => { if (conversaSelecionada) editarMensagem(conversaSelecionada, e.target.value) }}
                      onKeyDown={e => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault()
                          enviarMensagem()
                        }
                      }}
                    />
                    <button
                      className="cv-send-btn"
                      onClick={enviarMensagem}
                      disabled={enviando || !mensagem.trim()}
                      aria-label="Enviar mensagem"
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
                        <path d="M22 2L11 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M22 2L15 22L11 13L2 9L22 2Z" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

        </div>
      </PanelShell>

      {/* ── MODAL CONFIRMAÇÃO ── */}
      {/* Confirmação: finalizar atendimento. O alerta de Pix pendente
          continua aparecendo, agora como aviso dentro do diálogo compacto —
          é a informação que muda a decisão, então nunca é escondida. */}
      <ConfirmDialog
        aberto={!!confirmando || !!confirmandoContato}
        titulo={`Finalizar o atendimento de ${(confirmando?.cliente || confirmandoContato?.nome || "cliente").split(" ")[0]}?`}
        descricao="O atendimento muda para Finalizadas. O histórico fica salvo e nenhuma mensagem é enviada."
        aviso={confirmando && temPixPendente(confirmando) ? (
          <div style={{ background: "color-mix(in srgb, var(--primary) 7%, transparent)", border: "1px solid color-mix(in srgb, var(--primary) 22%, transparent)", borderRadius: 10, padding: "10px 12px" }}>
            <div style={{ fontSize: 12, fontWeight: 900, color: "var(--brand-text)", marginBottom: 3 }}>⚠ Pix pendente</div>
            <div style={{ fontSize: 12, fontWeight: 600, color: "var(--foreground-secondary)", lineHeight: 1.45 }}>
              Esse pedido ainda aguarda confirmação de Pix.
            </div>
          </div>
        ) : undefined}
        confirmarLabel="Finalizar"
        tom="sucesso"
        onConfirmar={() => {
          if (confirmando) finalizarAtendimento(confirmando)
          else if (confirmandoContato) {
            const { phone } = confirmandoContato
            setConfirmandoContato(null)
            void acionarContato("arquivar-conversa", phone)
          }
        }}
        onCancelar={() => { setConfirmando(null); setConfirmandoContato(null) }}
      />

      {/* Toast */}
      {toast && (
        <div style={{ position: "fixed", bottom: "calc(env(safe-area-inset-bottom) + 80px)", left: "50%", transform: "translateX(-50%)", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "12px 18px", fontSize: 13, fontWeight: 700, color: "var(--brand-text)", zIndex: 80, whiteSpace: "nowrap", maxWidth: "calc(100% - 32px)", fontFamily: "'Archivo', sans-serif", boxShadow: "0 4px 20px rgba(0,0,0,.4)" }}>
          {toast}
        </div>
      )}
    </>
  )
}
