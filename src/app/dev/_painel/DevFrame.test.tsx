// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
const {pathname, push} = vi.hoisted(() => ({pathname:vi.fn(),push:vi.fn()}))
vi.mock('next/navigation', () => ({usePathname:pathname,useRouter:()=>({push})}))
import DevFrame from './DevFrame'

afterEach(cleanup)
describe('Menu do Dev', () => {
  it('inclui os grupos, abre o menu e aponta os atalhos reais', () => {
    pathname.mockReturnValue('/dev')
    render(<DevFrame><p>Painel da loja</p></DevFrame>)
    fireEvent.click(screen.getByRole('button',{name:'Menu Dev'}))
    const rail=screen.getByRole('complementary',{name:'Menu lateral do Dev'})
    expect(rail.getAttribute('data-open')).toBe('true')
    expect(screen.getByText('Fila WhatsApp').getAttribute('href')).toBe('/dev/whatsapp-inbox')
    expect(screen.getByText('Apagar pedidos e conversas').getAttribute('href')).toBe('/dev#reset-dev')
    expect(screen.getByText('Guia das integrações').getAttribute('href')).toBe('/dev/guias/integracoes')
    fireEvent.keyDown(rail,{key:'Escape'})
    expect(rail.getAttribute('data-open')).toBe('false')
  })
  it('marca a rota ativa e permite voltar à visão geral', () => {
    pathname.mockReturnValue('/dev/custos')
    render(<DevFrame>Conteúdo de custos</DevFrame>)
    expect(screen.getByRole('link',{name:'Custos de infraestrutura'}).getAttribute('aria-current')).toBe('page')
    fireEvent.click(screen.getByRole('button',{name:'Voltar'}))
    expect(push).toHaveBeenCalledWith('/dev')
  })
  it('esconde o atalho que não abre na loja e mantém na prévia autorizada',()=>{
    pathname.mockReturnValue('/dev')
    const {rerender}=render(<DevFrame><p>Conteúdo</p></DevFrame>)
    for(const nome of ['Ranking 3 · prévia','Ranking de prospecção','Ranking de retenção'])expect(screen.queryByText(nome)).toBeNull()
    rerender(<DevFrame preview><p>Conteúdo</p></DevFrame>)
    expect(screen.getByText('Ranking 3 · prévia').getAttribute('href')).toBe('/dev/ranking3-preview')
    expect(screen.getByText('Ranking de retenção').getAttribute('href')).toBe('/dev/ranking-retencao')
  })
})
