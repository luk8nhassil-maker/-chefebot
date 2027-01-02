import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
const m = vi.hoisted(() => ({ verify: vi.fn(), ativa: vi.fn(), consultar: vi.fn(), antiga: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'qa' }) }) }))
vi.mock('next/navigation', () => ({ redirect: () => { throw Error('LOGIN') } }))
vi.mock('@/lib/auth', () => ({ verifyToken: m.verify }))
vi.mock('@/lib/localizacaoCheckoutToken', () => ({ analyticsLocalizacaoAtivo: () => true }))
vi.mock('@/lib/localizacaoCheckoutStore', () => ({ lerLocalizacaoCheckout: m.antiga }))
vi.mock('@/lib/localizacaoTentativasStore.server', () => ({ medicaoTentativasAtiva: m.ativa, consultarTentativas: m.consultar }))
import Tela from './page'
const abrir = async (periodo?: string) => renderToStaticMarkup(await Tela({ searchParams: Promise.resolve({ periodo }) }))
beforeEach(() => {
  vi.resetAllMocks(); m.verify.mockResolvedValue({ role: 'dev' }); m.ativa.mockReturnValue(true); m.antiga.mockRejectedValue(Error('rede'))
  m.consultar.mockResolvedValue({ total: { sessoes: 2, validaram: 1, gps1: 1 }, andamento: 0, semConfirmacao: 1 })
})
it('só abre para dev', async () => {
  m.verify.mockResolvedValue({ role: 'atendente' })
  await expect(abrir()).rejects.toThrow('LOGIN')
  expect(m.consultar).not.toHaveBeenCalled()
})
it('respeita o período e avisa que a contagem antiga vai só até 7 dias', async () => {
  const html = await abrir('mes')
  expect(m.consultar).toHaveBeenCalledWith(30); expect(m.consultar).toHaveBeenCalledTimes(3); expect(m.antiga).toHaveBeenCalledWith(7)
  expect(html).toContain('1 de 2 visitas marcaram o lugar da entrega')
  expect(html).toContain('Mostra só os últimos 7 dias.')
  expect(html).toContain('Não consegui abrir estes números')
})
it('não oferece nem aceita o ano: a privacidade promete apagar em 30 dias', async () => {
  const html = await abrir('ano')
  expect(m.consultar).toHaveBeenCalledWith(30)
  expect(html).not.toContain('>Ano<')
  expect(html).toContain('aria-current="page"')
})
it('separa desligada, sem resposta e vazia', async () => {
  m.ativa.mockReturnValue(false); expect(await abrir()).toContain('A contagem está desligada')
  m.ativa.mockReturnValue(true); m.consultar.mockRejectedValueOnce(Error('rede')); expect(await abrir()).toContain('Não consegui abrir os números')
  m.consultar.mockResolvedValue({ total: {}, andamento: 0, semConfirmacao: 0 }); expect(await abrir()).toContain('Nenhuma visita neste período')
})
