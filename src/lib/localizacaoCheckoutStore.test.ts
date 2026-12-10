import { describe, expect, it, vi } from 'vitest'
const { hgetall }=vi.hoisted(()=>({hgetall:vi.fn()}))
vi.mock('@/lib/redis',()=>({redis:{hgetall}}))
import { lerLocalizacaoCheckout } from './localizacaoCheckoutStore'

describe('Leitura das contagens de GPS',()=>{
  it('conta visitas, tentativas e confirmações sem somar duas vezes uma visita que avançou',async()=>{
    hgetall.mockResolvedValueOnce({'1':'2','3':0,'83':'5'}).mockResolvedValueOnce(null)
    const dados=await lerLocalizacaoCheckout(2,new Date('2026-12-10T03:04:00Z'))
    expect(dados.totals).toMatchObject({abriram:7,tentaram:5,gpsConfirmadoExclusivo:5})
    expect(dados.series).toMatchObject([{dia:'2026-12-09',abriram:0},{dia:'2026-12-10',abriram:7}])
  })
  it('agrega somente 7 dias no Maranhão e mantém o dia sem registros no meio',async()=>{
    hgetall.mockClear().mockResolvedValue(null)
      .mockResolvedValueOnce({'83':2}).mockResolvedValueOnce(null).mockResolvedValueOnce({'1':3})
    const dados=await lerLocalizacaoCheckout(7,new Date('2026-12-10T02:59:59Z'))
    expect(hgetall).toHaveBeenCalledTimes(7)
    expect(hgetall).toHaveBeenNthCalledWith(1,'loc-checkout:{2026-12-09}:total')
    expect(hgetall).toHaveBeenNthCalledWith(7,'loc-checkout:{2026-12-03}:total')
    expect(dados.series.slice(-3)).toMatchObject([{dia:'2026-12-07',abriram:3},{dia:'2026-12-08',abriram:0},{dia:'2026-12-09',abriram:2}])
    expect(dados.totals).toMatchObject({abriram:5,tentaram:2,gpsConfirmadoExclusivo:2})
  })
  it.each([{'1':-1},{'1':'erro'},{'2':10},{'65':1},{'17':1},{'1':true},{'1':20001},[]])('não exibe zero se o contador estiver inválido: %j',async(hash)=>{
    hgetall.mockResolvedValueOnce(hash)
    await expect(lerLocalizacaoCheckout(1)).rejects.toThrow('Contador de localização indisponível')
  })
})
