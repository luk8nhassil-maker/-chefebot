import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'
import { redis } from '@/lib/redis'
import { verifyToken } from '@/lib/auth'

vi.mock('@/lib/redis', () => ({ redis: { get: vi.fn() } }))
vi.mock('@/lib/auth', () => ({ verifyToken: vi.fn() }))

const pedidos = [
  { id: '100001', numero: 4, cliente: 'João de Souza', telefone: '5598991234567@s.whatsapp.net', bairro: 'São José', status: 'novo', endereco: 'Segredo' },
  { id: '100002', numero: 4, cliente: 'Joana Lima', status: 'entregue', bairro: 'Jardim', isArchived: true, pix: { token: 'segredo' } },
  { id: '100003', numero: 5, cliente: 'Sérgio Silva', status: 'cancelado', bairro: 'Fábrica' },
  { id: '100003', numero: 5, cliente: 'Sérgio Silva', status: 'cancelado', bairro: 'Fábrica', isArchived: true },
  { id: '100004', numero: 41, cliente: 'Maria Santos', telefone: '98984507890', status: 'em_preparo' },
]
const req = (consulta: unknown, deslocamento?: number, token = true) => new NextRequest('https://painel.test/api/orders/busca', {
  method: 'POST',
  headers: { ...(token ? { cookie: 'auth-token=teste' } : {}), 'content-type': 'application/json' },
  body: JSON.stringify({ consulta, deslocamento }),
})

describe('Busca de pedidos, somente com histórico sintético', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(verifyToken).mockResolvedValue({ role: 'atendente' } as never)
    vi.mocked(redis.get).mockResolvedValue(pedidos)
  })

  it.each([
    ['JOAO Souza', ['100001']],
    ['sao jose', ['100001']],
    ['(98) 99123-4567', ['100001']],
    ['+55 (98) 99123-4567', ['100001']],
    ['#004', ['100002', '100001']],
    ['100004', ['100004']],
    ['Sergio', ['100003']],
    ['Jardim', ['100002']],
    ['#9', []],
  ])('encontra %s em todos os estados sem repetir pedido', async (consulta, ids) => {
    const resposta = await POST(req(consulta))
    expect(resposta.status).toBe(200)
    expect(resposta.headers.get('cache-control')).toBe('private, no-store')
    const { resultados } = await resposta.json()
    expect(resultados.map((p: { id: string }) => p.id)).toEqual(ids)
    expect(JSON.stringify(resultados)).not.toMatch(/endereco|telefone|pix|segredo/i)
    expect(redis.get).toHaveBeenCalledExactlyOnceWith('pedidos')
  })

  it('abre o bilhete completo de um arquivado, sem dados internos', async () => {
    vi.mocked(redis.get).mockResolvedValue([
      { id: 'a1', cliente: 'Ana', endereco: 'Rua A', isArchived: true, status: 'entregue', editSessionId: 'interno', pix: { status: 'pago', qrCodeBase64: 'imagem' } },
      { id: 'r1', cliente: 'Reservado', status: 'em_preparo', reservaCozinhaEm: '2026-12-21T20:00:00Z' },
    ])
    const abrir = (id: unknown, token = true) => POST(new NextRequest('https://painel.test/api/orders/busca', {
      method: 'POST', headers: { ...(token ? { cookie: 'auth-token=teste' } : {}), 'content-type': 'application/json' }, body: JSON.stringify({ id }),
    }))
    const ok = await abrir('a1')
    expect(ok.status).toBe(200)
    expect((await ok.json()).pedido).toEqual({ id: 'a1', cliente: 'Ana', endereco: 'Rua A', isArchived: true, status: 'entregue', pix: { status: 'pago' } })
    expect((await abrir('r1')).status).toBe(404)
    expect((await abrir('nada')).status).toBe(404)
    expect((await abrir('../x')).status).toBe(400)
    expect((await abrir('a1', false)).status).toBe(401)
  })

  it('marca o pedido de ganhador, mas não o cancelado', async () => {
    vi.mocked(redis.get).mockResolvedValue([
      { id: '1', cliente: 'Eduardo', status: 'entregue', premioRankingId: 'p1', data: '06/12/2026' },
      { id: '2', cliente: 'Eduardo', status: 'cancelado', premioRankingId: 'p2' },
      { id: '3', cliente: 'Eduardo', status: 'entregue', recompensaJornadaId: 'j1' },
      { id: '4', cliente: 'Eduardo', status: 'entregue' },
    ])
    const { resultados } = await (await POST(req('eduardo'))).json()
    expect(resultados.map((p: { premio: string | null }) => p.premio)).toEqual([null, 'presente', null, 'ranking'])
    expect(resultados[3].data).toBe('06/12/2026')
  })

  it('rejeita busca inválida, ausência de sessão e outro papel sem ler o Redis', async () => {
    expect((await POST(req('a'))).status).toBe(400)
    expect((await POST(req('#1', -1))).status).toBe(400)
    expect((await POST(req('#1', 0, false))).status).toBe(401)
    vi.mocked(verifyToken).mockResolvedValue({ role: 'entregador' } as never)
    expect((await POST(req('#1'))).status).toBe(401)
    expect(redis.get).not.toHaveBeenCalled()
  })

  it('pagina em 20 sem truncar os antigos; aceita admin', async () => {
    vi.mocked(verifyToken).mockResolvedValue({ role: 'admin' } as never)
    vi.mocked(redis.get).mockResolvedValue(Array.from({ length: 43 }, (_, i) => ({
      id: String(i), numero: i, cliente: 'Cliente Fictício', status: 'entregue', isArchived: i < 40,
    })))
    const p1 = await (await POST(req('cliente'))).json()
    const p2 = await (await POST(req('cliente', p1.proximo))).json()
    const p3 = await (await POST(req('cliente', p2.proximo))).json()
    expect([p1, p2, p3].map(p => p.resultados.length)).toEqual([20, 20, 3])
    expect(p3.proximo).toBeNull()
    expect(p3.resultados.map((p: { id: string }) => p.id)).toEqual(['2', '1', '0'])
  })

  it('não informa falso vazio se o formato de armazenamento estiver incorreto', async () => {
    vi.mocked(redis.get).mockResolvedValue({ indevido: true })
    expect((await POST(req('cliente'))).status).toBe(503)
  })
})
