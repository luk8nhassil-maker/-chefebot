// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => { const router = { push: vi.fn() }; return { useRouter: () => router } })
import Tela from './page'

const agora = () => Date.now()
const teste = (state: string, revision: number) => ({ token: 'CBTEST-AAAA', phoneMascarado: '***00', state, revision, createdAt: agora(), expiresAt: agora() + 600_000, ...(revision > 1 && { inboundAt: agora() }) })
let atual: ReturnType<typeof teste>
let falhar = false
const leves = () => vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes('so=teste')).length
const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const aba = (escondida: boolean) => act(async () => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: escondida })
  document.dispatchEvent(new Event('visibilitychange'))
})

beforeEach(() => {
  vi.useFakeTimers(); falhar = false
  document.cookie = `auth-user=${encodeURIComponent(JSON.stringify({ role: 'dev' }))}`
  atual = teste('outbound_sent', 1)
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    if (u.includes('so=teste')) return falhar ? { ok: false } : { ok: true, json: async () => ({ canary: atual }) }
    return { ok: true, json: async () => ({ providerConfigured: true, providerConnectionState: { estado: 'open' }, webhookConfigured: { apontaParaProducao: true, eventosOk: true }, inboundLastSeenAt: null, outboundLastSuccessAt: null, botGlobalEnabled: true, canaryPhoneConfigured: true, canaryPhoneMascarado: '***00', manualConversation: false, canary: atual }) }
  }))
})
afterEach(async () => { await aba(false); cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

it('avança sozinha quando a resposta chega e para quando o teste termina', async () => {
  render(<Tela />); await passar(0)
  expect(screen.getByText('Falta responder no celular')).toBeInTheDocument()
  atual = teste('inbound_received', 2); await passar(3000)
  expect(screen.getByText('Quase lá: o robô está confirmando')).toBeInTheDocument()
  atual = teste('roundtrip_ok', 4); await passar(3000)
  expect(screen.getByText('Deu certo: o robô enviou e recebeu')).toBeInTheDocument()
  const antes = vi.mocked(fetch).mock.calls.length
  await passar(60_000)
  expect(vi.mocked(fetch).mock.calls.length).toBe(antes)
})
it('sem teste em aberto não consulta nada sozinha', async () => {
  atual = teste('roundtrip_ok', 4); render(<Tela />); await passar(60_000)
  expect(leves()).toBe(0)
})
it('aba escondida não consulta, e ao voltar confere na hora', async () => {
  render(<Tela />); await passar(0); await aba(true); await passar(60_000)
  expect(leves()).toBe(0)
  atual = teste('roundtrip_ok', 4); await aba(false); await passar(0)
  expect(leves()).toBe(1)
  expect(screen.getByText('Deu certo: o robô enviou e recebeu')).toBeInTheDocument()
})
it('sem resposta do sistema, avisa que parou em vez de ficar calada', async () => {
  render(<Tela />); await passar(0); falhar = true; await passar(9000)
  expect(screen.getByText(/Toque em Atualizar para ver o resultado/)).toBeInTheDocument()
  falhar = false; await passar(3000)
  expect(screen.queryByText(/Toque em Atualizar para ver o resultado/)).not.toBeInTheDocument()
})
