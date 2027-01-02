import { beforeEach, expect, it, vi } from 'vitest'
const m = vi.hoisted(() => ({ verify: vi.fn(), loc: vi.fn(), mapa: vi.fn(), token: 'qa' as string | undefined }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => m.token && { value: m.token } }) }))
vi.mock('@/lib/auth', () => ({ verifyToken: m.verify }))
vi.mock('../analytics/localizacao/page', () => ({ default: m.loc }))
vi.mock('../analytics/mapa-colaborativo/page', () => ({ default: m.mapa }))
import { abrirLocalizacao } from '../analytics/localizacao/abrirAqui'
import { abrirMapa } from '../analytics/mapa-colaborativo/abrirAqui'
beforeEach(() => { vi.resetAllMocks(); m.token = 'qa' })
it('só entrega a tela para desenvolvedor', async () => {
  m.verify.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: 'admin' })
  expect(await abrirMapa('')).toBeNull()
  expect(await abrirLocalizacao('')).toBeNull()
  m.token = undefined
  expect(await abrirMapa('')).toBeNull()
  expect(m.mapa).not.toHaveBeenCalled(); expect(m.loc).not.toHaveBeenCalled()
})
it('repassa só o que a tela conhece', async () => {
  m.verify.mockResolvedValue({ role: 'dev' })
  await abrirLocalizacao('periodo=30&x=1')
  expect(await m.loc.mock.calls[0][0].searchParams).toEqual({ periodo: '30' })
  await abrirMapa('revisao=confirmada&desenho=0&aqui=9')
  expect(await m.mapa.mock.calls[0][0].searchParams).toEqual({ demo: undefined, revisao: 'confirmada', desenho: '0', aqui: '1' })
})
