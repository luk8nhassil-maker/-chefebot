// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import MapaEntregador from './MapaEntregador'

afterEach(()=>cleanup())

it('selecionar um ponto apenas monta o rascunho; é preciso confirmar para usar o destino',async()=>{
 Object.defineProperty(SVGSVGElement.prototype,'createSVGRect',{ configurable:true, value:()=>({}) })
 const confirmar=vi.fn()
 const localizacao={pedidoId:'teste',lat:-4.21,lng:-44.45,timestamp:Date.now()}
 render(<MapaEntregador localizacao={localizacao} onConfirmarDestino={confirmar}/>)
 fireEvent.click(screen.getByRole('button',{name:'Marcar destino no mapa'}))
 const b=screen.getByRole('button',{name:'Confirmar destino'})
 const centro=screen.getByRole('button',{name:'Usar centro do mapa'})
 expect(b).toBeDisabled()
 await waitFor(()=>expect(centro).toBeEnabled())
 fireEvent.click(centro)
 expect(confirmar).not.toHaveBeenCalled()
 expect(b).toBeEnabled()
 fireEvent.click(b)
 expect(confirmar).toHaveBeenCalledExactlyOnceWith({lat:-4.21,lng:-44.45})
})
