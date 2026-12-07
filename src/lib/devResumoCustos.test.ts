import {describe,expect,it,vi} from 'vitest'
import {lerResumoCustos,validarResumoCustos} from './devResumoCustos'
const agora=new Date('2026-12-06T12:00:00Z')
const v={versao:1,consultadoEm:'2026-12-06T09:00:00Z',vercel:{inicio:'2026-12-01T00:00:00Z',fim:'2026-12-06T00:00:00Z',totais:[{moeda:'USD',centavos:125}]},upstash:{inicio:'2026-12-01T00:00:00Z',fim:'2027-01-01T00:00:00Z',atualizadoEm:'2026-12-06T08:00:00Z',centavosUsd:0}}
describe('resumo diário Dev',()=>{
  it('não soma fontes e aceita zero confirmado',()=>{const r=validarResumoCustos(v,agora);expect(r?.vercel?.totais[0].centavos).toBe(125);expect(r?.upstash?.centavosUsd).toBe(0)})
  it('rejeita atraso, competências inválidas e moeda duplicada',()=>{
    expect(validarResumoCustos(v,new Date('2026-12-09'))).toBeNull()
    expect(validarResumoCustos({...v,upstash:{...v.upstash,fim:'2026-12-05T00:00:00Z'}},agora)?.upstash).toBeNull()
    const parcial=validarResumoCustos({...v,vercel:{...v.vercel,totais:[...v.vercel.totais,...v.vercel.totais]}},agora)
    expect(parcial?.vercel).toBeNull()
    expect(parcial?.upstash?.centavosUsd).toBe(0)
  })
  it('não consulta sem configuração; envia leitura ao único destino permitido',async()=>{
    const rede=vi.fn(async()=>new Response(JSON.stringify(v)))
    expect(await lerResumoCustos('https://invalido','token-ficticio',rede,agora)).toBeNull()
    expect(rede).not.toHaveBeenCalled()
    expect((await lerResumoCustos('ecfg_abcdef','token-ficticio',rede,agora))?.versao).toBe(1)
    expect(rede).toHaveBeenCalledWith('https://edge-config.vercel.com/ecfg_abcdef/item/chefe_custos_diarios_v1',expect.objectContaining({redirect:'error'}))
  })
})
