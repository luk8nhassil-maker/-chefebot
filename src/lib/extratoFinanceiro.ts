import { FUSO_EXPEDIENTE } from './expedienteOperacional'
import type { Periodo } from './periodo'

export type CustoFinanceiro = {
  id: string
  descricao: string
  valor: number
  categoria: string
  data: string
  mes: string
}

export type StatusMesFinanceiro = {
  fechado: boolean
  fechadoEm?: string
  fechadoPor?: string
}

export type VendaExtrato = {
  id: string
  cliente: string
  total: number
  horario: string
  data: string
}

export type ExtratoFinanceiro = {
  custos: CustoFinanceiro[]
  pedidos: VendaExtrato[]
  status: StatusMesFinanceiro
  faturamento: number
  /** Só no Ano: total vendido por mês ("2027-01"), no lugar da lista de pedidos. */
  vendasPorMes?: Record<string, number>
}

export type PeriodoFinanceiro = Periodo

const formatoData = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_EXPEDIENTE })

export function dataFinanceira(agora = Date.now()) {
  return formatoData.format(agora)
}

export function mesFinanceiro(agora = Date.now()) {
  const [, mes, ano] = dataFinanceira(agora).split('/')
  return `${ano}-${mes}`
}

export function rotuloMesFinanceiro(mes: string) {
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${mes}-01T00:00:00Z`))
}

export function somarValoresFinanceiros<T>(itens: T[], valor: (item: T) => number) {
  return itens.reduce((total, item) => total + Math.round(valor(item) * 100), 0) / 100
}

export async function buscarExtratoFinanceiro(mes: string, periodo: PeriodoFinanceiro, signal: AbortSignal) {
  const resposta = await fetch(`/api/financeiro?mes=${mes}&extrato=${periodo}`, { cache: 'no-store', signal })
  if (!resposta.ok) throw new Error('Falha ao carregar o extrato.')
  const extrato: ExtratoFinanceiro = await resposta.json()
  if (!Array.isArray(extrato.custos) || !Array.isArray(extrato.pedidos) || typeof extrato.status?.fechado !== 'boolean' || !Number.isFinite(extrato.faturamento)) {
    throw new Error('O extrato retornou dados incompletos.')
  }
  return extrato
}
