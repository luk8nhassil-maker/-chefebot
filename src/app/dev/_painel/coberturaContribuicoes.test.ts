import { describe, expect, it } from 'vitest'
import { centroCelulaColab } from '@/lib/mapaColaborativo'
import { coberturaContribuicoes } from './coberturaContribuicoes'

const x=520,y=500
const z=centroCelulaColab(x,y)
const area=(chave:string,bairro:string,p=z,d=.001)=>({chave,bairro,points:[
  {lat:p.lat-d,lon:p.lon-d},{lat:p.lat-d,lon:p.lon+d},
  {lat:p.lat+d,lon:p.lon+d},{lat:p.lat+d,lon:p.lon-d},
]})
describe('Cobertura dos bairros publicados',()=>{
  it('conta fisicamente só um bairro com a sugestão, sem contar nome antigo fora da divisa',()=>{
    expect(coberturaContribuicoes([area('Ville','Residencial Ville'),area('Centro','Centro',{lat:z.lat+.01,lon:z.lon})],[
      {bairro:'Residencial Ville',x,y},{bairro:'ville',x:x+1,y},{bairro:'Centro',x,y},
    ])).toEqual({total:2,cobertos:1,faltam:1,percentual:50})
  })
  it('não atribui uma célula próxima da divisa nem num contorno sobreposto',()=>{
    const dados=[{bairro:'Centro',x,y}]
    expect(coberturaContribuicoes([area('Centro','Centro',z,.0001)],dados).cobertos).toBe(0)
    expect(coberturaContribuicoes([area('Centro','Centro'),area('Outra','Outra')],dados).cobertos).toBe(0)
  })
  it('só mostra 100% se todos os bairros têm um caso e não inventa percentual sem contornos',()=>{
    expect(coberturaContribuicoes([area('Centro','Centro')],[{bairro:'Centro',x,y}]).percentual).toBe(100)
    expect(coberturaContribuicoes([],[]).percentual).toBeNull()
  })
})
