import {describe,expect,it,vi} from 'vitest'
import {criarMedicaoLocalizacao,enviarComNovaTentativa} from './enviarMedicaoLocalizacao'

const retorno=(status:number)=>new Response(null,{status})
const token=(visita:string)=>Response.json({visita})

describe('Envio das medições do endereço',()=>{
  it('reusa a visita concorrente e o mesmo envio ao perder a resposta',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(token('visita-original'))
      .mockRejectedValueOnce(new TypeError('rede caiu')).mockResolvedValue(retorno(204))
    const fluxo=criarMedicaoLocalizacao(fetcher)
    await Promise.all([fluxo.enviar('abriu'),fluxo.enviar('tentou')])
    const posts=fetcher.mock.calls.filter(([,init])=>init?.method==='POST').map(([,init])=>JSON.parse(String(init?.body)))
    expect(fetcher.mock.calls).toHaveLength(4)
    expect(posts).toEqual(expect.arrayContaining([{visita:'visita-original',evento:'abriu'},{visita:'visita-original',evento:'tentou'}]))
    expect(posts.every(p=>p.visita==='visita-original')).toBe(true)
    expect(posts.filter(p=>p.evento==='abriu')).toHaveLength(2)
  })
  it('renova a visita vencida e também recomeça após concluir a jornada',async()=>{
    let agora=1000
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(token('a')).mockResolvedValueOnce(retorno(204))
      .mockResolvedValueOnce(token('b')).mockResolvedValueOnce(retorno(204)).mockResolvedValueOnce(token('c')).mockResolvedValueOnce(retorno(204))
    const fluxo=criarMedicaoLocalizacao(fetcher,()=>agora)
    await fluxo.enviar('abriu')
    agora+=2*60*60*1000
    await fluxo.enviar('local_confirmado')
    fluxo.limpar(); await fluxo.enviar('abriu')
    const posts=fetcher.mock.calls.filter(([,init])=>init?.method==='POST').map(([,init])=>JSON.parse(String(init?.body)))
    expect(posts.map(p=>p.visita)).toEqual(['a','b','c'])
  })
  it('recupera uma falha temporária ao abrir a visita',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(retorno(503)).mockResolvedValueOnce(token('ok')).mockResolvedValueOnce(retorno(204))
    await criarMedicaoLocalizacao(fetcher).enviar('abriu')
    expect(fetcher.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({visita:'ok',evento:'abriu'}))
  })
  it.each([400,403,404,429])('não insiste com HTTP %s',async(status)=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(retorno(status))
    await enviarComNovaTentativa(fetcher,'/api/mapa-colaborativo',{method:'POST',body:'mesmo-comprovante'})
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('repete contribuição uma vez com o mesmo comprovante, sem alterar o conteúdo',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(retorno(503)).mockResolvedValueOnce(retorno(204))
    const r=await enviarComNovaTentativa(fetcher,'/api/mapa-colaborativo',{method:'POST',body:'mesmo-comprovante'})
    expect(r?.status).toBe(204)
    expect(fetcher.mock.calls.map(([,init])=>init?.body)).toEqual(['mesmo-comprovante','mesmo-comprovante'])
  })
})
