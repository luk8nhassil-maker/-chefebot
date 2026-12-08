// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, act, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { PosicaoNavegacao } from '@/components/MapaNavegacaoEntregador'
import type { PedidoEntregador } from '@/types/entregador'
import Page from './page'

const n=vi.hoisted(()=>({replace:vi.fn()}))
vi.mock('next/navigation',()=>({useRouter:()=>n}))
vi.mock('next/dynamic',()=>({default:()=>({localizacao,onConfirmarDestino}:{localizacao:PosicaoNavegacao,onConfirmarDestino?:(p:{lat:number;lng:number})=>void})=><div data-testid="mapa-local">{localizacao.pedidoId} {localizacao.lat}{localizacao.destino&&<span>Destino: {localizacao.destino.lat}</span>}{onConfirmarDestino&&!localizacao.destino&&<button onClick={()=>onConfirmarDestino({lat:-4.208,lng:-44.448})}>Confirmar destino de teste</button>}</div>}))
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

it('abre a lista sem GPS, inicia só o pedido escolhido e anima localmente sem antecipar envio ao cliente',async()=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 const fila=['a','b'].map((pedidoId,i):PedidoEntregador=>({pedidoId,clienteNome:'Cliente '+i,clienteTelefone:'98999990000',endereco:'Rua '+i,ruaEntrega:'Rua '+i,bairroEntrega:'Centro',horarioPedido:'19:32',total:12,itens:[],status:'pendente',entregadorId:'motoboy',entregadorNome:'Teste',entregadorTelefone:'',horarioSaida:''}))
 let position:PositionCallback|undefined
 const watch=vi.fn((ok:PositionCallback)=>{position=ok;return 1})
 vi.stubGlobal('navigator',{geolocation:{watchPosition:watch,clearWatch:vi.fn()}})
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const fetch=vi.fn(async(path:string,opts?:RequestInit)=>{
  if(path.endsWith('/trocar-acesso'))return Response.json({entregador:{id:'motoboy',nome:'Teste'}})
  if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
   const body=JSON.parse(String(opts.body))
   return Response.json(body.acao==='entregar' ? {ok:true} : {sessaoGpsId:'gps-'+body.pedidoId,destino:{lat:-4.209,lng:-44.45}})
  }
  if(path==='/api/entregador-pedidos')return Response.json(fila)
  if(path==='/api/localizacao')return Response.json({ok:true})
  return Response.json({}, {status:404})
 })
 vi.stubGlobal('fetch',fetch)
 render(<Page/>)
 const botoes=await screen.findAllByRole('button',{name:/Iniciar Entrega/})
 expect(watch).not.toHaveBeenCalled();expect(screen.queryByTestId('mapa-local')).toBeNull()
 fireEvent.click(botoes[1]);await waitFor(()=>expect(watch).toHaveBeenCalledTimes(1))
 const one=fetch.mock.calls.find(([path,opts])=>path==='/api/entregador-pedidos'&&opts?.method==='POST')
 expect(JSON.parse(String(one?.[1]?.body))).toEqual({pedidoId:'b',acao:'iniciar'})
 const rota=await screen.findByRole('dialog',{name:'Rota do pedido'})
 expect(within(rota).getByText('Centro')).toBeInTheDocument()
 expect(within(rota).getByText('Rua 1')).toBeInTheDocument()
 const ticket=within(rota).getByRole('button',{name:'Ver bilhete do pedido'})
 expect(within(rota).getByRole('link',{name:'Abrir WhatsApp do cliente'})).toHaveAttribute('href','https://wa.me/5598999990000')
 fireEvent.click(ticket)
 const bilhete = await screen.findByRole('dialog',{name:'Bilhete do pedido'})
 expect(within(bilhete).getByText('19:32')).toBeInTheDocument()
 expect(within(bilhete).getByText('Rua 1')).toBeInTheDocument()
 fireEvent.click(within(bilhete).getByRole('button',{name:'Fechar bilhete'}))
 expect(within(rota).queryByRole('button',{name:'Confirmar entrega'})).toBeNull()
 const now=Date.now()
 function fix(latitude:number,timestamp:number){
  position?.({coords:{latitude,longitude:-44.45,accuracy:7,heading:0,speed:3,altitude:null,altitudeAccuracy:null},timestamp} as GeolocationPosition)
 }
 await act(async()=>fix(-4.211,now))
 expect(await screen.findByTestId('mapa-local')).toHaveTextContent('b -4.211')
 await act(async()=>fix(-4.21097,now+10))
 expect(screen.getByTestId('mapa-local')).toHaveTextContent('b -4.21097')
 const gps=fetch.mock.calls.filter(([p])=>p==='/api/localizacao')
 expect(gps).toHaveLength(1)
 expect(JSON.parse(String(gps[0][1]?.body))).toEqual({pedidoId:'b',sessaoGpsId:'gps-b',lat:-4.211,lng:-44.45})
 expect(screen.queryByRole('button',{name:/Iniciar Entrega/})).toBeNull()
 expect(screen.getByText('Disponível após confirmar a entrega atual.')).toBeInTheDocument()
 fireEvent.click(within(rota).getByRole('button',{name:'Voltar aos pedidos'}))
 expect(screen.queryByRole('dialog',{name:'Rota do pedido'})).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:/Confirmar Entrega/}))
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 await waitFor(()=>expect(watch).toHaveBeenCalledTimes(2))
 const acoes=fetch.mock.calls.filter(([p,o])=>p==='/api/entregador-pedidos'&&o?.method==='POST').map(([,o])=>JSON.parse(String(o?.body)))
 expect(acoes).toEqual([{pedidoId:'b',acao:'iniciar'},{pedidoId:'b',acao:'entregar',sessaoGpsId:'gps-b'},{pedidoId:'a',acao:'iniciar'}])

})

it('mostra a posição local sem pino, sem alegar que o GPS já foi enviado',async()=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 let position:PositionCallback|undefined
 vi.stubGlobal('navigator',{geolocation:{watchPosition:(ok:PositionCallback)=>{position=ok;return 1},clearWatch:vi.fn()}})
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const row={pedidoId:'a',clienteNome:'Cliente teste',clienteTelefone:'',endereco:'Rua de teste',total:12,itens:[],status:'pendente'}
 vi.stubGlobal('fetch',vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/trocar-acesso'))return Response.json({entregador:{id:'motoboy',nome:'Teste'}})
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST')return Response.json({sessaoGpsId:'gps-a'})
   if(path==='/api/entregador-pedidos')return Response.json([row])
   if(path==='/api/localizacao')return Response.json({ok:false},{status:503})
   return Response.json({}, {status:404})
 }))
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 expect(await screen.findByText(/Aguardando localização do GPS/)).toBeInTheDocument()
 expect(screen.getByText(/Sem pino confirmado/)).toBeInTheDocument()
 await act(async()=>position?.({coords:{latitude:-4.211,longitude:-44.45,accuracy:7,heading:null,speed:null},timestamp:Date.now()} as GeolocationPosition))
 expect(await screen.findByTestId('mapa-local')).toHaveTextContent('a -4.211')
 expect(screen.getByText(/Aguardando confirmação do envio/)).toBeInTheDocument()
 expect(screen.queryByText(/Localização enviada/)).toBeNull()
 expect(screen.queryByText(/Destino:/)).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:'Confirmar destino de teste'}))
 expect(screen.getByText('Destino: -4.208')).toBeInTheDocument()
 const chamadaGps=vi.mocked(fetch).mock.calls.find(([path])=>path==='/api/localizacao')
 expect(JSON.parse(String(chamadaGps?.[1]?.body))).not.toHaveProperty('destino')
 fireEvent.click(screen.getByRole('button',{name:'Alterar destino marcado'}))
 expect(screen.queryByText(/Destino:/)).toBeNull()

})

it('pede confirmação para desfazer e mostra o botão de iniciar só após resposta positiva', async()=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 const confirmar=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
 const parecer={pedidoId:'a',clienteNome:'Cliente teste',clienteTelefone:'',endereco:'Rua de teste',total:12,itens:[],status:'entregue',podeDesfazerEntrega:true}
 const fetch=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/trocar-acesso'))return Response.json({entregador:{id:'motoboy',nome:'Teste'}})
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST')return Response.json({pedido:{...parecer,status:'pendente',podeDesfazerEntrega:false}})
   if(path==='/api/entregador-pedidos')return Response.json([parecer])
   return Response.json({}, {status:404})
 })
 vi.stubGlobal('fetch',fetch)
 render(<Page/>)
 const entregues=await screen.findByText('Entregues (1)')
 fireEvent.click(entregues)
 const desfazer=await screen.findByRole('button',{name:'Desfazer entrega'})
 fireEvent.click(desfazer)
 expect(confirmar).toHaveBeenCalledTimes(1)
 expect(fetch.mock.calls.filter(([p,o])=>p==='/api/entregador-pedidos'&&o?.method==='POST')).toHaveLength(0)
 fireEvent.click(desfazer)
 expect(await screen.findByRole('button',{name:/Iniciar Entrega/})).toBeInTheDocument()
 expect(screen.queryByRole('button',{name:'Desfazer entrega'})).toBeNull()
 const envio=fetch.mock.calls.find(([p,o])=>p==='/api/entregador-pedidos'&&o?.method==='POST')
 expect(JSON.parse(String(envio?.[1]?.body))).toEqual({pedidoId:'a',acao:'desfazer'})
})
