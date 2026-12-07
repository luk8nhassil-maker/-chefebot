export const ESTADOS_ATENDIMENTO = ['novo', 'em_preparo', 'saiu_entrega', 'entregue', 'cancelado'] as const
export type StatusAtendimento = typeof ESTADOS_ATENDIMENTO[number]
export type PedidoEstadoVisto = { status: StatusAtendimento; atualizadoEm: string | null }

export const PROXIMA_ETAPA_ATENDIMENTO: Record<StatusAtendimento, StatusAtendimento | null> = {
  novo: 'em_preparo', em_preparo: 'saiu_entrega', saiu_entrega: 'entregue', entregue: null, cancelado: null,
}

type PedidoParaAcao = {
  status: StatusAtendimento
  statusAtualizadoEm?: string | null
  pagamento?: string
  pixConfirmado?: boolean
  isArchived?: boolean
  pix?: { status?: string } | null
}

export function ehStatusAtendimento(v: unknown): v is StatusAtendimento {
  return typeof v === 'string' && ESTADOS_ATENDIMENTO.some(s => s === v)
}

export function parseEstadoVisto(v: unknown): PedidoEstadoVisto | null {
  if (!v || typeof v !== 'object') return null
  const { status, atualizadoEm } = v as { status?: unknown; atualizadoEm?: unknown }
  if (!ehStatusAtendimento(status) || (atualizadoEm !== null && (typeof atualizadoEm !== 'string' || atualizadoEm.length > 64))) return null
  return { status, atualizadoEm }
}

export function estadoVistoDoPedido(p: PedidoParaAcao): PedidoEstadoVisto {
  return { status: p.status, atualizadoEm: p.statusAtualizadoEm ?? null }
}

export function pixPendenteParaAceite(p: PedidoParaAcao): boolean {
  return p.status === 'novo'
    && (p.pagamento ?? '').toLowerCase().includes('pix')
    && p.pixConfirmado !== true
    && p.pix?.status !== 'confirmado'
}

export function conflitoNaAcaoAtendente(
  p: PedidoParaAcao,
  proximo: StatusAtendimento,
  estadoVisto: PedidoEstadoVisto | null,
  avancar: boolean,
): string | null {
  if (p.isArchived && (estadoVisto || avancar)) return 'Este pedido foi arquivado. Atualize o painel.'
  if (estadoVisto && (p.status !== estadoVisto.status || (p.statusAtualizadoEm ?? null) !== estadoVisto.atualizadoEm)) {
    return 'Este pedido mudou em outra tela. Atualize o painel antes de continuar.'
  }
  if (avancar && PROXIMA_ETAPA_ATENDIMENTO[p.status] !== proximo) {
    return 'Esta ação não corresponde à etapa atual do pedido.'
  }
  if (proximo !== 'novo' && proximo !== 'cancelado' && pixPendenteParaAceite(p)) {
    return 'Confira o Pix antes de avançar ou finalizar este pedido.'
  }
  return null
}
