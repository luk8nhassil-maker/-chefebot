import { NextRequest, NextResponse } from 'next/server'
import { redis } from '@/lib/redis'
import { CLIENTE_COOKIE, lerSessaoCliente } from '@/lib/clienteAuth'
import { buscarClientePorId } from '@/lib/clientes'
import { pedidoPertenceAoCliente, type PedidoClienteFonte } from '@/lib/clientePedidos'
import { chaveRotaGpsAtiva, compararAcessosGps, validarAcessoGpsPedido, type RotaGpsAtiva } from '@/lib/acessoGpsPedido.server'
import { rotaCorresponde } from '@/lib/rotaGpsVisivel.server'
import { pedidoIdValido } from '@/lib/entregadorAuth'
import type { PedidoEntregador } from '@/types/entregador'

export const dynamic = 'force-dynamic'

type Pedido = PedidoClienteFonte & {
  statusToken?: string
  acompanhamentoToken?: string
}

const headers = { 'Cache-Control': 'private, no-store' }
const indisponivel = () => NextResponse.json({ error: 'Acompanhamento indisponível' }, { status: 404, headers })

async function temAcesso(req: NextRequest, pedido: Pedido) {
  const entregadorId = pedido.entregador?.id
  if (entregadorId && validarAcessoGpsPedido(req.headers.get('x-chefe-rota'), pedido.id, entregadorId)) return true
  if (compararAcessosGps(pedido.statusToken || pedido.acompanhamentoToken, req.headers.get('x-chefe-pedido'))) return true
  const sessao = await lerSessaoCliente(req)
  if (!sessao) return false
  const cliente = await buscarClientePorId(sessao.clienteId)
  return !!cliente && pedidoPertenceAoCliente(pedido, cliente.clienteId, cliente.telefone)
}

export async function GET(req: NextRequest) {
  const pedidoId = req.nextUrl.searchParams.get('pedidoId')
  if (!pedidoIdValido(pedidoId) || (!req.cookies.has(CLIENTE_COOKIE) && !req.headers.has('authorization') &&
      !req.headers.has('x-chefe-rota') && !req.headers.has('x-chefe-pedido'))) return indisponivel()
  try {
    const pedidos = await redis.get<Pedido[]>('pedidos')
    const p = pedidos?.find(item => item.id === pedidoId)
    if (!p || !await temAcesso(req, p)) return indisponivel()

    let status = p.status ?? 'novo'
    const entregadorId = p.entregador?.id
    if (p.status === 'saiu_entrega' && (!p.tipoEntrega || p.tipoEntrega === 'delivery') && !p.isArchived &&
        p.endereco !== 'Retirada na loja' && p.endereco !== 'Consumo no local' && entregadorId) {
      // O painel atribui antes da vez da entrega. Só indique que saiu quando
      // a fila e a sessão de navegação confirmarem esta corrida específica.
      status = 'aguardando_entregador'
      try {
        const [fila, rota] = await redis.mget<[PedidoEntregador[] | null, RotaGpsAtiva | null]>(
          `entregador:pedidos:${entregadorId}`, chaveRotaGpsAtiva(entregadorId),
        )
        if (rotaCorresponde(rota, p.id) && fila?.some(item => item.pedidoId === p.id && item.status === 'em_rota')) status = p.status
      } catch { /* Sem confirmação de rota, não anuncie saída. */ }
    }

    return NextResponse.json({
      numero: p.numero,
      status,
      tipoEntrega: p.tipoEntrega ?? 'delivery',
      itens: p.itens ?? [],
      total: p.total ?? 0,
    }, { headers })
  } catch {
    return NextResponse.json({ error: 'Não foi possível buscar o pedido' }, { status: 503, headers })
  }
}
