import type { PedidoEntregador } from '@/types/entregador'
const CHAVE = 'chefe_entrega_ativa_v1'
export const MAX_ROTA_OFFLINE_MS = 4 * 60 * 60_000
const TOKEN = /^(?:[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i
type Guarda = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type RotaOffline = {
  dono: string
  pedidoId: string
  numero?: number
  endereco: string
  limite: number
  versao: string
  semPino: boolean
  pendente: boolean
  trajeto?: [number, number][]
}
const storage = (): Guarda | null => { try { return window.localStorage } catch { return null } }
const valido = (a: unknown): a is [number, number] => Array.isArray(a) && a.length === 2 &&
  typeof a[0] === 'number' && Math.abs(a[0]) <= 180 && typeof a[1] === 'number' && Math.abs(a[1]) <= 90

export function lerRotaOffline(agora = Date.now(), dados = storage()): RotaOffline | null {
  try {
    const bruto = dados?.getItem(CHAVE)
    if (!bruto) return null
    const r = JSON.parse(bruto) as RotaOffline
    if (r && typeof r.dono === 'string' && r.dono.length <= 100 && typeof r.pedidoId === 'string' && r.pedidoId.length <= 100 &&
        typeof r.endereco === 'string' && r.endereco.length <= 380 && Number.isFinite(r.limite) && r.limite > agora &&
        r.limite <= agora + MAX_ROTA_OFFLINE_MS && typeof r.versao === 'string' && TOKEN.test(r.versao) &&
        typeof r.semPino === 'boolean' && typeof r.pendente === 'boolean' &&
        (r.trajeto === undefined || Array.isArray(r.trajeto) && r.trajeto.length <= 250 && r.trajeto.every(valido))) return r
    dados?.removeItem(CHAVE)
  } catch { /* Sem armazenamento, mantém o fluxo online. */ }
  return null
}

export function guardarRotaOffline(r: RotaOffline, dados = storage()): boolean {
  try {
    if (!dados) return false
    dados.setItem(CHAVE, JSON.stringify(r))
    return true
  } catch { return false }
}

export function limparRotaOffline(dados = storage()) {
  try { dados?.removeItem(CHAVE) } catch { /* sem armazenamento */ }
}

export function amostrarTrajeto(trajeto: [number, number][]): [number, number][] {
  if (!trajeto.every(valido)) return []
  const passo = Math.ceil((trajeto.length - 1) / 249)
  return passo > 1 ? trajeto.filter((_, i) => i % passo === 0 || i === trajeto.length - 1) : trajeto
}

export function guardarPedidoEmRota(p: PedidoEntregador, pendente = false, agora = Date.now(), dados = storage()) {
  const versao = p.saidaSemPinoId ?? p.versaoConclusao
  if (p.status !== 'em_rota' || !versao || !TOKEN.test(versao)) return false
  const anterior = lerRotaOffline(agora, dados)
  const mesma = anterior?.pedidoId === p.pedidoId && anterior?.versao === versao && anterior?.dono === p.entregadorId
  // Uma pendência nunca é sobrescrita por um segundo pedido ativo.
  if (!mesma && anterior?.pendente) return false
  return guardarRotaOffline({
    dono: p.entregadorId, pedidoId: p.pedidoId, numero: p.numeroPedido,
    endereco: p.endereco.slice(0, 380), limite: mesma ? anterior.limite : agora + MAX_ROTA_OFFLINE_MS,
    versao, semPino: Boolean(p.saidaSemPinoId), pendente: pendente || Boolean(mesma && anterior.pendente),
    ...(mesma && anterior.trajeto ? { trajeto: anterior.trajeto } : {}),
  }, dados)
}

export function estadoPendente(rota: RotaOffline, pedidos: PedidoEntregador[]) {
  const p = pedidos.find(p => p.pedidoId === rota.pedidoId && p.entregadorId === rota.dono)
  if (p?.status === 'entregue') return 'confirmada'
  if (p?.status === 'em_rota' && (p.saidaSemPinoId ?? p.versaoConclusao) === rota.versao) return 'enviar'
  return 'mudou'
}
