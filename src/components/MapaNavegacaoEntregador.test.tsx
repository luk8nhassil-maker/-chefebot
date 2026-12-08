// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import Mapa, { type PosicaoNavegacao } from './MapaNavegacaoEntregador'
const m=vi.hoisted(()=>({
  resolver:vi.fn(), destroy:vi.fn(), guideRoute:vi.fn(), followPosition:vi.fn(), track:vi.fn(), focusNavigation:vi.fn(),
}))
vi.mock('@/lib/trajetoEntrega',async orig=>{
 const real=await orig<typeof import('@/lib/trajetoEntrega')>()
 return {...real,obterCalculadorDeRota:()=>Promise.resolve(m.resolver)}
})
vi.mock('@/lib/navegacao/mapa.mjs',async orig=>{
 const real=await orig<typeof import('@/lib/navegacao/mapa.mjs')>()
 return {...real,mapaDestino:()=>({...m,redraw(){},retry(){}})}
})
vi.mock('./MapaEntregador',()=>({default:({rotaTracejada}:{rotaTracejada?:boolean})=> <p data-tracejada={rotaTracejada}>Mapa de endereço</p>}))
const destino={lat:-4.209,lng:-44.449}, localizacao:PosicaoNavegacao={pedidoId:'a',lat:-4.21,lng:-44.45,timestamp:0,accuracy:8,destino}
afterEach(()=>{cleanup();vi.clearAllMocks();vi.unstubAllGlobals();vi.useRealTimers()})
it('mostra manobra com GPS preciso, retira instrução no sinal fraco e não abre rota sem área mapeada',async()=>{
 m.resolver.mockReturnValue({km:.3,shape:[[-44.45,-4.21],[-44.45,-4.209],[-44.449,-4.209]],junctions:[1]})
 const now=Date.now()
 const view=render(<Mapa localizacao={{...localizacao,timestamp:now}}/>)
 await waitFor(()=>expect(screen.getByText('Vire à direita')).toBeInTheDocument())
 expect(view.container.querySelector('polyline[stroke="#165bd7"]')).toHaveAttribute('stroke-dasharray','14 11')
 view.rerender(<Mapa localizacao={{...localizacao,accuracy:52,timestamp:now+10}}/>)
 expect(screen.getByText('Aguardando GPS preciso')).toBeInTheDocument()
 expect(m.guideRoute).toHaveBeenLastCalledWith(null,null)
 view.rerender(<Mapa localizacao={{...localizacao,destino:{lat:0,lng:0}}}/>)
 expect(m.destroy).toHaveBeenCalledTimes(1)
 expect(screen.getByText('Mapa de endereço')).toHaveAttribute('data-tracejada','true')
})
it('posição vencida não exibe curva nem ativa voz',async()=>{
 const now=Date.now()
 await act(async()=>{render(<Mapa localizacao={{...localizacao,timestamp:now-20000}}/>)})
 expect(screen.getByText('Aguardando GPS preciso')).toBeInTheDocument()
 expect(screen.queryByText(/Vire/)).toBeNull()
})
it('sem pino confirmado mantém o mapa de posição sem inventar uma rota',()=>{
 render(<Mapa localizacao={{...localizacao,destino:undefined,timestamp:Date.now()}}/>)
 expect(screen.getByText('Mapa de endereço')).toBeInTheDocument()
 expect(m.resolver).not.toHaveBeenCalled()
})

it('calcula linha com GPS moderado sem liberar instrução de curva',async()=>{
 m.resolver.mockReturnValue({km:.3,shape:[[-44.45,-4.21],[-44.449,-4.209]]})
 const view=render(<Mapa localizacao={{...localizacao,accuracy:65,timestamp:Date.now()}}/>)
 await waitFor(()=>expect(m.resolver).toHaveBeenCalled())
 expect(view.container.querySelector('polyline[stroke="#165bd7"]')).toHaveAttribute('stroke-dasharray','14 11')
 expect(screen.getByText('Aguardando GPS preciso')).toBeInTheDocument()
 expect(screen.queryByText(/Vire/)).toBeNull()
})

it('explica quando não há traçado possível, sem desenhar linha reta',async()=>{
 m.resolver.mockReturnValue(null)
 render(<Mapa localizacao={{...localizacao,timestamp:Date.now()}}/>)
 expect(await screen.findByText(/Não encontrei um caminho pelas ruas/)).toBeInTheDocument()
})
