import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { verifyToken } from '@/lib/auth'
import { redis } from '@/lib/redis'
import { POST } from './route'
import { LER_HISTORICO_LUA } from './leitura'

vi.mock('@/lib/auth', () => ({ verifyToken: vi.fn() }))
vi.mock('@/lib/redis', () => ({ redis: { eval: vi.fn() } }))

const phone = '5598999990021'
const versao = 'a'.repeat(40)
const cursor = `31.${'b'.repeat(40)}`
function requisicao(corpo: unknown, cookie = true, site = 'same-origin') {
  return new NextRequest('https://chefebot.test/api/conversas/historico', {
    method: 'POST',
    headers: {
      ...(cookie ? { cookie: 'auth-token=teste' } : {}),
      'content-type': 'application/json', 'sec-fetch-site': site,
    },
    body: JSON.stringify(corpo),
  })
}

describe('Histórico do atendimento; registros fictícios apenas', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(verifyToken).mockResolvedValue({ role: 'atendente' } as never)
  })

  it('lê apenas duas chaves do telefone selecionado em um comando e não inclui o pedido', async () => {
    const mensagens = [{ autor: 'cliente', texto: 'Texto fictício', ts: 100 }]
    vi.mocked(redis.eval).mockResolvedValue(JSON.stringify({ versao, mensagens, proximo: cursor }))
    const resposta = await POST(requisicao({ phone }))
    expect(resposta.status).toBe(200)
    expect(resposta.headers.get('cache-control')).toBe('private, no-store')
    expect(await resposta.json()).toEqual({ mensagens, proximo: cursor, versao, inalterado: false })
    expect(redis.eval).toHaveBeenCalledExactlyOnceWith(LER_HISTORICO_LUA, [`conversa_full:${phone}`, `conversa:${phone}`], ['', '', '', '30'])
  })

  it('preserva o cursor em consultas anteriores e aceita a role admin', async () => {
    vi.mocked(verifyToken).mockResolvedValue({ role: 'admin' } as never)
    vi.mocked(redis.eval).mockResolvedValue({ versao, mensagens: [], proximo: null })
    expect((await POST(requisicao({ phone, antes: cursor }))).status).toBe(200)
    expect(vi.mocked(redis.eval).mock.calls[0]?.[2]).toEqual(['31', 'b'.repeat(40), '', '30'])
  })

  it('informa claramente o delta inalterado e o cursor expirado', async () => {
    vi.mocked(redis.eval).mockResolvedValueOnce({ versao, inalterado: true }).mockResolvedValueOnce({ expirado: true })
    expect(await (await POST(requisicao({ phone, versao }))).json()).toEqual({ mensagens: [], proximo: null, versao, inalterado: true })
    const expirada = await POST(requisicao({ phone, antes: cursor }))
    expect(expirada.status).toBe(409)
    expect(await expirada.json()).toMatchObject({ code: 'CURSOR_EXPIRADO' })
  })

  it('recusa visitante, terceiro e inputs não canônicos sem consultar o Redis', async () => {
    expect((await POST(requisicao({ phone }, false))).status).toBe(401)
    expect((await POST(requisicao({ phone, antes: cursor, versao }))).status).toBe(400)
    expect((await POST(requisicao({ phone: 'x:1', antes: cursor }))).status).toBe(400)
    expect((await POST(requisicao({ phone }, true, 'cross-site'))).status).toBe(400)
    vi.mocked(verifyToken).mockResolvedValue({ role: 'entregador' } as never)
    expect((await POST(requisicao({ phone }))).status).toBe(401)
    expect(redis.eval).not.toHaveBeenCalled()
  })

  it('não expõe a mensagem crua do Redis em falha', async () => {
    vi.mocked(redis.eval).mockRejectedValue(new Error('segredo'))
    const resposta = await POST(requisicao({ phone }))
    expect(resposta.status).toBe(503)
    expect(await resposta.text()).not.toContain('segredo')
  })
})
