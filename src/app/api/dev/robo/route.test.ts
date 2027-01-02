import { beforeEach, describe, expect, it, vi } from 'vitest'
const { redis } = vi.hoisted(() => ({ redis: { hgetall: vi.fn(), get: vi.fn(), del: vi.fn(), scan: vi.fn() } }))
vi.mock('@/lib/redis', () => ({ redis }))
import { createToken, type Role } from '@/lib/auth'
import { GET } from './route'
import { GET as previaReset } from '../reset/route'

const req = async (role?: Role) => {
  const token = role && await createToken({ username: 'x', name: 'X', role })
  return { cookies: { get: () => token ? { value: token } : undefined } } as never
}
beforeEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); redis.hgetall.mockResolvedValue({ emprego: 1 }); redis.get.mockResolvedValue(true) })

describe('leituras da categoria Sistema', () => {
  it.each([['robô', GET], ['prévia de apagar', previaReset]])('%s: só dev lê', async (_n, rota) => {
    expect((await rota(await req())).status).toBe(401)
    expect((await rota(await req('admin'))).status).toBe(403)
    expect(redis.get).not.toHaveBeenCalled()
  })
  it('devolve 7 dias, e 503 se a memória cair', async () => {
    const d = await (await GET(await req('dev'))).json()
    expect(d).toMatchObject({ ligado: true }); expect(d.dias).toHaveLength(7)
    redis.hgetall.mockRejectedValue(new Error('fora'))
    expect((await GET(await req('dev'))).status).toBe(503)
  })
  it('a prévia conta pedidos, diz só se a senha existe e não apaga nada', async () => {
    vi.stubEnv('DEV_RESET_PASSWORD', 'segredo-qa'); redis.get.mockResolvedValue([1, 2, 3])
    const r = await previaReset(await req('dev')); const txt = await r.text()
    expect(JSON.parse(txt)).toEqual({ senhaCadastrada: true, pedidos: 3 })
    expect(txt).not.toContain('segredo')
    redis.get.mockRejectedValue(new Error('fora'))
    expect((await (await previaReset(await req('dev'))).json()).pedidos).toBeNull()
    expect(redis.del).not.toHaveBeenCalled()
  })
})
