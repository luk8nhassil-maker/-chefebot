'use client'

import { useState, useEffect, useRef } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { ChevronDown, ChevronLeft, Info, Pencil, RotateCcw } from 'lucide-react'
import { COR_CANCELADO } from '@/lib/corCancelado'
import './acompanharAprovado.css'
import '../../cardapio/navegacaoAprovada.css'
import type { LocalizacaoPublica } from '@/types/entregador'
import { fetchCliente } from '@/lib/clienteSessaoFront'
import ClientBottomNav from '@/components/ClientBottomNav'
import ConfirmarDestinoEntrega from '@/components/ConfirmarDestinoEntrega'
import PixPendenteBar, { usePixPendente } from '@/components/PixPendenteBar'
import { CF_OPEN_CART_KEY } from '@/lib/pedidoAtivoCliente'
import { installBehaviorPageExitTracking, trackBehavior } from '@/lib/behaviorClient'

const MapaEntregador = dynamic(() => import('@/components/MapaEntregador'), { ssr: false })

interface PageProps {
  params: Promise<{ pedidoId: string }>
}

// Item estruturado para repetir o pedido na sacola existente (cf_draft).
// Vem de itensDetalhados do pedido, já sem presente/prêmio (ver
// /api/pedido-status). Preço é só exibição na sacola: o servidor recalcula
// tudo no fechamento, como em qualquer item montado no cardápio.
type ItemRepetir = {
  kind: 'pizza' | 'simple' | 'promo'
  name: string
  detail?: string
  price: number
  qty: number
  promoId?: string
  pizzaSelection?: { sizeId: string; flavorIds: string[]; borderId?: string; borderIds?: string[]; addOnIds?: string[] }
  simpleSelection?: { productId: string; sizeId?: string; flavorId?: string; milk?: 'com' | 'sem'; addOnId?: string }
}

// Item do card abaixo do status (Lucas, 2027-01-01): quantidade primeiro,
// depois o nome; sabores/ingredientes/borda/adicionais/opções ficam no
// detalhe escondido, que abre ao tocar no item. Setinha só existe quando
// há esse detalhe: item de nome único, sem opções, não tem setinha.
// Vem de itensDetalhados via /api/pedido-status
// (itensCard, em qualquer status). Pedido antigo sem itensDetalhados cai
// no texto de `itens`, separado com cuidado em itensDoCard abaixo.
type ItemCard = {
  qty: number
  name: string
  detail?: string
}

type PedidoStatus = {
  numero?: number
  status: string
  // Verdade do servidor (editStatus "edited" via /api/pedido-status):
  // o cliente já salvou uma edição neste pedido. Só vira selo no
  // Recebido (ver mostrarSeloEditado abaixo).
  editado?: boolean
  // Só da prévia fictícia: salvou a edição só do pagamento no
  // Preparando. É o marcador que fica 2 segundos ali e passa ao
  // Saiu. Pedido real nunca traz este campo da API.
  pagamentoEditado?: boolean
  // Verdade do servidor (/api/pedido-status): saiu para entrega sem
  // nenhum motoboy escolhido pela atendente. É o motivo objetivo de
  // não ter rastreamento ao vivo — com motoboy escolhido (ainda não
  // começou, sem pino ou GPS sem leitura) o campo não vem.
  semMotoboyEscolhido?: boolean
  // Verdade do pagamento (Lucas, 2027-01-01): só booleanos do servidor
  // (/api/pedido-status). pago_total/ver_pedido decidem o título e o selo;
  // o polling de 10s traz a marca de recebido do painel sem recarregar.
  pagamento?: {
    metodos: { pix: boolean; dinheiro: boolean; cartao: boolean }
    misto: boolean
    pix_pago: boolean
    dinheiro_recebido: boolean
    cartao_recebido: boolean
    pago_total: boolean
    ver_pedido: boolean
  }
  tipoEntrega: string
  itens: string[]
  total: number
  itensCard?: ItemCard[]
  itensRepetir?: ItemRepetir[]
}

// Pedido antigo, só com o texto dos itens: separa a quantidade do começo
// ("1x ...") e o detalhe quando ele vem marcado (quebra de linha, " · ",
// " | " ou parênteses no fim). Sem marca clara, o texto inteiro é o nome
// e não aparece setinha — nunca esconder parte do nome por chute.
function itensDoCard(pedido: PedidoStatus): ItemCard[] {
  if (pedido.itensCard?.length) return pedido.itensCard
  return pedido.itens.map(texto => {
    const comQtd = texto.trim().match(/^(\d+)\s*[x×]\s*([\s\S]+)$/)
    const qty = comQtd ? Number(comQtd[1]) : 1
    let resto = (comQtd ? comQtd[2] : texto).trim()
    let detail = ''
    const quebra = resto.search(/\n| · | \| /)
    if (quebra >= 0) {
      detail = resto.slice(quebra).replace(/^[\n·| ]+/, '').trim()
      resto = resto.slice(0, quebra).trim()
    } else {
      const parenteses = resto.match(/^(.*\S)\s*\(([^()]+)\)$/)
      if (parenteses) {
        resto = parenteses[1].trim()
        detail = parenteses[2].trim()
      }
    }
    return { qty, name: resto, ...(detail ? { detail } : {}) }
  })
}

// Hierarquia do detalhe aberto (Lucas, 2027-01-01): o que não é
// ingrediente ganha peso — sabor, borda, adicional e opção — sem
// competir com o nome do produto ("Pizza grande" continua o maior).
// Ingrediente fica leve, menor e recuado embaixo do sabor dele.
// Linha "Sabor: ingrediente, ingrediente" separa título de
// ingredientes; linha sem lista de ingredientes ("Borda recheada de
// catupiry", "Adicional: bacon crocante", "Massa bem assada") é só
// título com peso. Nada é inventado: o texto é o mesmo do detalhe.
type LinhaDetalhe = { titulo: string; ingredientes?: string }
function linhasDoDetalhe(detail?: string): LinhaDetalhe[] {
  return (detail ?? '').split(/\n| · /).map(linha => linha.trim()).filter(Boolean).map(linha => {
    const corte = linha.indexOf(':')
    if (corte > 0) {
      const titulo = linha.slice(0, corte).trim()
      const resto = linha.slice(corte + 1).trim()
      // Só separa quando depois dos dois-pontos vem lista (ingredientes
      // separados por vírgula); "Adicional: bacon" fica inteiro, com peso.
      if (titulo && resto.includes(',')) return { titulo, ingredientes: resto }
    }
    return { titulo: linha }
  })
}

type EdicaoStatus = {
  editStatus?: "none" | "editing" | "edited"
  lockAtivo?: boolean
}

type InfoStatus = {
  label: string
  desc: string
  color: string
  emoji: string
}

// Ordem operacional dos status já usados pelo sistema. Status desconhecido é
// tratado como "novo" (primeira etapa), sem quebrar a página.
const ORDEM_STATUS = ['novo', 'em_preparo', 'saiu_entrega', 'entregue']

// Rótulos curtos da linha do tempo, um por estado real do pedido
// (novo, em_preparo, saiu_entrega, entregue). Sem etapa inventada:
// não há "aceito" separado — em_preparo já é a confirmação da loja.
function getEtapasTimeline(tipoEntrega: string): string[] {
  if (tipoEntrega === 'retirada') return ['Recebido', 'Preparando', 'Pronto', 'Retirado']
  if (tipoEntrega === 'dine_in') return ['Recebido', 'Preparando', 'Pronto', 'Finalizado']
  return ['Recebido', 'Preparando', 'Saiu', 'Entregue']
}

// Prévias fictícias locais dos 4 status (Lucas, 2027-01-01): só em
// desenvolvimento, sem buscar/gravar pedido real. Produção não tem.
// exemplo-ficticio continua sendo o entregue já entregue antes.
const PREVIA_FICTICIA: Record<string, string> = {
  'exemplo-ficticio-recebido': 'novo',
  'exemplo-ficticio-preparando': 'em_preparo',
  'exemplo-ficticio-saiu': 'saiu_entrega',
  // Sem motoboy escolhido (Lucas, 2027-01-01): a mesma tela do mapa,
  // com a rota da pizzaria até a casa e o pontinho "Você".
  'exemplo-ficticio-saiu-sem-motoboy': 'saiu_entrega',
  // Link antigo da prévia sem mapa: Saiu abre o mapa (Lucas, 2027-01-01).
  'exemplo-ficticio-saiu-sem-mapa': 'saiu_entrega',
  'exemplo-ficticio': 'entregue',
}
function statusPreviaFicticia(pedidoId: string | null): string | undefined {
  if (process.env.NODE_ENV !== 'development' || !pedidoId) return undefined
  return PREVIA_FICTICIA[pedidoId]
}

function getInfoStatus(status: string, tipoEntrega: string): InfoStatus {
  if (tipoEntrega === 'retirada' || tipoEntrega === 'dine_in') {
    const map: Record<string, InfoStatus> = {
      novo:          { emoji: '⏳', label: 'Pedido recebido',       desc: 'Aguardando a pizzaria confirmar.',          color: 'var(--foreground-secondary)' },
      em_preparo:    { emoji: '👨‍🍳', label: 'Em preparo',            desc: 'Estamos fazendo seu pedido com carinho!',   color: 'var(--brand-text)' },
      saiu_entrega:  { emoji: '✅', label: 'Pronto para retirada',  desc: 'Pode vir buscar — está te esperando!',      color: 'var(--success)' },
      entregue:      { emoji: '✓',  label: 'Retirado',              desc: 'Bom apetite!',                              color: 'var(--success)' },
      cancelado:     { emoji: '✗',  label: 'Cancelado',             desc: 'Entre em contato com a pizzaria.',           color: COR_CANCELADO.texto },
    }
    return map[status] ?? { emoji: '⏳', label: 'Pedido recebido', desc: 'Aguardando confirmação.', color: 'var(--foreground-secondary)' }
  }

  // delivery
  const map: Record<string, InfoStatus> = {
    novo:         { emoji: '⏳', label: 'Pedido recebido',  desc: 'Aguardando a pizzaria começar o preparo.',  color: 'var(--foreground-secondary)' },
    em_preparo:   { emoji: '👨‍🍳', label: 'Em preparo',      desc: 'Estamos fazendo seu pedido com carinho!',  color: 'var(--brand-text)' },
    aguardando_entregador: { emoji: '🕒', label: 'Aguardando entregador', desc: 'A entrega ainda não começou.', color: 'var(--foreground-secondary)' },
    saiu_entrega: { emoji: '🛵', label: 'A caminho',        desc: 'Seu pedido está na rua!',                   color: 'var(--brand-text)' },
    entregue:     { emoji: '✓',  label: 'Entregue',         desc: 'Bom apetite!',                              color: 'var(--success)' },
    cancelado:    { emoji: '✗',  label: 'Cancelado',        desc: 'Entre em contato com a pizzaria.',           color: COR_CANCELADO.texto },
  }
  return map[status] ?? { emoji: '⏳', label: 'Pedido recebido', desc: 'Aguardando confirmação.', color: 'var(--foreground-secondary)' }
}

// Selo do pagamento (Lucas, 2027-01-01): uma linha limpa embaixo do
// status, sem vidro. Pago/recebido é verde com peso; ao receber e Pix
// faltando são âmbar sem bold — nada parece confirmado antes de ser.
// Misto sem o Pix diz "Só falta pagar a parte do Pix", mesmo com o
// dinheiro já recebido. Cancelado e método desconhecido: sem selo.
function partesSeloPagamento(pedido: PedidoStatus | null): { texto: string; pago: boolean }[] {
  const pg = pedido?.pagamento
  if (!pedido || !pg || pedido.status === 'cancelado') return []
  const partes: { texto: string; pago: boolean }[] = []
  if (pg.metodos.pix) {
    partes.push(pg.pix_pago
      ? { texto: 'Pix pago', pago: true }
      : { texto: pg.misto ? 'Só falta pagar a parte do Pix' : 'Pix a pagar', pago: false })
  }
  if (pg.metodos.dinheiro) {
    partes.push(pg.dinheiro_recebido
      ? { texto: 'Dinheiro recebido', pago: true }
      : { texto: 'Dinheiro ao receber', pago: false })
  }
  if (pg.metodos.cartao) {
    partes.push(pg.cartao_recebido
      ? { texto: 'Cartão recebido', pago: true }
      : { texto: 'Cartão ao receber', pago: false })
  }
  return partes
}

export default function RastrearPage({ params }: PageProps) {
  const router = useRouter()
  const [pedidoId, setPedidoId] = useState<string | null>(null)
  const [pedidoStatus, setPedidoStatus] = useState<PedidoStatus | null>(null)
  const [localizacao, setLocalizacao] = useState<LocalizacaoPublica | null>(null)
  const [gpsDesatualizado, setGpsDesatualizado] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [acessoIndisponivel, setAcessoIndisponivel] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const { pendente: pixPendente } = usePixPendente()
  // Token público — só presente quando o cliente chega por um link que o
  // inclui (ex: confirmação de pedido do site). Os detalhes e o GPS
  // dependem da sessão do cliente ou de um link válido do mesmo pedido.
  const [statusToken, setStatusToken] = useState<string | null>(null)
  const [modoMapa, setModoMapa] = useState({ telaCheia: false, doBilhete: false, resumo: false, voltarAoResumo: '', abrirMapa: '' })
  const [edicao, setEdicao] = useState<EdicaoStatus | null>(null)
  const [whatsappPizzaria, setWhatsappPizzaria] = useState<string | undefined>(undefined)
  // Detalhes abertos no card do pedido, por posição do item. Começa tudo
  // fechado: num olhar se vê quantidade + nome; tocar abre para baixo.
  const [detalhesAbertos, setDetalhesAbertos] = useState<ReadonlySet<number>>(new Set())
  // Saiu (Lucas, 2027-01-01): embaixo é só um card flutuante pequeno
  // sobre o mapa — o importante é acompanhar a rota do motoboy.
  // Fechado, ele mostra só o essencial numa faixa: motinha, "A
  // caminho", os itens numa linha, o total e a setinha. Tocando na
  // faixa, abre dentro do mesmo card a linha do tempo, o card do
  // pedido padrão e as ações; tocando de novo, volta à faixa.
  // Nos outros status tudo continua aberto como estava, sem faixa.
  const [resumoAberto, setResumoAberto] = useState(false)
  const previaFicticia = statusPreviaFicticia(pedidoId)

  // Fluxo fechado do Recebido (Lucas, 2027-01-01): salvou a edição,
  // o check abre o Recebido com o selo Editado, ele fica 2 segundos
  // parado ali e passa sozinho para a próxima etapa, Preparando.
  // Só na prévia fictícia (editado=1 só vem do salvar dela): pedido
  // real nunca finge preparo — quem muda o status é a loja aceitando
  // no painel, e a tela real já ouve isso no polling de 10s.
  const recebidoEditadoPrevia = previaFicticia === 'novo' && pedidoStatus?.editado === true
  useEffect(() => {
    if (!recebidoEditadoPrevia) return
    const t = setTimeout(() => {
      router.push('/rastrear/exemplo-ficticio-preparando?token=exemplo-ficticio')
    }, 2000)
    return () => clearTimeout(t)
  }, [recebidoEditadoPrevia, router])

  // Mesmo fluxo na etapa seguinte (Lucas, 2027-01-01): editou só o
  // pagamento no Preparando e salvou, o check abre o Preparando, ele
  // fica 2 segundos parado ali e passa sozinho para Saiu para
  // entrega. Só na prévia fictícia (pagamentoEditado=1 só vem do
  // salvar dela; descartar/voltar não marcam): pedido real nunca
  // finge saída — quem muda o status é a loja no painel, e a tela
  // real já ouve isso no polling de 10s. Tocar em Editar nesses 2s
  // sai da tela e o avanço cancela na limpeza do efeito.
  const preparandoPagamentoEditadoPrevia = previaFicticia === 'em_preparo' && pedidoStatus?.pagamentoEditado === true
  useEffect(() => {
    if (!preparandoPagamentoEditadoPrevia) return
    const t = setTimeout(() => {
      router.push('/rastrear/exemplo-ficticio-saiu?token=exemplo-ficticio')
    }, 2000)
    return () => clearTimeout(t)
  }, [preparandoPagamentoEditadoPrevia, router])

  useEffect(() => {
    trackBehavior('app_open', { source: 'tracking', screen: 'rastrear' })
    trackBehavior('screen_view', { source: 'tracking', screen: 'rastrear', target: 'tracking' })
    return installBehaviorPageExitTracking('tracking')
  }, [])

  useEffect(() => {
    params.then(p => setPedidoId(p.pedidoId))
    queueMicrotask(() => {
      try {
        const sp = new URLSearchParams(window.location.search)
        setStatusToken(sp.get('token'))
        const rota = new URLSearchParams(window.location.hash.slice(1)).get('rota')
        const mapa = sp.get('mapa')
        const telaCheia = mapa === '1' || (mapa === null && Boolean(rota && /^\d{10}\.[A-Za-z0-9_-]{43}$/.test(rota)))
        const doBilhete = mapa === '1' && sp.get('origem') === 'bilhetes'
        const resumo = new URL(window.location.href)
        resumo.searchParams.set('mapa', '0')
        resumo.searchParams.delete('origem')
        const reabrir = new URL(resumo)
        reabrir.searchParams.set('mapa', '1')
        setModoMapa({ telaCheia, doBilhete, resumo: mapa === '0', voltarAoResumo: resumo.pathname + resumo.search + resumo.hash, abrirMapa: reabrir.pathname + reabrir.search + reabrir.hash })
      } catch {}
    })
  }, [params])

  useEffect(() => {
    if (!pedidoId || !statusToken || previaFicticia) return
    let ativo = true
    async function fetchEdicao() {
      try {
        const res = await fetch(`/api/pedido-app/${pedidoId}/editar/status?token=${encodeURIComponent(statusToken as string)}`, { cache: 'no-store' })
        if (res.ok && ativo) setEdicao(await res.json())
      } catch {}
    }
    fetchEdicao()
    // Atualiza a cada 10s só enquanto a aba está visível, e imediatamente ao
    // voltar para ela — mesmo padrão de src/app/cliente/pedidos/page.tsx.
    function talvezAtualizar() {
      if (document.visibilityState === 'visible') fetchEdicao()
    }
    const iv = setInterval(talvezAtualizar, 10000)
    document.addEventListener('visibilitychange', talvezAtualizar)
    return () => { ativo = false; clearInterval(iv); document.removeEventListener('visibilitychange', talvezAtualizar) }
  }, [pedidoId, statusToken, previaFicticia])

  // Contato do WhatsApp da pizzaria: reaproveita o mesmo endpoint público já
  // usado por /pedido/pagamento/[token] (GET /api/pedido-app/pagamento-pix),
  // que devolve whatsappPizzaria sanitizado de config:pizzaria independente
  // do estado do pagamento — nunca um número fixo no código, nunca uma
  // segunda lógica de normalização. Só busca quando há statusToken (sem
  // token, o botão simplesmente não aparece). Número raramente muda, então
  // busca uma vez só, sem polling.
  useEffect(() => {
    if (!statusToken || previaFicticia) return
    let ativo = true
    fetch(`/api/pedido-app/pagamento-pix?token=${encodeURIComponent(statusToken)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (ativo && data?.whatsappPizzaria) setWhatsappPizzaria(data.whatsappPizzaria)
      })
      .catch(() => {})
    return () => { ativo = false }
  }, [statusToken, previaFicticia])

  function abrirSacola() {
    try { sessionStorage.setItem(CF_OPEN_CART_KEY, '1') } catch {}
    window.location.href = '/pedido'
  }

  // Repetir pedido (Lucas, 2027-01-01): só no pedido entregue e só quando
  // há itens estruturados de verdade. Monta a sacola existente (cf_draft,
  // a mesma que /pedido restaura) com esses itens e abre na sacola —
  // não grava pedido nenhum; o cliente confere e fecha quando quiser.
  // Pedido antigo sem itensDetalhados não mostra o botão (sem inventar
  // item/preço a partir do texto), e Fazer novo pedido continua lá.
  const itensRepetir = pedidoStatus?.status === 'entregue' ? pedidoStatus.itensRepetir : undefined
  const mostrarRepetir = !!itensRepetir?.length
  function repetirPedido() {
    if (!pedidoStatus || !itensRepetir?.length) return
    try {
      const cart = itensRepetir.map(item => ({
        emoji: item.kind === 'pizza' ? '🍕' : item.kind === 'promo' ? '🏷️' : '🍽️',
        ...item,
        detail: item.detail ?? '',
      }))
      sessionStorage.setItem('cf_draft', JSON.stringify({ cart, screen: 'sc-cart', delType: pedidoStatus.tipoEntrega, repetido: true }))
      sessionStorage.setItem(CF_OPEN_CART_KEY, '1')
    } catch {}
    window.location.href = '/pedido'
  }

  useEffect(() => {
    if (!pedidoId) return;
    // Prévias fictícias locais dos 4 status (Lucas, 2027-01-01):
    // recebido/preparando/saiu/entregue, sem buscar/gravar nada.
    // Produção não tem. Repetir só no entregue, como no pedido real.
    const statusPrevia = statusPreviaFicticia(pedidoId)
    if (statusPrevia) {
      // Card igual nos 4 status, com pedido fictício realista para o
      // Lucas testar clicando (2027-01-01): a pizza tem sabores,
      // ingredientes, borda e adicional escondidos atrás da setinha
      // (abre para baixo, setinha gira para cima, tocar de novo
      // encolhe). Item de nome único, sem sabores/adicionais/opções,
      // não tem setinha. Repetir continua só no entregue.
      const detalheExemplo = 'Metade Calabresa: calabresa, mussarela, cebola e orégano\nMetade Frango com catupiry: frango desfiado, catupiry, mussarela e orégano\nBorda recheada de catupiry\nAdicional: bacon crocante\nMassa bem assada'
      // Prévia fictícia local: montar o exemplo de uma vez.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPedidoStatus({ numero: 9999, status: statusPrevia, editado: new URLSearchParams(window.location.search).get('editado') === '1', pagamentoEditado: new URLSearchParams(window.location.search).get('pagamentoEditado') === '1', tipoEntrega: 'delivery', itens: ['1x Pizza grande', '1x Coca-Cola 2 litros'], total: 105, ...(statusPrevia === 'entregue' ? { pagamento: { metodos: { pix: true, dinheiro: false, cartao: false }, misto: false, pix_pago: true, dinheiro_recebido: false, cartao_recebido: false, pago_total: true, ver_pedido: true } } : {}), ...(pedidoId === 'exemplo-ficticio-saiu-sem-motoboy' || pedidoId === 'exemplo-ficticio-saiu-sem-mapa' ? { semMotoboyEscolhido: true } : {}), itensCard: [{ qty: 1, name: 'Pizza grande', detail: detalheExemplo }, { qty: 1, name: 'Coca-Cola 2 litros' }], ...(statusPrevia === 'entregue' ? { itensRepetir: [{ kind: 'pizza' as const, name: 'Pizza grande', detail: detalheExemplo, price: 90, qty: 1 }, { kind: 'simple' as const, name: 'Coca-Cola 2 litros', detail: '', price: 15, qty: 1 }] } : {}) })
      // Saiu vira a tela do motoboy (Lucas, 2027-01-01): na prévia, a
      // motinha e o destino são fictícios, dentro do recorte local da
      // rota, para ele julgar o mapa principal com rota e distância.
      // Sem motoboy, a origem fictícia é a pizzaria e o destino é a
      // casa, com o pontinho "Você" — mesma tela, sem motinha fingida.
      // Só desenvolvimento (statusPreviaFicticia): produção não tem
      // prévia e pedido real só mostra GPS de verdade ou a rota da
      // pizzaria até a casa confirmada.
      const semMotoboyPrevia = pedidoId === 'exemplo-ficticio-saiu-sem-motoboy' || pedidoId === 'exemplo-ficticio-saiu-sem-mapa'
      setLocalizacao(statusPrevia === 'saiu_entrega'
        ? { pedidoId, lat: -4.2105, lng: -44.452, timestamp: Date.now(), destino: { lat: -4.2025, lng: -44.4435 }, ...(semMotoboyPrevia ? { rotaSemMotoboy: true as const } : {}) }
        : null)
      setGpsDesatualizado(false)
      setCarregando(false)
      return;
    }
    const id = encodeURIComponent(pedidoId);
    let consulta: AbortController | null = null;
    let expirarGps: ReturnType<typeof setTimeout> | undefined;
    let descartarGps: ReturnType<typeof setTimeout> | undefined;
    let ativo = true;
    function limparRelogios() {
      clearTimeout(expirarGps);
      clearTimeout(descartarGps);
    }
    function limparGps() {
      limparRelogios();
      setLocalizacao(null);
      setGpsDesatualizado(false);
    }

    async function consultar() {
      if (!ativo || document.visibilityState !== 'visible' || consulta) return;
      const req = new AbortController();
      consulta = req;
      async function etapa<T>(carregar: () => Promise<T>): Promise<T> {
        const timer = setTimeout(() => req.abort(), 15000);
        try { return await carregar() } finally { clearTimeout(timer) }
      }
      const headers = new Headers();
      const rota = new URLSearchParams(window.location.hash.slice(1)).get('rota');
      const pedidoToken = new URLSearchParams(window.location.search).get('token');
      if (rota && /^\d{10}\.[A-Za-z0-9_-]{43}$/.test(rota)) headers.set('X-Chefe-Rota', rota);
      if (pedidoToken && /^[A-Za-z0-9_-]{1,256}$/.test(pedidoToken)) headers.set('X-Chefe-Pedido', pedidoToken);
      const opcoes = { signal: req.signal, cache: 'no-store' as const, headers };
      try {
        const { res, data } = await etapa(async () => {
          const res = await fetchCliente(`/api/pedido-status?pedidoId=${id}`, opcoes);
          if (req.signal.aborted) return { res, data: null };
          return { res, data: res.ok ? await res.json() as PedidoStatus : null };
        });
        if (!ativo || req.signal.aborted) return;
        if ([401, 403, 404].includes(res.status)) {
          setPedidoStatus(null);
          limparGps();
          setAcessoIndisponivel(true);
          return;
        }
        if (!res.ok || !data) throw new Error('status indisponível');
        setAcessoIndisponivel(false);
        setPedidoStatus(data);
        if (data.tipoEntrega !== 'delivery' || data.status !== 'saiu_entrega') {
          limparGps();
          return;
        }
        const { mapa, loc, semLeituraDesde } = await etapa(async () => {
          const mapa = await fetchCliente(`/api/localizacao?pedidoId=${id}`, opcoes);
          if (req.signal.aborted) return { mapa, loc: null, semLeituraDesde: null };
          if (mapa.ok) return { mapa, loc: await mapa.json() as LocalizacaoPublica, semLeituraDesde: null };
          const falha = mapa.status === 404 ? await mapa.json().catch(() => null) : null;
          const semLeituraDesde = falha?.code === 'SEM_LEITURA_RECENTE' && Number.isFinite(falha.desde) && falha.desde > 0 ? Number(falha.desde) : null;
          return { mapa, loc: null, semLeituraDesde };
        });
        if (!ativo || req.signal.aborted) return;
        if ([401, 403, 404].includes(mapa.status) && semLeituraDesde === null) { limparGps(); return }
        // Rota até a casa sem motoboy: não é GPS, não expira nem fica
        // "sem sinal" — é a rota da pizzaria até o pontinho do cliente.
        if (loc?.rotaSemMotoboy && loc.destino && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
          limparRelogios();
          setLocalizacao(loc);
          setGpsDesatualizado(false);
          return;
        }
        if (semLeituraDesde !== null) {
          setLocalizacao(anterior => anterior && anterior.timestamp >= semLeituraDesde ? anterior : null);
        }
        const idade = loc ? Date.now() - loc.timestamp : Infinity;
        if (!loc || loc.pedidoId !== pedidoId || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng) || idade < 0 || !(idade < 30_000)) {
          setGpsDesatualizado(true);
          return;
        }
        limparRelogios();
        setLocalizacao(loc);
        setGpsDesatualizado(false);
        expirarGps = setTimeout(() => setGpsDesatualizado(true), 30_000 - idade);
        descartarGps = setTimeout(limparGps, 120_000 - idade);
      } catch {
        if (ativo && document.visibilityState === 'visible') setGpsDesatualizado(true);
      } finally {
        if (consulta === req) consulta = null;
        if (ativo && document.visibilityState === 'visible') setCarregando(false);
      }
    }

    function talvezAtualizar() {
      if (document.visibilityState === 'visible') void consultar();
      else {
        consulta?.abort();
        limparGps();
      }
    }

    void consultar();
    intervalRef.current = setInterval(talvezAtualizar, 10000);
    document.addEventListener('visibilitychange', talvezAtualizar);
    window.addEventListener('online', talvezAtualizar);
    return () => {
      ativo = false;
      consulta?.abort();
      limparRelogios();
      if (intervalRef.current) clearInterval(intervalRef.current);
      document.removeEventListener('visibilitychange', talvezAtualizar);
      window.removeEventListener('online', talvezAtualizar);
    }
  }, [pedidoId])

  const info = pedidoStatus
    ? getInfoStatus(pedidoStatus.status, pedidoStatus.tipoEntrega)
    : !carregando
      ? { emoji: '⏳', label: 'Acompanhamento indisponível', desc: acessoIndisponivel ? 'Abra o link enviado pela pizzaria ou entre nos seus bilhetes.' : 'Tente novamente em instantes.', color: 'var(--foreground-secondary)' }
      : { emoji: '⏳', label: 'Carregando...', desc: '', color: 'var(--foreground-secondary)' }

  const isDelivery = pedidoStatus?.tipoEntrega === 'delivery'
  const emRota = pedidoStatus?.status === 'saiu_entrega'
  const mostrarMapa = isDelivery && emRota && localizacao?.pedidoId === pedidoId
  // Saiu para entrega vira a tela do motoboy (Lucas, 2027-01-01): o
  // mapa é o principal, atrás de tudo, com o topo flutuando sobre ele
  // e só o essencial num card flutuante pequeno embaixo (o resto abre
  // ao tocar na faixa),
  // acima do menu flutuante de três opções (Início/Carrinho/Bilhetes).
  // A folha colada embaixo quebrava: estourava a altura da tela e o
  // menu ficava por cima do conteúdo.
  // Só delivery em rota: retirada/consumo no local (pronto para
  // buscar) e os outros status ficam como estavam. Quem pediu o
  // resumo (mapa=0) continua no resumo, com "Acompanhar em tempo
  // real" para voltar ao mapa; mapa=1 continua a tela cheia limpa.
  // Sem GPS ainda, a área do mapa continua principal, esperando o
  // sinal — nunca um ponto velho fingindo ser atual.
  const telaMotoboy = isDelivery && emRota && !modoMapa.resumo

  const avisoGps = mostrarMapa && localizacao && gpsDesatualizado
    ? `Sem sinal · último ponto às ${new Date(localizacao.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
    : null;
  // Motivo na cara do cliente (Lucas, 2027-01-01): a frase começa
  // pela atendente, para ficar claro num olhar que foi ela que não
  // selecionou o motoboy — não é o sistema que falhou. Depois, a
  // consequência em palavra de rua: não dá para acompanhar ele
  // andando no mapa (a rota até a casa continua desenhada).
  // Vem do status do pedido, não do mapa: aparece mesmo se a rota
  // não tiver ponto para desenhar, e some sozinho no polling se a
  // atendente selecionar um motoboy depois. Com motoboy selecionado,
  // nunca aparece (o servidor não manda o campo).
  const avisoSemMotoboy = isDelivery && emRota && pedidoStatus?.semMotoboyEscolhido === true
    ? 'A atendente não selecionou um motoboy. Por isso, não dá para acompanhar ele andando no mapa.'
    : null;
  const etapas = pedidoStatus ? getEtapasTimeline(pedidoStatus.tipoEntrega) : []
  const idxAtual = pedidoStatus ? Math.max(0, ORDEM_STATUS.indexOf(pedidoStatus.status === 'aguardando_entregador' ? 'em_preparo' : pedidoStatus.status)) : 0
  const mostrarTimeline = !carregando && !!pedidoStatus && pedidoStatus.status !== 'cancelado'

  // Dinâmica dos botões abaixo (Lucas, 2027-01-01): um botão forte por
  // tela, o resto leve — nunca dois com o mesmo peso brigando.
  // Recebido: Editar forte, Fazer novo leve. Preparando/Saiu: o foco é
  // o status (e Falar com a Pizzaria / acompanhar no mapa, quando
  // existem, são o forte); Fazer novo leve para não distrair do pedido
  // em andamento. Entregue: Repetir forte, Fazer novo leve. Só no
  // cancelado (ou sem pedido carregado) Fazer novo volta a ser o forte,
  // porque ali ele é o caminho principal. WhatsApp fica leve quando já
  // há outro forte na tela (Editar, Repetir, mapa ou o novo do
  // cancelado) e forte quando é a ação principal do momento.
  // Pagamento que já entrou (Pix, dinheiro ou cartão) o servidor não deixa
  // trocar: sem isso o botão aparecia e sempre terminava em erro.
  const pg = pedidoStatus?.pagamento
  const pagamentoJaEntrou = !!pg && (pg.pix_pago || pg.dinheiro_recebido || pg.cartao_recebido || pg.pago_total)
  const podeEditar = !!statusToken && pedidoStatus?.status === 'novo' && !pagamentoJaEntrou
  // Preparando (Lucas, 2027-01-01): o botão Editar pedido permanece,
  // mas agora edita só o pagamento — na tela de editar só aparece a
  // opção de pagamento (pagamento=1). No Saiu para entrega não há
  // Editar: podeEditar só no Recebido (novo) e podeEditarPagamento
  // só no Preparando (em_preparo) — saiu, não se edita mais nada.
  // Real ligado (Lucas, 2027-01-01): iniciar/salvar aceitam só
  // pagamento em em_preparo, com trava no painel durante a edição.
  const podeEditarPagamento = !!statusToken && (previaFicticia === 'em_preparo' || pedidoStatus?.status === 'em_preparo') && !pagamentoJaEntrou
  // Selo "Editado" (Lucas, 2027-01-01): depois de salvar a edição, o
  // Recebido mostra que o pedido foi editado — selo pequeno embaixo do
  // status, sem competir com "Pedido recebido". Só no Recebido: quando
  // a loja aceita (Preparando em diante) o status já confirma e o selo
  // sai, para não poluir. Sem edição salva, nenhum selo. Na prévia
  // fictícia, editado=1 só vem do salvar dela (descartar/voltar não).
  const mostrarSeloEditado = pedidoStatus?.status === 'novo' && pedidoStatus.editado === true
  const reabrirMapa = modoMapa.resumo && mostrarMapa
  const novoSecundario = !!pedidoStatus && pedidoStatus.status !== 'cancelado'
  const whatsappSecundario = podeEditar || podeEditarPagamento || mostrarRepetir || reabrirMapa || pedidoStatus?.status === 'cancelado'
  // Essencial da faixa do Saiu: os itens numa linha (o que está vindo).
  // Sem sinal do GPS, o aviso ganha o lugar — é a informação do momento.
  const itensEmLinha = pedidoStatus
    ? itensDoCard(pedidoStatus).map(item => `${item.qty}× ${item.name}`).join(' · ')
    : ''
  const conteudoStatus = (
    <>
      <div className="chefe-track-status-icon" aria-hidden="true" style={{ color: info.color }}>{info.emoji}</div>
      <div className="chefe-track-status-texto">
        <div className="chefe-track-status-label" style={{ color: info.color }}>{info.label}</div>
        {avisoGps && <div className="chefe-track-status-desc">{avisoGps}</div>}
        {!avisoGps && !avisoSemMotoboy && telaMotoboy && !resumoAberto
          ? <div className="chefe-track-status-desc chefe-track-motoboy-itens">{itensEmLinha}</div>
          : !avisoSemMotoboy && info.desc && (!avisoGps || !telaMotoboy) && <div className="chefe-track-status-desc">{info.desc}</div>}
        {mostrarSeloEditado && (
          <span className="chefe-track-selo-editado">
            <Pencil size={13} strokeWidth={2.4} aria-hidden="true" /> Editado
          </span>
        )}
        {partesSeloPagamento(pedidoStatus).length > 0 && (
          <div style={{ fontSize: 13, lineHeight: 1.35 }}>
            {partesSeloPagamento(pedidoStatus).map((parte, i) => (
              <span key={parte.texto}>
                {i > 0 && <span style={{ color: 'var(--foreground-secondary)', fontWeight: 400 }}> · </span>}
                <span style={parte.pago
                  ? { color: 'var(--success)', fontWeight: 800 }
                  : { color: 'var(--attention-text)', fontWeight: 400 }}>{parte.texto}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      {/* Aviso em linha inteira embaixo do título (Lucas, 2027-01-01:
          apertado entre a motinha e o total ficou estranho, com a
          frase quebrada em cinco linhas). Culpa forte primeiro, a
          consequência leve depois — leitura num olhar. */}
      {avisoSemMotoboy && (
        <div className="chefe-track-status-desc chefe-track-sem-rastreamento">
          {/* Ícone informativo (Lucas, 2027-01-01): o ⓘ amarelo diz
              num olhar que é informação negativa — escolha da
              atendente, não falha do sistema. Sem triângulo de
              alarme: não é erro, é aviso. */}
          <span className="chefe-track-sem-rastreamento-icone" aria-hidden="true">
            <Info size={20} strokeWidth={2.6} />
          </span>
          <span>
            <strong>A atendente não selecionou um motoboy.</strong>{' '}
            Por isso, não dá para acompanhar ele andando no mapa.
          </span>
        </div>
      )}
    </>
  )

  // Mapa tela cheia só no Saiu de verdade (emRota): antes disso,
  // aguardando entregador continua na tela normal de status.
  if (modoMapa.telaCheia && (!pedidoStatus || emRota)) {
    const volta = modoMapa.doBilhete && pedidoId
      ? `/cliente/pedidos?bilhete=${encodeURIComponent(pedidoId)}`
      : modoMapa.voltarAoResumo || '/cliente/pedidos'
    return <main className="chefe-track-mapa-cheio">
      <div className="chefe-track-mapa-area">{mostrarMapa && localizacao && <MapaEntregador key={localizacao.rotaSemMotoboy ? 'rota-casa' : 'gps'} localizacao={localizacao} animarRastreio={!localizacao.rotaSemMotoboy} gpsDesatualizado={gpsDesatualizado} />}</div>
      <header className="chefe-track-mapa-topo">
        <a href={volta} aria-label="Voltar"><ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></a>
        <div className="chefe-track-mapa-info">
          <h1>Acompanhar pedido</h1>
          <p role="status" data-em-rota={Boolean(mostrarMapa)} data-sem-motoboy={!avisoGps && avisoSemMotoboy ? true : undefined}>{!avisoGps && avisoSemMotoboy && <Info size={15} strokeWidth={2.6} aria-hidden="true" />}<span>{avisoGps ?? avisoSemMotoboy ?? info.label}</span></p>
        </div>
      </header>
      {!carregando && emRota && !mostrarMapa && <p className="chefe-track-mapa-espera" role="status">{avisoSemMotoboy ? 'Aguardando a rota até sua casa.' : 'Aguardando a localização da entrega.'}</p>}
    </main>
  }

  return (
    <div className={`chefe-track wrap-cliente-visual${telaMotoboy ? ' chefe-track-motoboy' : ''}`} style={{ background: 'var(--background)', minHeight: '100dvh', fontFamily: 'Archivo, sans-serif', color: 'var(--foreground)', display: 'flex', flexDirection: 'column' }}>
      <header className="chefe-track-head">
        <a className="chefe-track-back" href="/cliente/pedidos" aria-label="Voltar aos bilhetes"><ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></a>
        <h1>{pedidoStatus?.pagamento?.ver_pedido || pedidoStatus?.status === 'entregue' ? 'Ver pedido' : pedidoStatus?.numero ? `Pedido #${pedidoStatus.numero}` : 'Acompanhar pedido'}</h1>
      </header>

      {/* Tela do motoboy: o mapa é o principal. Com GPS, a motinha
          anda nele com rota e distância; sem sinal ainda, a mesma
          área espera o motoboy, sem inventar posição. */}
      {telaMotoboy && (
        <section className="chefe-track-motoboy-mapa" aria-label="Mapa do motoboy">
          {mostrarMapa && localizacao ? (
            <MapaEntregador key={localizacao.rotaSemMotoboy ? 'rota-casa' : 'gps'} localizacao={localizacao} animarRastreio={!localizacao.rotaSemMotoboy} gpsDesatualizado={gpsDesatualizado} />
          ) : (
            <div className="chefe-track-motoboy-espera" role="status">
              <span className="chefe-track-motoboy-espera-icone" aria-hidden="true">🛵</span>
              <strong>{avisoSemMotoboy ? 'Aguardando a rota até sua casa.' : 'Aguardando a localização da entrega.'}</strong>
              <span>{avisoSemMotoboy ? 'Assim que ela estiver pronta, aparece aqui no mapa.' : 'Assim que o sinal chegar, a rota até sua casa aparece aqui no mapa.'}</span>
            </div>
          )}
        </section>
      )}

      {/* Card de informações — no Saiu, só um card flutuante sobre o mapa, acima do menu de três opções */}
      <div className={telaMotoboy ? 'chefe-track-motoboy-folha' : undefined} data-aberto={telaMotoboy ? resumoAberto : undefined} data-pix-pendente={telaMotoboy && pixPendente ? true : undefined} style={{ background: 'var(--surface)', borderTop: 'none', padding: telaMotoboy ? (resumoAberto ? '16px 16px 14px' : '12px 14px') : '28px 20px calc(env(safe-area-inset-bottom) + 96px)', borderRadius: telaMotoboy ? 22 : 0, marginTop: 0, position: telaMotoboy ? 'absolute' : 'relative', left: telaMotoboy ? 12 : undefined, right: telaMotoboy ? 12 : undefined, bottom: telaMotoboy ? `calc(env(safe-area-inset-bottom) + ${pixPendente ? 174 : 104}px)` : undefined, zIndex: 10, flex: telaMotoboy ? 'none' : 1 }}>

        {/* Status principal. No Saiu ele é a faixa essencial do card
            pequeno: tocar abre linha do tempo, itens e ações dentro
            do mesmo card; tocar de novo volta só ao essencial, para
            a rota do motoboy mandar na tela. */}
        <div className="chefe-track-status" role="status">
          {telaMotoboy && pedidoStatus ? (
            <button
              type="button"
              className="chefe-track-motoboy-cabecalho"
              aria-expanded={resumoAberto}
              aria-controls="chefe-track-resumo-pedido"
              aria-label={resumoAberto ? 'Fechar detalhes do pedido' : 'Ver detalhes do pedido'}
              onClick={() => setResumoAberto(aberto => !aberto)}
            >
              {conteudoStatus}
              <strong className="chefe-track-motoboy-total">R$ {pedidoStatus.total.toFixed(2).replace('.', ',')}</strong>
              <span className="chefe-track-item-seta" data-aberto={resumoAberto || undefined} aria-hidden="true">
                <ChevronDown size={18} strokeWidth={2.4} />
              </span>
            </button>
          ) : conteudoStatus}
        </div>

        {/* Linha do tempo do pedido: uma etapa por estado real, a atual
            em destaque e as já passadas em verde. Cancelado não mostra. */}
        {mostrarTimeline && (!telaMotoboy || resumoAberto) && (
          <ol className="chefe-track-timeline" aria-label="Etapas do pedido">
            {etapas.map((etapa, i) => {
              const entregue = pedidoStatus?.status === 'entregue'
              const estado = entregue || i < idxAtual ? 'feita' : i === idxAtual ? 'atual' : 'futura'
              return (
                <li key={etapa} data-estado={estado} aria-current={estado === 'atual' ? 'step' : undefined}>
                  <span className="chefe-track-timeline-ponto" aria-hidden="true">{estado === 'feita' ? '✓' : estado === 'atual' ? '●' : ''}</span>
                  <span className="chefe-track-timeline-rotulo">{etapa}</span>
                </li>
              )
            })}
          </ol>
        )}

        {!carregando && !previaFicticia && pedidoId && isDelivery && (pedidoStatus?.status === 'novo' || pedidoStatus?.status === 'em_preparo') &&
          <ConfirmarDestinoEntrega key={pedidoId} pedidoId={pedidoId} token={statusToken} />}

        {/* Card do pedido (Lucas, 2027-01-01): número no topo, quantidade
            primeiro e nome depois, para saber o que pediu num olhar.
            Detalhe (sabores/ingredientes/borda/adicionais/opções)
            escondido dentro do item: tocar abre para baixo, tocar de
            novo encolhe, com setinha visível girando para cima.
            Setinha só com detalhe: nome único, sem opções, sem setinha.
            Aberto, sabor/borda/adicional/opção têm peso sem competir
            com o nome do produto; ingredientes leves embaixo do sabor.
            Linha fina entre um produto e outro, total embaixo com peso.
            Mesmo card em todos os status, inclusive cancelado. */}
        {/* Saiu aberto: o card padrão do pedido dentro do mesmo card
            flutuante. Fechado, nem ele nem a linha do tempo nem as
            ações aparecem — só a faixa essencial sobre o mapa. */}
        {!carregando && pedidoStatus && (!telaMotoboy || resumoAberto) && (
          <section id={telaMotoboy ? 'chefe-track-resumo-pedido' : undefined} className="chefe-track-card" aria-label="Resumo do pedido">
            <div className="chefe-track-card-topo">{pedidoStatus.numero ? `Pedido #${pedidoStatus.numero}` : 'Seu pedido'}</div>
            <ul className="chefe-track-card-itens">
              {itensDoCard(pedidoStatus).map((item, i) => {
                const linhasDetalhe = linhasDoDetalhe(item.detail)
                const aberto = detalhesAbertos.has(i)
                const linha = (
                  <>
                    <span className="chefe-track-item-qtd">{item.qty}×</span>
                    <span className="chefe-track-item-nome">{item.name}</span>
                    {linhasDetalhe.length > 0 && (
                      <span className="chefe-track-item-seta" data-aberto={aberto || undefined} aria-hidden="true">
                        <ChevronDown size={18} strokeWidth={2.4} />
                      </span>
                    )}
                  </>
                )
                return (
                  <li key={i} className="chefe-track-card-item">
                    {linhasDetalhe.length > 0 ? (
                      <>
                        <button
                          type="button"
                          className="chefe-track-item-botao"
                          aria-expanded={aberto}
                          aria-controls={`chefe-track-item-detalhe-${i}`}
                          aria-label={`${aberto ? 'Fechar' : 'Ver'} detalhes de ${item.name}`}
                          onClick={() => setDetalhesAbertos(anteriores => {
                            const proximos = new Set(anteriores)
                            if (proximos.has(i)) proximos.delete(i)
                            else proximos.add(i)
                            return proximos
                          })}
                        >
                          {linha}
                        </button>
                        <div id={`chefe-track-item-detalhe-${i}`} className="chefe-track-item-detalhe" data-aberto={aberto || undefined} aria-hidden={!aberto}>
                          <div className="chefe-track-item-detalhe-interno">
                            {linhasDetalhe.map((detalhe, j) => (
                              <span key={j} className="chefe-track-item-detalhe-grupo">
                                <span className="chefe-track-item-detalhe-titulo">{detalhe.titulo}</span>
                                {detalhe.ingredientes && (
                                  <span className="chefe-track-item-detalhe-ingredientes">{detalhe.ingredientes}</span>
                                )}
                              </span>
                            ))}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="chefe-track-item-linha">{linha}</div>
                    )}
                  </li>
                )
              })}
            </ul>
            <div className="chefe-track-card-total">
              <span>Total</span>
              <strong>R$ {pedidoStatus.total.toFixed(2).replace('.', ',')}</strong>
            </div>
          </section>
        )}

        {/* Editar pedido: no Recebido corrige tudo enquanto aguarda
            aceite; no Preparando o botão permanece, mas edita só o
            pagamento (Lucas, 2027-01-01). Um forte por tela: Editar
            forte, Fazer novo leve. */}
        {(podeEditar || podeEditarPagamento) && statusToken && (
          <>
            <p className="chefe-track-acao-aviso">
              {podeEditarPagamento
                ? 'Seu pedido já está sendo preparado. Você ainda pode trocar a forma de pagamento.'
                : 'Você ainda pode corrigir seu pedido enquanto ele não for aceito.'}
            </p>
            <a
              href={`/pedido/editar/${pedidoId}?token=${encodeURIComponent(statusToken)}${podeEditarPagamento ? '&pagamento=1' : ''}`}
              className="chefe-track-editar"
              data-bloqueado={edicao?.lockAtivo || undefined}
            >
              {edicao?.lockAtivo ? 'Edição em andamento' : 'Editar pedido'}
            </a>
          </>
        )}
        {statusToken && pedidoStatus && !podeEditarPagamento && pedidoStatus.status !== 'novo' && pedidoStatus.status !== 'cancelado' && pedidoStatus.status !== 'entregue' && pedidoStatus.status !== 'saiu_entrega' && (
          <p className="chefe-track-acao-aviso">
            Seu pedido já foi aceito pela loja. Para solicitar alguma mudança, fale diretamente com a loja.
          </p>
        )}

        {reabrirMapa && <a className="chefe-track-reabrir" href={modoMapa.abrirMapa}>{avisoSemMotoboy ? 'Acompanhar no mapa' : 'Acompanhar em tempo real'}</a>}

        {/* Repetir pedido: ação principal do pedido entregue. Com ele na
            tela, Fazer novo pedido vira o caminho secundário. */}
        {mostrarRepetir && (
          <button type="button" className="chefe-track-repetir" onClick={repetirPedido}>
            <RotateCcw size={19} strokeWidth={2.4} aria-hidden="true" /> Repetir pedido
          </button>
        )}
        {(!telaMotoboy || resumoAberto) && (<>
        <a href="/pedido" className="chefe-track-novo" data-secundario={novoSecundario || undefined}>
          Fazer novo pedido
        </a>

        {/* Botão WhatsApp — só aparece com número configurado (whatsappPizzaria);
            nunca um contato fictício/fixo. */}
        {whatsappPizzaria && (
          <a
            href={`https://wa.me/${whatsappPizzaria}`}
            target="_blank"
            rel="noopener noreferrer"
            className="chefe-track-whatsapp"
            data-secundario={whatsappSecundario || undefined}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
            Falar com a Pizzaria
          </a>
        )}
        </>)}
      </div>

      <PixPendenteBar pendente={pixPendente} />
      <ClientBottomNav active="pedido" onSacolaClick={abrirSacola} pixPendente={!!pixPendente} />
    </div>
  )
}
