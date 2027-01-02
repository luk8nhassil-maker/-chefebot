// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, act, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { PosicaoNavegacao } from '@/components/MapaNavegacaoEntregador'
import type { PedidoEntregador } from '@/types/entregador'
import Page from './page'

const n=vi.hoisted(()=>({replace:vi.fn()}))
vi.mock('next/navigation',()=>({useRouter:()=>n}))
vi.mock('@/components/MapaNavegacaoEntregador',()=>({default:()=>null}))
vi.mock('next/dynamic',()=>({default:()=>({localizacao,onConfirmarDestino}:{localizacao:PosicaoNavegacao,onConfirmarDestino?:(p:{lat:number;lng:number})=>void})=><div data-testid="mapa-local">{localizacao.pedidoId} {localizacao.lat}{localizacao.destino&&<span>Destino: {localizacao.destino.lat}</span>}{onConfirmarDestino&&!localizacao.destino&&<button onClick={()=>onConfirmarDestino({lat:-4.208,lng:-44.448})}>Confirmar destino de teste</button>}</div>}))
afterEach(()=>{cleanup();window.localStorage.clear();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks()})
const leitura=(latitude=-4.212,timestamp=Date.now()) => ({
  coords:{latitude,longitude:-44.45,accuracy:7,heading:0,speed:3,altitude:null,altitudeAccuracy:null},timestamp
} as GeolocationPosition)
const gpsDisponivel=(ok:PositionCallback)=>ok(leitura())

it('abre a lista sem GPS, inicia só o pedido escolhido e anima localmente sem antecipar envio ao cliente',async()=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 const fila=['a','b'].map((pedidoId,i):PedidoEntregador=>({pedidoId,clienteNome:'Cliente '+i,clienteTelefone:'98999990000',endereco:'Rua '+i,ruaEntrega:'Rua '+i,bairroEntrega:'Centro',horarioPedido:'19:32',total:12,itens:[],status:'pendente',entregadorId:'motoboy',entregadorNome:'Teste',entregadorTelefone:'',horarioSaida:''}))
 let liberarGps:PositionCallback|undefined
 let confirmarInicio:(res:Response)=>void=()=>{}
 const inicioPendente = new Promise<Response>(resolve => { confirmarInicio=resolve })
 let position:PositionCallback|undefined
 const watch=vi.fn((ok:PositionCallback)=>{position=ok;return 1})
 const watchPosition=vi.fn((ok:PositionCallback)=>{
   if(watchPosition.mock.calls.length===1){liberarGps=ok;return 10}
   if(watchPosition.mock.calls.length===3){gpsDisponivel(ok);return 11}
   return watch(ok)
 })
 vi.stubGlobal('navigator',{geolocation:{watchPosition,clearWatch:vi.fn()}})
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const fetch=vi.fn(async(path:string,opts?:RequestInit)=>{
  if(path.endsWith('/trocar-acesso'))return Response.json({entregador:{id:'motoboy',nome:'Teste'}})
  if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
   const body=JSON.parse(String(opts.body))
   if (body.acao==='iniciar' && body.pedidoId==='b') return inicioPendente
   return Response.json(body.acao==='entregar' ? {ok:true} : {sessaoGpsId:'gps-'+body.pedidoId,destino:{lat:-4.209,lng:-44.45}})
  }
  if(path==='/api/entregador-pedidos')return Response.json(fila)
  if(path==='/api/localizacao')return Response.json({ok:true})
  return Response.json({}, {status:404})
 })
 vi.stubGlobal('fetch',fetch)
 render(<Page/>)
 const botoes=await screen.findAllByRole('button',{name:/Iniciar Entrega/})
 expect(watchPosition).not.toHaveBeenCalled();expect(screen.queryByTestId('mapa-local')).toBeNull()
 fireEvent.click(botoes[1])
 expect(screen.getByRole('button',{name:'Buscando GPS…'})).toBeDisabled()
 expect(fetch.mock.calls.filter(([path,opts])=>path==='/api/entregador-pedidos'&&opts?.method==='POST')).toHaveLength(0)
 await act(async()=>liberarGps?.(leitura()))
 const pendente=screen.getByRole('button',{name:'Confirmando início…'})
 expect(pendente).toBeDisabled()
 fireEvent.click(pendente)
 expect(fetch.mock.calls.filter(([path,opts])=>path==='/api/entregador-pedidos'&&opts?.method==='POST')).toHaveLength(1)
 expect(screen.queryByRole('dialog',{name:'Rota do pedido'})).not.toBeInTheDocument()
 await act(async()=>confirmarInicio(Response.json({sessaoGpsId:'gps-b',destino:{lat:-4.209,lng:-44.45}})))
 await waitFor(()=>expect(watch).toHaveBeenCalledTimes(1))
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
 expect(JSON.parse(String(gps[0][1]?.body))).toEqual({pedidoId:'b',sessaoGpsId:'gps-b',lat:-4.211,lng:-44.45,accuracy:7,timestamp:expect.any(Number)})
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

it('mantém o mapa e o bilhete abertos se o pino da entrega ativa ficar indisponível',async()=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 const watchPosition=vi.fn((_ok:PositionCallback)=>1).mockImplementationOnce(ok=>{gpsDisponivel(ok);return 10})
 vi.stubGlobal('navigator',{geolocation:{watchPosition,clearWatch:vi.fn()}})
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const row={pedidoId:'a',clienteNome:'Cliente de teste',clienteTelefone:'',endereco:'Rua de teste',total:12,itens:[],status:'pendente'}
 let iniciou=false
 vi.stubGlobal('fetch',vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/trocar-acesso'))return Response.json({entregador:{id:'motoboy',nome:'Teste'}})
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
     iniciou=true
     return Response.json({sessaoGpsId:'gps-a',destino:{lat:-4.209,lng:-44.45}})
   }
   if(path==='/api/entregador-pedidos')return Response.json([iniciou?{...row,status:'em_rota',pinoRotaIndisponivel:true}:row])
   return Response.json({}, {status:404})
 }))
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 const rota=await screen.findByRole('dialog',{name:'Rota do pedido'})
 expect(within(rota).getByText('Destino: -4.209')).toBeInTheDocument()
 fireEvent.click(within(rota).getByRole('button',{name:'Ver bilhete do pedido'}))
 const bilhete=await screen.findByRole('dialog',{name:'Bilhete do pedido'})
 fireEvent.click(screen.getByText('Atualizar'))
 expect(await within(rota).findByText(/Pino indisponível/)).toBeInTheDocument()
 expect(rota).toBeInTheDocument()
 expect(bilhete).toBeInTheDocument()
 expect(within(rota).getByTestId('mapa-local')).toBeInTheDocument()
 expect(within(rota).queryByText(/Destino:/)).toBeNull()
})

it('mostra a posição local sem pino, sem alegar que o GPS já foi enviado',async()=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 let position:PositionCallback|undefined
 const watchPosition=vi.fn((ok:PositionCallback)=>{position=ok;return 1}).mockImplementationOnce(ok=>{gpsDisponivel(ok);return 10})
 vi.stubGlobal('navigator',{geolocation:{watchPosition,clearWatch:vi.fn()}})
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
 expect(screen.getByText(/Envio da localização sem confirmação recente/)).toBeInTheDocument()
 expect(screen.queryByText(/Localização recente enviada/)).toBeNull()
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

const corrida=(pedidoId:string, clienteNome:string)=>({pedidoId,clienteNome,clienteTelefone:'',endereco:'Rua Exemplo',total:12,itens:[],status:'pendente'})
const sessao=()=>Response.json({entregador:{id:'motoboy',nome:'Teste'}})

it('não inicia no servidor se o GPS for negado e explica como tentar novamente',async()=>{
 window.history.replaceState(null,'','/entregador')
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const watch=vi.fn((_:PositionCallback,erro:PositionErrorCallback)=>{erro({code:1} as GeolocationPositionError);return 10})
 vi.stubGlobal('navigator',{geolocation:{watchPosition:watch,clearWatch:vi.fn()}})
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos'&&!opts?.method)return Response.json([corrida('a','Cliente A')])
   throw Error('Chamada indevida')
 })
 vi.stubGlobal('fetch',rede)
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 expect(await screen.findByText(/Libere a localização nas configurações/)).toBeInTheDocument()
 expect(rede.mock.calls.some(([,o])=>o?.method==='POST')).toBe(false)
 expect(watch).toHaveBeenCalledTimes(1)
 expect(screen.getByRole('button',{name:/Iniciar Entrega/})).toBeEnabled()
})

it('reconcilia a saída já gravada com um GET e só retoma GPS após toque', async () => {
 window.history.replaceState(null,'','/entregador')
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const watch=vi.fn(()=>1)
 const watchPosition=vi.fn((ok:PositionCallback)=>{gpsDisponivel(ok);return 10}).mockImplementationOnce(ok=>{gpsDisponivel(ok);return 10}).mockImplementationOnce(ok=>{gpsDisponivel(ok);return 11}).mockImplementationOnce(()=>watch())
 vi.stubGlobal('navigator',{geolocation:{watchPosition,clearWatch:vi.fn()}})
 let acoes=0
 const row=corrida('a','Cliente A')
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
     if(++acoes===1)throw new Error('timeout após gravar')
     return Response.json({sessaoGpsId:'gps-a',destino:{lat:-4.209,lng:-44.45}})
   }
   if(path==='/api/entregador-pedidos')return Response.json([{...row,status:acoes?'em_rota':'pendente'}])
   throw new Error('Chamada indevida')
 })
 vi.stubGlobal('fetch',rede)
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 expect(await screen.findByText(/A rota já foi iniciada/)).toBeInTheDocument()
 expect(acoes).toBe(1)
 expect(watch).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Retomar GPS'}))
 await waitFor(()=>expect(watch).toHaveBeenCalledTimes(1))
 expect(acoes).toBe(2)
})

it('não confirma o pedido escolhido se a reconsulta só mostrar outra rota', async () => {
 window.history.replaceState(null,'','/entregador')
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const watch=vi.fn(()=>1)
 const watchPosition=vi.fn((_ok:PositionCallback)=>watch()).mockImplementationOnce(ok=>{gpsDisponivel(ok);return 10})
 vi.stubGlobal('navigator',{geolocation:{watchPosition,clearWatch:vi.fn()}})
 let acoes=0
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
     ++acoes
     return Response.json({error:'tempo excedido'},{status:503})
   }
   if(path==='/api/entregador-pedidos')return Response.json(acoes ? [{...corrida('b','Cliente B'),status:'em_rota'}] : [corrida('a','Cliente A')])
   throw new Error('Chamada indevida')
 })
 vi.stubGlobal('fetch',rede)
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 expect(await screen.findByText('Cliente B')).toBeInTheDocument()
 expect(screen.queryByText(/A rota já foi iniciada/)).not.toBeInTheDocument()
 expect(screen.getByRole('alert')).toHaveTextContent(/Não consegui confirmar a saída/)
 expect(acoes).toBe(1)
 expect(watch).not.toHaveBeenCalled()
})

it('expira um envio preso, mostra o estado real na rota, e volta a enviar após recuperar a rede',async()=>{
 window.history.replaceState(null,'','/entregador')
 let pos:PositionCallback|undefined,online=true
 const vis=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const watchPosition=vi.fn((ok:PositionCallback)=>{pos=ok;return 1}).mockImplementationOnce(ok=>{gpsDisponivel(ok);return 10})
 vi.stubGlobal('navigator',{get onLine(){return online},geolocation:{watchPosition,clearWatch:vi.fn()}})
 let tentativas=0
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos'){
     return opts?.method==='POST'?Response.json({sessaoGpsId:'gps-a',destino:{lat:-4.209,lng:-44.45}})
       :Response.json([{...corrida('a','Cliente A'), status:pos?'em_rota':'pendente'}])
   }
   if(path==='/api/localizacao'){
     if(++tentativas===1)return new Promise<Response>((_,reject)=>opts?.signal?.addEventListener('abort',()=>reject(Error('tempo excedido'))))
     return Response.json({ok:true})
   }
   throw Error('Chamada indevida')
 })
 vi.stubGlobal('fetch',rede)
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 const mapa=await screen.findByRole('dialog',{name:'Rota do pedido'})
 vi.useFakeTimers()
 await act(async()=>{pos?.(leitura(-4.211))})
 expect(within(mapa).getByText(/Aguardando confirmação do envio/)).toBeInTheDocument()
 await act(async()=>{await vi.advanceTimersByTimeAsync(6100)})
 expect(within(mapa).getByText(/sem confirmação recente/)).toBeInTheDocument()
 online=false
 await act(async()=>{window.dispatchEvent(new Event('offline'));pos?.(leitura(-4.2112))})
 expect(within(mapa).getByText(/Sem internet/)).toBeInTheDocument()
 expect(tentativas).toBe(1)
 expect(within(mapa).getByTestId('mapa-local')).toHaveTextContent('-4.2112')
 online=true
 await act(async()=>{window.dispatchEvent(new Event('online'));await vi.advanceTimersByTimeAsync(6100);pos?.(leitura(-4.2114))})
 expect(tentativas).toBe(2)
 expect(within(mapa).getByText(/Localização recente enviada/)).toBeInTheDocument()
 vis.mockReturnValue('hidden')
 await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));await vi.advanceTimersByTimeAsync(13000);pos?.(leitura(-4.2118))})
 expect(within(mapa).getByText(/pausado/)).toBeInTheDocument()
 expect(tentativas).toBe(2)
 vis.mockReturnValue('visible')
 await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));pos?.(leitura(-4.212))})
 expect(tentativas).toBe(3)
 expect(within(mapa).getByText(/Localização recente enviada/)).toBeInTheDocument()
})

it('ao voltar à tela, atualiza atribuições uma vez e não duplica pedidos',async()=>{
 window.history.replaceState(null,'','/entregador')
 const vis=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 let consultas=0, liberar:((r:Response)=>void)|undefined
 vi.stubGlobal('fetch',vi.fn(async(path:string)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos')return ++consultas===1?Response.json([corrida('a','Cliente A')]):new Promise<Response>(r=>{liberar=r})
   throw Error('Chamada indevida')
 }))
 render(<Page/>)
 await screen.findByText('Cliente A')
 vis.mockReturnValue('hidden')
 fireEvent(document,new Event('visibilitychange'));fireEvent(window,new Event('online'))
 expect(consultas).toBe(1)
 vis.mockReturnValue('visible')
 fireEvent(document,new Event('visibilitychange'))
 fireEvent(window,new Event('online'))
 fireEvent.click(screen.getByRole('button',{name:'Atualizar'}))
 expect(consultas).toBe(2)
 await act(async()=>liberar?.(Response.json([corrida('a','Cliente A'),corrida('b','Cliente B'),corrida('b','Cliente B')])))
 expect(screen.getAllByText('Cliente B')).toHaveLength(1)
})

it('explica o pino expirado sem iniciar GPS ou inventar destino',async()=>{
 window.history.replaceState(null,'','/entregador')
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const watch=vi.fn((ok:PositionCallback)=>{gpsDisponivel(ok);return 10})
 vi.stubGlobal('navigator',{geolocation:{watchPosition:watch,clearWatch:vi.fn()}})
 vi.stubGlobal('fetch',vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos')return opts?.method==='POST'
     ?Response.json({codigo:'PINO_EXPIRADO',error:'Pino expirado'},{status:409}):Response.json([corrida('a','Cliente A')],{headers:{'X-Chefe-Rota-Sem-Pino':'1'}})
   throw Error('Chamada indevida')
 }))
 render(<Page/>)
 const iniciar=await screen.findByRole('button',{name:/Iniciar Entrega/})
 expect(iniciar).toBeEnabled()
 expect(screen.getByText(/Peça à atendente para confirmar ou corrigir/)).toBeInTheDocument()
 fireEvent.click(iniciar)
 await waitFor(()=>expect(screen.getAllByText(/Peça à atendente para confirmar ou corrigir/)).toHaveLength(2))
 expect(screen.getByRole('button',{name:'Atualizar'})).toBeEnabled()
 expect(watch).toHaveBeenCalledTimes(1)
 expect(screen.queryByTestId('mapa-local')).toBeNull()
})

it('após entregar, abre as reservas em ordem de proximidade sem iniciar outra saída',async()=>{
 window.history.replaceState(null,'','/entregador')
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const watchPosition=vi.fn((ok:PositionCallback)=>{gpsDisponivel(ok);return 10})
   .mockImplementationOnce(ok=>{gpsDisponivel(ok);return 11}).mockImplementationOnce(()=>12)
 vi.stubGlobal('navigator',{geolocation:{watchPosition,clearWatch:vi.fn()}})
 const fila=[{...corrida('atual','Atual'),status:'em_rota'},
   ...[-4.231,-4.215,-4.213,-4.216,-4.214].map((lat,i)=>({...corrida('r'+i,'Reserva '+i),reservaCozinha:true,destino:{lat,lng:-44.45}}))]
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos?cozinha=1')return Response.json({ok:true,bilhetes:[]})
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
     const {acao}=JSON.parse(String(opts.body))
     if(acao==='iniciar')return Response.json({sessaoGpsId:'sessao-atual',destino:{lat:-4.211,lng:-44.45}})
     if(acao==='entregar')return Response.json({ok:true,pedido:{status:'entregue'}})
   }
   if(path==='/api/entregador-pedidos')return Response.json(fila,{headers:{'X-Chefe-Cozinha-Reserva':'1'}})
   throw Error('Chamada inesperada '+path)
 })
 vi.stubGlobal('fetch',rede)
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:'Retomar GPS'}))
 const rota=await screen.findByRole('dialog',{name:'Rota do pedido'})
 fireEvent.click(within(rota).getByRole('button',{name:'Voltar aos pedidos'}))
 fireEvent.click(await screen.findByRole('button',{name:/Confirmar Entrega/}))
 const grupo=await screen.findByRole('group',{name:'Entregas reservadas'})
 const botao=within(grupo).getAllByRole('button')
 expect(botao.map(b=>b.textContent)).toEqual(['Reserva 2 · Rua Exemplo','Reserva 4 · Rua Exemplo','Reserva 1 · Rua Exemplo','Reserva 3 · Rua Exemplo','Reserva 0 · Rua Exemplo'])
 expect(botao[0]).toHaveAttribute('aria-pressed','true')
 fireEvent.click(botao[1])
 expect(botao[1]).toHaveAttribute('aria-pressed','true')
 expect(rede.mock.calls.filter(([,o])=>o?.method==='POST').map(([,o])=>JSON.parse(String(o?.body)).acao)).toEqual(['iniciar','entregar'])
})

it('continua exibindo e movendo a rota aberta quando a internet cai',async()=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 let pos:PositionCallback|undefined
 const watchPosition=vi.fn((ok:PositionCallback)=>{pos=ok;return 1}).mockImplementationOnce(ok=>{gpsDisponivel(ok);return 10})
 const aparelho={onLine:true,geolocation:{watchPosition,clearWatch:vi.fn()}}
 vi.stubGlobal('navigator',aparelho)
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const row={pedidoId:'a',clienteNome:'Cliente de teste',clienteTelefone:'',endereco:'Rua de teste',total:12,itens:[],status:'pendente'}
 const fetch=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/trocar-acesso'))return Response.json({entregador:{id:'motoboy',nome:'Teste'}})
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST')return Response.json({sessaoGpsId:'gps-a',destino:{lat:-4.209,lng:-44.45}})
   if(path==='/api/entregador-pedidos')return Response.json([row])
   return Response.json({}, {status:404})
 })
 vi.stubGlobal('fetch',fetch)
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:/Iniciar Entrega/}))
 const rota=await screen.findByRole('dialog',{name:'Rota do pedido'})
 aparelho.onLine=false
 await act(async()=>{
   window.dispatchEvent(new Event('offline'))
   pos?.(leitura(-4.211))
 })
 expect(within(rota).getByTestId('mapa-local')).toHaveTextContent('a -4.211')
 expect(within(rota).getByText('Destino: -4.209')).toBeInTheDocument()
 expect(fetch.mock.calls.some(([path])=>path==='/api/localizacao')).toBe(false)
 fireEvent.click(within(rota).getByRole('button',{name:'Ver bilhete do pedido'}))
 expect(await screen.findByRole('dialog',{name:'Bilhete do pedido'})).toBeInTheDocument()
})

it.each([true,false])('confere a entrega após perder a resposta, sem repetir a baixa (gravou=%s)',async(gravou)=>{
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 vi.stubGlobal('navigator',{onLine:true})
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const pedido={pedidoId:'a',clienteNome:'Cliente de teste',clienteTelefone:'',endereco:'Rua de teste',total:12,itens:[],status:'em_rota',saidaSemPinoId:'saida-a'}
 let enviou=false
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/trocar-acesso'))return Response.json({entregador:{id:'motoboy',nome:'Teste'}})
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
     enviou=true
     throw new Error('conexão caiu depois do toque')
   }
   if(path==='/api/entregador-pedidos')return Response.json([{...pedido,status:enviou&&gravou?'entregue':'em_rota'}])
   return Response.json({}, {status:404})
 })
 vi.stubGlobal('fetch',rede)
 render(<Page/>)
 fireEvent.click(await screen.findByRole('button',{name:'Confirmar entrega'}))
 if(gravou){
   expect(await screen.findByText('Entrega confirmada. Você já pode seguir para a próxima.')).toBeInTheDocument()
   expect(screen.queryByRole('button',{name:'Confirmar entrega'})).toBeNull()
 }else{
   expect(await screen.findByText(/A entrega ainda não foi registrada/)).toBeInTheDocument()
   expect(screen.getByRole('button',{name:'Confirmar entrega'})).toBeEnabled()
 }
 expect(rede.mock.calls.filter(([path,opts])=>path==='/api/entregador-pedidos'&&opts?.method==='POST')).toHaveLength(1)
})

it('guarda a baixa sem rede e reabre para enviar só depois de conferir a versão no servidor',async()=>{
 window.history.replaceState(null,'','/entregador')
 const aparelho={onLine:true}
 vi.stubGlobal('navigator',aparelho)
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 const saidaSemPinoId='12345678-1234-1234-1234-123456789abc'
 const pedido={...corrida('a','Cliente de teste'),status:'em_rota',saidaSemPinoId,entregadorId:'motoboy'}
 let entregue=false
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
   if(path.endsWith('/me'))return sessao()
   if(path==='/api/entregador-pedidos'&&opts?.method==='POST'){
     expect(JSON.parse(String(opts.body))).toEqual({pedidoId:'a',acao:'entregar',saidaSemPinoId})
     entregue=true
     return Response.json({ok:true,pedido:{...pedido,status:'entregue'}})
   }
   if(path==='/api/entregador-pedidos')return Response.json([{...pedido,status:entregue?'entregue':'em_rota'}])
   return Response.json({}, {status:404})
 })
 vi.stubGlobal('fetch',rede)
 const tela=render(<Page/>)
 const botao=await screen.findByRole('button',{name:'Confirmar entrega'})
 aparelho.onLine=false
 fireEvent.click(botao)
 expect(await screen.findByText(/Entrega aguardando confirmação na loja/)).toBeInTheDocument()
 expect(rede.mock.calls.filter(([,opts])=>opts?.method==='POST')).toHaveLength(0)
 const salvo=window.localStorage.getItem('chefe_entrega_ativa_v1')
 expect(salvo).not.toContain('Cliente de teste')
 expect(salvo).not.toContain('total')
 expect(salvo).not.toContain('sessaoGpsId')
 tela.unmount()
 aparelho.onLine=true
 render(<Page/>)
 expect(await screen.findByText('Entrega confirmada na loja.')).toBeInTheDocument()
 expect(rede.mock.calls.filter(([,opts])=>opts?.method==='POST')).toHaveLength(1)
 expect(window.localStorage.getItem('chefe_entrega_ativa_v1')).toBeNull()
})

const ROTA_SALVA=(pendente=false)=>({dono:'motoboy',pedidoId:'a',numero:12,endereco:'Rua das Flores, 10',limite:Date.now()+60*60_000,versao:'12345678-1234-1234-1234-123456789abc',semPino:true,pendente})
const CHAVE_ROTA='chefe_entrega_ativa_v1'

it('sinal fraco ao reabrir mostra a entrega salva, não pede link novo e volta sozinho',async()=>{
 window.history.replaceState(null,'','/entregador')
 vi.stubGlobal('navigator',{onLine:true})
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 window.localStorage.setItem(CHAVE_ROTA,JSON.stringify(ROTA_SALVA()))
 let resposta=():Response=>{throw new TypeError('rede')}
 vi.stubGlobal('fetch',vi.fn(async(path:string)=>path.endsWith('/me')?resposta():Response.json([{...corrida('a','Cliente de teste'),status:'em_rota',saidaSemPinoId:ROTA_SALVA().versao,entregadorId:'motoboy'}])))
 render(<Page/>)
 expect(await screen.findByText(/Rua das Flores, 10/)).toBeInTheDocument()
 expect(screen.getByText('Entrega #12')).toBeInTheDocument()
 expect(screen.queryByText(/Solicite à pizzaria/)).toBeNull()
 resposta=()=>Response.json({ok:false},{status:503})
 fireEvent.click(screen.getByRole('button',{name:'Tentar agora'}))
 await act(async()=>{})
 expect(screen.getByText('Entrega #12')).toBeInTheDocument()
 resposta=sessao
 act(()=>{window.dispatchEvent(new Event('online'))})
 expect(await screen.findByRole('button',{name:'Confirmar entrega'})).toBeInTheDocument()
})

it('acesso vencido no meio da rota guarda endereço e confirmação, e envia após entrar de novo',async()=>{
 window.history.replaceState(null,'','/entregador')
 vi.stubGlobal('navigator',{onLine:true})
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible')
 window.localStorage.setItem(CHAVE_ROTA,JSON.stringify(ROTA_SALVA(true)))
 let logado=false, dono='motoboy'
 const pedido={...corrida('a','Cliente de teste'),status:'em_rota',saidaSemPinoId:ROTA_SALVA().versao,entregadorId:'motoboy'}
 const rede=vi.fn(async(path:string,opts?:RequestInit)=>{
  if(path.endsWith('/trocar-acesso')){logado=true;return Response.json({entregador:{id:dono,nome:'Teste'}})}
  if(!logado)return Response.json({},{status:401})
  if(opts?.method==='POST')return Response.json({ok:true,pedido:{...pedido,status:'entregue'}})
  return Response.json(dono==='motoboy'?[pedido]:[])
 })
 vi.stubGlobal('fetch',rede)
 const tela=render(<Page/>)
 expect(await screen.findByText(/a loja ainda não recebeu a confirmação/)).toBeInTheDocument()
 expect(screen.getByText(/Rua das Flores, 10/)).toBeInTheDocument()
 expect(screen.getByText(/Solicite à pizzaria/)).toBeInTheDocument()
 tela.unmount()
 const salvo=window.localStorage.getItem(CHAVE_ROTA)!
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 const segunda=render(<Page/>)
 expect(await screen.findByText('Entrega confirmada na loja.')).toBeInTheDocument()
 expect(rede.mock.calls.filter(([p,o])=>p==='/api/entregador-pedidos'&&o?.method==='POST')).toHaveLength(1)
 segunda.unmount()
 // Outro entregador no mesmo celular nunca herda nem envia a entrega salva.
 rede.mockClear()
 window.localStorage.setItem(CHAVE_ROTA,salvo)
 dono='outro';logado=false
 window.history.replaceState(null,'','/entregador#acesso=teste-ficticio')
 render(<Page/>)
 expect(await screen.findByText('Nenhum pedido atribuído.')).toBeInTheDocument()
 expect(window.localStorage.getItem(CHAVE_ROTA)).toBeNull()
 expect(rede.mock.calls.filter(([p,o])=>p==='/api/entregador-pedidos'&&o?.method==='POST')).toHaveLength(0)
})
