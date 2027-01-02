'use client'
import { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import PanelShell from '@/components/PanelShell'
import HorarioFuncionamentoForm from '@/components/HorarioFuncionamentoForm'
import { DIAS_EXPEDIENTE_CLIENTE } from '@/lib/expedienteEconomicoCliente'

// O catálogo comercial 2026 é versionado em código. O editor legado fica
// preservado apenas para rollback técnico, nunca exposto como controle ativo.
const EXIBIR_EDITOR_CARDAPIO_LEGADO = false
import ThemeToggle from '@/components/ThemeToggle'
import PontoPizzaria from './PontoPizzaria'
import PagamentoMercadoPago from './PagamentoMercadoPago'
import { previaFicticiaLocalNaUrlAtual } from '@/lib/previaFicticiaLocal'

type Config = {
  nomePizzaria: string
  horaAbertura: number
  minutoAbertura?: number
  horaFechamento: number
  minutoFechamento?: number
  horariosSemana?: Array<{ horaAbertura: number; minutoAbertura?: number; horaFechamento: number; minutoFechamento?: number } | null>
  diasDiferentes?: Array<{ data: string; horario: { horaAbertura: number; minutoAbertura?: number; horaFechamento: number; minutoFechamento?: number } | null }>
  modoEconomicoCliente?: boolean
  diasExpedienteCliente?: number[]
  chavePix: string
  nomeTitularPix: string
  limitePico: number
  whatsappPizzaria: string
  tempoEntregaDelivery: string
  tempoEntregaRetirada: string
  endereco?: string
  // Ponto da pizzaria no mapa: origem da rota até a casa do cliente.
  // Precisa viajar no "Salvar Configurações" para nunca ser apagado.
  enderecoLat?: number
  enderecoLng?: number
}


type ItemCardapio = { name: string; price: number }

// Contrato EXPLÍCITO do que é persistível em POST /api/cardapio — não é o
// mesmo formato do GET (que também traz campos aditivos/somente-leitura:
// catalog, pizzaCatalog, horario, esgotados, esgotadosMetadata). Precisa
// cobrir toda seção que a tela não edita diretamente mas PODE já estar
// customizada no Redis (calzoneFlavors/miniPizzaFlavors/payments/lanches) —
// caso contrário "Salvar Cardápio" (que faz `redis.set` substituindo o
// objeto inteiro) apaga essas seções silenciosamente.
type Cardapio = {
  saltyFlavors: string[]
  sweetFlavors: string[]
  bebidas: ItemCardapio[]
  sucos: ItemCardapio[]
  neighborhoods: { name: string; fee: number }[]
  sizes: { code: string; label: string; price: number }[]
  borders: { label: string; priceSmall: number; priceLarge: number }[]
  calzoneFlavors: string[]
  miniPizzaFlavors: string[]
  payments: string[]
}

const CARDAPIO_PADRAO: Cardapio = {
  saltyFlavors: [], sweetFlavors: [], bebidas: [], sucos: [], neighborhoods: [], sizes: [], borders: [],
  calzoneFlavors: [], miniPizzaFlavors: [], payments: [],
}

const CONFIG_PADRAO: Config = {
  nomePizzaria: 'Chefe da Pizza',
  horaAbertura: 18,
  horaFechamento: 23,
  chavePix: '',
  nomeTitularPix: '',
  limitePico: 0,
  whatsappPizzaria: '',
  tempoEntregaDelivery: '40-60 minutos',
  tempoEntregaRetirada: '20-30 minutos',
}

// WhatsApp guardado só com dígitos; na tela lê formatado (Lucas, 2027-01-02).
function formatarWhatsapp(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 13)
  if (d.length <= 2) return d
  if (d.length <= 4) return `${d.slice(0, 2)} ${d.slice(2)}`
  if (d.length <= 8) return `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4)}`
  if (d.length <= 12) return `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, -4)}-${d.slice(-4)}`
  return `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 9)}-${d.slice(9)}`
}

function getUserRole(): string | null {
  if (typeof document === 'undefined') return null
  try {
    const cookies = document.cookie.split(';')
    for (const c of cookies) {
      const trimmed = c.trim()
      if (trimmed.startsWith('auth-user=')) {
        const raw = trimmed.substring('auth-user='.length)
        let decoded = raw
        try { decoded = decodeURIComponent(raw) } catch { decoded = raw }
        if (decoded.startsWith('%7B')) { try { decoded = decodeURIComponent(decoded) } catch {} }
        const user = JSON.parse(decoded)
        return user?.role ?? null
      }
    }
  } catch { return null }
  return null
}

const FONT = "'Archivo', sans-serif"
const BG = 'var(--background)'
const CARD_BG = 'var(--surface)'
const BORDER = '1px solid var(--border)'
const TEXT = 'var(--foreground)'
const TEXT2 = 'var(--foreground-secondary)'
const ACCENT = 'var(--primary)'

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--background)',
  border: '1px solid var(--surface-secondary)',
  borderRadius: 10,
  padding: '13px 14px',
  color: TEXT,
  fontSize: 16,
  outline: 'none',
  boxSizing: 'border-box',
  minHeight: 50,
  fontFamily: FONT,
}

const labelStyle: React.CSSProperties = {
  color: TEXT2,
  fontSize: 12,
  fontWeight: 700,
  display: 'block',
  marginBottom: 7,
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
}

const btnAdicionar: React.CSSProperties = {
  background: 'var(--danger)',
  border: 'none',
  color: 'var(--foreground)',
  borderRadius: 8,
  padding: '13px 14px',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 700,
  whiteSpace: 'nowrap',
  minHeight: 48,
  fontFamily: FONT,
  flexShrink: 0,
}

const tagStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  background: 'rgba(var(--overlay-rgb), 0.06)',
  border: '1px solid var(--border)',
  borderRadius: 20,
  padding: '6px 12px',
  fontSize: 13,
  color: TEXT,
  maxWidth: '100%',
  overflow: 'hidden',
}

const btnRemoveTag: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: 'var(--danger)',
  cursor: 'pointer',
  fontSize: 16,
  padding: '0 2px',
  lineHeight: 1,
  flexShrink: 0,
  minHeight: 32,
  minWidth: 32,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
}

const btnRemoveRow: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: 'var(--danger)',
  cursor: 'pointer',
  fontSize: 18,
  padding: '0 4px',
  minHeight: 44,
  minWidth: 44,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
}

function SectionCard({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: CARD_BG, border: BORDER, borderRadius: 16, padding: 20, display: 'flex', flexDirection: 'column', gap: 18, ...style }}>
      {children}
    </div>
  )
}

function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  )
}


// Tempo estimado (Lucas, 2027-01-02): de X a Y min grande, -/+ de 5 em 5.
// O texto gravado continua "40-60 minutos": robô e confirmação leem igual.
function lerTempoEstimado(texto: string): [number, number] {
  const numeros = (texto.match(/\d+/g) ?? []).map(Number).filter(n => n > 0)
  if (numeros.length >= 2) return [Math.min(numeros[0], numeros[1]), Math.max(numeros[0], numeros[1])]
  if (numeros.length === 1) return [numeros[0], numeros[0] + 20]
  return [40, 60]
}
function formatarTempoEstimado(de: number, ate: number) {
  return `${de}-${ate} minutos`
}

function TempoEstimado({ titulo, valor, onMudar, quieto = false }: { titulo: string; valor: string; onMudar: (texto: string) => void; quieto?: boolean }) {
  const [de, ate] = lerTempoEstimado(valor)
  // Um controle só: -/+ move a faixa inteira de 5 em 5 (Lucas, 2027-01-02).
  const mover = (passo: number) => {
    const largura = ate - de
    const d = Math.max(5, Math.min(240 - largura, de + passo))
    onMudar(formatarTempoEstimado(d, d + largura))
  }
  const tamanho = quieto ? 36 : 48
  const botao: React.CSSProperties = {
    width: tamanho, height: tamanho, flex: `0 0 ${tamanho}px`, borderRadius: 12, border: BORDER,
    background: 'var(--background)', color: quieto ? TEXT2 : TEXT, fontSize: quieto ? 18 : 22, fontWeight: 850,
    cursor: 'pointer', fontFamily: FONT, lineHeight: 1,
  }
  if (quieto) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 700, color: TEXT2 }}>{titulo}</span>
        <span style={{ fontSize: 15, fontWeight: 800, color: TEXT2, whiteSpace: 'nowrap' }}>{de} a {ate} min</span>
        <button type="button" aria-label={`Diminuir ${titulo.toLowerCase()}`} onClick={() => mover(-5)} style={botao}>−</button>
        <button type="button" aria-label={`Aumentar ${titulo.toLowerCase()}`} onClick={() => mover(5)} style={botao}>+</button>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <button type="button" aria-label={`Diminuir ${titulo.toLowerCase()}`} onClick={() => mover(-5)} style={botao}>−</button>
      <span style={{ fontSize: 30, fontWeight: 850, color: TEXT, letterSpacing: '-0.5px', whiteSpace: 'nowrap' }}>
        {de} a {ate} <span style={{ fontSize: 15, fontWeight: 800, color: TEXT2 }}>min</span>
      </span>
      <button type="button" aria-label={`Aumentar ${titulo.toLowerCase()}`} onClick={() => mover(5)} style={botao}>+</button>
    </div>
  )
}

export default function ConfiguracoesPage() {
  const router = useRouter()
  // Prévia fictícia local/dev (Lucas): ?previa=ficticia abre a tela e o
  // ponto da pizzaria sem login, só para olhar. Em produção é sempre
  // falso: /api/configuracoes continua exigindo login e redirecionando.
  const [previaFicticia] = useState(() => previaFicticiaLocalNaUrlAtual())
  const [origem] = useState(() => typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('de'))
  // Configuração aberta pelo Mais continua DENTRO do Admin (Lucas,
  // 2027-01-02): cabeçalho do Admin e menu de baixo do admin com o
  // Mais selecionado — nunca o shell/menu da atendente. Da atendente
  // (de=/pedidos|/conversas|/cardapio), continua no mundo dela.
  const veioDoAdmin = origem === 'admin-mais' || origem === '/admin' || (previaFicticia && !origem)
  // Voltar para de onde veio: do Mais do admin volta para o Mais
  // (não Painel); da atendente volta para a tela dela.
  const voltar = () => {
    const de = origem
    const papel = getUserRole()
    const donoDeVerdade = previaFicticia || papel === 'admin' || papel === 'dev'
    if (((de === 'admin-mais' || de === '/admin') && donoDeVerdade) || (previaFicticia && !de)) {
      router.push(previaFicticia ? '/admin?previa=ficticia&aba=mais' : '/admin')
      return
    }
    if (de && ['/pedidos', '/conversas', '/cardapio'].includes(de)) {
      router.push(previaFicticia ? `${de}?previa=ficticia` : de)
      return
    }
    router.push(donoDeVerdade ? '/admin' : '/pedidos')
  }
  const irParaAbaAdmin = (aba: string) => {
    const destino = ['painel', 'funcionarios', 'financeiro', 'mais'].includes(aba) ? aba : 'mais'
    router.push(previaFicticia ? `/admin?previa=ficticia&aba=${destino}` : '/admin')
  }
  const [aba, setAba] = useState<'geral' | 'cardapio'>('geral')
  const [config, setConfig] = useState<Config>(CONFIG_PADRAO)
  const [cardapio, setCardapio] = useState<Cardapio>(CARDAPIO_PADRAO)
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  // Separação (Lucas, 2027-01-02): Admin tem tudo; atendente só tempo
  // estimado, horário e ponto. Identidade, Pix e limite são do dono.
  // ?de=admin-mais só diz de onde veio (menu/voltar): NÃO dá poder.
  // Quem manda é o papel real (admin/dev); na prévia fictícia local,
  // vale o mundo escolhido para olhar.
  const ehAdminConfig = previaFicticia ? veioDoAdmin : isAdmin
  const mundoAdmin = veioDoAdmin && ehAdminConfig
  const [novoItem, setNovoItem] = useState('')
  const [novoPreco, setNovoPreco] = useState('')
  const [novoTaxa, setNovoTaxa] = useState('')
  // Correção da regra comercial do Calzone: `true` = "Reaproveitar sabores
  // da Pizza" (modo padrão/aprovado), `false` = usa a lista própria
  // calzoneFlavors. Espelha exatamente `flavorsMode` de
  // menu.lanches[Calzone] (ausente = "pizza") — ver GET /api/cardapio.
  const [calzoneModoPizza, setCalzoneModoPizza] = useState(true)
  const [salvandoCalzoneModo, setSalvandoCalzoneModo] = useState(false)
  const [mensagemCalzoneModo, setMensagemCalzoneModo] = useState('')
  // `lanches` cru (Calzone/Mini-Pizza/Macarronada/etc.), preservado tal como
  // veio de GET /api/cardapio — NUNCA reconstruído campo a campo aqui. Existe
  // só para "Salvar Cardápio" (abaixo) reenviar essa seção junto com o resto:
  // POST /api/cardapio substitui o objeto INTEIRO persistido no Redis: sem
  // isso, salvar qualquer sabor/bebida/bairro apagaria `lanches` (e com ele
  // o flavorsMode do Calzone). Uma única fonte: o próprio alternarCalzoneModo
  // também atualiza este estado, nunca cria um segundo lugar que guarde modo.
  const [lanches, setLanches] = useState<Array<Record<string, unknown>>>([])
  const [horarioLido, setHorarioLido] = useState(false)
  // Salvar só depois de ler o que já está salvo: se o GET falhar, a
  // tela fica com valores padrão e salvar apagaria a config real
  // (nome, WhatsApp, limite, tempos). Travado até recarregar e ler.
  const [configLida, setConfigLida] = useState(false)
  const [cardapioLido, setCardapioLido] = useState(false)
  const [tempoEstado, setTempoEstado] = useState<'' | 'salvando' | 'salvo' | 'erro'>('')
  const tempoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [identidadeEstado, setIdentidadeEstado] = useState<'' | 'salvando' | 'salvo' | 'erro'>('')
  const identidadeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (previaFicticia) {
      // Só olhar: nenhum fetch, nenhum login, nenhum dado real. Salvar
      // fica bloqueado nas funções abaixo e no PontoPizzaria.
      queueMicrotask(() => {
        setConfig({ ...CONFIG_PADRAO, nomePizzaria: 'Chefe da Pizza', whatsappPizzaria: '5598999999999' })
        setCardapio(CARDAPIO_PADRAO)
        setIsAdmin(veioDoAdmin) // prévia: Pix/identidade só no mundo do Admin; salvar bloqueado
        setConfigLida(true)
        setCardapioLido(true)
        setChecking(false)
        setLoading(false)
      })
      return
    }
    queueMicrotask(() => {
      const role = getUserRole()
      const admin = role === 'admin' || role === 'dev'
      setIsAdmin(admin)
      setChecking(false)
    })
    fetch('/api/configuracoes')
      .then(r => {
        if (r.status === 401) { router.push('/login?callbackUrl=/configuracoes'); return null }
        if (!r.ok) throw new Error(`configuracoes ${r.status}`)
        return r.json()
      })
      .then(data => {
        if (!data) return
        if (typeof data !== 'object' || 'error' in data) throw new Error('configuracoes invalida')
        setConfig({ ...CONFIG_PADRAO, ...data })
        setHorarioLido(true)
        setConfigLida(true)
        setLoading(false)
      })
      .catch(err => {
        // Sem leitura, salvar fica travado (configLida falso): nunca
        // gravar o padrão por cima da configuração real da loja.
        console.error('Falha ao carregar configuracoes:', err)
        setLoading(false)
      })
    fetch('/api/cardapio?origem=configuracao')
      .then(r => { if (!r.ok) throw new Error(`cardapio ${r.status}`); return r.json() })
      .then(data => {
        if (!data || typeof data !== 'object' || 'error' in data) throw new Error('cardapio invalido')
        setCardapioLido(true)
        setCardapio({
          saltyFlavors: data.saltyFlavors || [],
          sweetFlavors: data.sweetFlavors || [],
          bebidas: data.bebidas || [],
          sucos: data.sucos || [],
          neighborhoods: data.neighborhoods || [],
          sizes: data.sizes || [],
          borders: data.borders || [],
          // Seções que esta tela não edita diretamente, mas que PODEM já
          // estar customizadas no Redis — precisam sobreviver a "Salvar
          // Cardápio" (POST /api/cardapio substitui o objeto inteiro).
          calzoneFlavors: data.calzoneFlavors || [],
          miniPizzaFlavors: data.miniPizzaFlavors || [],
          payments: data.payments || [],
        })
        const lanchesData: Array<Record<string, unknown>> = Array.isArray(data?.lanches) ? data.lanches : []
        setLanches(lanchesData)
        const calzone = lanchesData.find(l => l.flavorsKey === 'calzoneFlavors')
        setCalzoneModoPizza(!calzone || calzone.flavorsMode !== 'own')
      })
      .catch(err => {
        // Sem leitura, salvar bairros/taxas fica travado: o POST
        // substitui o objeto inteiro e apagaria o cardápio real.
        console.error('Falha ao carregar cardapio:', err)
      })
  }, [router, previaFicticia, veioDoAdmin])

  function showMsg(msg: string) {
    setMensagem(msg)
    setTimeout(() => setMensagem(''), 3000)
  }

  const salvar = async () => {
    if (previaFicticia) return // trava interna: prévia não grava, sem aviso na tela
    if (!configLida) { showMsg('Não consegui ler a configuração salva. Recarregue a página para salvar.'); return }
    setSalvando(true)
    try {
      const res = await fetch('/api/configuracoes', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        // O horário tem botão próprio: este salvamento nunca o regrava.
        body: JSON.stringify({ ...config, horaAbertura: undefined, minutoAbertura: undefined, horaFechamento: undefined, minutoFechamento: undefined, horariosSemana: undefined, diasDiferentes: undefined, enderecoLat: undefined, enderecoLng: undefined }) })
      if (res.ok) showMsg('Configurações salvas ✓')
      else showMsg('Não salvou. Tente de novo.')
    } catch { showMsg('Não salvou. Tente de novo.') }
    setSalvando(false)
  }


  // Tempo estimado salva sozinho (Lucas, 2027-01-02), igual ao horário:
  // PATCH parcial só com os dois tempos, sem regravar o resto da tela.
  const mudarTempoEstimado = (campo: 'tempoEntregaDelivery' | 'tempoEntregaRetirada', texto: string) => {
    if (!previaFicticia && !configLida) { setTempoEstado('erro'); return }
    const tempos = {
      tempoEntregaDelivery: campo === 'tempoEntregaDelivery' ? texto : config.tempoEntregaDelivery,
      tempoEntregaRetirada: campo === 'tempoEntregaRetirada' ? texto : config.tempoEntregaRetirada,
    }
    setConfig(prev => ({ ...prev, ...tempos }))
    if (previaFicticia) return
    setTempoEstado('salvando')
    if (tempoTimer.current) clearTimeout(tempoTimer.current)
    tempoTimer.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/configuracoes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tempos) })
        setTempoEstado(res.ok ? 'salvo' : 'erro')
      } catch { setTempoEstado('erro') }
    }, 600)
  }

  // Identidade salva sozinha (Lucas, 2027-01-02), igual horário/tempo:
  // PATCH parcial só com nome e WhatsApp, sem regravar o resto da tela.
  const mudarIdentidade = (campo: 'nomePizzaria' | 'whatsappPizzaria', valor: string) => {
    if (!previaFicticia && !configLida) { setIdentidadeEstado('erro'); return }
    const identidade = {
      nomePizzaria: campo === 'nomePizzaria' ? valor : config.nomePizzaria,
      whatsappPizzaria: campo === 'whatsappPizzaria' ? valor.replace(/\D/g, '').slice(0, 13) : config.whatsappPizzaria,
    }
    setConfig(prev => ({ ...prev, ...identidade }))
    if (previaFicticia) return
    if (!identidade.nomePizzaria.trim()) { setIdentidadeEstado('erro'); return }
    setIdentidadeEstado('salvando')
    if (identidadeTimer.current) clearTimeout(identidadeTimer.current)
    identidadeTimer.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/configuracoes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(identidade) })
        setIdentidadeEstado(res.ok ? 'salvo' : 'erro')
      } catch { setIdentidadeEstado('erro') }
    }, 600)
  }

  const alternarCalzoneModo = async () => {
    if (previaFicticia) return
    if (!cardapioLido) { setMensagemCalzoneModo('❌ Não consegui ler o cardápio salvo. Recarregue a página.'); return }
    const novoModo = calzoneModoPizza ? 'own' : 'pizza'
    setSalvandoCalzoneModo(true)
    setMensagemCalzoneModo('')
    try {
      const res = await fetch('/api/cardapio/calzone-flavors-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modo: novoModo }),
      })
      if (res.ok) {
        setCalzoneModoPizza(novoModo === 'pizza')
        // Mantém `lanches` (usado por "Salvar Cardápio" abaixo) em dia com o
        // que acabou de ser persistido — uma única fonte, nunca duas
        // decisões independentes sobre o modo do Calzone.
        setLanches(prev => prev.map(l => (l.flavorsKey === 'calzoneFlavors' ? { ...l, flavorsMode: novoModo } : l)))
        setMensagemCalzoneModo('✅ Configuração do Calzone salva!')
      } else {
        setMensagemCalzoneModo('❌ Erro ao salvar.')
      }
    } catch {
      setMensagemCalzoneModo('❌ Erro ao salvar.')
    }
    setSalvandoCalzoneModo(false)
    setTimeout(() => setMensagemCalzoneModo(''), 3000)
  }

  const salvarCardapio = async () => {
    if (previaFicticia) return // trava interna: prévia não grava, sem aviso na tela
    if (!cardapioLido) { showMsg('Não consegui ler o cardápio salvo. Recarregue a página para salvar.'); return }
    setSalvando(true)
    try {
      // `cardapio` já é o contrato explícito persistível (tipo `Cardapio`,
      // acima) — inclui calzoneFlavors/miniPizzaFlavors/payments mesmo sem
      // esta tela os editar diretamente, e `lanches` (com o flavorsMode do
      // Calzone sempre em dia, ver alternarCalzoneModo). POST /api/cardapio
      // substitui o objeto INTEIRO persistido no Redis: qualquer seção
      // persistível ausente daqui seria apagada. Nunca envia os campos
      // aditivos/somente-leitura do GET (catalog, pizzaCatalog, horario,
      // esgotados, esgotadosMetadata) — esses não são deste contrato.
      const res = await fetch('/api/cardapio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...cardapio, lanches }) })
      if (res.ok) showMsg('✅ Cardápio salvo!')
      else showMsg('❌ Erro ao salvar.')
    } catch { showMsg('❌ Erro ao salvar.') }
    setSalvando(false)
  }

  const removerSabor = (tipo: 'saltyFlavors' | 'sweetFlavors', idx: number) =>
    setCardapio(prev => ({ ...prev, [tipo]: prev[tipo].filter((_, i) => i !== idx) }))

  const adicionarSabor = (tipo: 'saltyFlavors' | 'sweetFlavors') => {
    if (!novoItem.trim()) return
    setCardapio(prev => ({ ...prev, [tipo]: [...prev[tipo], novoItem.trim()] }))
    setNovoItem('')
  }

  const removerBebida = (tipo: 'bebidas' | 'sucos', idx: number) =>
    setCardapio(prev => ({ ...prev, [tipo]: prev[tipo].filter((_, i) => i !== idx) }))

  // Trava síncrona (ref, não state): dois cliques rápidos no mesmo "+ Add"
  // usam o mesmo closure de novoItem/novoPreco, então sem essa trava os dois
  // passariam pelo `if` e cada um chamaria setCardapio, adicionando o mesmo
  // item duas vezes a partir de um único clique duplo.
  const adicionandoBebidaRef = useRef(false)

  const adicionarBebida = (tipo: 'bebidas' | 'sucos') => {
    if (adicionandoBebidaRef.current) return
    if (!novoItem.trim() || !novoPreco.trim()) return
    adicionandoBebidaRef.current = true
    setCardapio(prev => ({ ...prev, [tipo]: [...prev[tipo], { name: novoItem.trim(), price: parseFloat(novoPreco) }] }))
    setNovoItem(''); setNovoPreco('')
    setTimeout(() => { adicionandoBebidaRef.current = false }, 400)
  }

  const removerBairro = (idx: number) =>
    setCardapio(prev => ({ ...prev, neighborhoods: prev.neighborhoods.filter((_, i) => i !== idx) }))

  const adicionarBairro = () => {
    if (!novoItem.trim() || !novoTaxa.trim()) return
    setCardapio(prev => ({ ...prev, neighborhoods: [...prev.neighborhoods, { name: novoItem.trim(), fee: parseFloat(novoTaxa) }] }))
    setNovoItem(''); setNovoTaxa('')
  }

  if (checking || loading) return (
    <div style={{ minHeight: '100svh', background: BG, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT }}>
      <p style={{ color: TEXT2 }}>Carregando...</p>
    </div>
  )

  return (
    <PanelShell showGestaoNav menuAdmin={mundoAdmin} adminAba={mundoAdmin ? 'mais' : undefined} onAdminAba={mundoAdmin ? irParaAbaAdmin : undefined}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800;900&display=swap');`}</style>
      <div style={{ minHeight: '100svh', background: BG, fontFamily: FONT, overflowX: 'hidden' }}>

        {/* Sticky Header com safe area */}
        <div style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          background: 'var(--surface)',
          borderBottom: '1px solid var(--surface-secondary)',
          paddingTop: 'calc(env(safe-area-inset-top) + 14px)',
          paddingBottom: 14,
          paddingLeft: 16,
          paddingRight: 16,
        }}>
          <div style={{ maxWidth: 680, display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              onClick={voltar}
              style={{ background: 'rgba(var(--overlay-rgb), 0.06)', border: BORDER, color: TEXT2, borderRadius: 10, padding: '10px 14px', cursor: 'pointer', fontSize: 14, minHeight: 48, fontFamily: FONT, fontWeight: 700, flexShrink: 0 }}
            >←</button>
            {mundoAdmin && (
              // Cabeçalho do Admin, igual ao da tela do dono: logo
              // verdadeira 52×52 ao lado de Área do dono / Admin.
              <img src="/logo-chefe-da-pizza.jpg" alt="Logo da Chefe da Pizza" width={52} height={52} style={{ width: 52, height: 52, flex: '0 0 52px', display: 'block', borderRadius: 14, objectFit: 'cover' }} />
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              {mundoAdmin ? (
                <>
                  <p style={{ color: TEXT2, fontSize: 11, fontWeight: 850, margin: 0, textTransform: 'uppercase', letterSpacing: '0.6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Área do dono · Admin</p>
                  <h1 style={{ color: TEXT, fontSize: 20, fontWeight: 900, margin: '2px 0 0', letterSpacing: '-0.3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Configuração da loja</h1>
                </>
              ) : (
                <>
                  <h1 style={{ color: TEXT, fontSize: 20, fontWeight: 900, margin: 0, letterSpacing: '-0.3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{previaFicticia ? 'Configuração da loja' : 'Configurações'}</h1>
                  <p style={{ color: TEXT2, fontSize: 11, fontWeight: 700, margin: '2px 0 0', textTransform: 'uppercase', letterSpacing: '0.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>ChefeBot · Alto Alegre</p>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Conteúdo rolável */}
        <div style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 32px)', paddingLeft: 16, paddingRight: 16, paddingTop: 16 }}>
          <div style={{ maxWidth: 680 }}>

            {/* Sem botão de engrenagem (Lucas, 2027-01-02): aba
                única na prévia, engrenagem só repetia o título. A tela
                abre direto no conteúdo, nos dois mundos. Bairros/taxas
                (uso real) ficam num botão quieto no fim do conteúdo. */}
            {/* ── CONTEÚDO DA CONFIGURAÇÃO ── */}
            {aba === 'geral' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Horário */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Horário de Funcionamento</span>
                  </div>
                  {previaFicticia || horarioLido
                    ? <HorarioFuncionamentoForm salvo={config} previaFicticia={previaFicticia} onSalvo={horario => setConfig(prev => ({ ...prev, ...horario }))} />
                    : <p role="alert" style={{ margin: 0, color: TEXT2, fontSize: 13 }}>Não consegui ler o horário salvo. Recarregue a página para alterar.</p>}
                  {!previaFicticia && (<div style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: TEXT, fontWeight: 800 }}>
                      <input type="checkbox" checked={config.modoEconomicoCliente === true}
                        onChange={e => setConfig(prev => ({ ...prev, modoEconomicoCliente: e.target.checked }))} />
                      Modo econômico do link do cliente
                    </label>
                    {config.modoEconomicoCliente && (
                      <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
                        <legend style={{ color: TEXT2, fontSize: 13, marginBottom: 8 }}>Dias de expediente</legend>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {DIAS_EXPEDIENTE_CLIENTE.map((rotulo, dia) => {
                            const dias = config.diasExpedienteCliente ?? DIAS_EXPEDIENTE_CLIENTE.map((_, i) => i)
                            const marcado = dias.includes(dia)
                            return <button key={dia} type="button" aria-pressed={marcado} disabled={marcado && dias.length === 1}
                              onClick={() => setConfig(prev => ({ ...prev, diasExpedienteCliente: marcado ? dias.filter(d => d !== dia) : [...dias, dia].sort((a, b) => a - b) }))}
                              style={{ minHeight: 44, minWidth: 42, padding: 6, border: '1px solid var(--border)', borderRadius: 10, background: marcado ? 'var(--primary)' : 'var(--surface)', color: marcado ? 'var(--primary-foreground)' : TEXT }}>
                              {rotulo}
                            </button>
                          })}
                        </div>
                        <p style={{ color: TEXT2, fontSize: 12, margin: '8px 0 0' }}>Fora desses dias e horários, o cardápio para as consultas automáticas. Pedidos e atendimento não mudam.</p>
                      </fieldset>
                    )}
                  </div>)}
                </SectionCard>


                {/* Acesso ao emissor fiscal pelo painel de administrador */}
                {ehAdminConfig && (previaFicticia || getUserRole() === 'admin') && (
                  <SectionCard>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span aria-hidden="true" style={{ fontSize: 23 }}>📄</span>
                      <div>
                        <strong style={{ display: 'block', fontSize: 15, color: TEXT }}>Nota fiscal da pizzaria</strong>
                        <span style={{ display: 'block', fontSize: 12, color: TEXT2, lineHeight: 1.5 }}>
                          Configure o emissor do ChefeBot e acompanhe o que falta para emitir.
                        </span>
                      </div>
                    </div>
                    <button type="button" onClick={() => { if (previaFicticia) router.push('/configuracoes/nota-fiscal?previa=ficticia&de=admin-mais'); else router.push('/configuracoes/nota-fiscal'); }}
                      style={{ minHeight: 48, borderRadius: 12, background: ACCENT,
                        color: 'var(--primary-foreground)', border: 'none',
                        fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: FONT }}>
                      Configurar nota fiscal
                    </button>
                  </SectionCard>
                )}

                {/* Aparência: tema do aparelho, não é da loja — fora da prévia do dono */}
                {!previaFicticia && (<SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🎨</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px' }}>Aparência</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0 }}>
                      <p style={{ color: TEXT, fontSize: 14, fontWeight: 700, margin: 0 }}>Tema do painel</p>
                      <p style={{ color: TEXT2, fontSize: 12, fontWeight: 600, margin: '2px 0 0' }}>Claro é o padrão. Escuro fica salvo só neste dispositivo.</p>
                    </div>
                    <ThemeToggle />
                  </div>
                </SectionCard>)}

                {/* Identidade: só do dono (Lucas) */}
                {ehAdminConfig && (<SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <img src="/logo-chefe-da-pizza.jpg" alt="Logo da pizzaria" width={56} height={56} style={{ width: 56, height: 56, flex: '0 0 56px', display: 'block', borderRadius: 14, objectFit: 'cover' }} />
                    <div style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px' }}>Identidade</span>
                      <span style={{ display: 'block', fontSize: 15, fontWeight: 800, color: TEXT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{config.nomePizzaria || 'Nome da pizzaria'}</span>
                    </div>
                  </div>
                  <FieldGroup label="Nome da pizzaria">
                    <input
                      type="text"
                      value={config.nomePizzaria}
                      onChange={e => mudarIdentidade('nomePizzaria', e.target.value)}
                      style={inputStyle}
                      placeholder="Ex: Chefe da Pizza"
                      autoComplete="organization"
                    />
                  </FieldGroup>
                  <FieldGroup label="WhatsApp">
                    <input
                      type="tel"
                      inputMode="tel"
                      value={formatarWhatsapp(config.whatsappPizzaria)}
                      onChange={e => mudarIdentidade('whatsappPizzaria', e.target.value)}
                      style={inputStyle}
                      placeholder="55 98 99999-9999"
                      autoComplete="tel"
                    />
                  </FieldGroup>
                  {!previaFicticia && identidadeEstado !== '' && (
                    <p style={{ color: 'var(--foreground-muted)', fontSize: 11, fontWeight: 700, margin: 0 }}>
                      {identidadeEstado === 'salvando' ? 'Salvando…' : identidadeEstado === 'salvo' ? 'Salvo ✓' : 'Não salvou — confira o nome e o WhatsApp'}
                    </p>
                  )}
                </SectionCard>)}

                {/* Ponto da pizzaria no mapa (atendente marca uma vez) */}
                <SectionCard>
                  <PontoPizzaria
                    config={config}
                    previaFicticia={previaFicticia}
                    onSalvo={ponto => setConfig(prev => ({ ...prev, ...ponto }))}
                  />
                </SectionCard>

                {/* Tempo de entrega */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Tempo Estimado de Entrega</span>
                  </div>
                  <TempoEstimado titulo="Delivery" valor={config.tempoEntregaDelivery}
                    onMudar={texto => mudarTempoEstimado('tempoEntregaDelivery', texto)} />
                  <TempoEstimado titulo="Retirada na loja" quieto valor={config.tempoEntregaRetirada}
                    onMudar={texto => mudarTempoEstimado('tempoEntregaRetirada', texto)} />
                  {!previaFicticia && tempoEstado !== '' && (
                    <p style={{ color: 'var(--foreground-muted)', fontSize: 11, fontWeight: 700, margin: 0 }}>
                      {tempoEstado === 'salvando' ? 'Salvando…' : tempoEstado === 'salvo' ? 'Salvo ✓' : 'Não salvou, mexa de novo'}
                    </p>
                  )}
                </SectionCard>

                {/* Pagamento: Pix automático Mercado Pago, só Admin.
                    Pix manual eliminado (Lucas, 2027-01-02): não é usado. */}
                {ehAdminConfig && (
                  <SectionCard>
                    <PagamentoMercadoPago previaFicticia={previaFicticia} limitePico={config.limitePico}
                      onLimitePico={valor => setConfig(prev => ({ ...prev, limitePico: valor }))} />
                  </SectionCard>
                )}

                {/* Fidelidade não existe no momento (Lucas, 2027-01-02): fora da atendente e do Admin. */}

                {/* Botão essencial de hoje (Lucas, 2027-01-02): fica, limpo e sólido. */}
                {!previaFicticia && !configLida && (
                  <p role="alert" style={{ margin: 0, color: TEXT2, fontSize: 13, textAlign: 'center' }}>Não consegui ler a configuração salva. Recarregue a página para salvar — assim nada é apagado.</p>
                )}
                <button
                  type="button"
                  onClick={salvar}
                  disabled={salvando || !configLida}
                  style={{ width: '100%', height: 56, background: 'var(--primary)', border: 'none', borderRadius: 14, color: 'var(--primary-foreground)', fontSize: 16, fontWeight: 900, cursor: salvando || !configLida ? 'not-allowed' : 'pointer', fontFamily: FONT, letterSpacing: '-0.2px', opacity: salvando || !configLida ? 0.6 : 1 }}
                >
                  {salvando ? 'Salvando…' : 'Salvar Configurações'}
                </button>

                {mensagem && (
                  <div style={{ textAlign: 'center', padding: '12px 16px', background: mensagem.includes('✓') ? 'color-mix(in srgb, var(--success) 10%, transparent)' : 'color-mix(in srgb, var(--danger) 10%, transparent)', border: `1px solid ${mensagem.includes('✓') ? 'color-mix(in srgb, var(--success) 30%, transparent)' : 'color-mix(in srgb, var(--danger) 30%, transparent)'}`, borderRadius: 12 }}>
                    <p style={{ color: mensagem.includes('✓') ? 'var(--success)' : 'var(--danger)', fontWeight: 800, fontSize: 14, margin: 0 }}>{mensagem}</p>
                  </div>
                )}
                {!previaFicticia && (
                  <button type="button" onClick={() => setAba('cardapio')}
                    style={{ width: '100%', minHeight: 52, background: 'var(--surface)', border: BORDER, borderRadius: 14, color: TEXT, fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: FONT }}>
                    Bairros e taxas de entrega ›
                  </button>
                )}
              </div>
            )}

            {/* ── BAIRROS E TAXAS (uso real, sem aba) ── */}
            {aba === 'cardapio' && !previaFicticia && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <button type="button" onClick={() => setAba('geral')}
                  style={{ alignSelf: 'flex-start', minHeight: 48, padding: '10px 14px', background: 'var(--surface)', border: BORDER, borderRadius: 12, color: TEXT, fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: FONT }}>
                  ← Voltar para configuração
                </button>

                {/* Aviso (cardápio oficial 2026): os campos abaixo (sabores,
                    tamanhos, bordas, bebidas, sucos) são o cardápio LEGADO,
                    gravado no Redis — só entram em vigor quando o cardápio
                    oficial (código, @/lib/catalog/officialMenu2026) não
                    carrega (fallback). Preço/produto/sabor reais que o
                    cliente vê e paga vêm sempre do catálogo oficial em
                    código; editar um preço aqui NÃO altera o preço oficial
                    cobrado. Só Disponibilidade/Esgotados (painel do
                    cardápio) afeta o catálogo oficial em tempo real. */}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, background: 'color-mix(in srgb, var(--warning, orange) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--warning, orange) 40%, transparent)', borderRadius: 12, padding: '12px 14px' }}>
                  <span style={{ fontSize: 18, flexShrink: 0 }}>⚠️</span>
                  <div style={{ fontSize: 12.5, color: TEXT, lineHeight: 1.5 }}>
                    <strong>Produtos e preços oficiais são protegidos.</strong> O cardápio comercial 2026 é versionado e não pode ser alterado nesta tela. Aqui você edita somente bairros e taxas de entrega. Para tirar um item de venda, use Disponibilidade/Esgotados no painel do cardápio.
                  </div>
                </div>

                {EXIBIR_EDITOR_CARDAPIO_LEGADO && <>
                {/* Sabores Salgados */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🧂</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>Sabores Salgados</span>
                    <span style={{ fontSize: 11, color: TEXT2, fontWeight: 700, flexShrink: 0 }}>{cardapio.saltyFlavors.length}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                    {cardapio.saltyFlavors.map((s, i) => (
                      <div key={i} style={tagStyle}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>{s}</span>
                        <button onClick={() => removerSabor('saltyFlavors', i)} style={btnRemoveTag}>×</button>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input placeholder="Novo sabor" value={novoItem} onChange={e => setNovoItem(e.target.value)} onKeyDown={e => e.key === 'Enter' && adicionarSabor('saltyFlavors')} style={{ ...inputStyle, flex: 1 }} />
                    <button onClick={() => adicionarSabor('saltyFlavors')} style={btnAdicionar}>+ Add</button>
                  </div>
                </SectionCard>

                {/* Sabores Doces */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🍬</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>Sabores Doces</span>
                    <span style={{ fontSize: 11, color: TEXT2, fontWeight: 700, flexShrink: 0 }}>{cardapio.sweetFlavors.length}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                    {cardapio.sweetFlavors.map((s, i) => (
                      <div key={i} style={tagStyle}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>{s}</span>
                        <button onClick={() => removerSabor('sweetFlavors', i)} style={btnRemoveTag}>×</button>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input placeholder="Novo sabor" value={novoItem} onChange={e => setNovoItem(e.target.value)} onKeyDown={e => e.key === 'Enter' && adicionarSabor('sweetFlavors')} style={{ ...inputStyle, flex: 1 }} />
                    <button onClick={() => adicionarSabor('sweetFlavors')} style={btnAdicionar}>+ Add</button>
                  </div>
                </SectionCard>

                {/* Bebidas */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🥤</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Bebidas</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {cardapio.bebidas.map((b, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(var(--overlay-rgb), 0.04)', borderRadius: 10, padding: '10px 12px' }}>
                        <span style={{ color: TEXT, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, marginRight: 8 }}>{b.name}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <span style={{ color: 'var(--success)', fontSize: 13, fontWeight: 800 }}>R$ {b.price.toFixed(2).replace('.', ',')}</span>
                          <button onClick={() => removerBebida('bebidas', i)} style={btnRemoveRow}>×</button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input placeholder="Nome" value={novoItem} onChange={e => setNovoItem(e.target.value)} style={{ ...inputStyle, flex: 2 }} />
                    <input placeholder="R$" value={novoPreco} onChange={e => setNovoPreco(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
                    <button onClick={() => adicionarBebida('bebidas')} style={btnAdicionar}>+ Add</button>
                  </div>
                </SectionCard>

                {/* Sucos */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🧃</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Sucos</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {cardapio.sucos.map((s, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(var(--overlay-rgb), 0.04)', borderRadius: 10, padding: '10px 12px' }}>
                        <span style={{ color: TEXT, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, marginRight: 8 }}>{s.name}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <span style={{ color: 'var(--success)', fontSize: 13, fontWeight: 800 }}>R$ {s.price.toFixed(2).replace('.', ',')}</span>
                          <button onClick={() => removerBebida('sucos', i)} style={btnRemoveRow}>×</button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input placeholder="Nome" value={novoItem} onChange={e => setNovoItem(e.target.value)} style={{ ...inputStyle, flex: 2 }} />
                    <input placeholder="R$" value={novoPreco} onChange={e => setNovoPreco(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
                    <button onClick={() => adicionarBebida('sucos')} style={btnAdicionar}>+ Add</button>
                  </div>
                </SectionCard>
                </>}

                {/* Bairros */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>📍</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Bairros e Taxas</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {cardapio.neighborhoods.map((n, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(var(--overlay-rgb), 0.04)', borderRadius: 10, padding: '10px 12px' }}>
                        <span style={{ color: TEXT, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, marginRight: 8 }}>{n.name}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <span style={{ color: 'var(--brand-text)', fontSize: 13, fontWeight: 800 }}>R$ {n.fee.toFixed(2).replace('.', ',')}</span>
                          <button onClick={() => removerBairro(i)} style={btnRemoveRow}>×</button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input placeholder="Bairro" value={novoItem} onChange={e => setNovoItem(e.target.value)} style={{ ...inputStyle, flex: 2 }} />
                    <input placeholder="Taxa" value={novoTaxa} onChange={e => setNovoTaxa(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
                    <button onClick={adicionarBairro} style={btnAdicionar}>+ Add</button>
                  </div>
                </SectionCard>

                {EXIBIR_EDITOR_CARDAPIO_LEGADO && <>
                {/* Tamanhos */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🍕</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Preços das Pizzas</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {cardapio.sizes.map((s, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ color: TEXT, fontSize: 13, fontWeight: 800, width: 100, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.label} ({s.code})</span>
                        <input
                          type="number"
                          value={s.price}
                          onChange={e => setCardapio(prev => ({ ...prev, sizes: prev.sizes.map((sz, idx) => idx === i ? { ...sz, price: parseFloat(e.target.value) || 0 } : sz) }))}
                          style={{ ...inputStyle, flex: 1 }}
                        />
                      </div>
                    ))}
                  </div>
                </SectionCard>

                {/* Bordas */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🧀</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Preços das Bordas</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {cardapio.borders.map((b, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ color: TEXT, fontSize: 13, fontWeight: 800, flex: 1, minWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.label}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <label style={{ ...labelStyle, margin: 0, marginRight: 2 }}>P/M</label>
                          <input type="number" value={b.priceSmall} onChange={e => setCardapio(prev => ({ ...prev, borders: prev.borders.map((bd, idx) => idx === i ? { ...bd, priceSmall: parseFloat(e.target.value) || 0 } : bd) }))} style={{ ...inputStyle, width: 70 }} />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <label style={{ ...labelStyle, margin: 0, marginRight: 2 }}>G/F</label>
                          <input type="number" value={b.priceLarge} onChange={e => setCardapio(prev => ({ ...prev, borders: prev.borders.map((bd, idx) => idx === i ? { ...bd, priceLarge: parseFloat(e.target.value) || 0 } : bd) }))} style={{ ...inputStyle, width: 70 }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                {/* Calzone — regra comercial dos sabores */}
                <SectionCard>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: -4 }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>🥟</span>
                    <span style={{ fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px' }}>Calzone</span>
                  </div>
                  <button
                    onClick={alternarCalzoneModo}
                    disabled={salvandoCalzoneModo}
                    style={{ width: '100%', background: calzoneModoPizza ? 'color-mix(in srgb, var(--success) 10%, transparent)' : 'rgba(var(--overlay-rgb), 0.04)', border: `1.5px solid ${calzoneModoPizza ? 'color-mix(in srgb, var(--success) 40%, transparent)' : 'var(--border)'}`, borderRadius: 12, padding: '13px 16px', color: calzoneModoPizza ? 'var(--success)' : TEXT2, fontSize: 13, fontWeight: 800, cursor: salvandoCalzoneModo ? 'not-allowed' : 'pointer', minHeight: 48, fontFamily: FONT, opacity: salvandoCalzoneModo ? 0.6 : 1 }}
                  >
                    {calzoneModoPizza ? '✅ Reaproveitar sabores da Pizza' : '⭕ Usar lista própria do Calzone'}
                  </button>
                  <p style={{ fontSize: 12, color: TEXT2, margin: 0, lineHeight: 1.5 }}>
                    {calzoneModoPizza
                      ? 'Padrão: o Calzone aceita os mesmos sabores disponíveis da Pizza (mesmos IDs, sem lista separada). Desmarque para usar a lista própria "Sabores do Calzone".'
                      : 'O Calzone usa sua própria lista de sabores, independente da Pizza — mudanças na Pizza não afetam o Calzone.'}
                  </p>
                  {mensagemCalzoneModo && (
                    <p style={{ textAlign: 'center', color: mensagemCalzoneModo.includes('✅') ? 'var(--success)' : 'var(--danger)', fontWeight: 800, fontSize: 13, margin: 0 }}>{mensagemCalzoneModo}</p>
                  )}
                </SectionCard>
                </>}

                <button
                  onClick={salvarCardapio}
                  disabled={salvando || !cardapioLido}
                  style={{ width: '100%', height: 56, background: salvando ? 'var(--background)' : `linear-gradient(180deg, ${ACCENT}, var(--primary))`, border: 'none', borderRadius: 14, color: 'var(--primary-foreground)', fontSize: 16, fontWeight: 900, cursor: salvando || !cardapioLido ? 'not-allowed' : 'pointer', fontFamily: FONT, letterSpacing: '-0.2px', opacity: salvando || !cardapioLido ? 0.6 : 1 }}
                >
                  {salvando ? 'Salvando...' : '💾 Salvar bairros e taxas'}
                </button>

                {mensagem && (
                  <div style={{ textAlign: 'center', padding: '12px 16px', background: mensagem.includes('✓') ? 'color-mix(in srgb, var(--success) 10%, transparent)' : 'color-mix(in srgb, var(--danger) 10%, transparent)', border: `1px solid ${mensagem.includes('✓') ? 'color-mix(in srgb, var(--success) 30%, transparent)' : 'color-mix(in srgb, var(--danger) 30%, transparent)'}`, borderRadius: 12 }}>
                    <p style={{ color: mensagem.includes('✓') ? 'var(--success)' : 'var(--danger)', fontWeight: 800, fontSize: 14, margin: 0 }}>{mensagem}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </PanelShell>
  )
}
