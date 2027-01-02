import { NextRequest, NextResponse } from 'next/server'
import { verifyToken } from '@/lib/auth'
import { mutarPedidos } from '@/lib/pedidosConcorrencia'
import { limparEdicaoExpiradaSeNecessario, lockEdicaoAtivo, type EditStatus } from '@/lib/pedidoEdicao'
import { avaliarPagamentoTotalPedido } from '@/lib/pagamentoTotalPedido'
import type { PixMetadata } from '@/lib/pix'

// Marcar dinheiro/cartão como recebido no painel (Lucas, 2027-01-01): é a
// marca real que faz pago_total/ver_pedido virarem verdade no status do
// cliente. Pix não passa por aqui — Pix tem o fluxo seguro próprio
// (/api/orders/confirmar-pix-manual, com senha e checklist).
//
// Só atendente/admin, só método que está no pagamento atual do pedido,
// nunca em cancelado nem enquanto o cliente edita. Idempotente: marcar de
// novo devolve o carimbo original, sem sobrescrever. A gravação é atômica
// sob o lock global de "pedidos" (mutarPedidos), sobre leitura fresca.

type Pedido = {
  id: string
  status: string
  pagamento?: string
  tipoEntrega?: string
  pixConfirmado?: boolean
  pix?: PixMetadata
  dinheiroRecebidoEm?: string
  cartaoRecebidoEm?: string
  salaoPagamentoConfirmadoEm?: string
  editStatus?: EditStatus
  editExpiresAt?: string
}

async function checkAuth(req: NextRequest) {
  const token = req.cookies.get('auth-token')?.value ?? null
  if (!token) return null
  const payload = await verifyToken(token)
  if (!payload || !['atendente', 'admin'].includes(payload.role as string)) return null
  return payload as { username: string; name: string; role: string }
}

type Resultado =
  | { tipo: 'nao_encontrado' }
  | { tipo: 'cancelado' }
  | { tipo: 'editando' }
  | { tipo: 'metodo_fora' }
  | { tipo: 'ok'; recebidoEm: string; jaRecebido: boolean; pedido: Pedido }

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req)
  if (!auth) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 })

  let body: { id?: unknown; metodo?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Requisição inválida.' }, { status: 400 })
  }
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  const metodo = body.metodo === 'dinheiro' || body.metodo === 'cartao' ? body.metodo : null
  if (!id || id.length > 160 || !metodo) {
    return NextResponse.json({ error: 'Pedido e método (dinheiro ou cartão) são obrigatórios.' }, { status: 400 })
  }
  const campo = metodo === 'dinheiro' ? 'dinheiroRecebidoEm' : 'cartaoRecebidoEm'

  const resultado = await mutarPedidos<Pedido, Resultado>((pedidosFrescos) => {
    const index = pedidosFrescos.findIndex(p => p.id === id)
    if (index === -1) return { persistir: false, resultado: { tipo: 'nao_encontrado' } }
    const limpeza = limparEdicaoExpiradaSeNecessario(pedidosFrescos[index])
    if (limpeza.mudou) pedidosFrescos[index] = limpeza.pedido as Pedido
    const pedido = pedidosFrescos[index]
    if (lockEdicaoAtivo(pedido)) {
      return limpeza.mudou
        ? { persistir: true, pedidos: pedidosFrescos, resultado: { tipo: 'editando' } }
        : { persistir: false, resultado: { tipo: 'editando' } }
    }
    if (pedido.status === 'cancelado') {
      return limpeza.mudou
        ? { persistir: true, pedidos: pedidosFrescos, resultado: { tipo: 'cancelado' } }
        : { persistir: false, resultado: { tipo: 'cancelado' } }
    }
    if (!avaliarPagamentoTotalPedido(pedido).metodos[metodo]) {
      return limpeza.mudou
        ? { persistir: true, pedidos: pedidosFrescos, resultado: { tipo: 'metodo_fora' } }
        : { persistir: false, resultado: { tipo: 'metodo_fora' } }
    }
    const existente = pedido[campo]
    if (typeof existente === 'string' && existente.trim()) {
      const resultado: Resultado = { tipo: 'ok', recebidoEm: existente, jaRecebido: true, pedido }
      return limpeza.mudou
        ? { persistir: true, pedidos: pedidosFrescos, resultado }
        : { persistir: false, resultado }
    }
    const recebidoEm = new Date().toISOString()
    const atualizados = [...pedidosFrescos]
    atualizados[index] = { ...pedido, [campo]: recebidoEm }
    return {
      persistir: true,
      pedidos: atualizados,
      resultado: { tipo: 'ok', recebidoEm, jaRecebido: false, pedido: atualizados[index] },
    }
  })

  if (resultado.tipo === 'nao_encontrado') {
    return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 })
  }
  if (resultado.tipo === 'cancelado') {
    return NextResponse.json({ error: 'Este pedido foi cancelado.' }, { status: 409 })
  }
  if (resultado.tipo === 'editando') {
    return NextResponse.json(
      { error: 'O cliente está editando este pedido. Aguarde ele concluir ou o tempo de edição expirar.', code: 'cliente_editando' },
      { status: 409 },
    )
  }
  if (resultado.tipo === 'metodo_fora') {
    return NextResponse.json({ error: 'Este método não está no pagamento deste pedido.' }, { status: 409 })
  }
  return NextResponse.json({
    ok: true,
    metodo,
    recebidoEm: resultado.recebidoEm,
    ...(resultado.jaRecebido ? { jaRecebido: true } : {}),
    pagamento: avaliarPagamentoTotalPedido(resultado.pedido),
  })
}
