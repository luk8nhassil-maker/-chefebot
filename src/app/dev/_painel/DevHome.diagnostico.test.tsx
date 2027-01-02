// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LinkAqui } from '@/components/TelaAqui'
import RevisarAqui from '../analytics/mapa-colaborativo/RevisarAqui'
import DevHome from './DevHome'
import type { DadosPanorama } from './carregarPanorama'

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => { const r = { push: vi.fn(), refresh }; return { useRouter: () => r } })

const montar = { localizacao: vi.fn(), mapa: vi.fn() }

const dados: DadosPanorama = {
  horario: { horaAbertura: 0, horaFechamento: 24 },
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
    checkedAt: agora, rollout: 'all', allowedPhoneCount: 0, active: true, agendaRecuperacao: 'ok', trafego: { desde: null, dias: [], total7d: 0, picoHora: null, picoMinuto: null },
    queue: { pending: 0, inFlight: 0, queuedTotal: 5, doneTotal: 5, ambiguousTotal: 0, unresolved: 0, lastWorkerAt: agora },
  },
  '/api/dev/assinatura-bloqueio': { ok: true, bloqueioManual: { blocked: false } },
  '/api/logs': antigo, '/api/padroes': [padrao], '/api/funcionarios': [], '/api/dev/reset': { senhaCadastrada: true, pedidos: 1234 },
  '/api/dev/treino': { frases: [] },
  '/api/dev/robo': { dias: [], ligado: true, geradoEm: 1 },
}
type Resposta = (init?: RequestInit) => Response
const fake = vi.fn<typeof fetch>()
const json = (v: unknown, status = 200) => Response.json(v, { status })
function servidor(troca: Record<string, Resposta> = {}) {
  fake.mockImplementation(async (url, init) => {
    const u = String(url).split('?')[0]
    return troca[u] ? troca[u](init) : u in BOAS ? json(BOAS[u]) : json({}, 503)
  })
}
const situacao = () => within(screen.getByRole('region', { name: 'Situação da loja' }))
const abrirLinha = (id: string) => { const d = document.getElementById(id) as HTMLDetailsElement; d.open = true; fireEvent(d, new Event('toggle')) }
const parte = (id: string) => within(document.getElementById(id)!)

beforeEach(() => { fake.mockReset(); montar.localizacao.mockReset(); montar.mapa.mockReset(); refresh.mockClear(); vi.stubGlobal('fetch', fake); location.hash = '' })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Situação da loja', () => {
  it('fica verde quando tudo foi conferido, e nenhuma linha troca de tela', async () => {
    servidor(); render(<DevHome montar={montar} dados={dados} />)
    expect(screen.getByText('Conferindo a loja…')).toBeTruthy()
    expect(await situacao().findByText('Está tudo bem na loja')).toBeTruthy()
    expect(situacao().getByText('Conectado, enviando e recebendo')).toBeTruthy()
    expect(situacao().queryByRole('link')).toBeNull()
    expect(situacao().getByText(/Aberta agora/)).toBeTruthy()
  })
  it('com uma leitura falhando não fica verde e não apaga as outras', async () => {
    servidor({ '/api/dev/whatsapp/inbox-status': () => json({}, 503) }); render(<DevHome montar={montar} dados={dados} />)
    expect(await situacao().findByText('Não consegui conferir se o robô está lendo')).toBeTruthy()
    expect(await situacao().findByText('Liberada, sem bloqueio')).toBeTruthy()
    expect(screen.queryByText('Está tudo bem na loja')).toBeNull()
    expect(situacao().getByRole('link', { name: 'Ver o que houve' }).getAttribute('href')).toBe('#fila-dev')
  })
  it('deixa de ser verde se cair depois, ao atualizar', async () => {
    servidor(); render(<DevHome montar={montar} dados={dados} />)
    await situacao().findByText('Está tudo bem na loja')
    servidor({ '/api/dev/health': () => json({ redis: { status: 'down' }, orders: { status: 'down' } }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Atualizar' }))
    expect(await situacao().findByText('O sistema não consegue ler os pedidos')).toBeTruthy()
    expect(refresh).toHaveBeenCalledOnce()
  })
})

describe('Abrir ali mesmo', () => {
  it('só busca ao tocar, mostra o conteúdo no lugar, deixa a tela cheia à mão e fecha', async () => {
    servidor(); render(<DevHome montar={montar} dados={dados} />)
    await situacao().findByText('Está tudo bem na loja')
    const lidas = () => fake.mock.calls.filter(([u]) => u === '/api/dev/whatsapp/inbox-status').length
    expect(lidas()).toBe(1)
    abrirLinha('fila-dev')
    expect(await parte('fila-dev').findByText('Mensagens que os clientes mandaram')).toBeTruthy()
    expect(lidas()).toBe(2)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(parte('fila-dev').getByRole('link', { name: 'Abrir em tela cheia' }).getAttribute('href')).toBe('/dev/whatsapp-inbox')
    fireEvent.click(parte('fila-dev').getByRole('button', { name: 'Fechar' }))
    expect((document.getElementById('fila-dev') as HTMLDetailsElement).open).toBe(false)
  })
  it('uma parte que quebra avisa ali e não derruba a página', async () => {
    const aviso = vi.spyOn(console, 'error').mockImplementation(() => {})
    servidor({ '/api/dev/whatsapp/inbox-status': () => json({ ...(BOAS['/api/dev/whatsapp/inbox-status'] as object), trafego: null }) })
    render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('fila-dev')
    expect(await parte('fila-dev').findByText(/Não consegui mostrar esta parte/)).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Visão geral')
    aviso.mockRestore()
  })
  it('o plano mostra a situação sem botão que trava ou destrava', async () => {
    servidor({ '/api/dev/assinatura-bloqueio': () => json({ ok: true, bloqueioManual: { blocked: true, valorCentavos: 24999, updatedAt: null, updatedBy: null } }) })
    render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('plano-dev')
    expect(await parte('plano-dev').findByText(/cobrando R\$\s249,99/)).toBeTruthy()
    expect(parte('plano-dev').getAllByRole('button').map(b => b.textContent)).toEqual(['Fechar'])
  })
  it('tela do servidor: período troca ali, falha avisa e deixa tentar de novo', async () => {
    servidor(); montar.localizacao.mockResolvedValueOnce(null).mockResolvedValue(<LinkAqui href="?periodo=30">30 dias</LinkAqui>)
    render(<DevHome montar={montar} dados={dados} />)
    expect(montar.localizacao).not.toHaveBeenCalled()
    abrirLinha('entrega-dev')
    expect(await parte('entrega-dev').findByText(/Entre de novo como desenvolvedor/)).toBeTruthy()
    fireEvent.click(parte('entrega-dev').getByRole('button', { name: 'Tentar de novo' }))
    fireEvent.click(await parte('entrega-dev').findByRole('link', { name: '30 dias' }))
    await waitFor(() => expect(montar.localizacao).toHaveBeenLastCalledWith('periodo=30'))
  })
  it('conferir um nome salva, mostra o resultado e atualiza os números de fora', async () => {
    servidor(); const salvar = vi.fn().mockResolvedValue('confirmada')
    montar.mapa.mockResolvedValue(<RevisarAqui salvar={salvar}><button name="acao" value="confirmar">Confirmar</button></RevisarAqui>)
    const { rerender } = render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('nomes-dev')
    fireEvent.click(await parte('nomes-dev').findByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(montar.mapa).toHaveBeenLastCalledWith('revisao=confirmada&desenho=0'))
    expect(salvar).toHaveBeenCalledOnce(); expect(refresh).toHaveBeenCalledOnce()
    // A atualização da página traz funções novas: a parte aberta não recomeça.
    const nova = vi.fn()
    rerender(<DevHome montar={{ localizacao: nova, mapa: nova }} dados={dados} />)
    await act(async () => {})
    expect(nova).not.toHaveBeenCalled()
  })
})

describe('Números da loja', () => {
  const linha = (nome: string) => screen.getByText(nome).closest('summary')!.textContent
  it('mostra o dado real e separa zero, falha e contagem desligada', () => {
    servidor(); const { rerender } = render(<DevHome montar={montar} dados={dados} />)
    expect(linha('Lugar da entrega')).toContain('183 de 228 visitas marcaram o lugar')
    expect(linha('Nomes de rua')).toContain('3 nomes para conferir12 sugestões em 30 dias. 4 de 9 bairros')
    rerender(<DevHome montar={montar} dados={{ ...dados, gps: { ativo: true, visitas: null, marcaram: null }, mapa: { ...dados.mapa, recebidos: 0, emRevisao: 0 } }} />)
    expect(linha('Lugar da entrega')).toContain('Não deu para ler agora')
    expect(linha('Nomes de rua')).toContain('Nada para conferir0 sugestões')
    rerender(<DevHome montar={montar} dados={{ ...dados, gps: { ativo: false, visitas: null, marcaram: null } }} />)
    expect(linha('Lugar da entrega')).toContain('A contagem está desligada')
  })
  it('mostra o mapa com as regiões, e só o desenho some se a leitura falhar', () => {
    servidor(); const { rerender } = render(<DevHome montar={montar} dados={dados} />)
    const mapa = within(screen.getByRole('region', { name: 'Mapa dos nomes de rua' }))
    expect(mapa.getByText('Confirmado e para conferir: 7 sugestões, 1 nome confirmado, 1 para conferir')).toBeTruthy()
    expect(mapa.getByText('3 nomes para conferir')).toBeTruthy()
    rerender(<DevHome montar={montar} dados={{ ...dados, mapa: { ...dados.mapa, desenho: null } }} />)
    expect(screen.queryByRole('img', { name: /Regiões aproximadas/ })).toBeNull()
    expect(mapa.getByText('Nomes de rua')).toBeTruthy()
  })
  it('a busca acha as telas', () => {
    servidor(); render(<DevHome montar={montar} dados={dados} />)
    fireEvent.change(screen.getByLabelText('Buscar tela'), { target: { value: 'pix' } })
    expect(within(screen.getByRole('region', { name: 'Telas encontradas' })).getByRole('link').getAttribute('href')).toBe('/dev/pix')
  })
})

describe('Partes fechadas da página', () => {
  it('o link com # abre a parte certa', async () => {
    servidor(); render(<DevHome montar={montar} dados={dados} />)
    const erros = document.getElementById('erros-dev') as HTMLDetailsElement
    expect(erros.open).toBe(false)
    location.hash = '#erros-dev'
    act(() => { window.dispatchEvent(new HashChangeEvent('hashchange')) })
    expect(erros.open).toBe(true)
  })
  it('uma falha no aprendizado não derruba os erros e só repete a leitura que falhou', async () => {
    let n = 0
    servidor({ '/api/padroes': () => ++n === 1 ? json({}, 503) : json([padrao]) }); render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('erros-dev'); abrirLinha('diagnostico-dev'); abrirLinha('robo-antigo-dev')
    expect(await parte('erros-dev').findByText('O robô travou ao ler uma mensagem do WhatsApp')).toBeTruthy()
    expect(parte('erros-dev').getByText('10/12 às 00h01')).toBeTruthy()
    fireEvent.click(await parte('diagnostico-dev').findByRole('button', { name: 'Tentar de novo' }))
    expect(await parte('diagnostico-dev').findByText('retirar cebola')).toBeTruthy()
    expect(fake.mock.calls.filter(([u]) => u === '/api/logs')).toHaveLength(1)
  })
  it('não mostra sucesso se a correção falhar; mantém o texto para tentar de novo', async () => {
    let n = 0
    servidor({ '/api/padroes': init => init?.method !== 'PATCH' ? json([padrao]) : ++n === 1 ? json({}, 503) : json({ ok: true, padrao: { ...padrao, interpretado: 'sem cebola mesmo' } }) })
    render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('diagnostico-dev'); abrirLinha('robo-antigo-dev')
    const p = parte('robo-antigo-dev')
    fireEvent.click(await p.findByRole('button', { name: 'Corrigir sem cebola' }))
    fireEvent.change(p.getByLabelText('O robô deve entender'), { target: { value: 'sem cebola mesmo' } })
    fireEvent.click(p.getByRole('button', { name: 'Salvar' }))
    expect(await p.findByText(/Não consegui confirmar que salvou/)).toBeTruthy()
    expect(p.getByLabelText('O robô deve entender')).toHaveValue('sem cebola mesmo')
    fireEvent.click(p.getByRole('button', { name: 'Salvar' }))
    expect(await p.findByText('Salvo!')).toBeTruthy()
    expect(p.getByText('sem cebola mesmo')).toBeTruthy()
  })
  it('ensina uma frase: só diz Pronto quando o servidor confirma, e dá para apagar', async () => {
    let n = 0
    const frases = [{ frase: 'cade o motoboy', vezes: 3, ensino: null }]
    servidor({ '/api/dev/treino': init => init?.method !== 'POST' ? json({ frases }) : ++n === 1 ? json({}, 503) : json({ ok: true }) })
    render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('diagnostico-dev')
    const p = parte('diagnostico-dev')
    expect(await p.findByText('Apareceu 3 vezes')).toBeTruthy()
    fireEvent.click(p.getByRole('button', { name: 'Ensinar cade o motoboy' }))
    fireEvent.click(p.getByRole('button', { name: 'Saber do pedido que já fez' }))
    expect(await p.findByText(/Não consegui confirmar que salvou/)).toBeTruthy()
    fireEvent.click(p.getByRole('button', { name: 'Saber do pedido que já fez' }))
    expect(await p.findByText(/^Pronto!/)).toBeTruthy()
    expect(p.getByText('O que você já ensinou (1)')).toBeTruthy()
    expect(JSON.parse(String(fake.mock.calls.filter(([, i]) => i?.method === 'POST').at(-1)![1]!.body))).toEqual({ frase: 'cade o motoboy', ensino: 'demora' })
    fireEvent.click(p.getByRole('button', { name: 'Mudar cade o motoboy' }))
    fireEvent.click(p.getByRole('button', { name: 'Apagar o que ensinei' }))
    expect(await p.findByText(/voltou para a lista/)).toBeTruthy()
  })
  it('limpa a lista de erros somente com confirmação', async () => {
    servidor({ '/api/logs': init => init?.method === 'DELETE' ? json({ ok: true }) : json(antigo) }); render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('erros-dev')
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
  it('junta erros repetidos numa linha e separa o que não é problema', async () => {
    const info = { nivel: 'info', mensagem: 'WhatsApp connection.update: connected', detalhe: '', data: '2026-12-10T05:00:00Z' }
    servidor({ '/api/logs': () => json([info, { ...antigo[0], data: '2026-12-10T04:01:00Z' }, antigo[0]]) }); render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('erros-dev')
    expect(await parte('erros-dev').findByText('2 vezes. A última em 10/12 às 01h01')).toBeTruthy()
    expect(parte('erros-dev').getByText('O WhatsApp conectou').closest('details')!.textContent).toContain('sem problema')
  })
  it('sistema: abre a IA do robô ali mesmo, e acessos de teste não cria login', async () => {
    servidor(); render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('robo-dev'); abrirLinha('acessos-dev')
    expect(await parte('robo-dev').findByText('Nenhuma mensagem contada ainda')).toBeTruthy()
    expect(await parte('acessos-dev').findByText('Nenhum acesso de teste foi criado.')).toBeTruthy()
    expect(parte('acessos-dev').getAllByRole('button').map(b => b.textContent)).toEqual(['Fechar'])
  })
  it('sem a senha no servidor, apagar fica travado e explicado', async () => {
    servidor({ '/api/dev/reset': () => json({ senhaCadastrada: false, pedidos: 3 }) }); render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('reset-dev')
    expect(await parte('reset-dev').findByText(/ainda não foi cadastrada no servidor/)).toBeTruthy()
    expect(parte('reset-dev').queryByLabelText('Senha para apagar')).toBeNull()
  })
  it('apagar pedidos exige senha e a frase exata', async () => {
    servidor(); render(<DevHome montar={montar} dados={dados} />)
    abrirLinha('reset-dev')
    const p = parte('reset-dev')
    expect(await p.findByText('1.234 pedidos')).toBeTruthy()
    const botao = p.getByRole('button', { name: 'Apagar pedidos e conversas' })
    fireEvent.change(p.getByLabelText('Senha para apagar'), { target: { value: 'x' } })
    expect(botao).toHaveProperty('disabled', true)
    fireEvent.change(p.getByLabelText(/Para confirmar/), { target: { value: 'RESETAR CHEFEBOT' } })
    expect(botao).toHaveProperty('disabled', false)
    expect(fake.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(false)
  })
})
