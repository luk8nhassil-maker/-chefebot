import { NextRequest, NextResponse } from 'next/server'
import { redis } from '@/lib/redis'
import { CLIENTE_COOKIE, lerSessaoCliente } from '@/lib/clienteAuth'
import { buscarClientePorId } from '@/lib/clientes'
import { pedidoPertenceAoCliente, type PedidoClienteFonte } from '@/lib/clientePedidos'
import { chaveRotaGpsAtiva, compararAcessosGps, validarAcessoGpsPedido, type RotaGpsAtiva } from '@/lib/acessoGpsPedido.server'
import { rotaCorresponde } from '@/lib/rotaGpsVisivel.server'
import { pedidoIdValido } from '@/lib/entregadorAuth'
import { avaliarPagamentoTotalPedido } from '@/lib/pagamentoTotalPedido'
import type { PedidoEntregador } from '@/types/entregador'

export const dynamic = 'force-dynamic'

type Pedido = PedidoClienteFonte & {
  saidaSemPino?: true
  editStatus?: string
  statusToken?: string
  acompanhamentoToken?: string
  itensDetalhados?: unknown
  pixConfirmado?: boolean
  pix?: { status?: string }
  dinheiroRecebidoEm?: string
  cartaoRecebidoEm?: string
  salaoPagamentoConfirmadoEm?: string
}

// Itens para "Repetir pedido" na tela Ver pedido: só do pedido entregue e
// só os campos que a sacola precisa, a partir de itensDetalhados (o mesmo
// snapshot que a edição de pedido usa para recarregar o carrinho).
// Presente da Jornada e prêmio do ranking nunca repetem (seriam grátis de
// novo). Preço aqui é só exibição na sacola — o fechamento recalcula no
// servidor. Pedido antigo sem itensDetalhados: campo ausente, sem botão.
function itensParaRepetir(p: Pedido) {
  if (p.status !== 'entregue' || !Array.isArray(p.itensDetalhados)) return undefined
  const texto = (v: unknown) => typeof v === 'string' && v.trim() ? v : undefined
  const textos = (v: unknown) => Array.isArray(v) && v.every(i => typeof i === 'string') ? v as string[] : undefined
  const itens = []
  for (const bruto of p.itensDetalhados) {
    if (!bruto || typeof bruto !== 'object') return undefined
    const item = bruto as Record<string, unknown>
    if (item.recompensaJornadaId || item.premioRankingId) continue
    if (!['pizza', 'simple', 'promo'].includes(item.kind as string) || !texto(item.name) ||
        typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price < 0 ||
        !Number.isSafeInteger(item.qty) || (item.qty as number) <= 0) return undefined
    const pizza = item.pizzaSelection as Record<string, unknown> | undefined
    const simples = item.simpleSelection as Record<string, unknown> | undefined
    itens.push({
      kind: item.kind, name: item.name, detail: texto(item.detail) ?? '',
      price: item.price, qty: item.qty,
      ...(texto(item.promoId) ? { promoId: item.promoId } : {}),
      ...(pizza && texto(pizza.sizeId) && textos(pizza.flavorIds) ? { pizzaSelection: {
        sizeId: pizza.sizeId, flavorIds: pizza.flavorIds,
        ...(texto(pizza.borderId) ? { borderId: pizza.borderId } : {}),
        ...(textos(pizza.borderIds) ? { borderIds: pizza.borderIds } : {}),
        ...(textos(pizza.addOnIds) ? { addOnIds: pizza.addOnIds } : {}),
      } } : {}),
      ...(simples && texto(simples.productId) ? { simpleSelection: {
        productId: simples.productId,
        ...(texto(simples.sizeId) ? { sizeId: simples.sizeId } : {}),
        ...(texto(simples.flavorId) ? { flavorId: simples.flavorId } : {}),
        ...(simples.milk === 'com' || simples.milk === 'sem' ? { milk: simples.milk } : {}),
        ...(texto(simples.addOnId) ? { addOnId: simples.addOnId } : {}),
      } } : {}),
    })
  }
  return itens.length ? itens : undefined
}

// Itens para o card abaixo do status na tela Ver pedido/Acompanhar
// (Lucas, 2027-01-01): quantidade, nome e detalhe (borda/adicionais/
// observação) em qualquer status, inclusive cancelado — o cliente vê o
// que pediu num olhar e abre o detalhe tocando no item. Só esses três
// campos de itensDetalhados, nada de preço/seleção/segredo. Presente e
// prêmio aparecem aqui (foi o que ele pediu/recebeu); só não repetem.
// Pedido antigo sem itensDetalhados ou item malformado: campo ausente e
// a tela cai no texto de `itens`, sem inventar detalhe.
function itensParaCard(p: Pedido) {
  if (!Array.isArray(p.itensDetalhados)) return undefined
  const itens = []
  for (const bruto of p.itensDetalhados) {
    if (!bruto || typeof bruto !== 'object') return undefined
    const item = bruto as Record<string, unknown>
    if (typeof item.name !== 'string' || !item.name.trim() ||
        !Number.isSafeInteger(item.qty) || (item.qty as number) <= 0 ||
        (item.detail !== undefined && typeof item.detail !== 'string')) return undefined
    const detail = typeof item.detail === 'string' ? item.detail.trim() : ''
    itens.push({ qty: item.qty, name: item.name, ...(detail ? { detail } : {}) })
  }
  return itens.length ? itens : undefined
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
    const ehEntrega = p.status === 'saiu_entrega' && (!p.tipoEntrega || p.tipoEntrega === 'delivery') && !p.isArchived &&
      p.endereco !== 'Retirada na loja' && p.endereco !== 'Consumo no local'
    // Saiu abre o mapa (Lucas, 2027-01-01): sem motoboy acionado
    // ("Sair sem enviar link") ou sem pino, o status continua
    // saiu_entrega e o cliente cai na tela do motoboy, aguardando a
    // localização — nunca numa tela sem acompanhamento. Sem GPS de
    // verdade, nenhum ponto é inventado. Com motoboy escolhido, só
    // vira saiu_entrega quando a rota dele começa (abaixo).
    if (ehEntrega && entregadorId && !p.saidaSemPino) {
      // O painel atribui antes da vez da entrega. Só indique que saiu quando
      // a fila e a sessão de navegação confirmarem esta corrida específica.
      status = 'aguardando_entregador'
      try {
        const [fila, rota] = await redis.mget<[PedidoEntregador[] | null, RotaGpsAtiva | null]>(
          `entregador:pedidos:${entregadorId}`, chaveRotaGpsAtiva(entregadorId),
        )
        if (rotaCorresponde(rota, p.id) && fila?.some(item => item.pedidoId === p.id && item.status === 'em_rota')) status = p.status ?? status
      } catch { /* Sem confirmação de rota, não anuncie saída. */ }
    }

    const itensRepetir = itensParaRepetir(p)
    const itensCard = itensParaCard(p)
    return NextResponse.json({
      numero: p.numero,
      status,
      tipoEntrega: p.tipoEntrega ?? 'delivery',
      itens: p.itens ?? [],
      total: p.total ?? 0,
      // Verdade do pagamento (Lucas, 2027-01-01): só booleanos derivados
      // no servidor — método, pago/recebido, pago_total e ver_pedido.
      // Nunca valor por método, troco, carimbo, quem confirmou ou token.
      // O polling de 10s da tela traz a marca do painel sem recarregar.
      pagamento: avaliarPagamentoTotalPedido(p),
      // Selo "Editado" do Recebido (Lucas, 2027-01-01): só o fato de já
      // ter edição salva, sem resumo do que mudou. Campo ausente quando
      // nunca editado (resposta mínima continua mínima).
      ...(p.editStatus === 'edited' ? { editado: true } : {}),
      // Motivo objetivo de não ter rastreamento ao vivo (Lucas,
      // 2027-01-01): só quando saiu para entrega sem nenhum motoboy
      // escolhido. Com motoboy escolhido — ainda não começou, saiu
      // sem pino ou GPS sem leitura — o campo não vem e a tela não
      // diz que a atendente não escolheu. Campo ausente nos outros
      // status, retirada e consumo no local (ehEntrega barra).
      ...(ehEntrega && !entregadorId ? { semMotoboyEscolhido: true } : {}),
      ...(itensCard ? { itensCard } : {}),
      ...(itensRepetir ? { itensRepetir } : {}),
    }, { headers })
  } catch {
    return NextResponse.json({ error: 'Não foi possível buscar o pedido' }, { status: 503, headers })
  }
}
