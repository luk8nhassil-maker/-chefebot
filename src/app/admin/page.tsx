'use client'
import { useEffect, useState, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import TourGuiado from '@/components/TourGuiado'
import PanelShell from '@/components/PanelShell'
import HorarioFuncionamentoForm from '@/components/HorarioFuncionamentoForm'
import { interpretarRespostaReset } from '@/lib/whatsappResetResposta'
import { PERIODOS } from '@/lib/periodo'
import { filtrarPedidosPorPeriodoDashboard, type PeriodoDashboard } from '@/lib/adminDashboardPedidos'
import { consultarAdmin, registro, temArrays } from './carregamento'
import { LayoutDashboard, Pizza, Settings, Wallet, Wrench, DollarSign, TrendingUp, AlertTriangle, Camera, RefreshCw, Calendar, Star, Banknote, BarChart3, ChevronRight, FileText } from 'lucide-react'
import { Barras, Bloco, Detalhes, lista, texto } from '@/components/TelaSimples'

type Pedido = {
  id: string; cliente: string; telefone: string; itens: string[]
  total: number; status: string; horario: string; endereco: string
  escalonado?: boolean; observacao?: string; cancelamentoSolicitado?: boolean; data?: string
  origem?: string; numero?: number; criadoEm?: string
  taxaEntrega?: number; bairro?: string; tipoEntrega?: string
  entregador?: { id: string; nome: string; telefone: string }
}
type Config = {
  nomePizzaria: string; horaAbertura: number; minutoAbertura?: number; horaFechamento: number; minutoFechamento?: number
  chavePix: string; nomeTitularPix?: string; limitePico?: number
}
type Funcionario = { username: string; name: string; password: string; ativo: boolean; role: string }
type ImagensCardapio = { pizza?: string; lanche?: string; bebida?: string; suco?: string; ativo: boolean }
type ChaveImagemCardapio = Exclude<keyof ImagensCardapio, 'ativo'>
type Avaliacao = { phone: string; nota: number; data: string }
type AvaliacoesData = { total: number; media: number; ultimas: Avaliacao[] }
type ItemCardapio = { name: string; price: number }
type Cardapio = {
  saltyFlavors: string[]; sweetFlavors: string[]; bebidas: ItemCardapio[]
  sucos: ItemCardapio[]; neighborhoods: { name: string; fee: number }[]
  sizes: { code: string; label: string; price: number }[]
  borders: { label: string; priceSmall: number; priceLarge: number }[]
}
type Entregador = { id: string; nome: string; telefone: string; ativo: boolean }
type Aba = 'dashboard' | 'cardapio' | 'config' | 'financeiro' | 'dev'
type AbaDeDados = 'cardapio' | 'config' | 'financeiro'
type EstadoConsulta = 'aguardando' | 'carregando' | 'pronto' | 'erro'
type Periodo = PeriodoDashboard
type MercadoPagoConfig = {
  provider: 'mercadopago'
  enabled: boolean
  configured: boolean
  tokenMasked: string | null
  payerEmailFallback?: string
  lastTestAt?: string
  lastTestOk?: boolean
  lastTestMessage?: string
  updatedAt?: string
  updatedBy?: string
}

function getUserInfo(): { name: string; role: string } | null {
  if (typeof document === 'undefined') return null
  try {
    const cookies = document.cookie.split(';')
    for (const c of cookies) {
      const trimmed = c.trim()
      if (trimmed.startsWith('auth-user=')) {
        const raw = trimmed.substring('auth-user='.length)
        let decoded = raw
        try { decoded = decodeURIComponent(raw) } catch { decoded = raw }
        if (decoded.startsWith('%7B')) try { decoded = decodeURIComponent(decoded) } catch {}
        return JSON.parse(decoded)
      }
    }
  } catch { return null }
  return null
}

function filtraPorPeriodo(pedidos: Pedido[], periodo: Periodo, dataInicio: string, dataFim: string): Pedido[] {
  return filtrarPedidosPorPeriodoDashboard(pedidos, periodo, dataInicio, dataFim)
}
function calcularGraficoPico(pedidos: Pedido[]) {
  const contagem: Record<number, number> = {}
  for (const p of pedidos) {
    if (p.status === 'cancelado' || p.escalonado) continue
    const hora = parseInt(p.horario.split(':')[0])
    if (!isNaN(hora)) contagem[hora] = (contagem[hora] || 0) + 1
  }
  const horas = Object.keys(contagem).map(Number).sort((a, b) => a - b)
  if (horas.length === 0) return []
  const min = Math.min(...horas), max = Math.max(...horas)
  const resultado = []
  for (let h = min; h <= max; h++) resultado.push({ hora: `${String(h).padStart(2, '0')}h`, total: contagem[h] || 0 })
  return resultado
}

const inp = { width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '14px', color: 'var(--foreground)', fontSize: 16, outline: 'none', boxSizing: 'border-box' as const, minHeight: 52, fontFamily: "'Archivo', sans-serif" }
const btn = (active: boolean) => ({ padding: '10px 0', minHeight: 48, borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, background: active ? 'var(--primary)' : 'var(--surface)', color: active ? 'var(--primary-foreground)' : 'var(--foreground-secondary)', fontFamily: "'Archivo', sans-serif" })
const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 16 }
const sectionTitle = { color: 'var(--foreground)', fontSize: 15, fontWeight: 700, margin: '0 0 12px' }

const tituloBloco = { fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--foreground)' }
const rotuloCampo = { display: 'grid', gap: 4, color: 'var(--foreground-secondary)', fontSize: 13 }
const NOME_PERIODO: Record<Periodo, string> = { ontem: 'de ontem', hoje: 'de hoje', semana: 'dos últimos 7 dias', mes: 'dos últimos 30 dias', ano: 'dos últimos 12 meses', personalizado: 'das datas escolhidas' }
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const diaMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

const CATEGORIAS_FIN = [
  { key: 'ingredientes', label: 'Ingredientes', cor: 'var(--primary)' },
  { key: 'embalagens', label: 'Embalagens', cor: 'var(--info)' },
  { key: 'energia', label: 'Energia e gás', cor: 'var(--primary)' },
  { key: 'funcionarios', label: 'Funcionários', cor: 'var(--attention)' },
  { key: 'aluguel', label: 'Aluguel', cor: 'var(--attention)' },
  { key: 'marketing', label: 'Marketing', cor: 'var(--info)' },
  { key: 'manutencao', label: 'Manutenção', cor: 'var(--success)' },
  { key: 'outros', label: 'Outros', cor: 'var(--foreground-muted)' },
]

const PASSOS_TOUR_CARDAPIO = [
  { face: String.fromCodePoint(0x1F468, 0x200D, 0x1F373), tag: 'Bem-vindo!', tagBg: 'color-mix(in srgb, var(--primary) 8%, transparent)', tagColor: 'var(--brand-text)', title: 'Sou o Chef, seu guia!', text: 'Vou te ensinar a mudar o cardápio em 3 passos rápidos!', nextLabel: 'Bora!', nextBg: 'linear-gradient(135deg,var(--primary),var(--primary))', accent: 'var(--primary)' },
  { face: String.fromCodePoint(0x1F9D0), tag: 'Passo 1 de 3', tagBg: 'var(--info-soft)', tagColor: 'var(--info-text)', title: 'Toque no x para remover', text: 'Cada bolinha é um sabor. Quer tirar algum? É só tocar no x ao lado do nome!', highlightId: 'cardapio-sabores', arrowId: 'cardapio-sabores', nextLabel: 'Entendi!', nextBg: 'linear-gradient(135deg,var(--info),var(--info))', accent: 'var(--info)', particles: true },
  { face: String.fromCodePoint(0x1F604), tag: 'Passo 2 de 3', tagBg: 'var(--attention-soft)', tagColor: 'var(--attention-text)', title: 'Adicione sabores novos', text: 'Escreva o sabor e toque em Adicionar. Pode colocar quantos quiser!', highlightId: 'cardapio-add-btn', arrowId: 'cardapio-add-btn', nextLabel: 'Fácil demais!', nextBg: 'linear-gradient(135deg,var(--attention),var(--attention))', accent: 'var(--attention)', particles: true },
  { face: String.fromCodePoint(0x1F62E), tag: 'Passo 3 de 3', tagBg: 'var(--danger-soft)', tagColor: 'var(--danger)', title: 'Sempre salve no final!', text: 'Depois de mudar, toque em Salvar cardápio, no fim da tela. Sem salvar, o robô não aprende!', highlightId: 'cardapio-salvar', arrowId: 'cardapio-salvar', nextLabel: 'Anotado!', nextBg: 'linear-gradient(135deg,var(--danger),var(--primary))', accent: 'var(--danger)', particles: true, showDismiss: true },
  { face: String.fromCodePoint(0x1F973), tag: 'Pronto!', tagBg: 'var(--success-soft)', tagColor: 'var(--success)', title: 'Você é craque!', text: 'Agora é só deixar o cardápio do seu jeito. Qualquer dúvida, é só chamar!', nextLabel: 'Usar agora!', nextBg: 'linear-gradient(135deg,var(--success),var(--success))', accent: 'var(--success)', showDismiss: true, last: true },
]

const ABA_TABS: { key: Aba; Icon: typeof LayoutDashboard; label: string }[] = [
  { key: 'dashboard', Icon: LayoutDashboard, label: 'Painel' },
  { key: 'cardapio', Icon: Pizza, label: 'Cardápio' },
  { key: 'config', Icon: Settings, label: 'Configurações' },
  { key: 'financeiro', Icon: Wallet, label: 'Financeiro' },
  { key: 'dev', Icon: Wrench, label: 'Suporte' },
]

export default function AdminPage() {
  const router = useRouter()
  const [aba, setAba] = useState<Aba>('dashboard')
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [pedidosEstado, setPedidosEstado] = useState<EstadoConsulta>('carregando')
  const [abasEstado, setAbasEstado] = useState<Record<AbaDeDados, EstadoConsulta>>({
    cardapio: 'aguardando', config: 'aguardando', financeiro: 'aguardando',
  })
  const abasEmConsulta = useRef(new Set<AbaDeDados>())
  const [config, setConfig] = useState<Config>({ nomePizzaria: '', horaAbertura: 18, horaFechamento: 23, chavePix: '' })
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [cardapio, setCardapio] = useState<Cardapio>({ saltyFlavors: [], sweetFlavors: [], bebidas: [], sucos: [], neighborhoods: [], sizes: [], borders: [] })
  const [entregadores, setEntregadores] = useState<Entregador[]>([])
  const [loading, setLoading] = useState(true)
  const [periodo, setPeriodo] = useState<Periodo>('hoje')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [showPeriodo, setShowPeriodo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [salvandoCardapio, setSalvandoCardapio] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [senhas, setSenhas] = useState<Record<string, string>>({})
  const [nomes, setNomes] = useState<Record<string, string>>({})
  const [showNovoFunc, setShowNovoFunc] = useState(false)
  const [novoFunc, setNovoFunc] = useState({ name: '', username: '', password: '', role: 'atendente' })
  const [criando, setCriando] = useState(false)
  const [nomeUsuario, setNomeUsuario] = useState('')
  const [logoError, setLogoError] = useState(false)
  const [imagens, setImagens] = useState<ImagensCardapio>({ ativo: true })
  const [avaliacoes, setAvaliacoes] = useState<AvaliacoesData>({ total: 0, media: 0, ultimas: [] })
  const [ranking, setRanking] = useState<Array<{ nome: string; total: number }>>([])
  const [limitePico, setLimitePico] = useState(0)
  const [uploadando, setUploadando] = useState<string | null>(null)
  const [novoSabor, setNovoSabor] = useState('')
  const [bebidasComercial, setBebidasComercial] = useState(false)
  const [novaBebida, setNovaBebida] = useState({ name: '', price: '' })
  // Trava síncrona (ref, não state) contra duplo clique em "+ Adicionar bebida/suco":
  // dois cliques no mesmo tick usam o mesmo closure de `novaBebida`, então sem
  // essa trava os dois passariam pelo `if` e cada um chamaria `setCardapio`,
  // resultando em DOIS itens idênticos adicionados de um único clique duplo.
  const adicionandoBebidaRef = useRef(false)
  const adicionandoSucoRef = useRef(false)
  const [novoBairro, setNovoBairro] = useState({ name: '', fee: '' })
  const [novoEntregador, setNovoEntregador] = useState({ nome: '', telefone: '' })
  const [salvandoEntregador, setSalvandoEntregador] = useState(false)
  const [custos, setCustos] = useState<{id: string; descricao: string; valor: number; categoria: string; data: string; mes: string}[]>([])
  const [novoDescricao, setNovoDescricao] = useState('')
  const [novoValor, setNovoValor] = useState('')
  const [novaCategoria, setNovaCategoria] = useState('ingredientes')
  const [salvandoCusto, setSalvandoCusto] = useState(false)
  const [analisandoNota, setAnalisandoNota] = useState(false)
  const [mesFechado, setMesFechado] = useState(false)
  const [editandoCusto, setEditandoCusto] = useState<string | null>(null)
  const [editDescricao, setEditDescricao] = useState('')
  const [editValor, setEditValor] = useState('')
  const [editCategoria, setEditCategoria] = useState('ingredientes')
  const [showTourCardapio, setShowTourCardapio] = useState(false)
  const [waStatus, setWaStatus] = useState<'unknown' | 'connected' | 'disconnected'>('unknown')
  const [waQrBase64, setWaQrBase64] = useState<string | null>(null)
  const [waShowQr, setWaShowQr] = useState(false)
  const [waTimer, setWaTimer] = useState(0)
  const [waExpired, setWaExpired] = useState(false)
  const [waLoadingQr, setWaLoadingQr] = useState(false)
  const [waQrError, setWaQrError] = useState<string | null>(null)
  const [waResetting, setWaResetting] = useState(false)
  const [mpConfig, setMpConfig] = useState<MercadoPagoConfig | null>(null)
  const [mpToken, setMpToken] = useState('')
  const [mpPayerEmail, setMpPayerEmail] = useState('')
  const [mpLoading, setMpLoading] = useState(false)
  const [mpSaving, setMpSaving] = useState(false)
  const [mpTesting, setMpTesting] = useState(false)
  const [mpRemoving, setMpRemoving] = useState(false)
  const [mpToggling, setMpToggling] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const inputPizzaRef = useRef<HTMLInputElement>(null)
  const inputLancheRef = useRef<HTMLInputElement>(null)
  const inputBebidaRef = useRef<HTMLInputElement>(null)
  const inputSucoRef = useRef<HTMLInputElement>(null)
  const waPollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const waTickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const waGenerationIdRef = useRef<number | null>(null)
  const waExpiresAtRef = useRef<number | null>(null)
  const waAutoFetchingRef = useRef(false)
  const waLastAutoFetchAtRef = useRef(0)
  const mesAtual = new Date().toISOString().slice(0, 7)
  const mesLabel = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })

  const carregarPedidos = useCallback(async (signal?: AbortSignal) => {
    try {
      const dados = await consultarAdmin<Pedido[]>('/api/orders?historico=true', Array.isArray, signal)
      if (signal?.aborted) return
      setPedidos(dados)
      setPedidosEstado('pronto')
    } catch {
      if (!signal?.aborted) setPedidosEstado('erro')
    }
  }, [])

  useEffect(() => {
    const user = getUserInfo()
    if (!user || (user.role !== 'admin' && user.role !== 'dev')) { router.push('/login?callbackUrl=/admin'); return }
    const ctrl = new AbortController()
    queueMicrotask(() => {
      if (ctrl.signal.aborted) return
      setNomeUsuario(user.name)
      setLoading(false)
      void carregarPedidos(ctrl.signal).then(() => {
        if (ctrl.signal.aborted) return
        // Os complementos do painel não bloqueiam a abertura nem os números de vendas.
        void consultarAdmin<Array<{ nome: string; total: number }>>('/api/ranking', Array.isArray, ctrl.signal)
          .then(dados => { if (!ctrl.signal.aborted) setRanking(dados) }).catch(() => {})
        void consultarAdmin<AvaliacoesData>('/api/avaliacoes', dados =>
          registro(dados) && typeof dados.total === 'number' && typeof dados.media === 'number' && Array.isArray(dados.ultimas), ctrl.signal)
          .then(dados => { if (!ctrl.signal.aborted) setAvaliacoes(dados) }).catch(() => {})
      })
      // Preserva o fluxo de conexão atual; não espera as abas de gestão.
      fetch('/api/whatsapp/state', { signal: ctrl.signal }).then(r => r.json()).then(d => {
        if (ctrl.signal.aborted) return
        const connected = d?.instance?.state === 'open'
        setWaStatus(connected ? 'connected' : 'disconnected')
        if (!connected) { garantirPollingAtivo(); fetchQrCode(true) }
      }).catch(() => {
        if (!ctrl.signal.aborted) { setWaStatus('disconnected'); garantirPollingAtivo(); fetchQrCode(true) }
      })
    })
    return () => ctrl.abort()
  }, [router, carregarPedidos])

  const carregarAba = async (destino: AbaDeDados) => {
    if (abasEmConsulta.current.has(destino)) return
    abasEmConsulta.current.add(destino)
    setAbasEstado(prev => ({ ...prev, [destino]: 'carregando' }))
    try {
      if (destino === 'cardapio') {
        const dados = await consultarAdmin<Cardapio & { gerenciaBebidasOficiais?: boolean }>('/api/cardapio?origem=configuracao', v => temArrays(v, [
          'saltyFlavors', 'sweetFlavors', 'bebidas', 'sucos', 'neighborhoods', 'sizes', 'borders',
        ]) && registro(v) && (v.sizes as unknown[]).length > 0)
        setBebidasComercial(dados.gerenciaBebidasOficiais === true)
        setCardapio({
          saltyFlavors: dados.saltyFlavors, sweetFlavors: dados.sweetFlavors, bebidas: dados.bebidas,
          sucos: dados.sucos, neighborhoods: dados.neighborhoods, sizes: dados.sizes, borders: dados.borders,
        })
      } else if (destino === 'config') {
        const [cfg, funcs, imgs, entreg] = await Promise.all([
          consultarAdmin<Config>('/api/configuracoes', v => registro(v) &&
            typeof v.nomePizzaria === 'string' && typeof v.horaAbertura === 'number' && typeof v.horaFechamento === 'number' && typeof v.chavePix === 'string'),
          consultarAdmin<Funcionario[]>('/api/funcionarios', Array.isArray),
          consultarAdmin<ImagensCardapio>('/api/cardapio-imagens', v => registro(v) && typeof v.ativo === 'boolean'),
          consultarAdmin<Entregador[]>('/api/entregadores', Array.isArray),
        ])
        setConfig(cfg)
        setLimitePico(cfg.limitePico || 0)
        setImagens(imgs)
        setEntregadores(entreg)
        setFuncionarios(funcs)
        setSenhas(Object.fromEntries(funcs.map(f => [f.username, ''])))
        setNomes(Object.fromEntries(funcs.map(f => [f.username, f.name])))
        void carregarMercadoPago()
      } else {
        const fin = await consultarAdmin<{ custos: typeof custos; status: { fechado: boolean } }>(
          `/api/financeiro?mes=${mesAtual}`, v => temArrays(v, ['custos']) && registro(v) && registro(v.status) && typeof v.status.fechado === 'boolean',
        )
        setCustos(fin.custos)
        setMesFechado(fin.status.fechado)
      }
      setAbasEstado(prev => ({ ...prev, [destino]: 'pronto' }))
    } catch {
      setAbasEstado(prev => ({ ...prev, [destino]: 'erro' }))
    } finally {
      abasEmConsulta.current.delete(destino)
    }
  }

  const voltarAConsultarPedidos = () => {
    setPedidosEstado('carregando')
    void carregarPedidos()
  }

  const abrirAba = (destino: Aba) => {
    setAba(destino)
    if (destino !== 'dashboard' && destino !== 'dev' && abasEstado[destino] === 'aguardando') {
      void carregarAba(destino)
    }
  }

  useEffect(() => {
    if (aba === 'cardapio' && abasEstado.cardapio === 'pronto') {
      try {
        const visto = localStorage.getItem('tour_cardapio_visto')
        if (!visto) queueMicrotask(() => setShowTourCardapio(true))
      } catch {}
    }
  }, [aba, abasEstado.cardapio])

  useEffect(() => {
    return () => {
      if (waPollRef.current) clearInterval(waPollRef.current)
      if (waTickRef.current) clearInterval(waTickRef.current)
    }
  }, [])

  const pararPollingEQrTick = () => {
    if (waPollRef.current) { clearInterval(waPollRef.current); waPollRef.current = null }
    if (waTickRef.current) { clearInterval(waTickRef.current); waTickRef.current = null }
  }

  const marcarConectado = () => {
    setWaStatus('connected')
    setWaShowQr(false)
    setWaQrBase64(null)
    waExpiresAtRef.current = null
    waGenerationIdRef.current = null
    setWaTimer(0)
    setWaExpired(false)
    pararPollingEQrTick()
  }

  // Recalcula o timer/expirado a partir do expiresAt do servidor guardado em
  // ref — chamado só de callbacks (tick de 1s, aplicarQr), nunca durante o
  // render, para nunca ler relógio de dentro do corpo do componente.
  const atualizarContagemQr = () => {
    const exp = waExpiresAtRef.current
    if (exp === null) { setWaTimer(0); setWaExpired(false); return }
    const agora = Date.now()
    setWaTimer(Math.max(0, Math.round((exp - agora) / 1000)))
    setWaExpired(agora >= exp)
  }

  // Aplica um QR recebido do servidor (fetchQrCode, reset ou polling de
  // state) — sempre com generatedAt/expiresAt/generationId vindos do
  // backend, nunca um timer local desacoplado. Garante polling (para
  // detectar "open" e rotação/expiração real) e o tick de 1s (só para a
  // contagem regressiva visual, não decide nada sozinho).
  const aplicarQr = (base64: string, expiresAt?: number, generationId?: number) => {
    setWaQrBase64(base64)
    setWaShowQr(true)
    waExpiresAtRef.current = typeof expiresAt === 'number' ? expiresAt : Date.now() + 30_000
    waGenerationIdRef.current = typeof generationId === 'number' ? generationId : Date.now()
    atualizarContagemQr()
    garantirPollingAtivo()
    if (!waTickRef.current) waTickRef.current = setInterval(atualizarContagemQr, 1000)
  }

  function garantirPollingAtivo() {
    if (waPollRef.current) return
    waPollRef.current = setInterval(fetchWaStatus, 3000)
  }

  // Busca o QR já existente na instância (sem reset). `silencioso` é usado
  // pela abertura automática da tela e pelo auto-heal do polling — nunca
  // mostra spinner/erro nesses casos, só aplica o QR se vier um.
  async function fetchQrCode(silencioso = false) {
    if (!silencioso) { setWaLoadingQr(true); setWaQrError(null) }
    try {
      const res = await fetch('/api/whatsapp/qrcode', { method: 'POST' })
      const d = await res.json()
      const base64 = d?.base64 || d?.qrcode?.base64 || null
      if (base64) {
        aplicarQr(base64, d?.expiresAt, d?.generationId)
        if (!silencioso) setWaQrError(null)
      } else if (!silencioso) {
        setWaQrError(d?.error || 'QR code não disponível. Tente novamente em instantes.')
      }
    } catch {
      if (!silencioso) setWaQrError('Sem internet para buscar o QR Code.')
    } finally {
      if (!silencioso) setWaLoadingQr(false)
    }
  }

  // Polling de estado (3s, só GET — nunca chama /instance/connect). Detecta
  // conexão aberta, e detecta quando o QR exibido não é mais o QR válido no
  // servidor (generationId mudou) para trocar a imagem sem esperar o admin
  // clicar em nada. Se não houver QR válido nenhum e a instância continuar
  // desconectada, delega para fetchQrCode — nunca chama a Evolution direto
  // daqui, e nunca mais que uma vez a cada 10s (evita rotação contínua
  // causada pelo próprio ChefeBot).
  const fetchWaStatus = async () => {
    try {
      const d = await fetch('/api/whatsapp/state').then(r => r.json())
      const state = d?.instance?.state
      if (state === 'open') {
        marcarConectado()
        return
      }
      setWaStatus('disconnected')
      const qr = d?.qr as { disponivel?: boolean; base64?: string; expiresAt?: number; generationId?: number } | undefined
      if (qr?.disponivel && qr.base64) {
        if (qr.generationId !== waGenerationIdRef.current) {
          aplicarQr(qr.base64, qr.expiresAt, qr.generationId)
          setWaQrError(null)
        }
      } else if (!waAutoFetchingRef.current && Date.now() - waLastAutoFetchAtRef.current > 10_000) {
        waAutoFetchingRef.current = true
        waLastAutoFetchAtRef.current = Date.now()
        try { await fetchQrCode(true) } finally { waAutoFetchingRef.current = false }
      }
    } catch { setWaStatus('disconnected') }
  }

  // Reconecta com segurança na Evolution API — nunca apaga uma instância já
  // conectada. Se a instância existir mas estiver desconectada, reconecta; se
  // não existir, cria e conecta (buscar QR sozinho nunca resolve esse caso).
  const resetWhatsapp = async () => {
    setWaResetting(true)
    setWaQrError(null)
    try {
      const res = await fetch('/api/whatsapp/reset', { method: 'POST' })
      const d = await res.json()
      const resultado = interpretarRespostaReset(d)
      if (resultado.tipo === 'qr') {
        aplicarQr(resultado.base64, resultado.expiresAt, resultado.generationId)
      } else if (resultado.tipo === 'connected') {
        // Já estava conectado — reconectar não apaga nada, não é erro.
        marcarConectado()
      } else {
        setWaQrError(resultado.mensagem)
      }
    } catch {
      setWaQrError('Sem internet para recomeçar a conexão.')
    } finally {
      setWaResetting(false)
    }
  }

  // Troca intencional do número pareado. Diferente de reset/reconnect:
  // faz logout somente da sessão WhatsApp na instância existente e pede um
  // novo QR. A instância/configuração não é apagada.
  const trocarNumeroWhatsapp = async () => {
    setWaResetting(true)
    setWaQrError(null)
    try {
      const res = await fetch('/api/whatsapp/trocar-numero', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      const base64 = d?.qrcode?.base64 || null

      if (res.ok && base64) {
        setWaStatus('disconnected')
        aplicarQr(base64, d?.qrcode?.expiresAt, d?.qrcode?.generationId)
        return
      }

      if (res.ok && d?.estado === 'disconnected') {
        // Logout concluído. Dá uma pequena janela para a Evolution estabilizar
        // a sessão antes de pedir o novo QR pela rota dedicada.
        setWaStatus('disconnected')
        garantirPollingAtivo()
        await new Promise(resolve => setTimeout(resolve, 1200))
        await fetchQrCode()
        return
      }

      if (d?.estado === 'disconnected') {
        setWaStatus('disconnected')
        garantirPollingAtivo()
      }
      setWaQrError(d?.error || 'Não foi possível gerar o novo QR agora.')
    } catch {
      setWaQrError('Sem internet para trocar o número.')
    } finally {
      setWaResetting(false)
    }
  }

  const msg = (m: string) => { setMensagem(m); setTimeout(() => setMensagem(''), 3000) }

  async function carregarMercadoPago() {
    setMpLoading(true)
    try {
      const res = await fetch('/api/admin/integracoes/mercadopago')
      if (!res.ok) throw new Error('erro')
      const data = await res.json()
      setMpConfig(data)
      setMpPayerEmail(data.payerEmailFallback || '')
    } catch {
      msg('Erro ao carregar Mercado Pago.')
    } finally {
      setMpLoading(false)
    }
  }

  const salvarMercadoPago = async () => {
    setMpSaving(true)
    try {
      const res = await fetch('/api/admin/integracoes/mercadopago', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: mpToken,
          payerEmailFallback: mpPayerEmail,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'erro')
      setMpConfig(data.config)
      setMpToken('')
      setMpPayerEmail(data.config?.payerEmailFallback || '')
      msg('Mercado Pago salvo. Falta ativar o Pix automático.')
    } catch {
      msg('Erro ao salvar Mercado Pago.')
    } finally {
      setMpSaving(false)
    }
  }

  const testarMercadoPago = async () => {
    setMpTesting(true)
    try {
      const res = await fetch('/api/admin/integracoes/mercadopago/test', { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (data?.config) setMpConfig(data.config)
      if (!res.ok || !data?.ok) throw new Error(data?.config?.lastTestMessage || 'erro')
      msg('Mercado Pago funcionando.')
    } catch {
      msg('Não consegui falar com o Mercado Pago.')
    } finally {
      setMpTesting(false)
    }
  }

  const removerMercadoPago = async () => {
    setMpRemoving(true)
    try {
      const res = await fetch('/api/admin/integracoes/mercadopago', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearToken: true, enabled: false, payerEmailFallback: mpPayerEmail }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'erro')
      setMpConfig(data.config)
      setMpToken('')
      msg('Mercado Pago desconectado.')
    } catch {
      msg('Erro ao desconectar o Mercado Pago.')
    } finally {
      setMpRemoving(false)
    }
  }

  // Ativa/desativa o Pix automatico Mercado Pago via campo `enabled` que a API
  // ja aceita. Envia SOMENTE { enabled } — token e e-mail fallback existentes
  // sao preservados pela API (updateMercadoPagoIntegrationConfig so troca esses
  // campos quando recebidos). Sem token configurado, ativar nao e permitido.
  const alternarPixAutomatico = async (ativar: boolean) => {
    if (ativar && !mpConfig?.configured) {
      msg('Não dá para ativar ainda: salve a chave do Mercado Pago antes.')
      return
    }
    setMpToggling(true)
    try {
      const res = await fetch('/api/admin/integracoes/mercadopago', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: ativar }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'erro')
      setMpConfig(data.config)
      msg(ativar ? 'Pix automático ativado.' : 'Pix automático desativado.')
    } catch {
      msg('Erro ao mudar o Pix automático.')
    } finally {
      setMpToggling(false)
    }
  }

  const pedidosFiltrados = filtraPorPeriodo(pedidos, periodo, dataInicio, dataFim).filter(p => !p.escalonado && p.status !== 'cancelado')
  const faturamentoMes = filtrarPedidosPorPeriodoDashboard(pedidos, 'personalizado', `${mesAtual}-01`, `${mesAtual}-31`)
    .filter(p => p.status === 'entregue').reduce((total, p) => total + (Number(p.total) || 0), 0)
  const pedidosEntregues = pedidosFiltrados.filter(p => p.status === 'entregue')
  const faturamento = pedidosEntregues.reduce((s, p) => s + (Number(p.total) || 0), 0)
  const totalEntregues = pedidosEntregues.length
  const ticketMedio = totalEntregues > 0 ? faturamento / totalEntregues : 0
  const graficoPico = calcularGraficoPico(pedidosFiltrados)
  const maxPico = graficoPico.length > 0 ? Math.max(...graficoPico.map(g => g.total)) : 1
  const statusCounts = filtraPorPeriodo(pedidos, 'hoje', '', '').filter(p => !p.escalonado).reduce((acc: Record<string, number>, p) => { acc[p.status] = (acc[p.status] || 0) + 1; return acc }, {})
  // Compatibilidade com registros realmente antigos que usavam rótulos textuais.
  const etapas = [
    { nome: 'Novos', total: (statusCounts['novo'] || 0) + (statusCounts['pendente'] || 0) },
    { nome: 'Em preparo', total: (statusCounts['em_preparo'] || 0) + (statusCounts['em preparo'] || 0) },
    { nome: 'Na entrega', total: (statusCounts['saiu_entrega'] || 0) + (statusCounts['saiu para entrega'] || 0) },
  ]
  const emAndamento = etapas.reduce((soma, e) => soma + e.total, 0)
  const pedidosSite = pedidosFiltrados.filter((p) => p.origem === 'site')
  const siteEntregues = pedidosSite.filter((p) => p.status === 'entregue').length
  const siteRecentes = [...pedidosSite].reverse().slice(0, 4)
  const atalhos = [
    { Icon: BarChart3, nome: 'Relatórios', texto: 'Vendas e pedidos antigos', rota: '/relatorios' },
    { Icon: DollarSign, nome: 'Financeiro completo', texto: 'Custos e lucro em detalhes', rota: '/financeiro' },
    { Icon: TrendingUp, nome: 'Radar de vendas', texto: 'Quando os clientes costumam voltar', rota: '/admin/radar-vendas' },
    { Icon: Settings, nome: 'Mais configurações', texto: 'Tempo de entrega, fidelidade e aparência', rota: '/configuracoes' },
    // No computador a Nota Fiscal já está no menu lateral.
    ...(getUserInfo()?.role === 'admin' ? [{ Icon: FileText, nome: 'Nota Fiscal', texto: 'Emitir e consultar notas', rota: '/configuracoes/nota-fiscal', so: 'cb-admin-mobile-fiscal' }] : []),
  ] as Array<{ Icon: typeof Settings; nome: string; texto: string; rota: string; so?: string }>

  const salvarConfig = async () => {
    setSalvando(true)
    try {
      const res = await fetch('/api/configuracoes', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        // O horário tem botão próprio: este salvamento nunca o regrava.
        body: JSON.stringify({ ...config, horaAbertura: undefined, minutoAbertura: undefined, horaFechamento: undefined, minutoFechamento: undefined, horariosSemana: undefined, diasDiferentes: undefined, enderecoLat: undefined, enderecoLng: undefined, limitePico }) })
      if (res.ok) msg('Configurações salvas!')
      else msg('Erro ao salvar.')
    } catch { msg('Erro ao salvar.') }
    setSalvando(false)
  }

  const salvarFunc = async (username: string) => {
    const f = funcionarios.find(f => f.username === username)
    if (!f) return
    try {
      await fetch('/api/funcionarios', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, name: nomes[username] || f.name, password: senhas[username] || undefined }) })
      msg('Funcionário salvo!')
    } catch { msg('Erro.') }
  }

  const criarFunc = async () => {
    if (!novoFunc.name || !novoFunc.username || !novoFunc.password) return
    setCriando(true)
    try {
      await fetch('/api/funcionarios', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(novoFunc) })
      setFuncionarios(prev => [...prev, { ...novoFunc, ativo: true }])
      setSenhas(prev => ({ ...prev, [novoFunc.username]: '' }))
      setNomes(prev => ({ ...prev, [novoFunc.username]: novoFunc.name }))
      setNovoFunc({ name: '', username: '', password: '', role: 'atendente' })
      setShowNovoFunc(false)
      msg('Funcionário criado!')
    } catch { msg('Erro.') }
    setCriando(false)
  }

  const salvarCardapio = async () => {
    setSalvandoCardapio(true)
    try {
      const payload: Partial<Cardapio> = { ...cardapio }
      if (bebidasComercial) delete payload.bebidas
      const resposta = await fetch('/api/cardapio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const dados = await resposta.json()
      if (!resposta.ok || !dados.ok) {
        msg(dados?.error || 'Não consegui salvar o cardápio.')
      } else msg('Cardápio salvo!')
    } catch { msg('Erro.') }
    setSalvandoCardapio(false)
  }

  const uploadImagem = async (tipo: string, file: File) => {
    setUploadando(tipo)
    try {
      const formData = new FormData(); formData.append('file', file); formData.append('tipo', tipo)
      const res = await fetch('/api/cardapio-imagens', { method: 'POST', body: formData })
      if (res.ok) { const d = await res.json(); setImagens(prev => ({ ...prev, [tipo]: d.url })); msg('Imagem carregada!') }
    } catch { msg('Erro.') }
    setUploadando(null)
  }

  const toggleImagensAtivo = async () => {
    const novo = { ...imagens, ativo: !imagens.ativo }
    setImagens(novo)
    try { await fetch('/api/cardapio-imagens', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ativo: novo.ativo }) }) } catch {}
  }

  const estadoAba = aba === 'dashboard' || aba === 'dev' ? null : abasEstado[aba]
  const avisoConsulta = (estado: EstadoConsulta, mensagemErro: string, mensagemCarregando: string, repetir: () => void) => (
    <section style={{ ...card, marginBottom: 16 }} role={estado === 'erro' ? 'alert' : 'status'}>
      <p>{estado === 'erro' ? mensagemErro : mensagemCarregando}</p>
      {estado === 'erro' && <button type="button" onClick={repetir} style={{ ...inp, width: 'auto', cursor: 'pointer' }}>Tentar novamente</button>}
    </section>
  )
  const avisoPedidos = pedidosEstado === 'pronto' ? null : avisoConsulta(
    pedidosEstado, 'Dados de vendas indisponíveis. Não foi possível consultar os pedidos.', 'Carregando dados de vendas…', voltarAConsultarPedidos,
  )

  if (loading) return (
    <div style={{ minHeight: '100svh', background: 'var(--background)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Archivo', sans-serif" }}>
      <p style={{ color: 'var(--foreground-secondary)', fontSize: 14 }}>Carregando...</p>
    </div>
  )
  return (
    <PanelShell showGestaoNav>
    <div style={{ minHeight: '100svh', background: 'var(--background)', fontFamily: "'Archivo', sans-serif", paddingBottom: 'calc(env(safe-area-inset-bottom) + 80px)', overflowX: 'hidden' }}>
      <style>{`@keyframes slideUp { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } } input[type="date"]::-webkit-calendar-picker-indicator { filter: invert(1); } .ps-bottom-nav { display: none !important; } .ps-content { padding-bottom: 0 !important; } .cb-admin-bottomnav { left: 0; display: flex; } .cb-admin-desktop-tabs { display: none; } .cb-admin-tab { display: flex; align-items: center; gap: 7px; padding: 9px 16px; border-radius: 10px; background: transparent; color: var(--foreground-muted); font-size: 13px; font-weight: 700; font-family: 'Archivo', sans-serif; border: none; cursor: pointer; } .cb-admin-tab-active { background: color-mix(in srgb, var(--primary) 8%, transparent); color: var(--brand-text); } @media (min-width: 768px) { .cb-admin-bottomnav { left: 220px; display: none; } .cb-admin-desktop-tabs { display: flex; gap: 6px; padding: 12px 16px 0; } } @media (min-width: 1024px) { .cb-admin-bottomnav { left: 240px; } }`}</style>

      {/* Header */}
      <div style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)', padding: '18px 16px', paddingTop: 'calc(env(safe-area-inset-top) + 18px)', position: 'sticky', top: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          {logoError ? (
            <div style={{ width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Pizza size={20} color="var(--foreground)" aria-hidden="true" /></div>
          ) : (
            <Image
              src="/logo-chefe-da-pizza.jpg"
              alt="Chefe da Pizza"
              width={40}
              height={40}
              style={{ objectFit: 'contain', flexShrink: 0 }}
              onError={() => setLogoError(true)}
            />
          )}
          <div style={{ minWidth: 0 }}>
            <p style={{ color: 'var(--foreground)', fontSize: 15, fontWeight: 700, margin: 0, letterSpacing: -0.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>ChefeBot</p>
            <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Olá, {nomeUsuario}</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {getUserInfo()?.role === 'dev' && <button onClick={() => router.push('/dev')} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--info)', borderRadius: 10, padding: '8px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>Dev</button>}
          <button onClick={() => router.push('/pedidos')} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--foreground)', borderRadius: 10, padding: '8px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>Pedidos</button>
          <button onClick={() => fetch('/api/auth/logout', { method: 'POST' }).then(() => router.push('/login'))} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--foreground-secondary)', borderRadius: 10, padding: '8px 12px', cursor: 'pointer', fontSize: 12 }}>Sair</button>
        </div>
      </div>

      {mensagem && (
        <div role="status" style={{ background: /^(Erro|N[aã]o)/.test(mensagem) ? 'var(--danger-surface)' : 'var(--success-surface)', margin: '12px 16px 0', borderRadius: 10, padding: '12px 14px', color: /^(Erro|N[aã]o)/.test(mensagem) ? 'var(--danger-text)' : 'var(--success-text)', fontWeight: 700, fontSize: 14, animation: 'slideUp 0.2s ease' }}>
          {mensagem}
        </div>
      )}

      <style>{"@media(min-width:768px){.cb-admin-mobile-fiscal{display:none!important}}"}</style>

      {/* Navegação por abas — visível só em desktop/tablet (>=768px); no mobile a navegação é a bottom nav */}
      <div className="cb-admin-desktop-tabs">
        {ABA_TABS.map(({ key, Icon, label }) => (
          <button key={key} className={`cb-admin-tab${aba === key ? ' cb-admin-tab-active' : ''}`} onClick={() => abrirAba(key)}>
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div style={{ padding: '16px 16px 0', maxWidth: aba === 'dashboard' ? 760 : 1000, margin: '0 auto', width: '100%' }}>

        {aba !== 'dashboard' && aba !== 'dev' && estadoAba && estadoAba !== 'pronto' &&
          avisoConsulta(estadoAba, 'Não foi possível carregar os dados desta aba.', 'Carregando dados desta aba…', () => { void carregarAba(aba) })}
        {/* ABA DASHBOARD */}
        {aba === 'dashboard' && (
          <div>

            {/* ── Card WhatsApp ── */}
            {waStatus === 'disconnected' && (
              <div style={{ ...card, marginBottom: 16, border: waShowQr ? '1px solid var(--surface-secondary)' : '2px solid var(--danger)', background: waShowQr ? 'var(--surface)' : 'var(--danger-surface)' }}>
                {!waShowQr ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                      <AlertTriangle size={22} color="var(--danger-text)" aria-hidden="true" />
                      <p style={{ color: 'var(--danger-text)', fontSize: 17, fontWeight: 700, margin: 0 }}>WhatsApp desconectado</p>
                    </div>
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: '0 0 12px', lineHeight: 1.5 }}>
                      O robô está parado. Mostre o QR Code e leia com o celular da loja.
                    </p>
                    <button onClick={() => fetchQrCode()} disabled={waLoadingQr || waResetting} style={{ width: '100%', background: 'var(--whatsapp)', border: 'none', borderRadius: 10, padding: '14px', color: 'var(--whatsapp-foreground)', fontSize: 14, fontWeight: 700, cursor: (waLoadingQr || waResetting) ? 'not-allowed' : 'pointer', opacity: (waLoadingQr || waResetting) ? 0.7 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                      {waLoadingQr ? 'Buscando QR Code...' : <><Camera size={16} aria-hidden="true" /> Mostrar QR Code</>}
                    </button>
                    {waQrError && (
                      <>
                        <p style={{ color: 'var(--danger)', fontSize: 12, margin: '10px 0 0', textAlign: 'center' }}>{waQrError}</p>
                        {/* Reset é mais destrutivo que só reconectar (derruba e recria a
                            instância) — nunca oferecido a atendente, só admin/dev. A rota
                            já exige o mesmo no servidor; isso é só a UI não oferecer a ação
                            a quem não pode usá-la. */}
                        {(getUserInfo()?.role === 'admin' || getUserInfo()?.role === 'dev') && (
                          <button
                            onClick={() => { if (confirm('A conexão do WhatsApp será apagada e feita de novo. Vai aparecer um QR Code novo. Continuar?')) resetWhatsapp() }}
                            disabled={waResetting || waLoadingQr}
                            style={{ width: '100%', marginTop: 10, background: 'transparent', border: '1px solid var(--danger)', borderRadius: 10, padding: '10px', color: 'var(--danger)', fontSize: 12.5, fontWeight: 700, cursor: (waResetting || waLoadingQr) ? 'not-allowed' : 'pointer', opacity: (waResetting || waLoadingQr) ? 0.7 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                          >
                            <RefreshCw size={14} aria-hidden="true" /> {waResetting ? 'Recomeçando...' : 'Recomeçar a conexão do zero'}
                          </button>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <p style={{ ...sectionTitle, marginBottom: 12 }}>Conectar WhatsApp</p>
                    {waQrBase64 && !waExpired && (
                      <div style={{ textAlign: 'center', marginBottom: 12 }}>
                        <img src={waQrBase64} alt="QR Code WhatsApp" style={{ width: '100%', maxWidth: 220, borderRadius: 12, background: 'var(--foreground)', padding: 10, boxSizing: 'border-box' }} />
                      </div>
                    )}
                    {waExpired ? (
                      <div style={{ textAlign: 'center', marginBottom: 12 }}>
                        <div style={{ width: 18, height: 18, margin: '0 auto 10px', borderRadius: '50%', border: '2px solid var(--primary)', borderTopColor: 'transparent', animation: 'spin .8s linear infinite' }} />
                        <p style={{ color: 'var(--foreground-secondary)', fontSize: 13, fontWeight: 600, margin: '0 0 12px' }}>Buscando um QR Code novo...</p>
                        <button onClick={() => fetchQrCode()} disabled={waLoadingQr} style={{ background: 'var(--whatsapp)', border: 'none', borderRadius: 10, padding: '10px 20px', color: 'var(--whatsapp-foreground)', fontSize: 12.5, fontWeight: 700, cursor: waLoadingQr ? 'not-allowed' : 'pointer', opacity: waLoadingQr ? 0.7 : 1, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {waLoadingQr ? 'Gerando...' : <><RefreshCw size={14} aria-hidden="true" /> Buscar agora</>}
                        </button>
                        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                        <span style={{ color: 'var(--foreground-secondary)', fontSize: 13 }}>
                          Este código vale por <strong style={{ color: waTimer < 15 ? 'var(--danger)' : 'var(--primary)' }}>{waTimer} segundos</strong>
                        </span>
                        <button onClick={() => fetchQrCode()} disabled={waLoadingQr} style={{ background: 'transparent', border: '1px solid var(--surface-secondary)', borderRadius: 8, padding: '6px 12px', color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, cursor: waLoadingQr ? 'not-allowed' : 'pointer' }}>
                          {waLoadingQr ? 'Buscando...' : 'Outro código'}
                        </button>
                      </div>
                    )}
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: 0, lineHeight: 1.5 }}>
                      No celular da loja, abra o WhatsApp, toque em <strong>Aparelhos conectados</strong> e aponte para este código.
                    </p>
                  </>
                )}
              </div>
            )}

            {avisoPedidos}
            {pedidosEstado === 'pronto' && <>
            {/* O que precisa de alguém agora — sempre o expediente de hoje, seja qual for o período das vendas */}
            <section aria-label="Pedidos agora" style={{ ...card, marginBottom: 16 }}>
              <h2 style={{ ...tituloBloco, fontSize: 19 }}>{emAndamento === 0 ? 'Nenhum pedido esperando agora' : emAndamento === 1 ? '1 pedido para cuidar agora' : `${emAndamento} pedidos para cuidar agora`}</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: '12px 0' }}>
                {etapas.map(({ nome, total }) => (
                  <div key={nome} style={{ padding: '12px 10px', borderRadius: 12, background: 'var(--background)', border: '1px solid var(--border)' }}>
                    <strong style={{ display: 'block', fontSize: 28, fontWeight: 800, lineHeight: 1.1, color: 'var(--foreground)' }}>{total}</strong>
                    <span style={{ fontSize: 13, color: 'var(--foreground-secondary)' }}>{nome}</span>
                  </div>
                ))}
              </div>
              <button type="button" onClick={() => router.push('/pedidos')} style={{ width: '100%', minHeight: 50, border: 'none', borderRadius: 12, background: 'var(--primary)', color: 'var(--primary-foreground)', fontFamily: 'inherit', fontSize: 16, fontWeight: 800, cursor: 'pointer' }}>Abrir pedidos</button>
            </section>

            <section aria-label="Vendas" style={{ ...card, marginBottom: 16 }}>
              <h2 style={tituloBloco}>Vendas {NOME_PERIODO[periodo]}</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0 6px' }}>
                {(['hoje', 'ontem', 'semana', 'mes', 'ano'] as const).map(p => (
                  <button key={p} type="button" aria-pressed={periodo === p} onClick={() => { setPeriodo(p); setShowPeriodo(false) }} style={{ ...btn(periodo === p), flex: '1 1 auto' }}>
                    {p === 'ontem' ? 'Ontem' : PERIODOS[p].nome}
                  </button>
                ))}
              </div>
              <button type="button" aria-expanded={showPeriodo} onClick={() => setShowPeriodo(!showPeriodo)} style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 44, padding: 0, border: 'none', background: 'none', color: 'var(--foreground)', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
                <Calendar size={16} aria-hidden="true" /> {periodo === 'personalizado' ? `De ${diaMes(dataInicio)} até ${diaMes(dataFim)}` : 'Escolher outras datas'}
              </button>
              {showPeriodo && (
                <div style={{ marginBottom: 14 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 10 }}>
                    <label style={rotuloCampo}>De
                      <input type="date" value={dataInicio} onChange={e => setDataInicio(e.target.value)} style={inp} />
                    </label>
                    <label style={rotuloCampo}>Até
                      <input type="date" value={dataFim} onChange={e => setDataFim(e.target.value)} style={inp} />
                    </label>
                  </div>
                  <button type="button" disabled={!dataInicio || !dataFim} onClick={() => { if (dataInicio && dataFim) { setPeriodo('personalizado'); setShowPeriodo(false) } }} style={{ ...btn(!!dataInicio && !!dataFim), width: '100%' }}>Ver estas datas</button>
                </div>
              )}
              <p style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--foreground-secondary)' }}>Vendido nos pedidos entregues</p>
              <p style={{ margin: '2px 0 0', fontSize: 32, fontWeight: 800, letterSpacing: -0.5, lineHeight: 1.2, color: 'var(--foreground)' }}>{reais(faturamento)}</p>
              <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: 'var(--foreground-secondary)' }}>
                {pedidosFiltrados.length === 0 ? 'Nenhum pedido neste período.' : `${pedidosFiltrados.length} ${pedidosFiltrados.length === 1 ? 'pedido' : 'pedidos'}, ${totalEntregues} ${totalEntregues === 1 ? 'entregue' : 'entregues'}.`}
                {totalEntregues > 0 && <> Média de {reais(ticketMedio)} por pedido.</>}
              </p>
            </section>
            </>}

            {/* Atalhos */}
            <nav aria-label="Outras telas" style={{ ...card, padding: '4px 16px', marginBottom: 16 }}>
              {atalhos.map(({ Icon, nome, texto, rota, so }, i) => (
                <button key={rota} type="button" className={so} onClick={() => router.push(rota)} style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 60, padding: '10px 0', border: 'none', borderTop: i ? '1px solid var(--border)' : 'none', background: 'none', color: 'var(--foreground)', fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
                  <Icon size={20} aria-hidden="true" style={{ flexShrink: 0, color: 'var(--foreground-secondary)' }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: 15, fontWeight: 700 }}>{nome}</strong>
                    <span style={{ fontSize: 13, color: 'var(--foreground-secondary)' }}>{texto}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" style={{ flexShrink: 0, color: 'var(--foreground-secondary)' }} />
                </button>
              ))}
            </nav>

            <Detalhes nome={`Ver mais sobre as vendas ${NOME_PERIODO[periodo]}`}>
              {pedidosEstado === 'pronto' && <>
                <Bloco nome="Pedidos por hora">
                  {graficoPico.length > 0
                    ? <Barras linhas={graficoPico.map(g => ({ nome: g.hora, valor: g.total, destaque: g.total === maxPico }))} />
                    : <p style={texto}>Nenhum pedido neste período.</p>}
                </Bloco>
                <Bloco nome="Clientes que pediram sozinhos pelo site">
                  <p style={texto}>{pedidosSite.length === 0
                    ? 'Nenhum cliente pediu sozinho pelo site neste período.'
                    : `${pedidosSite.length} ${pedidosSite.length === 1 ? 'pedido feito' : 'pedidos feitos'} sem ajuda da equipe. ${siteEntregues} já ${siteEntregues === 1 ? 'foi entregue' : 'foram entregues'}.`}</p>
                  {siteRecentes.length > 0 && <ul style={lista}>
                    {siteRecentes.map(p => <li key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 0', fontSize: 14 }}>
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.numero ? `#${p.numero} ` : ''}{p.cliente || 'Cliente do site'}{p.horario ? `, às ${p.horario}` : ''}</span>
                      <strong style={{ flexShrink: 0 }}>{p.status === 'entregue' ? 'Entregue' : 'Em andamento'}</strong>
                    </li>)}
                  </ul>}
                </Bloco>
              </>}
              {pedidosEstado !== 'pronto' && <p style={{ ...texto, padding: '0 0 14px' }}>Ainda não deu para ler os pedidos.</p>}
            </Detalhes>

            {(ranking.length > 0 || avaliacoes.total > 0) && <div style={{ marginTop: 16 }}><Detalhes nome="Sabores mais pedidos e notas">
              {ranking.length > 0 && <Bloco nome="Sabores mais pedidos">
                <Barras linhas={ranking.slice(0, 5).map(r => ({ nome: r.nome, valor: r.total }))} />
              </Bloco>}
              {avaliacoes.total > 0 && <Bloco nome="Notas dos clientes">
                <p style={texto}><strong style={{ fontSize: 24, color: 'var(--foreground)' }}>{avaliacoes.media.toFixed(1).replace('.', ',')}</strong> de 5, em {avaliacoes.total} {avaliacoes.total === 1 ? 'avaliação' : 'avaliações'}</p>
                <ul style={lista}>
                  {avaliacoes.ultimas.slice(0, 3).map((a, i) => <li key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', fontSize: 14 }}>
                    <span>Cliente com final {a.phone.slice(-4)}</span>
                    <span role="img" aria-label={`Nota ${a.nota} de 5`} style={{ display: 'flex', gap: 1 }}>
                      {[1, 2, 3, 4, 5].map(n => <Star key={n} size={14} color={n <= a.nota ? 'var(--primary)' : 'var(--border-strong)'} fill={n <= a.nota ? 'var(--primary)' : 'none'} aria-hidden="true" />)}
                    </span>
                  </li>)}
                </ul>
              </Bloco>}
            </Detalhes></div>}

            {/* A situação do WhatsApp já aparece no topo de todas as telas; aqui fica só a troca do número. */}
            {waStatus === 'connected' && (getUserInfo()?.role === 'admin' || getUserInfo()?.role === 'dev') && <div style={{ marginTop: 16 }}>
              <Detalhes nome="Trocar o número do WhatsApp">
                <div style={{ borderTop: '1px solid var(--border)', padding: '14px 0' }}>
                  <p style={{ ...texto, marginBottom: 12 }}>O WhatsApp de agora sai do ar e aparece um QR Code. O robô só volta quando você ler o código com o celular do número novo.</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm('O WhatsApp atual será desconectado e um novo QR Code será gerado para conectar o número correto. Continuar?')) trocarNumeroWhatsapp()
                    }}
                    disabled={waResetting}
                    style={{ width: '100%', minHeight: 48, background: 'transparent', border: '1px solid var(--danger)', borderRadius: 12, color: 'var(--danger-text)', fontFamily: 'inherit', fontSize: 15, fontWeight: 700, cursor: waResetting ? 'not-allowed' : 'pointer', opacity: waResetting ? 0.65 : 1 }}
                  >
                    {waResetting ? 'Desconectando...' : 'Trocar número'}
                  </button>
                  {waQrError && <p role="alert" style={{ color: 'var(--danger-text)', fontSize: 14, margin: '10px 0 0' }}>{waQrError}</p>}
                </div>
              </Detalhes>
            </div>}
          </div>
        )}
        {/* ABA CARDAPIO */}
        {aba === 'cardapio' && abasEstado.cardapio === 'pronto' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {showTourCardapio && (
              <TourGuiado
                storageKey="tour_cardapio_visto"
                onClose={() => setShowTourCardapio(false)}
                passos={PASSOS_TOUR_CARDAPIO}
              />
            )}
            <div style={card}>
              <p style={sectionTitle}>Sabores salgados</p>
              <div id="cardapio-sabores" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                {cardapio.saltyFlavors.map((s, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', borderRadius: 20, padding: '4px 10px' }}>
                    <span style={{ color: 'var(--foreground)', fontSize: 12 }}>{s}</span>
                    <button type="button" aria-label="Tirar" onClick={() => setCardapio(prev => ({ ...prev, saltyFlavors: prev.saltyFlavors.filter((_, idx) => idx !== i) }))} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', fontSize: 14, padding: '6px 8px', margin: '-6px -8px -6px 0', lineHeight: 1 }}>x</button>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="Novo sabor" value={novoSabor} onChange={e => setNovoSabor(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && novoSabor.trim()) { setCardapio(prev => ({ ...prev, saltyFlavors: [...prev.saltyFlavors, novoSabor.trim()] })); setNovoSabor('') }}} style={{ ...inp, flex: 1 }} />
                <button id="cardapio-add-btn" onClick={() => { if (novoSabor.trim()) { setCardapio(prev => ({ ...prev, saltyFlavors: [...prev.saltyFlavors, novoSabor.trim()] })); setNovoSabor('') }}} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 10, padding: '10px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>Adicionar</button>
              </div>
            </div>

            <div style={card}>
              <p style={sectionTitle}>Sabores doces</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                {cardapio.sweetFlavors.map((s, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', borderRadius: 20, padding: '4px 10px' }}>
                    <span style={{ color: 'var(--foreground)', fontSize: 12 }}>{s}</span>
                    <button type="button" aria-label="Tirar" onClick={() => setCardapio(prev => ({ ...prev, sweetFlavors: prev.sweetFlavors.filter((_, idx) => idx !== i) }))} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', fontSize: 14, padding: '6px 8px', margin: '-6px -8px -6px 0', lineHeight: 1 }}>x</button>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="Novo sabor doce" value={novoSabor} onChange={e => setNovoSabor(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && novoSabor.trim()) { setCardapio(prev => ({ ...prev, sweetFlavors: [...prev.sweetFlavors, novoSabor.trim()] })); setNovoSabor('') }}} style={{ ...inp, flex: 1 }} />
                <button onClick={() => { if (novoSabor.trim()) { setCardapio(prev => ({ ...prev, sweetFlavors: [...prev.sweetFlavors, novoSabor.trim()] })); setNovoSabor('') }}} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 10, padding: '10px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>Adicionar</button>
              </div>
            </div>

            {cardapio.sizes.length > 0 && (
              <div style={card}>
                <p style={sectionTitle}>Preços das pizzas</p>
                {cardapio.sizes.map((s, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                    <span style={{ color: 'var(--foreground)', fontSize: 13, fontWeight: 700, width: 100 }}>{s.label} ({s.code})</span>
                    <input type="number" value={s.price} onChange={e => setCardapio(prev => ({ ...prev, sizes: prev.sizes.map((sz, idx) => idx === i ? { ...sz, price: parseFloat(e.target.value) || 0 } : sz) }))} style={{ ...inp, width: 90 }} />
                  </div>
                ))}
              </div>
            )}

            {cardapio.borders.length > 0 && (
              <div style={card}>
                <p style={sectionTitle}>Preços das bordas</p>
                {cardapio.borders.map((b, i) => (
                  <div key={i} style={{ marginBottom: 10 }}>
                    <p style={{ color: 'var(--foreground)', fontSize: 12, fontWeight: 600, margin: '0 0 6px' }}>{b.label}</p>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 4 }}>Pizza P ou M</label>
                        <input type="number" value={b.priceSmall} onChange={e => setCardapio(prev => ({ ...prev, borders: prev.borders.map((bd, idx) => idx === i ? { ...bd, priceSmall: parseFloat(e.target.value) || 0 } : bd) }))} style={inp} />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 4 }}>Pizza G ou F</label>
                        <input type="number" value={b.priceLarge} onChange={e => setCardapio(prev => ({ ...prev, borders: prev.borders.map((bd, idx) => idx === i ? { ...bd, priceLarge: parseFloat(e.target.value) || 0 } : bd) }))} style={inp} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={card}>
              <p style={sectionTitle}>Bebidas</p>
              {bebidasComercial ? ((getUserInfo()?.role === "admin" || getUserInfo()?.role === "dev") ? <a href="/cardapio/bebidas-comerciais">Gerenciar bebidas no catálogo oficial</a> : <p>Somente a gestão altera bebidas no catálogo oficial.</p>) : <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                {cardapio.bebidas.map((b, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface)', borderRadius: 8, padding: '8px 12px' }}>
                    <span style={{ color: 'var(--foreground)', fontSize: 13 }}>{b.name}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ color: 'var(--success)', fontSize: 13, fontWeight: 700 }}>{reais(b.price)}</span>
                      <button type="button" aria-label="Tirar" onClick={() => setCardapio(prev => ({ ...prev, bebidas: prev.bebidas.filter((_, idx) => idx !== i) }))} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', fontSize: 16, padding: '6px 10px' }}>x</button>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="Nome" value={novaBebida.name} onChange={e => setNovaBebida(prev => ({ ...prev, name: e.target.value }))} style={{ ...inp, flex: 2 }} />
                <input placeholder="R$" value={novaBebida.price} onChange={e => setNovaBebida(prev => ({ ...prev, price: e.target.value }))} style={{ ...inp, flex: 1 }} />
                <button onClick={() => {
                  if (adicionandoBebidaRef.current) return
                  if (novaBebida.name && novaBebida.price) {
                    adicionandoBebidaRef.current = true
                    setCardapio(prev => ({ ...prev, bebidas: [...prev.bebidas, { name: novaBebida.name, price: parseFloat(novaBebida.price) }] }))
                    setNovaBebida({ name: '', price: '' })
                    setTimeout(() => { adicionandoBebidaRef.current = false }, 400)
                  }
                }} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>+</button>
              </div>
              </>}
            </div>

            <div style={card}>
              <p style={sectionTitle}>Sucos</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                {cardapio.sucos.map((s, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface)', borderRadius: 8, padding: '8px 12px' }}>
                    <span style={{ color: 'var(--foreground)', fontSize: 13 }}>{s.name}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ color: 'var(--success)', fontSize: 13, fontWeight: 700 }}>{reais(s.price)}</span>
                      <button type="button" aria-label="Tirar" onClick={() => setCardapio(prev => ({ ...prev, sucos: prev.sucos.filter((_, idx) => idx !== i) }))} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', fontSize: 16, padding: '6px 10px' }}>x</button>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="Nome" value={novaBebida.name} onChange={e => setNovaBebida(prev => ({ ...prev, name: e.target.value }))} style={{ ...inp, flex: 2 }} />
                <input placeholder="R$" value={novaBebida.price} onChange={e => setNovaBebida(prev => ({ ...prev, price: e.target.value }))} style={{ ...inp, flex: 1 }} />
                <button onClick={() => {
                  if (adicionandoSucoRef.current) return
                  if (novaBebida.name && novaBebida.price) {
                    adicionandoSucoRef.current = true
                    setCardapio(prev => ({ ...prev, sucos: [...prev.sucos, { name: novaBebida.name, price: parseFloat(novaBebida.price) }] }))
                    setNovaBebida({ name: '', price: '' })
                    setTimeout(() => { adicionandoSucoRef.current = false }, 400)
                  }
                }} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>+</button>
              </div>
            </div>

            <div style={card}>
              <p style={sectionTitle}>Bairros e taxas</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                {cardapio.neighborhoods.map((n, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface)', borderRadius: 8, padding: '8px 12px' }}>
                    <span style={{ color: 'var(--foreground)', fontSize: 13 }}>{n.name}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ color: 'var(--brand-text)', fontSize: 13, fontWeight: 700 }}>{reais(n.fee)}</span>
                      <button type="button" aria-label="Tirar" onClick={() => setCardapio(prev => ({ ...prev, neighborhoods: prev.neighborhoods.filter((_, idx) => idx !== i) }))} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', fontSize: 16, padding: '6px 10px' }}>x</button>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="Bairro" value={novoBairro.name} onChange={e => setNovoBairro(prev => ({ ...prev, name: e.target.value }))} style={{ ...inp, flex: 2 }} />
                <input placeholder="Taxa" value={novoBairro.fee} onChange={e => setNovoBairro(prev => ({ ...prev, fee: e.target.value }))} style={{ ...inp, flex: 1 }} />
                <button onClick={() => { if (novoBairro.name && novoBairro.fee) { setCardapio(prev => ({ ...prev, neighborhoods: [...prev.neighborhoods, { name: novoBairro.name, fee: parseFloat(novoBairro.fee) }] })); setNovoBairro({ name: '', fee: '' }) }}} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>+</button>
              </div>
            </div>

            <button id="cardapio-salvar" onClick={salvarCardapio} disabled={salvandoCardapio} style={{ width: '100%', background: salvandoCardapio ? 'var(--surface-secondary)' : 'var(--primary)', border: 'none', borderRadius: 12, padding: '15px', color: salvandoCardapio ? 'var(--foreground-secondary)' : 'var(--primary-foreground)', fontSize: 15, fontWeight: 700, cursor: salvandoCardapio ? 'not-allowed' : 'pointer', marginBottom: 8 }}>
              {salvandoCardapio ? 'Salvando...' : 'Salvar cardápio'}
            </button>
          </div>
        )}
        {/* ABA CONFIG */}
        {aba === 'config' && abasEstado.config === 'pronto' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={card}>
              <p style={sectionTitle}>Pizzaria</p>
              <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 6 }}>Nome</label>
              <input type="text" value={config.nomePizzaria} onChange={e => setConfig(p => ({ ...p, nomePizzaria: e.target.value }))} style={{ ...inp, marginBottom: 14 }} />
              <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 6 }}>Chave Pix da loja</label>
              <input type="text" value={config.chavePix} onChange={e => setConfig(p => ({ ...p, chavePix: e.target.value }))} style={{ ...inp, marginBottom: 14 }} placeholder="Ex: 99999999999" />
              <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 6 }}>Nome de quem recebe o Pix</label>
              <input type="text" value={config.nomeTitularPix || ''} onChange={e => setConfig(p => ({ ...p, nomeTitularPix: e.target.value }))} style={inp} placeholder="Ex: João Silva" />
            </div>

            <div style={card}>
              <p style={sectionTitle}>Horário</p>
              <HorarioFuncionamentoForm salvo={config} onSalvo={horario => setConfig(p => ({ ...p, ...horario }))} />
            </div>

            <div style={card}>
              <p style={sectionTitle}>Aviso de muitos pedidos</p>
              <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 6 }}>Avisar quando tiver quantos pedidos ao mesmo tempo? Use 0 para não avisar.</label>
              <input type="number" value={limitePico} onChange={e => setLimitePico(Number(e.target.value))} style={inp} min={0} />
            </div>

            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
                <div>
                  <p style={{ ...sectionTitle, marginBottom: 4 }}>Pix automático (Mercado Pago)</p>
                  <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: 0, lineHeight: 1.45 }}>
                    O cliente paga e o sistema confirma sozinho. Se estiver desligado, a loja usa a chave Pix e confirma na mão.
                  </p>
                </div>
                <span style={{
                  background: mpConfig?.configured && mpConfig.lastTestOk ? 'var(--success-soft)' : 'var(--surface-secondary)',
                  border: `1px solid ${mpConfig?.configured && mpConfig.lastTestOk ? 'color-mix(in srgb, var(--success) 25%, transparent)' : 'var(--surface-elevated)'}`,
                  color: mpConfig?.configured && mpConfig.lastTestOk ? 'var(--success)' : 'var(--foreground-secondary)',
                  borderRadius: 999,
                  padding: '5px 10px',
                  fontSize: 12,
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                }}>
                  {mpLoading ? 'Carregando' : mpConfig?.configured && mpConfig.lastTestOk ? 'Conectado' : 'Desconectado'}
                </span>
              </div>

              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 12, padding: 12, marginBottom: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, margin: '0 0 4px' }}>Chave do Mercado Pago</p>
                    <p style={{ color: mpConfig?.configured ? 'var(--success-text)' : 'var(--foreground-muted)', fontSize: 13, fontWeight: 800, margin: 0 }}>
                      {mpConfig?.configured ? 'Salva' : 'Falta colocar'}
                    </p>
                  </div>
                  <div>
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, margin: '0 0 4px' }}>Final da chave</p>
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 13, fontWeight: 700, margin: 0, wordBreak: 'break-all' }}>
                      {mpConfig?.tokenMasked || '-'}
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--surface-secondary)' }}>
                  <div>
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, margin: '0 0 4px' }}>Pix automático</p>
                    <p style={{ color: mpConfig?.enabled ? 'var(--success)' : 'var(--foreground-muted)', fontSize: 13, fontWeight: 800, margin: 0 }}>
                      {mpConfig?.enabled ? 'Ligado' : 'Desligado'}
                    </p>
                  </div>
                  <span style={{
                    background: mpConfig?.enabled ? 'var(--success-soft)' : 'var(--surface-secondary)',
                    border: `1px solid ${mpConfig?.enabled ? 'color-mix(in srgb, var(--success) 25%, transparent)' : 'var(--surface-elevated)'}`,
                    color: mpConfig?.enabled ? 'var(--success)' : 'var(--foreground-secondary)',
                    borderRadius: 999,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                  }}>
                    {mpConfig?.enabled ? 'O sistema confirma sozinho' : 'A equipe confirma na mão'}
                  </span>
                </div>
                {mpConfig?.lastTestMessage && (
                  <p style={{ color: mpConfig.lastTestOk ? 'var(--success)' : 'var(--danger)', fontSize: 12, fontWeight: 700, margin: '10px 0 0', lineHeight: 1.4 }}>
                    {mpConfig.lastTestMessage}
                  </p>
                )}
              </div>

              <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 6 }}>Chave do Mercado Pago (Access Token)</label>
              <input
                type="password"
                value={mpToken}
                onChange={e => setMpToken(e.target.value)}
                style={{ ...inp, marginBottom: 6 }}
                placeholder={mpConfig?.configured ? 'Deixe vazio para manter a chave atual' : 'Cole a chave aqui'}
                autoComplete="off"
              />
              <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: '0 0 12px', lineHeight: 1.4 }}>
                Por segurança, a chave completa não aparece mais depois de salva.
              </p>

              <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 6 }}>E-mail para usar quando o cliente não tem e-mail</label>
              <input
                type="email"
                value={mpPayerEmail}
                onChange={e => setMpPayerEmail(e.target.value)}
                style={{ ...inp, marginBottom: 12 }}
                placeholder="cliente@example.com"
              />

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button onClick={salvarMercadoPago} disabled={mpSaving || mpLoading} style={{ width: '100%', background: mpSaving ? 'var(--surface-secondary)' : 'var(--primary)', border: 'none', borderRadius: 10, padding: '12px', color: mpSaving ? 'var(--foreground-secondary)' : 'var(--primary-foreground)', fontSize: 14, fontWeight: 800, cursor: mpSaving || mpLoading ? 'not-allowed' : 'pointer' }}>
                  {mpSaving ? 'Salvando...' : 'Salvar Mercado Pago'}
                </button>
                {mpConfig?.enabled ? (
                  <button onClick={() => alternarPixAutomatico(false)} disabled={mpToggling} style={{ width: '100%', background: mpToggling ? 'var(--surface-secondary)' : 'var(--danger-soft, var(--surface-secondary))', border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)', borderRadius: 10, padding: '12px', color: 'var(--danger)', fontSize: 14, fontWeight: 800, cursor: mpToggling ? 'not-allowed' : 'pointer' }}>
                    {mpToggling ? 'Atualizando...' : 'Desligar Pix automático'}
                  </button>
                ) : (
                  <button onClick={() => alternarPixAutomatico(true)} disabled={mpToggling || !mpConfig?.configured} title={!mpConfig?.configured ? 'Salve a chave do Mercado Pago antes de ligar' : undefined} style={{ width: '100%', background: mpToggling || !mpConfig?.configured ? 'var(--surface-secondary)' : 'var(--success)', border: 'none', borderRadius: 10, padding: '12px', color: mpConfig?.configured ? 'var(--foreground)' : 'var(--border-strong)', fontSize: 14, fontWeight: 800, cursor: mpToggling || !mpConfig?.configured ? 'not-allowed' : 'pointer' }}>
                    {mpToggling ? 'Atualizando...' : 'Ligar Pix automático'}
                  </button>
                )}
                {!mpConfig?.configured && (
                  <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: 0, lineHeight: 1.4, textAlign: 'center' }}>
                    Salve a chave do Mercado Pago para poder ligar o Pix automático.
                  </p>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={testarMercadoPago} disabled={mpTesting || !mpConfig?.configured} style={{ flex: 1, background: mpTesting || !mpConfig?.configured ? 'var(--background)' : 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: mpConfig?.configured ? 'var(--success)' : 'var(--border-strong)', borderRadius: 10, padding: '11px', fontSize: 13, fontWeight: 800, cursor: mpTesting || !mpConfig?.configured ? 'not-allowed' : 'pointer' }}>
                    {mpTesting ? 'Testando...' : 'Testar Mercado Pago'}
                  </button>
                  <button onClick={removerMercadoPago} disabled={mpRemoving || !mpConfig?.configured} style={{ flex: 1, background: mpRemoving || !mpConfig?.configured ? 'var(--background)' : 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: mpConfig?.configured ? 'var(--danger)' : 'var(--border-strong)', borderRadius: 10, padding: '11px', fontSize: 13, fontWeight: 800, cursor: mpRemoving || !mpConfig?.configured ? 'not-allowed' : 'pointer' }}>
                    {mpRemoving ? 'Removendo...' : 'Desconectar Mercado Pago'}
                  </button>
                </div>
              </div>
            </div>

            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <p style={sectionTitle}>Fotos do cardápio</p>
                <button onClick={toggleImagensAtivo} style={{ background: imagens.ativo ? 'var(--success-soft)' : 'var(--surface-secondary)', border: `1px solid ${imagens.ativo ? 'color-mix(in srgb, var(--success) 25%, transparent)' : 'var(--surface-elevated)'}`, color: imagens.ativo ? 'var(--success)' : 'var(--foreground-muted)', borderRadius: 8, padding: '4px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                  {imagens.ativo ? 'Ligadas' : 'Desligadas'}
                </button>
              </div>
              {[{ key: 'pizza', label: 'Pizzas', ref: inputPizzaRef }, { key: 'lanche', label: 'Lanches', ref: inputLancheRef }, { key: 'bebida', label: 'Bebidas', ref: inputBebidaRef }, { key: 'suco', label: 'Sucos', ref: inputSucoRef }].map(({ key, label, ref }) => (
                <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                  <div style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--surface-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                    {imagens[key as ChaveImagemCardapio] ? <img src={imagens[key as ChaveImagemCardapio]} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt={label} /> : <span style={{ color: 'var(--foreground-secondary)', fontSize: 12 }}>{label}</span>}
                  </div>
                  <div style={{ flex: 1 }}>
                    <p style={{ color: 'var(--foreground)', fontSize: 13, margin: '0 0 4px' }}>{label}</p>
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: 0 }}>{imagens[key as ChaveImagemCardapio] ? 'Foto pronta' : 'Sem foto'}</p>
                  </div>
                  <input ref={ref} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { if (e.target.files?.[0]) uploadImagem(key, e.target.files[0]) }} />
                  <button onClick={() => ref.current?.click()} disabled={uploadando === key} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--brand-text)', borderRadius: 8, padding: '8px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {uploadando === key ? 'Enviando...' : 'Escolher foto'}
                  </button>
                </div>
              ))}
            </div>

            <button onClick={salvarConfig} disabled={salvando} style={{ width: '100%', background: salvando ? 'var(--surface-secondary)' : 'var(--primary)', border: 'none', borderRadius: 12, padding: '15px', color: salvando ? 'var(--foreground-secondary)' : 'var(--primary-foreground)', fontSize: 15, fontWeight: 700, cursor: salvando ? 'not-allowed' : 'pointer', marginBottom: 8 }}>
              {salvando ? 'Salvando...' : 'Salvar configurações'}
            </button>

            <div style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <p style={sectionTitle}>Funcionários</p>
                <button onClick={() => setShowNovoFunc(!showNovoFunc)} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>Novo funcionário</button>
              </div>
              {showNovoFunc && (
                <div style={{ background: 'var(--surface)', borderRadius: 10, padding: 14, marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <input placeholder="Nome" value={novoFunc.name} onChange={e => setNovoFunc(p => ({ ...p, name: e.target.value }))} style={inp} />
                  <input placeholder="Nome para entrar (usuário)" value={novoFunc.username} onChange={e => setNovoFunc(p => ({ ...p, username: e.target.value }))} style={inp} />
                  <input placeholder="Senha" type="password" value={novoFunc.password} onChange={e => setNovoFunc(p => ({ ...p, password: e.target.value }))} style={inp} />
                  <select value={novoFunc.role} onChange={e => setNovoFunc(p => ({ ...p, role: e.target.value }))} style={{ ...inp, appearance: 'none' }}>
                    <option value="atendente">Atendente: cuida dos pedidos</option>
                    <option value="financeiro">Financeiro: vê o dinheiro</option>
                    <option value="contador">Contador: vê as contas do mês</option>
                    <option value="entregador">Entregador: faz as entregas</option>
                    {getUserInfo()?.role === 'dev' && <option value="admin">Dono: pode tudo</option>}
                  </select>
                  <button onClick={criarFunc} disabled={criando} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 10, padding: '11px', cursor: 'pointer', fontSize: 14, fontWeight: 700 }}>
                    {criando ? 'Criando...' : 'Criar funcionário'}
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {funcionarios.map(f => (
                  <div key={f.username} style={{ background: 'var(--surface)', borderRadius: 10, padding: 14 }}>
                    <p style={{ color: 'var(--foreground)', fontSize: 14, fontWeight: 700, margin: '0 0 10px' }}>{f.name} <span style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 400 }}>@{f.username}</span></p>
                    <input placeholder="Novo nome" value={nomes[f.username] || ''} onChange={e => setNomes(p => ({ ...p, [f.username]: e.target.value }))} style={{ ...inp, marginBottom: 8 }} />
                    <input placeholder="Nova senha (vazio mantém a atual)" type="password" value={senhas[f.username] || ''} onChange={e => setSenhas(p => ({ ...p, [f.username]: e.target.value }))} style={{ ...inp, marginBottom: 8 }} />
                    <button onClick={() => salvarFunc(f.username)} style={{ width: '100%', background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--foreground)', borderRadius: 8, padding: '10px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>Salvar</button>
                  </div>
                ))}
              </div>
            </div>

            <div style={card}>
              <p style={sectionTitle}>Entregadores</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {entregadores.map(e => (
                  <div key={e.id} style={{ background: 'var(--surface)', borderRadius: 10, padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <p style={{ color: 'var(--foreground)', fontSize: 13, fontWeight: 700, margin: 0 }}>{e.nome}</p>
                      <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: '2px 0 0' }}>{e.telefone}</p>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button onClick={async () => {
                        await fetch('/api/entregadores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: e.id, ativo: !e.ativo }) })
                        setEntregadores(prev => prev.map(x => x.id === e.id ? { ...x, ativo: !x.ativo } : x))
                      }} style={{ background: e.ativo ? 'var(--success-soft)' : 'var(--surface-secondary)', border: `1px solid ${e.ativo ? 'color-mix(in srgb, var(--success) 25%, transparent)' : 'var(--surface-elevated)'}`, color: e.ativo ? 'var(--success)' : 'var(--foreground-muted)', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                        {e.ativo ? 'Ativo' : 'Inativo'}
                      </button>
                      <button onClick={async () => {
                        await fetch('/api/entregadores', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: e.id }) })
                        setEntregadores(prev => prev.filter(x => x.id !== e.id))
                      }} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--danger)', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: 12 }}>Excluir</button>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <input placeholder="Nome" value={novoEntregador.nome} onChange={e => setNovoEntregador(prev => ({ ...prev, nome: e.target.value }))} style={{ ...inp, flex: 1 }} />
                <input placeholder="Telefone" value={novoEntregador.telefone} onChange={e => setNovoEntregador(prev => ({ ...prev, telefone: e.target.value }))} style={{ ...inp, flex: 1 }} />
              </div>
              <button onClick={async () => {
                if (!novoEntregador.nome || !novoEntregador.telefone) return
                setSalvandoEntregador(true)
                const res = await fetch('/api/entregadores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(novoEntregador) })
                const d = await res.json()
                if (d.ok) { setEntregadores(prev => [...prev, d.entregador]); setNovoEntregador({ nome: '', telefone: '' }); msg('Entregador adicionado!') }
                setSalvandoEntregador(false)
              }} disabled={salvandoEntregador} style={{ width: '100%', background: 'var(--primary)', border: 'none', borderRadius: 10, padding: '11px', color: 'var(--primary-foreground)', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
                {salvandoEntregador ? 'Salvando...' : '+ Adicionar entregador'}
              </button>
            </div>
          </div>
        )}
        {/* ABA FINANCEIRO */}
        {aba === 'financeiro' && abasEstado.financeiro === 'pronto' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {avisoPedidos}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 14, padding: '12px 10px' }}>
                <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, margin: '0 0 4px', letterSpacing: 0.5 }}>Entradas</p>
                <p style={{ color: 'var(--success)', fontSize: 15, fontWeight: 800, margin: 0 }}>{pedidosEstado === 'pronto' ? `${reais(faturamentoMes)}` : '—'}</p>
              </div>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 14, padding: '12px 10px' }}>
                <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, margin: '0 0 4px', letterSpacing: 0.5 }}>Custos</p>
                <p style={{ color: 'var(--danger)', fontSize: 15, fontWeight: 800, margin: 0 }}>{reais(custos.reduce((s, c) => s + c.valor, 0))}</p>
              </div>
              <div style={{ background: 'var(--surface)', border: `1px solid ${faturamentoMes - custos.reduce((s, c) => s + c.valor, 0) >= 0 ? 'color-mix(in srgb, var(--success) 19%, transparent)' : 'color-mix(in srgb, var(--danger) 19%, transparent)'}`, borderRadius: 14, padding: '12px 10px' }}>
                <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, margin: '0 0 4px', letterSpacing: 0.5 }}>Lucro</p>
                <p style={{ color: faturamentoMes - custos.reduce((s, c) => s + c.valor, 0) >= 0 ? 'var(--success)' : 'var(--danger)', fontSize: 15, fontWeight: 800, margin: 0 }}>{pedidosEstado === 'pronto' ? `${reais((faturamentoMes - custos.reduce((s, c) => s + c.valor, 0)))}` : '—'}</p>
              </div>
            </div>

            {mesFechado && (
              <div style={{ background: 'color-mix(in srgb, var(--success-soft) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 19%, transparent)', borderRadius: 14, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <p style={{ color: 'var(--success)', fontSize: 13, fontWeight: 700, margin: 0 }}>Mês fechado pelo contador. Dá para ver, mas não para mudar.</p>
              </div>
            )}

            {!mesFechado && (
              <>
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={async e => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  setAnalisandoNota(true)
                  try {
                    const base64 = await new Promise<string>((resolve, reject) => {
                      const reader = new FileReader()
                      reader.onload = () => resolve((reader.result as string).split(',')[1])
                      reader.onerror = reject
                      reader.readAsDataURL(file)
                    })
                    const res = await fetch('/api/analisar-nota', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base64, mimeType: file.type }) })
                    const d = await res.json()
                    if (d.descricao) setNovoDescricao(d.descricao)
                    if (d.valor) setNovoValor(String(d.valor))
                    if (d.categoria) setNovaCategoria(d.categoria)
                    msg('Nota reconhecida!')
                  } catch { msg('Não consegui ler a nota.') }
                  setAnalisandoNota(false)
                }} />

                <button onClick={() => cameraRef.current?.click()} disabled={analisandoNota} style={{ width: '100%', background: analisandoNota ? 'var(--surface-secondary)' : 'var(--success-soft)', border: `2px dashed ${analisandoNota ? 'var(--surface-elevated)' : 'color-mix(in srgb, var(--success) 31%, transparent)'}`, borderRadius: 16, padding: '24px 16px', cursor: analisandoNota ? 'not-allowed' : 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                  <div style={{ width: 60, height: 60, borderRadius: '50%', background: analisandoNota ? 'var(--surface-secondary)' : 'color-mix(in srgb, var(--success) 13%, transparent)', border: `2px solid ${analisandoNota ? 'var(--surface-elevated)' : 'color-mix(in srgb, var(--success) 25%, transparent)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26 }}>
                    {analisandoNota ? '...' : <Camera size={26} color="var(--success)" aria-hidden="true" />}
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <p style={{ color: analisandoNota ? 'var(--foreground-secondary)' : 'var(--success)', fontSize: 15, fontWeight: 700, margin: 0 }}>{analisandoNota ? 'Lendo a nota...' : 'Fotografar nota fiscal'}</p>
                    <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: '4px 0 0' }}>O sistema lê a foto e preenche para você</p>
                  </div>
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ flex: 1, height: 1, background: 'var(--surface-secondary)' }} />
                  <span style={{ color: 'var(--foreground-secondary)', fontSize: 12 }}>ou escreva você</span>
                  <div style={{ flex: 1, height: 1, background: 'var(--surface-secondary)' }} />
                </div>

                <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 16, padding: 16 }}>
                  <input placeholder="O que foi comprado" value={novoDescricao} onChange={e => setNovoDescricao(e.target.value)} style={{ ...inp, marginBottom: 8 }} />
                  <input placeholder="Valor (R$)" value={novoValor} onChange={e => setNovoValor(e.target.value)} style={{ ...inp, marginBottom: 10 }} />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                    {CATEGORIAS_FIN.map(cat => (
                      <button key={cat.key} onClick={() => setNovaCategoria(cat.key)} style={{ padding: '5px 10px', borderRadius: 20, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: novaCategoria === cat.key ? cat.cor : 'var(--surface-secondary)', color: novaCategoria === cat.key ? 'var(--background)' : 'var(--foreground)' }}>
                        {cat.label}
                      </button>
                    ))}
                  </div>
                  <button onClick={async () => {
                    if (!novoDescricao.trim() || !novoValor.trim()) return
                    setSalvandoCusto(true)
                    const res = await fetch('/api/financeiro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ descricao: novoDescricao.trim(), valor: parseFloat(novoValor.replace(',', '.')), categoria: novaCategoria }) })
                    const d = await res.json()
                    if (d.ok) { setCustos(prev => [...prev, d.custo]); setNovoDescricao(''); setNovoValor(''); msg('Custo adicionado!') }
                    setSalvandoCusto(false)
                  }} disabled={salvandoCusto} style={{ width: '100%', background: salvandoCusto ? 'var(--surface-secondary)' : 'var(--success)', border: 'none', borderRadius: 12, padding: '13px', color: salvandoCusto ? 'var(--foreground-secondary)' : 'var(--on-success)', fontSize: 14, fontWeight: 700, cursor: salvandoCusto ? 'not-allowed' : 'pointer' }}>
                    {salvandoCusto ? 'Salvando...' : 'Adicionar custo'}
                  </button>
                </div>
              </>
            )}

            {custos.length > 0 && (
              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 16, padding: 16 }}>
                <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 700, letterSpacing: 0.5, margin: '0 0 12px' }}>Custos de {mesLabel}</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {custos.slice().reverse().map(c => {
                    const cat = CATEGORIAS_FIN.find(cat => cat.key === c.categoria)
                    const estaEditando = editandoCusto === c.id
                    return (
                      <div key={c.id} style={{ background: 'var(--surface)', borderRadius: 12, padding: '10px 12px' }}>
                        {estaEditando ? (
                          <div>
                            <input value={editDescricao} onChange={e => setEditDescricao(e.target.value)} style={{ ...inp, marginBottom: 6 }} />
                            <input value={editValor} onChange={e => setEditValor(e.target.value)} style={{ ...inp, marginBottom: 8 }} />
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                              {CATEGORIAS_FIN.map(cat => (
                                <button key={cat.key} onClick={() => setEditCategoria(cat.key)} style={{ padding: '3px 8px', borderRadius: 20, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: editCategoria === cat.key ? cat.cor : 'var(--surface-secondary)', color: editCategoria === cat.key ? 'var(--background)' : 'var(--foreground)' }}>{cat.label}</button>
                              ))}
                            </div>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button onClick={async () => {
                                const res = await fetch('/api/financeiro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, descricao: editDescricao, valor: parseFloat(editValor.replace(',', '.')), categoria: editCategoria, mes: mesAtual }) })
                                if (res.ok) { setCustos(prev => prev.map(x => x.id === c.id ? { ...x, descricao: editDescricao, valor: parseFloat(editValor.replace(',', '.')), categoria: editCategoria } : x)); setEditandoCusto(null); msg('Atualizado!') }
                              }} style={{ flex: 1, background: 'var(--success)', border: 'none', borderRadius: 8, padding: '9px', color: 'var(--foreground)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Salvar</button>
                              <button onClick={() => setEditandoCusto(null)} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', borderRadius: 8, padding: '9px 14px', color: 'var(--foreground-secondary)', fontSize: 12, cursor: 'pointer' }}>Cancelar</button>
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div style={{ flex: 1 }}>
                              <p style={{ color: 'var(--foreground)', fontSize: 13, fontWeight: 600, margin: 0 }}>{c.descricao}</p>
                              <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: '2px 0 0' }}>{cat?.label} · {c.data}</p>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ color: 'var(--danger)', fontSize: 13, fontWeight: 700 }}>{reais(c.valor)}</span>
                              {!mesFechado && (
                                <>
                                  <button onClick={() => { setEditandoCusto(c.id); setEditDescricao(c.descricao); setEditValor(String(c.valor)); setEditCategoria(c.categoria) }} style={{ background: 'none', border: 'none', color: 'var(--foreground-secondary)', cursor: 'pointer', fontSize: 13, minHeight: 44, padding: '0 6px' }}>Editar</button>
                                  <button onClick={async () => {
                                    await fetch('/api/financeiro', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, mes: mesAtual }) })
                                    setCustos(prev => prev.filter(x => x.id !== c.id))
                                    msg('Removido!')
                                  }} style={{ background: 'none', border: 'none', color: 'var(--foreground-secondary)', cursor: 'pointer', fontSize: 13, minHeight: 44, padding: '0 6px' }}>Excluir</button>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ABA DEV */}
        {aba === 'financeiro' && abasEstado.financeiro === 'pronto' && pedidosEstado === 'pronto' && pedidos.filter(p => p.status === 'entregue' && p.entregador).length > 0 && (() => {
          const entregasFeitas = pedidos.filter(p => p.status === 'entregue' && p.entregador)
          const porEntregador: Record<string, { nome: string; entregas: Pedido[] }> = {}
          entregasFeitas.forEach(p => {
            if (!p.entregador) return
            const id = p.entregador.id
            if (!porEntregador[id]) porEntregador[id] = { nome: p.entregador.nome, entregas: [] }
            porEntregador[id].entregas.push(p)
          })
          return (
            <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 16, padding: 16, marginTop: 8 }}>
              <p style={{ color: 'var(--brand-text)', fontSize: 12, fontWeight: 900, letterSpacing: 1, margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 6 }}><Banknote size={14} aria-hidden="true" /> Quanto pagar aos entregadores</p>
              {Object.values(porEntregador).map(({ nome, entregas }) => {
                const total = entregas.reduce((s, p) => s + (p.taxaEntrega || 0), 0)
                const porBairro: Record<string, { count: number; taxa: number }> = {}
                entregas.forEach(p => {
                  const b = p.bairro || 'Sem bairro'
                  if (!porBairro[b]) porBairro[b] = { count: 0, taxa: p.taxaEntrega || 0 }
                  porBairro[b].count++
                })
                return (
                  <div key={nome} style={{ background: 'var(--surface)', borderRadius: 12, padding: 14, marginBottom: 10, border: '1px solid var(--surface-secondary)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <div>
                        <p style={{ color: 'var(--foreground)', fontSize: 15, fontWeight: 900, margin: 0 }}>{nome}</p>
                        <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 600, margin: '2px 0 0' }}>{entregas.length} entrega{entregas.length > 1 ? 's' : ''}</p>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ color: 'var(--success)', fontSize: 20, fontWeight: 900, margin: 0 }}>{reais(total)}</p>
                        <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, fontWeight: 600, margin: '2px 0 0' }}>para pagar</p>
                      </div>
                    </div>
                    <div style={{ borderTop: '1px solid var(--surface-secondary)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {Object.entries(porBairro).map(([bairro, { count, taxa }]) => (
                        <div key={bairro} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ color: 'var(--brand-text)', fontSize: 12, fontWeight: 800 }}>{count}×</span>
                            <span style={{ color: 'var(--foreground-secondary)', fontSize: 13, fontWeight: 600 }}>{bairro}</span>
                          </div>
                          <span style={{ color: 'var(--brand-text)', fontSize: 13, fontWeight: 700 }}>{reais((count * taxa))}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })()}

        {aba === 'dev' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={card}>
              <p style={sectionTitle}>Precisa de ajuda?</p>
              <p style={{ color: 'var(--foreground-secondary)', fontSize: 12, margin: '0 0 12px' }}>Fale com a Ominix, que cuida do sistema.</p>
              <button onClick={() => window.open('https://wa.me/5599974000691?text=Ola! Preciso de suporte com o ChefeBot.', '_blank')} style={{ width: '100%', background: 'var(--success-soft)', border: '1px solid color-mix(in srgb, var(--success) 15%, transparent)', borderRadius: 10, padding: '13px', color: 'var(--success)', fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 8 }}>
                Falar com suporte no WhatsApp
              </button>
            </div>

            {getUserInfo()?.role === 'dev' && (
              <div style={card}>
                <p style={sectionTitle}>Para desenvolvedores</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button onClick={() => router.push('/dev')} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--foreground)', borderRadius: 10, padding: '12px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 600, textAlign: 'left' }}>Abrir a Área Dev</button>
                  <button onClick={() => router.push('/relatorios')} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--foreground)', borderRadius: 10, padding: '12px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 600, textAlign: 'left' }}>Relatórios</button>
                </div>
              </div>
            )}

            <div style={card}>
              <p style={sectionTitle}>Recomeçar a conversa do robô</p>
              <label style={{ color: 'var(--foreground-secondary)', fontSize: 12, display: 'block', marginBottom: 6 }}>O robô travou com um cliente? Escreva o telefone dele com 55 e o DDD. Se alguém da equipe assumiu a conversa, o robô volta a responder.</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input id="reset-phone" placeholder="5599999999999" style={{ ...inp, flex: 1 }} />
                <button onClick={async () => {
                  const phone = (document.getElementById('reset-phone') as HTMLInputElement)?.value
                  if (!phone) return
                  const res = await fetch('/api/reset-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) })
                  if (res.ok) msg('Conversa recomeçada!')
                  else msg('Erro ao recomeçar a conversa.')
                }} style={{ background: 'var(--primary)', border: 'none', color: 'var(--primary-foreground)', borderRadius: 10, padding: '10px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>
                  Recomeçar
                </button>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* Navegacao inferior */}
      <div className="cb-admin-bottomnav" style={{ position: 'fixed', bottom: 0, right: 0, background: 'var(--surface)', borderTop: '1px solid var(--border)', padding: '10px 0', paddingBottom: 'calc(env(safe-area-inset-bottom) + 10px)', zIndex: 100 }}>
        {ABA_TABS.map(({ key, Icon, label }) => (
          <button key={key} onClick={() => abrirAba(key)} style={{ flex: 1, background: 'none', border: 'none', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, padding: '6px 0', minHeight: 48, fontFamily: "'Archivo', sans-serif" }}>
            <Icon size={20} color={aba === key ? 'var(--foreground)' : 'var(--foreground-secondary)'} aria-hidden="true" />
            <span style={{ fontSize: 12, color: aba === key ? 'var(--text-primary)' : 'var(--foreground-secondary)', fontWeight: aba === key ? 700 : 400 }}>{label}</span>
            {aba === key && <div style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--primary)' }} />}
          </button>
        ))}
      </div>
    </div>
    </PanelShell>
  )
}
