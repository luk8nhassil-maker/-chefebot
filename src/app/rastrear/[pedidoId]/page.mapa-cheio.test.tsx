// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import Page from './page'

const f=vi.hoisted(()=>({gps:vi.fn()}))
vi.mock('next/dynamic',()=>({default:()=>()=> <div aria-label="Mapa fictício da entrega"/>}))
vi.mock('@/lib/clienteSessaoFront',()=>({ fetchCliente:f.gps }))
vi.mock('@/components/ConfirmarDestinoEntrega',()=>({default:()=>null}))
vi.mock('@/components/PixPendenteBar',()=>({default:()=>null,usePixPendente:()=>({pendente:null})}))
vi.mock('@/lib/behaviorClient',()=>({trackBehavior:vi.fn(),installBehaviorPageExitTracking:()=>()=>{}}))
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();f.gps.mockReset();window.history.replaceState(null,'','/')})
function setup(path:string, gps=true, autorizado=true){
 window.history.replaceState(null,'',path)
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 f.gps.mockImplementation(async(url:string)=>url.startsWith('/api/pedido-status?')
   ? autorizado ? Response.json({numero:3,status:'saiu_entrega',tipoEntrega:'delivery',itens:['Pizza teste'],total:51}) : Response.json({},{status:404})
   : gps ? Response.json({pedidoId:'1003',lat:-4.21,lng:-44.45,timestamp:Date.now()}) : Response.json({},{status:404}))
 render(<Page params={Promise.resolve({pedidoId:'1003'})}/>)
}
it('abre mapa limpo e volta ao bilhete exato no histórico',async()=>{
 setup('/rastrear/1003?mapa=1&origem=bilhetes')
 expect(await screen.findByLabelText('Mapa fictício da entrega')).toBeInTheDocument()
 expect(screen.getByRole('link',{name:'Voltar'})).toHaveAttribute('href','/cliente/pedidos?bilhete=1003')
 expect(screen.queryByText('Pizza teste')).toBeNull()
 expect(screen.queryByRole('navigation')).toBeNull()
})
it('sem posição recente mostra espera e não inventa mapa',async()=>{
 setup('/rastrear/1003?mapa=1&origem=bilhetes',false)
 expect(await screen.findByText('Aguardando a localização do entregador.')).toBeInTheDocument()
 expect(screen.queryByLabelText('Mapa fictício da entrega')).toBeNull()
})
it('o WhatsApp abre a tela cheia e mantém o acesso no fragmento ao voltar',async()=>{
 const token='1796700000.'+'a'.repeat(43)
 setup('/rastrear/1003#rota='+token)
 expect(await screen.findByLabelText('Mapa fictício da entrega')).toBeInTheDocument()
 expect(screen.getByRole('link',{name:'Voltar'})).toHaveAttribute('href','/rastrear/1003?mapa=0#rota='+token)
 for (const [url, opcoes] of vi.mocked(f.gps).mock.calls) {
   expect(url).not.toContain(token)
   expect(opcoes.headers.get('X-Chefe-Rota')).toBe(token)
 }
})

it('sem acesso aos detalhes, dá uma saída sem consultar o GPS',async()=>{
 setup('/rastrear/1003',true,false)
 expect(await screen.findByText('Abra o link enviado pela pizzaria ou entre nos seus bilhetes.')).toBeInTheDocument()
 expect(screen.queryByText('Pizza teste')).toBeNull()
 expect(f.gps.mock.calls.every(([url])=>url.startsWith('/api/pedido-status?'))).toBe(true)
})
