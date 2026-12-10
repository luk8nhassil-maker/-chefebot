import type { EventoLocalizacaoCheckout } from '@/lib/localizacaoCheckoutMetricas'

const destino='/api/localizacao-checkout'
const validadeVisita=2*60*60*1000

// Uma tentativa extra apenas para falhas transitórias. Os POSTs levam o mesmo
// identificador e o Redis deduplica se o primeiro envio já tiver sido gravado.
export async function enviarComNovaTentativa(
  fetcher:typeof fetch, url:string, init:RequestInit,
):Promise<Response|null>{
  for(let i=0;i<2;i++){
    try{
      const signal=init.signal??AbortSignal.timeout?.(5000)
      const r=await fetcher(url,{...init,signal})
      if(r.ok||r.status<500||i===1)return r
    }catch{if(i===1)return null}
  }
  return null
}

export function criarMedicaoLocalizacao(fetcher:typeof fetch, agora:()=>number=Date.now){
  let ativa:{vence:number;token:Promise<string|null>}|null=null
  function limpar(){ativa=null}
  async function enviar(evento:EventoLocalizacaoCheckout){
    const t=agora()
    if(!ativa||ativa.vence<=t){
      const token=enviarComNovaTentativa(fetcher,destino,{
        credentials:'omit',cache:'no-store',headers:{'X-Chefe-Etapa':'localizacao'},
      }).then(async r=>{
        if(!r?.ok)return null
        const d=await r.json() as {visita?:unknown}
        return typeof d?.visita==='string'&&d.visita?d.visita:null
      }).catch(()=>null)
      ativa={vence:t+validadeVisita,token}
    }
    const contexto=ativa
    const visita=await contexto.token
    if(!visita){if(ativa===contexto)limpar();return}
    await enviarComNovaTentativa(fetcher,destino,{
      method:'POST',credentials:'omit',keepalive:true,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({visita,evento}),
    })
  }
  return {enviar,limpar}
}
