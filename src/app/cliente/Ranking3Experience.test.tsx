// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import Ranking3Preview from '../dev/ranking3-preview/Ranking3Preview'
import { destinoNextPermitido } from '@/lib/clientePedidos'
afterEach(cleanup)
describe('Ranking3 — experiência móvel e Preview sem efeitos', () => {
  it('mostra posição e próxima ação sem inventar prêmio', () => {
    const rede = vi.spyOn(globalThis, 'fetch')
    render(<Ranking3Preview />)
    expect(screen.queryByText(/Nível|Liga|sua liga/)).not.toBeInTheDocument()
    expect(screen.getByText(/todos começam do zero/)).toBeInTheDocument()
    expect(screen.getByText(/Você está em 4º lugar/)).toBeInTheDocument()
    const podio = screen.getByRole('region', {name:'Pódio da temporada'})
    expect(podio).toBeVisible()
    expect(screen.getByRole('listitem', {name:'1º lugar'})).toHaveTextContent('Participante 1')
    expect(screen.getByRole('listitem', {name:'2º lugar'})).toHaveTextContent('Vaga aberta')
    expect(screen.getByRole('listitem', {name:'3º lugar'})).toHaveTextContent('Vaga aberta')
    expect(screen.queryByText(/Sua pizza Família está disponível/)).not.toBeInTheDocument()
    expect(rede).not.toHaveBeenCalled(); rede.mockRestore()
  })
  it('separa posição, participante e pontuação e destaca a própria linha', () => {
    render(<Ranking3Preview />)
    const lista = screen.getByRole('list', { name: 'Classificação do ranking' })
    expect(lista.closest('details')).toHaveAttribute('open')
    const [voce] = within(lista).getAllByRole('listitem')
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1)
    expect(voce).toHaveAttribute('value', '4')
    expect(voce).toHaveClass('cf-ranking-roster-row-self')
    expect(voce).toHaveTextContent('Você')
    expect(voce).toHaveTextContent('12 estrelas')
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.queryByRole('list', { name: 'Classificação do ranking' })).not.toBeInTheDocument()
  })
  it('prêmio no Preview não abre checkout', () => {
    render(<Ranking3Preview />)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(screen.getByRole('button', { name: 'Prévia — sem pedido real' })).toBeDisabled()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText(/Seu prêmio não vence/)).toBeInTheDocument()
  })
  it('login retorna somente ao deep link interno aprovado', () => {
    expect(destinoNextPermitido('/cliente/premios')).toBe('/cliente/premios')
    expect(destinoNextPermitido('//externo.example/cliente/premios')).toBeNull()
    expect(destinoNextPermitido('/cliente/premios?cliente=outro')).toBeNull()
  })
})
