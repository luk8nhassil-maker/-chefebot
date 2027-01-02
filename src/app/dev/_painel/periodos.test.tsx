// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import EntregaWhatsappClient from '../entrega-whatsapp/EntregaWhatsappClient'
import RoboPage from '../mcp/page'
import ErrosDoSistema from './ErrosDoSistema'

vi.mock('@/components/SinalWhatsapp', () => ({ default: () => null }))
const fake = vi.fn<typeof fetch>()
const diaDe = (atras: number) => new Date(Date.now() - 3 * 36e5 - atras * 864e5).toISOString().slice(0, 10)
beforeEach(() => { fake.mockReset(); vi.stubGlobal('fetch', fake) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('robô: troca o período na mesma tela e nunca mostra número velho como novo', async () => {
  fake.mockImplementation(async url => String(url).endsWith('=semana')
    ? Response.json({ dias: [{ dia: diaDe(0), motivos: { emprego: 3 } }], ligado: true, geradoEm: Date.now() })
    : Response.json({}, { status: 503 }))
  render(<RoboPage />)
  expect(await screen.findByText('3 mensagens contadas até agora')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Semana' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: 'Ano' }))
  expect(await screen.findByText(/Não consegui abrir os dados/)).toBeTruthy()
  expect(screen.queryByText('3 mensagens contadas até agora')).toBeNull()
  expect(fake.mock.calls.map(([u]) => u)).toEqual(['/api/dev/robo?periodo=semana', '/api/dev/robo?periodo=ano'])
})

it('entrega: soma o período inteiro e avisa desde quando há números', async () => {
  const l = (enviadas: number, entregues: number) => ({ enviadas, entregues, aguardando: 0, naoChegaram: enviadas - entregues })
  const dia = (n: number, e: number, c: number) => ({ dia: diaDe(n), situacao: 'ok', porAparelho: { android: l(e, c), iphone: l(0, 0), outro: l(0, 0), desconhecido: l(0, 0) } })
  fake.mockImplementation(async () => Response.json({ ok: true, dias: [dia(0, 4, 4), dia(1, 6, 5), dia(2, 0, 0)] }))
  render(<EntregaWhatsappClient />)
  expect(await screen.findByText('Hoje: 4 de 4 chegaram')).toBeTruthy()
  expect(screen.getByText('5 de 6 chegaram')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Ano' }))
  expect(await screen.findByText('Últimos 12 meses: 9 de 10 chegaram')).toBeTruthy()
  expect(screen.getByText(/Só há números desde/)).toBeTruthy()
})

it('erros: Hoje esconde os de ontem', () => {
  const ontem = new Date(Date.now() - 2 * 864e5).toISOString()
  render(<ErrosDoSistema logs={[{ nivel: 'erro', mensagem: 'velho', data: ontem }, { nivel: 'erro', mensagem: 'novo', data: new Date().toISOString() }]} aoMudar={() => {}} tentarDeNovo={() => {}} />)
  expect(screen.getByText('velho')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
  expect(screen.queryByText('velho')).toBeNull()
  expect(screen.getByText('novo')).toBeTruthy()
})
