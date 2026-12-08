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
