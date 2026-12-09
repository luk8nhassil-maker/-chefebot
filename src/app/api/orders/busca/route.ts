import { NextRequest, NextResponse } from 'next/server'
import { verifyToken } from '@/lib/auth'
import { redis } from '@/lib/redis'
import { pedidoReservadoPeloEntregador } from '@/lib/pedidosPainelOperacional'
import { lerComRetry } from '@/lib/datastoreRetry'
import { buscarPedidosPainel, consultaPedidoValida, MAX_CONSULTA_PEDIDOS, type PedidoFonteBusca } from '@/lib/buscaPedidosPainel'

const headers = { 'Cache-Control': 'private, no-store' }
const responder = (dados: unknown, status = 200) => NextResponse.json(dados, { status, headers })

let leituraEmAndamento: Promise<PedidoFonteBusca[] | null> | null = null

function lerPedidos() {
  // Debounce no navegador e coalescência de leituras concorrentes aqui.
  // Não guardar telefone/nome num cache compartilhado durável.
  leituraEmAndamento ??= lerComRetry(() => redis.get<PedidoFonteBusca[]>('pedidos'))
    .finally(() => { leituraEmAndamento = null })
  return leituraEmAndamento
}

export async function POST(req: NextRequest) {
  const token = req.cookies.get('auth-token')?.value
  const auth = token ? await verifyToken(token) : null
  if (!auth || (auth.role !== 'admin' && auth.role !== 'atendente')) {
    return responder({ erro: 'Não autorizado.' }, 401)
  }

  // POST para que nome/telefone não apareçam na URL nem no histórico.
  if (!req.headers.get('content-type')?.startsWith('application/json') ||
      req.headers.get('sec-fetch-site') === 'cross-site') {
    return responder({ erro: 'Busca inválida.' }, 400)
  }

  const corpo: unknown = await req.json().catch(() => null)
  if (!corpo || typeof corpo !== 'object') return responder({ erro: 'Busca inválida.' }, 400)
  const { consulta, deslocamento = 0 } = corpo as Record<string, unknown>
  if (typeof consulta !== 'string' || consulta.length > MAX_CONSULTA_PEDIDOS || !consultaPedidoValida(consulta) ||
      typeof deslocamento !== 'number' || !Number.isSafeInteger(deslocamento) || deslocamento < 0) {
    return responder({ erro: 'Digite um nome, telefone, bairro ou número do pedido.' }, 400)
  }
  try {
    const pedidos = await lerPedidos()
    if (pedidos != null && !Array.isArray(pedidos)) throw new Error('Formato do histórico inválido')
    return responder(buscarPedidosPainel((pedidos ?? []).filter(p => !pedidoReservadoPeloEntregador(p)), consulta, deslocamento))
  } catch {
    return responder({ erro: 'Não consegui buscar os pedidos. Tente de novo.' }, 503)
  }
}
