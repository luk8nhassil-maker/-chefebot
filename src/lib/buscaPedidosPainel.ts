import { chaveOperacionalPedidoDashboard, inicioPeriodoPedidos, type PedidoDashboardTemporal } from './adminDashboardPedidos'
import type { Periodo } from './periodo'
import { premioDoPedido, type PedidoComPremio, type PremioDoPedido } from './premioDoPedido'

export const LIMITE_BUSCA_PEDIDOS = 20
export const MAX_CONSULTA_PEDIDOS = 80

export type PedidoFonteBusca = PedidoComPremio & PedidoDashboardTemporal & {
  id?: string
  numero?: number | string
  cliente?: string
  telefone?: string
  bairro?: string
  horario?: string
  data?: string
  isArchived?: boolean
  reservaCozinhaEm?: string
}

export type ResultadoBuscaPedido = {
  id: string
  numero: string | null
  cliente: string
  bairro: string
  status: string
  horario: string
  data: string
  arquivado: boolean
  premio: PremioDoPedido | null
}

function normalizar(valor: string) {
  return valor.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function telefoneLocal(valor: string) {
  const digitos = valor.split('@')[0].replace(/\D/g, '')
  return digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)
    ? digitos.slice(2) : digitos
}

function numeroCanonico(valor: string) {
  return valor.replace(/^0+(?=\d)/, '')
}

export function consultaPedidoValida(consulta: string) {
  const termo = consulta.trim()
  return termo.length <= MAX_CONSULTA_PEDIDOS && (/^#?\s*\d{1,24}$/.test(termo) || normalizar(termo).length >= 2)
}

const textoSeguro = (valor: unknown, maximo: number) => typeof valor === 'string' ? valor.trim().slice(0, maximo) : ''

function resumir(p: PedidoFonteBusca, id: string): ResultadoBuscaPedido {
  return {
    id, numero: p.numero == null ? null : String(p.numero).slice(0, 24),
    cliente: textoSeguro(p.cliente, 100), bairro: textoSeguro(p.bairro, 70), status: textoSeguro(p.status, 24),
    horario: textoSeguro(p.horario, 35), data: textoSeguro(p.data, 10),
    arquivado: p.isArchived === true, premio: premioDoPedido(p),
  }
}

export function buscarPedidosPainel(pedidos: readonly PedidoFonteBusca[], consulta: string, deslocamento: number, periodo: Periodo | null = null, agora = Date.now()) {
  const inicio = periodo && inicioPeriodoPedidos(periodo, agora)
  const termo = consulta.trim()
  const explicito = termo.startsWith('#')
  const numero = /^#?\s*\d+$/.test(termo) ? termo.replace(/[#\s]/g, '') : null
  const fone = !explicito && /^\+?[\d()\s.-]+$/.test(termo) ? telefoneLocal(termo) : ''
  const palavras = normalizar(termo).split(' ').filter(Boolean)
  const vistos = new Set<string>()
  const resultados: ResultadoBuscaPedido[] = []
  let encontrados = 0
  // O array oficial é gravado na ordem de inserção. Percorra o histórico
  // inteiro; só corta por data se a pessoa escolheu um período. Cada página só devolve 20 resumos.
  for (let i = pedidos.length - 1; i >= 0; i--) {
    const p = pedidos[i]
    if (typeof p?.id !== 'string' || !p.id || vistos.has(p.id)) continue
    vistos.add(p.id)
    const porNumero = numero !== null && (
      p.id === numero || (p.numero != null && String(p.numero) === numeroCanonico(numero))
    )
    const porTelefone = fone.length >= 4 && typeof p.telefone === 'string' && telefoneLocal(p.telefone).includes(fone)
    const porTexto = !explicito && !fone && palavras.length > 0 && [p.cliente, p.bairro].some(
      valor => typeof valor === 'string' && palavras.every(palavra => normalizar(valor).includes(palavra))
    )
    if (!porNumero && !porTelefone && !porTexto) continue
    if (inicio) {
      const dia = chaveOperacionalPedidoDashboard(p, agora)
      if (!dia || dia < inicio) continue
    }
    if (encontrados++ < deslocamento) continue
    if (resultados.length === LIMITE_BUSCA_PEDIDOS) return { resultados, proximo: deslocamento + resultados.length }
    resultados.push(resumir(p, p.id))
  }
  return { resultados, proximo: null }
}
