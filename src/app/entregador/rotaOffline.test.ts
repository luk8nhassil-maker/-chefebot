import { describe, expect, it } from 'vitest'
import { amostrarTrajeto, estadoPendente, guardarPedidoEmRota, lerRotaOffline, MAX_ROTA_OFFLINE_MS } from './rotaOffline'
import type { PedidoEntregador } from '@/types/entregador'

const dados = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) }, m }
}
const p: PedidoEntregador = {
  pedidoId:'p1', entregadorId:'r1', entregadorNome:'Entregador fictício', entregadorTelefone:'000', clienteNome:'Teste',
  clienteTelefone:'111', endereco:'Rua fictícia', status:'em_rota', horarioSaida:'18:00',
  itens:['Teste'], total: 15, numeroPedido: 1, versaoConclusao: 'a'.repeat(64),
}
describe('cópia local da entrega ativa',()=>{
  it('guarda só o mínimo, nunca renova janela e apaga no vencimento',()=>{
    const storage=dados()
    expect(guardarPedidoEmRota(p,false,100,storage)).toBe(true)
    expect(guardarPedidoEmRota(p,true,200,storage)).toBe(true)
    expect(lerRotaOffline(200,storage)).toEqual({
      dono:'r1', pedidoId:'p1', endereco:'Rua fictícia', limite:100+MAX_ROTA_OFFLINE_MS,
      numero:1, versao:'a'.repeat(64), semPino:false, pendente:true,
    })
    expect(lerRotaOffline(101+MAX_ROTA_OFFLINE_MS,storage)).toBeNull()
    expect(storage.m.size).toBe(0)
  })
  it('outra rota não sobrescreve confirmação pendente, que exige versão e entregador iguais',()=>{
    const storage=dados()
    guardarPedidoEmRota(p,true,100,storage)
    expect(guardarPedidoEmRota({...p,pedidoId:'p2'},false,200,storage)).toBe(false)
    const activa=lerRotaOffline(200,storage)!
    expect(estadoPendente(activa,[p])).toBe('enviar')
    expect(estadoPendente(activa,[{...p,status:'entregue'}])).toBe('confirmada')
    expect(estadoPendente(activa,[{...p,versaoConclusao:'b'.repeat(64)}])).toBe('mudou')
    expect(estadoPendente(activa,[{...p,entregadorId:'r2'}])).toBe('mudou')
    expect(estadoPendente(activa,[])).toBe('mudou')
  })
  it('limita o desenho do trajeto sem perder o início e o destino',()=>{
    const rota:Array<[number,number]>=Array.from({length:1000},(_,i)=>[-44.5+i/100_000,-4.3])
    const desenho=amostrarTrajeto(rota)
    expect(desenho.length).toBeLessThanOrEqual(250)
    expect(desenho[0]).toEqual(rota[0])
    expect(desenho.at(-1)).toEqual(rota.at(-1))
    expect(amostrarTrajeto([[500,0]])).toEqual([])
  })
})
