// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import FinanceiroPage from './page'
import ContadorPage from '../contador/page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const extrato = {
  pedidos: [{ id: 'p1', cliente: 'Venda de outubro', total: 80, data: '02/10/2026', horario: '19:20' }],
  custos: [{ id: 'c1', descricao: 'Farinha', valor: 25, categoria: 'ingredientes', data: '02/10/2026', mes: '2026-10' }],
  status: { fechado: false },
  faturamento: 80,
}

describe('extrato mensal nas telas', () => {
  it('troca o mês no Financeiro e mostra as despesas retornadas pela API', async () => {
    vi.setSystemTime(new Date('2026-11-29T15:00:00Z'))
    const fetchMock = vi.fn(async (url: string) => Response.json(url.includes('mes=2026-10') ? extrato : {
      pedidos: [], custos: [], status: { fechado: false }, faturamento: 0,
    }))
    vi.stubGlobal('fetch', fetchMock)
    render(<FinanceiroPage />)

    await screen.findByText('Sem transações neste período')
    fireEvent.change(screen.getByLabelText('Mês do extrato'), { target: { value: '2026-10' } })
    expect(await screen.findByText('Farinha')).toBeVisible()
    expect(screen.getByText('Venda de outubro')).toBeVisible()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/financeiro?mes=2026-10&extrato=mes', expect.any(Object))
  })

  it('no Ano mostra o total de cada mês, só dos meses com movimento', async () => {
    vi.setSystemTime(new Date('2026-11-29T15:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('extrato=ano')
      ? { ...extrato, pedidos: [], vendasPorMes: { '2026-09': 0, '2026-10': 80, '2026-11': 0 } }
      : { ...extrato, pedidos: [], custos: [], faturamento: 0 })))
    render(<FinanceiroPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ano' }))
    const lista = await screen.findByRole('region', { name: 'Mês a mês' })
    expect(lista.textContent).toBe('Mês a mêsout/26Vendas R$ 80,00Custos R$ 25,00')
    expect(screen.getByText('Faturamento dos últimos 12 meses')).toBeVisible()
  })

  it('o Contador lê a mesma consulta e fica sem ação de fechamento se ela falhar', async () => {
    vi.setSystemTime(new Date('2026-10-29T15:00:00Z'))
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: false }, { status: 503 }))
      .mockResolvedValueOnce(Response.json(extrato))
    vi.stubGlobal('fetch', fetchMock)
    render(<ContadorPage />)

    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByRole('button', { name: /fechar/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByText('R$ 80,00')).toBeVisible()
    expect(screen.getByText('Farinha')).toBeVisible()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/financeiro?mes=2026-10&extrato=mes', expect.any(Object))
  })
})
