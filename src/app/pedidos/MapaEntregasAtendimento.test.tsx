// @vitest-environment jsdom
import {cleanup,render,screen} from '@testing-library/react'
import {afterEach,expect,test,vi} from 'vitest'
import Mapa,{MapaEntregasProvider} from './MapaEntregasAtendimento'
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
test('flag desligada não consulta o servidor',()=>{
 const fetch=vi.fn();vi.stubGlobal('fetch',fetch)
 render(<Mapa numeros={new Map()}/>)
 expect(screen.queryByRole('region',{name:'Mapa de entregas'})).toBeNull()
 expect(fetch).not.toHaveBeenCalled()
})
test('distingue os destinos da cozinha da entrega que já saiu',async()=>{
 vi.stubGlobal('IntersectionObserver',undefined)
 const fetch=vi.fn(async (path:string)=>path.endsWith('geojson')?Response.json({features:[]}):Response.json({
  ok:true,destinos:[
   {pedidoId:'um',destino:{lat:-4.21,lng:-44.45},estado:'pendente'},
   {pedidoId:'dois',destino:{lat:-4.211,lng:-44.449},estado:'em_rota'},
  ],
 }))
 vi.stubGlobal('fetch',fetch)
 render(<MapaEntregasProvider enabled><Mapa numeros={new Map([['um',101],['dois',102]])}/></MapaEntregasProvider>)
 expect(await screen.findByText('2 destinos')).toBeVisible()
 expect(screen.getByRole('status')).toHaveTextContent('1 em rota')
 expect(screen.getByText('#101')).toBeInTheDocument()
 expect(screen.getByText('#102')).toBeInTheDocument()
 expect(screen.queryByText(/latitude|telefone/i)).toBeNull()
})

test('informa os pedidos sem pino sem desenhar ponto inventado', async()=>{
 vi.stubGlobal('IntersectionObserver',undefined)
 const informar=vi.fn()
 const fetch=vi.fn(async(path:string)=>path.endsWith('geojson')?Response.json({features:[]}):Response.json({
  ok:true,destinos:[{pedidoId:'com-pino',destino:{lat:-4.21,lng:-44.45},estado:'pendente'}],
  semPino:['sem-pino','sem-pino','outro-sem-pino'],
 }))
 vi.stubGlobal('fetch',fetch)
 render(<MapaEntregasProvider enabled><Mapa numeros={new Map([['com-pino',7],['sem-pino',8],['outro-sem-pino',9]])} informarSemPino={informar}/></MapaEntregasProvider>)
 expect(await screen.findByText('2 entregas sem pino')).toBeVisible()
 expect(screen.getByText('#7')).toBeInTheDocument()
 expect(screen.queryByText('#8')).not.toBeInTheDocument()
 expect(informar).toHaveBeenCalledWith(['outro-sem-pino','sem-pino'])
})

test('no celular preserva o aviso sem pino sem desenhar ou baixar o mapa',async()=>{
 const fetch=vi.fn(async()=>Response.json({ok:true,destinos:[],semPino:['sem-pino']}));
 vi.stubGlobal('fetch',fetch);
 let entregas: readonly string[]=[];
 render(<MapaEntregasProvider enabled><Mapa numeros={new Map()} somenteSemPino informarSemPino={ids=>{entregas=ids}}/></MapaEntregasProvider>);
 await vi.waitFor(()=>expect(entregas).toEqual(['sem-pino']));
 expect(screen.queryByRole('region',{name:'Mapa de entregas'})).toBeNull();
 expect(fetch.mock.calls).toHaveLength(1);
 expect(fetch).toHaveBeenCalledWith('/api/orders/mapa-entregas',expect.anything());
})
