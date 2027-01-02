import { NextRequest, NextResponse } from 'next/server'
import { redis } from '@/lib/redis'
import { autenticarRequisicao, exigirRole } from '@/lib/apiAuth'
import { chaveOperacionalPedidoDashboard, inicioPeriodoPedidos, type PedidoDashboardTemporal } from '@/lib/adminDashboardPedidos'
import { chaveExpedienteOperacional } from '@/lib/expedienteOperacional'
import { lerPeriodo, type Periodo } from '@/lib/periodo'
import { dataFinanceira, mesFinanceiro, somarValoresFinanceiros, type CustoFinanceiro as Custo, type StatusMesFinanceiro as MesStatus } from '@/lib/extratoFinanceiro'

type PedidoFinanceiro = PedidoDashboardTemporal & {
  id: string
  status?: string
  escalonado?: boolean
  total?: number | string
  cliente?: string
}

const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/
const SEM_CACHE = { headers: { 'Cache-Control': 'private, no-store' } }

function dataISO(data: string | undefined) {
  const partes = data?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return partes ? `${partes[3]}-${partes[2]}-${partes[1]}` : null
}

function dataBR(chave: string) {
  return chave.split('-').reverse().join('/')
}

async function lerCustos(mes: string) {
  const custos = await redis.get<Custo[]>(`custos:${mes}`)
  if (custos != null && (!Array.isArray(custos) || custos.some(custo => !Number.isFinite(custo?.valor)))) {
    throw new Error('custos_invalidos')
  }
  return custos ?? []
}

function mesesEntre(inicio: string, fim: string) {
  const meses: string[] = []
  for (let [ano, mes] = inicio.split('-').map(Number); ; mes === 12 ? (ano++, mes = 1) : mes++) {
    const chave = `${ano}-${String(mes).padStart(2, '0')}`
    if (chave > fim.slice(0, 7)) return meses
    meses.push(chave)
  }
}

async function lerExtrato(mes: string, periodo: Periodo, agora: number) {
  const hoje = chaveExpedienteOperacional(agora)
  // "Mês" aqui é o mês do calendário, escolhido na tela; os outros contam até hoje.
  const inicio = inicioPeriodoPedidos(periodo, agora)
  const meses = periodo === 'mes' ? [mes] : mesesEntre(inicio, hoje)
  const [listasCustos, status, historico] = await Promise.all([
    Promise.all(meses.map(lerCustos)),
    redis.get<MesStatus>(`mes_status:${mes}`),
    redis.get<PedidoFinanceiro[]>('pedidos'),
  ])
  if (historico != null && !Array.isArray(historico)) throw new Error('pedidos_invalidos')
  if (status != null && typeof status.fechado !== 'boolean') throw new Error('status_mes_invalido')

  const custos = listasCustos.flat().filter(custo => {
    if (periodo === 'mes') return true
    const dia = dataISO(custo.data)
    return dia !== null && dia >= inicio && dia <= hoje
  })
  const pedidos = (historico ?? []).flatMap(pedido => {
    if (pedido.status !== 'entregue' || pedido.escalonado) return []
    const chave = chaveOperacionalPedidoDashboard(pedido, agora)
    if (!chave || (periodo === 'mes' ? chave.slice(0, 7) !== mes : chave < inicio || chave > hoje)) return []

    const total = Number(pedido.total)
    if (pedido.total == null || pedido.total === '' || !Number.isFinite(total)) throw new Error('total_pedido_invalido')
    return [{ id: pedido.id, cliente: pedido.cliente ?? '', total, horario: pedido.horario ?? '', data: dataBR(chave) }]
  })
  const extrato = { custos, pedidos, status: status ?? { fechado: false }, faturamento: somarValoresFinanceiros(pedidos, pedido => pedido.total) }
  if (periodo !== 'ano') return extrato
  // Um ano de pedidos é grande demais para a lista: vai só o total de cada mês.
  const vendasPorMes = Object.fromEntries(meses.map(m => [m, somarValoresFinanceiros(pedidos.filter(p => dataISO(p.data)!.startsWith(m)), p => p.total)]))
  return { ...extrato, pedidos: [], vendasPorMes }
}

// GET: lido por /financeiro (financeiro) e /contador (contador), além de /admin.
const ROLES_LEITURA: Parameters<typeof exigirRole>[1] = ['admin', 'dev', 'financeiro', 'contador']
// POST/DELETE: só /financeiro (e /admin) registram/removem custos — contador
// não tem call site de escrita comprovado.
const ROLES_ESCRITA_CUSTO: Parameters<typeof exigirRole>[1] = ['admin', 'dev', 'financeiro']
// PATCH (fechar mês): só /contador chama — nenhum call site em /financeiro.
const ROLES_FECHAR_MES: Parameters<typeof exigirRole>[1] = ['admin', 'dev', 'contador']

export async function GET(req: NextRequest) {
  const negado = exigirRole(await autenticarRequisicao(req), ROLES_LEITURA)
  if (negado) return negado
  const { searchParams } = new URL(req.url)
  const agora = Date.now()
  const mes = searchParams.get('mes') ?? mesFinanceiro(agora)
  const pedido = searchParams.get('extrato')
  const periodo = lerPeriodo(pedido, null)
  if (!MES_VALIDO.test(mes) || (pedido !== null && periodo === null)) {
    return NextResponse.json({ ok: false, error: 'Período inválido.' }, { status: 400, ...SEM_CACHE })
  }
  try {
    if (periodo) return NextResponse.json(await lerExtrato(mes, periodo, agora), SEM_CACHE)
    const custos = await lerCustos(mes)
    const status = await redis.get<MesStatus>(`mes_status:${mes}`) || { fechado: false }
    return NextResponse.json({ custos, status }, SEM_CACHE)
  } catch {
    console.error('[ChefeBot][financeiro] Falha ao consultar lançamentos.')
    return NextResponse.json({ ok: false, error: 'Não foi possível consultar os lançamentos.' }, { status: 503, ...SEM_CACHE })
  }
}

export async function POST(req: NextRequest) {
  const negado = exigirRole(await autenticarRequisicao(req), ROLES_ESCRITA_CUSTO)
  if (negado) return negado
  try {
    const body = await req.json()
    const agora = Date.now()
    const mes = body.mes || mesFinanceiro(agora)
    if (!MES_VALIDO.test(mes)) return NextResponse.json({ ok: false, error: 'Mês inválido.' }, { status: 400 })

    // Verifica se mês está fechado
    const status = await redis.get<MesStatus>(`mes_status:${mes}`)
    if (status?.fechado) return NextResponse.json({ ok: false, error: 'Mês fechado pelo contador.' }, { status: 403 })

    const custos = await redis.get<Custo[]>(`custos:${mes}`) || []

    const valor = Number(body.valor)
    if ((typeof body.valor !== 'number' && typeof body.valor !== 'string') ||
      (typeof body.valor === 'string' && !body.valor.trim()) || !Number.isFinite(valor)) {
      return NextResponse.json({ ok: false, error: 'Valor inválido.' }, { status: 400 })
    }

    if (body.id) {
      // Atualiza existente
      const atualizados = custos.map(c => c.id === body.id ? { ...c, descricao: body.descricao, valor, categoria: body.categoria } : c)
      await redis.set(`custos:${mes}`, atualizados, { ex: 365 * 24 * 60 * 60 })
      return NextResponse.json({ ok: true })
    } else {
      // Cria novo
      const novo: Custo = {
        id: Date.now().toString(),
        descricao: body.descricao,
        valor,
        categoria: body.categoria || 'outros',
        data: dataFinanceira(agora),
        mes,
      }
      await redis.set(`custos:${mes}`, [...custos, novo], { ex: 365 * 24 * 60 * 60 })
      return NextResponse.json({ ok: true, custo: novo })
    }
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  const usuario = await autenticarRequisicao(req)
  const negado = exigirRole(usuario, ROLES_FECHAR_MES)
  if (negado) return negado
  try {
    // fechadoPor nunca vem do body — o cliente não é fonte confiável para
    // afirmar quem fechou o mês. Deriva sempre do usuário autenticado.
    const { mes } = await req.json()
    if (!MES_VALIDO.test(mes)) return NextResponse.json({ ok: false, error: 'Mês inválido.' }, { status: 400 })
    const extrato = await lerExtrato(mes, 'mes', Date.now())
    if (extrato.status.fechado) return NextResponse.json({ ok: true })
    const status: MesStatus = {
      fechado: true,
      fechadoEm: new Date().toISOString(),
      fechadoPor: usuario!.username,
    }
    await redis.set(`mes_status:${mes}`, status, { ex: 365 * 24 * 60 * 60 * 5 })
    return NextResponse.json({ ok: true })
  } catch {
    console.error('[ChefeBot][financeiro] Falha ao validar ou fechar o mês.')
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  const negado = exigirRole(await autenticarRequisicao(req), ROLES_ESCRITA_CUSTO)
  if (negado) return negado
  try {
    const { id, mes } = await req.json()
    if (!MES_VALIDO.test(mes)) return NextResponse.json({ ok: false, error: 'Mês inválido.' }, { status: 400 })
    const status = await redis.get<MesStatus>(`mes_status:${mes}`)
    if (status?.fechado) return NextResponse.json({ ok: false, error: 'Mês fechado.' }, { status: 403 })
    const custos = await redis.get<Custo[]>(`custos:${mes}`) || []
    await redis.set(`custos:${mes}`, custos.filter(c => c.id !== id))
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}