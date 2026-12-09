// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { lerReferenciaPixPendenteDoStorage, salvarReferenciaPixPendente } from '@/lib/pixPendenteLocal'
import Page from './page'

vi.mock('@/components/ClientBottomNav', () => ({ default: () => null }))
vi.mock('@/components/PixPagamentoCard', () => ({
  default: ({ statusPix }: { statusPix: string }) => <div>{statusPix === 'pago' ? 'Confirmado' : 'Aguardando QR'}</div>,
}))

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear() })

it('não sobrepõe consultas lentas, não reabre QR e não apaga atalho de Pix de outro pedido', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  let concluir!: (r: Response) => void
  const fetch = vi.fn(() => new Promise<Response>(r => { concluir = r }))
  vi.stubGlobal('fetch', fetch)
  salvarReferenciaPixPendente(localStorage, { pedidoId: 'novo', statusToken: 'token-novo' })
  await act(async () => { render(<Page params={Promise.resolve({ token: 'anterior' })} />) })
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
  expect(fetch).toHaveBeenCalledTimes(1)
  await act(async () => { concluir(Response.json({ estado: 'confirmado', id: 'anterior', numero: 1, total: 41 })) })
  expect(screen.getByRole('link', {name: 'Acompanhar meu pedido'})).toBeInTheDocument()
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Aguardando QR')).toBeNull()
  expect(lerReferenciaPixPendenteDoStorage(localStorage)?.pedidoId).toBe('novo')
})
