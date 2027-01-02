import { beforeEach, expect, it, vi } from 'vitest'
const { redis } = vi.hoisted(() => ({ redis: { hgetall: vi.fn(), hset: vi.fn(), hdel: vi.fn(), hlen: vi.fn() } }))
vi.mock('@/lib/redis', () => ({ redis }))
import { createToken, type Role } from '@/lib/auth'
import { GET, POST } from './route'

const req = async (role?: Role, corpo?: unknown, origin = 'https://loja.exemplo') => {
  const token = role && await createToken({ username: 'x', name: 'X', role })
  return { cookies: { get: () => token ? { value: token } : undefined }, headers: new Headers({ origin, host: 'loja.exemplo' }), nextUrl: { host: 'loja.exemplo' }, json: async () => corpo } as never
}
const bom = { frase: 'cade o motoboy', ensino: 'demora' }
beforeEach(() => { vi.resetAllMocks(); redis.hgetall.mockImplementation(async (k: string) => k.includes('frases') ? { 'cade o motoboy': 1 } : null); redis.hlen.mockResolvedValue(0) })

it('só dev lê e ensina, e só pela própria página', async () => {
  for (const [role, status] of [[undefined, 401], ['admin', 403]] as const) {
    expect((await GET(await req(role))).status).toBe(status)
    expect((await POST(await req(role, bom))).status).toBe(status)
  }
  expect((await POST(await req('dev', bom, 'https://outro.exemplo'))).status).toBe(403)
  expect(redis.hset).not.toHaveBeenCalled()
})
it('guarda a escolha, desfaz e recusa o que não conhece', async () => {
  expect(await (await GET(await req('dev'))).json()).toEqual({ frases: [{ frase: 'cade o motoboy', vezes: 14, ensino: null }] })
  expect((await POST(await req('dev', bom))).status).toBe(200)
  expect(redis.hset).toHaveBeenCalledExactlyOnceWith('robo:treino:ensinos', { 'cade o motoboy': 'demora' })
  expect((await POST(await req('dev', { ...bom, ensino: null }))).status).toBe(200)
  expect(redis.hdel).toHaveBeenCalledOnce()
  expect((await POST(await req('dev', { ...bom, ensino: 'aprovar_pix' }))).status).toBe(400)
  expect((await POST(await req('dev', { ...bom, frase: 'outra coisa' }))).status).toBe(404)
  redis.hgetall.mockRejectedValue(new Error('fora'))
  expect((await POST(await req('dev', bom))).status).toBe(503)
  expect((await GET(await req('dev'))).status).toBe(503)
})
