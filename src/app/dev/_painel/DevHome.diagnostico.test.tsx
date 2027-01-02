// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DevHome from './DevHome'
import type { DadosPanorama } from './carregarPanorama'

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => { const r = { push: vi.fn(), refresh }; return { useRouter: () => r } })

const dados: DadosPanorama = {
  horario: { inicio: 0, fim: 1440 },
  mapa: { ativo: true, recebidos: 12, emRevisao: 3, desenho: { areas: [{ x: 45, y: 63, total: 7, aprovado: true, pendentes: 1, confirmados: 1 }], areasEmColeta: [] }, cobertura: { total: 9, cobertos: 4, faltam: 5, percentual: 44 } },
  gps: { ativo: true, visitas: 228, marcaram: 183 },
}
const padrao = { original: 'sem cebola', interpretado: 'retirar cebola', vezes: 4, criadoEm: '2026-12-10T00:00:00Z' }
const antigo = [{ nivel: 'erro', mensagem: 'Erro no webhook WhatsApp', detalhe: 'TypeError', data: '2026-12-10T03:01:00Z' }]
const agora = Date.now()
const BOAS: Record<string, unknown> = {
  '/api/dev/health': { redis: { status: 'ok' }, orders: { status: 'ok' } },
  '/api/whatsapp/sinal': { sinal: { nivel: 'ok', titulo: 'ok', acao: null, itens: [] } },
  '/api/dev/whatsapp/monitoramento': {
    checkedAt: agora, since: agora, mode: 'canary', stage: 1, diagnostics: { historyRead: true }, incidents: [],
    health: { redis: 'ok', evolution: 'connected', qstash: 'ok', lastSignedWorkerSuccessAt: agora },
    metrics: { pending: 0, inFlight: 0, queued: 1, accepted: 1, failed: 0, ambiguous: 0, unresolved: 0, oldestWaitingMs: null },
  },
  '/api/dev/whatsapp/inbox-status': {
    checkedAt: agora, rollout: 'all', allowedPhoneCount: 0, active: true, agendaRecuperacao: 'ok', trafego: {},
    queue: { pending: 0, inFlight: 0, queuedTotal: 5, doneTotal: 5, ambiguousTotal: 0, unresolved: 0, lastWorkerAt: agora },
  },
  '/api/dev/assinatura-bloqueio': { ok: true, bloqueioManual: { blocked: false } },
  '/api/logs': antigo, '/api/padroes': [padrao], '/api/funcionarios': [],
}
type Resposta = (init?: RequestInit) => Response
const fake = vi.fn<typeof fetch>()
const json = (v: unknown, status = 200) => Response.json(v, { status })
function servidor(troca: Record<string, Resposta> = {}) {
  fake.mockImplementation(async (url, init) => {
    const u = String(url)
    return troca[u] ? troca[u](init) : u in BOAS ? json(BOAS[u]) : json({}, 503)
  })
}
const situacao = () => within(screen.getByRole('region', { name: 'Situação da loja' }))
const parte = (id: string) => within(document.getElementById(id)!)

beforeEach(() => { fake.mockReset(); refresh.mockClear(); vi.stubGlobal('fetch', fake); location.hash = '' })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Situação da loja', () => {
  it('fica verde quando tudo foi conferido, e cada linha abre a tela dela', async () => {
    servidor(); render(<DevHome dados={dados} />)
    expect(screen.getByText('Conferindo a loja…')).toBeTruthy()
    expect(await situacao().findByText('Está tudo bem na loja')).toBeTruthy()
    expect(situacao().getByRole('link', { name: /WhatsApp Conectado/ }).getAttribute('href')).toBe('/dev/whatsapp/monitoramento')
    expect(situacao().getByText(/Aberta agora/)).toBeTruthy()
  })
  it('com uma leitura falhando não fica verde e não apaga as outras', async () => {
    servidor({ '/api/dev/whatsapp/inbox-status': () => json({}, 503) }); render(<DevHome dados={dados} />)
    expect(await situacao().findByText('Não consegui conferir se o robô está lendo')).toBeTruthy()
    expect(await situacao().findByText('Liberada, sem bloqueio')).toBeTruthy()
    expect(screen.queryByText('Está tudo bem na loja')).toBeNull()
    expect(situacao().getByRole('link', { name: 'Abrir a Fila WhatsApp' }).getAttribute('href')).toBe('/dev/whatsapp-inbox')
  })
  it('deixa de ser verde se cair depois, ao atualizar', async () => {
    servidor(); render(<DevHome dados={dados} />)
    await situacao().findByText('Está tudo bem na loja')
    servidor({ '/api/dev/health': () => json({ redis: { status: 'down' }, orders: { status: 'down' } }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Atualizar' }))
    expect(await situacao().findByText('O sistema não consegue ler os pedidos')).toBeTruthy()
    expect(refresh).toHaveBeenCalledOnce()
  })
})

describe('Números da loja', () => {
  const linha = (nome: string) => within(screen.getByRole('region', { name: 'Números da loja' })).getByText(nome).closest('a')!.textContent
  it('mostra o dado real e separa zero, falha e contagem desligada', () => {
    servidor(); const { rerender } = render(<DevHome dados={dados} />)
    expect(linha('Lugar da entrega')).toContain('183 de 228 visitas marcaram o lugar')
    expect(linha('Nomes de rua')).toContain('3 nomes para conferir12 sugestões em 30 dias. 4 de 9 bairros')
    rerender(<DevHome dados={{ ...dados, gps: { ativo: true, visitas: null, marcaram: null }, mapa: { ...dados.mapa, recebidos: 0, emRevisao: 0 } }} />)
    expect(linha('Lugar da entrega')).toContain('Não deu para ler agora')
    expect(linha('Nomes de rua')).toContain('Nada para conferir0 sugestões')
    rerender(<DevHome dados={{ ...dados, gps: { ativo: false, visitas: null, marcaram: null } }} />)
    expect(linha('Lugar da entrega')).toContain('A contagem está desligada')
  })
  it('mostra o mapa com as regiões, e some se a leitura falhar', () => {
    servidor(); const { rerender } = render(<DevHome dados={dados} />)
    const mapa = within(screen.getByRole('region', { name: 'Mapa dos nomes de rua' }))
    expect(mapa.getByText('Confirmado e para conferir: 7 sugestões, 1 nome confirmado, 1 para conferir')).toBeTruthy()
    expect(mapa.getByRole('link', { name: 'Abrir o mapa' }).getAttribute('href')).toBe('/dev/analytics/mapa-colaborativo')
    rerender(<DevHome dados={{ ...dados, mapa: { ...dados.mapa, desenho: null } }} />)
    expect(screen.queryByRole('region', { name: 'Mapa dos nomes de rua' })).toBeNull()
  })
  it('a busca acha as telas', () => {
    servidor(); render(<DevHome dados={dados} />)
    fireEvent.change(screen.getByLabelText('Buscar tela'), { target: { value: 'pix' } })
    expect(within(screen.getByRole('region', { name: 'Telas encontradas' })).getByRole('link').getAttribute('href')).toBe('/dev/pix')
  })
})

describe('Partes fechadas da página', () => {
  it('o link com # abre a parte certa', async () => {
    servidor(); render(<DevHome dados={dados} />)
    const erros = document.getElementById('erros-dev') as HTMLDetailsElement
    expect(erros.open).toBe(false)
    location.hash = '#erros-dev'
    act(() => { window.dispatchEvent(new HashChangeEvent('hashchange')) })
    expect(erros.open).toBe(true)
  })
  it('uma falha no aprendizado não derruba os erros e só repete a leitura que falhou', async () => {
    let n = 0
    servidor({ '/api/padroes': () => ++n === 1 ? json({}, 503) : json([padrao]) }); render(<DevHome dados={dados} />)
    expect(await parte('erros-dev').findByText('O robô travou ao ler uma mensagem do WhatsApp')).toBeTruthy()
    expect(parte('erros-dev').getByText('10/12 às 00h01')).toBeTruthy()
    fireEvent.click(await parte('diagnostico-dev').findByRole('button', { name: 'Tentar de novo' }))
    expect(await parte('diagnostico-dev').findByText('retirar cebola')).toBeTruthy()
    expect(fake.mock.calls.filter(([u]) => u === '/api/logs')).toHaveLength(1)
  })
  it('não mostra sucesso se a correção falhar; mantém o texto para tentar de novo', async () => {
    let n = 0
    servidor({ '/api/padroes': init => init?.method !== 'PATCH' ? json([padrao]) : ++n === 1 ? json({}, 503) : json({ ok: true, padrao: { ...padrao, interpretado: 'sem cebola mesmo' } }) })
    render(<DevHome dados={dados} />)
    const p = parte('diagnostico-dev')
    fireEvent.click(await p.findByRole('button', { name: 'Corrigir sem cebola' }))
    fireEvent.change(p.getByLabelText('O robô deve entender'), { target: { value: 'sem cebola mesmo' } })
    fireEvent.click(p.getByRole('button', { name: 'Salvar' }))
    expect(await p.findByText(/Não consegui confirmar que salvou/)).toBeTruthy()
    expect(p.getByLabelText('O robô deve entender')).toHaveValue('sem cebola mesmo')
    fireEvent.click(p.getByRole('button', { name: 'Salvar' }))
    expect(await p.findByText('Salvo!')).toBeTruthy()
    expect(p.getByText('sem cebola mesmo')).toBeTruthy()
  })
  it('limpa a lista de erros somente com confirmação', async () => {
    servidor({ '/api/logs': init => init?.method === 'DELETE' ? json({ ok: true }) : json(antigo) }); render(<DevHome dados={dados} />)
    const p = parte('erros-dev')
    const apagou = () => fake.mock.calls.filter(([, i]) => i?.method === 'DELETE').length
    fireEvent.click(await p.findByRole('button', { name: 'Limpar lista' }))
    fireEvent.click(p.getByRole('button', { name: 'Voltar' }))
    expect(apagou()).toBe(0)
    fireEvent.click(p.getByRole('button', { name: 'Limpar lista' }))
    fireEvent.click(p.getByRole('button', { name: 'Apagar a lista' }))
    expect(await p.findByText('Nada anotado.')).toBeTruthy()
    await waitFor(() => expect(apagou()).toBe(1))
  })
  it('apagar pedidos exige senha e a frase exata', () => {
    servidor(); render(<DevHome dados={dados} />)
    const p = parte('reset-dev')
    const botao = p.getByRole('button', { name: 'Apagar pedidos e conversas' })
    fireEvent.change(p.getByLabelText('Senha para apagar'), { target: { value: 'x' } })
    expect(botao).toHaveProperty('disabled', true)
    fireEvent.change(p.getByLabelText(/Para confirmar/), { target: { value: 'RESETAR CHEFEBOT' } })
    expect(botao).toHaveProperty('disabled', false)
    expect(fake.mock.calls.some(([u]) => u === '/api/dev/reset')).toBe(false)
  })
})
