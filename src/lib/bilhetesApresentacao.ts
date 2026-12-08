import type { PedidoClienteResumo } from './clientePedidos'

export type FiltroBilhetes = 'todos' | 'andamento' | 'entregues'
export const FILTROS_BILHETES = [
  { id: 'todos', nome: 'Todos' },
  { id: 'andamento', nome: 'Em andamento' },
  { id: 'entregues', nome: 'Entregues' },
] as const

export function emAndamentoBilhete(p: PedidoClienteResumo) {
  return !p.isArchived && ['novo', 'em_preparo', 'saiu_entrega'].includes(p.status)
}

export function filtrarBilhetes(pedidos: PedidoClienteResumo[], filtro: FiltroBilhetes) {
  if (filtro === 'todos') return pedidos
  return pedidos.filter(p => filtro === 'andamento' ? emAndamentoBilhete(p) : p.status === 'entregue')
}

export function arteDoBilhete(nome: string) {
  const s = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const arte = /\bpizzas?\b/.test(s) ? 'pizza' :
    /macarronada/.test(s) ? 'macarronada' :
    /hamburguer|\bx[- ]/.test(s) ? 'hamburguer' :
    /pastel/.test(s) ? 'pastel-forno' :
    /\bsuco\b/.test(s) ? 'suco' :
    /coca[- ]cola/.test(s) ? 'coca-cola' :
    /guarana/.test(s) ? 'guarana-antarctica' :
    /lanche|batata|coxinha/.test(s) ? 'lanche' : null
  return arte ? `/cardapio/ilustracoes/home/${arte}.webp` : null
}

export function pagamentoDoBilhete(texto?: string) {
  const s = (texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  return [
    ...(/\bpix\b/.test(s) ? ['Pix'] as const : []),
    ...(/\bdinheiro\b/.test(s) ? ['Dinheiro'] as const : []),
    ...(/\b(cartao|credito|debito)\b/.test(s) ? ['Cartão'] as const : []),
    ...(/\bpremio\b.*sem cobranca/.test(s) ? ['Prêmio'] as const : []),
  ]
}

export const moedaBilhete = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
