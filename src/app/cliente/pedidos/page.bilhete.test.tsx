// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { PedidoClienteResumo } from '@/lib/clientePedidos'
import Page from './page'

const api=vi.hoisted(()=>vi.fn())
vi.mock('@/lib/clienteSessaoFront',()=>({fetchCliente:api}))
vi.mock('@/components/PixPendenteBar',()=>({default:()=>null,usePixPendente:()=>({pendente:null})}))
vi.mock('@/lib/behaviorClient',()=>({trackBehavior:vi.fn(),installBehaviorPageExitTracking:()=>()=>{}}))
const vivo:PedidoClienteResumo={id:'1003',numero:3,status:'saiu_entrega',tipoEntrega:'delivery',rotaAoVivo:true,itens:['Pizza'],total:60}
const preparo:PedidoClienteResumo={id:'1002',numero:2,status:'em_preparo',tipoEntrega:'delivery',itens:['Lanche'],total:30}
const entregue:PedidoClienteResumo={id:'1001',numero:1,status:'entregue',tipoEntrega:'delivery',itens:['Suco'],total:9}
afterEach(()=>{cleanup();api.mockReset();window.history.replaceState(null,'','/')})

it('mostra o ponto no histórico só em rota, e o link dentro do rodapé do bilhete',async()=>{
 window.history.replaceState(null,'','/cliente/pedidos')
 api.mockResolvedValue(Response.json({pedidos:[vivo,preparo,entregue]}))
 render(<Page/>)
 const botao=await screen.findByRole('button',{name:'Ver bilhete, entrega em rota'})
 expect(screen.getAllByRole('button',{name:'Ver bilhete'})).toHaveLength(2)
 expect(botao.firstElementChild).toHaveClass('bilhete-live-dot')
 fireEvent.click(botao)
 const dialog=await screen.findByRole('dialog',{name:'Bilhete do pedido'})
 expect(dialog).toHaveTextContent('Pedido #3')
 const link=within(dialog).getByRole('link',{name:'Acompanhar em tempo real'})
 expect(link).toHaveAttribute('href','/rastrear/1003?mapa=1&origem=bilhetes')
 expect(link.closest('footer')).toHaveTextContent('Total')
 expect(link.closest('footer')?.lastElementChild).toBe(link)
 expect(window.location.search).toBe('?bilhete=1003')
})

it('reabre o bilhete exato e retira o atalho quando o pedido é concluído',async()=>{
 window.history.replaceState(null,'','/cliente/pedidos?bilhete=1003')
 api.mockResolvedValueOnce(Response.json({pedidos:[vivo,preparo]}))
 api.mockImplementation(async()=>Response.json({pedidos:[{...vivo,status:'entregue'},preparo]}))
 render(<Page/>)
 expect(await screen.findByRole('dialog')).toHaveTextContent('Pedido #3')
 expect(screen.getByRole('link',{name:'Acompanhar em tempo real'})).toBeInTheDocument()
 document.dispatchEvent(new Event('visibilitychange'))
 await waitFor(()=>expect(screen.queryByRole('link',{name:'Acompanhar em tempo real'})).toBeNull())
 expect(screen.getByRole('dialog')).toHaveTextContent('Entregue')
 expect(screen.queryByRole('button',{name:'Ver bilhete, entrega em rota'})).toBeNull()
})

it('saiu sem motoboy acionado diz A caminho e oferece o mapa aguardando localização',async()=>{
 const semMapa:PedidoClienteResumo={id:'1004',numero:4,status:'saiu_entrega',tipoEntrega:'delivery',mapaAguardandoLocalizacao:true,itens:['Pizza'],total:60}
 api.mockResolvedValue(Response.json({pedidos:[semMapa]}))
 render(<Page/>)
 expect(await screen.findByText('A caminho')).toBeInTheDocument()
 expect(screen.queryByText('Aguardando entregador')).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:'Ver bilhete'}))
 const dialog=await screen.findByRole('dialog',{name:'Bilhete do pedido'})
 expect(within(dialog).getByRole('status')).toHaveTextContent('A caminho')
 expect(within(dialog).queryByRole('link',{name:'Acompanhar em tempo real'})).toBeNull()
 expect(within(dialog).getByRole('link',{name:'Acompanhar no mapa'})).toHaveAttribute('href','/rastrear/1004')
})

it('pedido no preparo não oferece mapa e número fora da sessão não abre modal',async()=>{
 window.history.replaceState(null,'','/cliente/pedidos?bilhete=99')
 api.mockResolvedValue(Response.json({pedidos:[preparo]}))
 render(<Page/>)
 const botao=await screen.findByRole('button',{name:'Ver bilhete'})
 expect(screen.queryByRole('dialog')).toBeNull()
 fireEvent.click(botao)
 const dialog=await screen.findByRole('dialog')
 expect(within(dialog).getByRole('status')).toHaveTextContent('Em preparo')
 expect(within(dialog).queryByRole('link')).toBeNull()
})
