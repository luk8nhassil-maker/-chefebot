import 'server-only'

type Valor = { moeda: 'USD'|'BRL'|'EUR'; centavos: number }
type Janela = { inicio: string; fim: string }
type Resumo = { versao: 1; consultadoEm: string; vercel: (Janela & { totais: Valor[] }) | null; upstash: (Janela & { centavosUsd: number; atualizadoEm: string }) | null }
const obj=(v: unknown): v is Record<string, unknown> => !!v && typeof v==='object' && !Array.isArray(v)
const data=(v: unknown) => typeof v==='string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(v) ? Date.parse(v) : NaN
const centavos=(v: unknown): v is number => typeof v==='number' && Number.isSafeInteger(v) && Math.abs(v)<=1e10
const janela=(v: unknown): v is Record<string, unknown>&Janela => obj(v) && data(v.inicio)<data(v.fim)
const moeda=(v: unknown): v is Valor['moeda'] => v==='USD'||v==='BRL'||v==='EUR'
const ISO=(v: unknown) => new Date(data(v)).toISOString()

export function validarResumoCustos(v: unknown, agora = new Date()): Resumo|null {
  if (!obj(v) || v.versao!==1) return null
  const t=data(v.consultadoEm), now=agora.getTime()
  if (!Number.isFinite(t)||t>now+300000||now-t>36*3600000) return null
  const ve=v.vercel, up=v.upstash
  let vercel: Resumo['vercel']=null, upstash: Resumo['upstash']=null
  if (janela(ve)&&data(ve.fim)<=t&&Array.isArray(ve.totais)&&ve.totais.length>0&&ve.totais.length<=3) {
    const totais: Valor[]=[]
    for(const x of ve.totais){
      if(!obj(x)||!moeda(x.moeda)||!centavos(x.centavos)||totais.some(y=>y.moeda===x.moeda)) break
      totais.push({moeda:x.moeda,centavos:x.centavos})
    }
    if(totais.length===ve.totais.length) vercel={inicio:ISO(ve.inicio),fim:ISO(ve.fim),totais}
  }
  if (janela(up)&&centavos(up.centavosUsd)&&up.centavosUsd>=0) {
    const atualizado=data(up.atualizadoEm)
    if(atualizado>=data(up.inicio)&&atualizado<=data(up.fim)&&atualizado<=t&&t-atualizado<=72*3600000&&now<=data(up.fim))
      upstash={inicio:ISO(up.inicio),fim:ISO(up.fim),centavosUsd:up.centavosUsd,atualizadoEm:ISO(up.atualizadoEm)}
  }
  return {versao:1,consultadoEm:ISO(v.consultadoEm),vercel,upstash}
}

export async function lerResumoCustos(
  id: string|undefined=process.env.DEV_CUSTOS_CONFIG_ID,
  token: string|undefined=process.env.DEV_CUSTOS_CONFIG_READ_TOKEN,
  transporte=fetch,
  agora=new Date()
): Promise<Resumo|null> {
  if (!id||!/^ecfg_[A-Za-z0-9]{6,80}$/.test(id)||!token||!/^[\x21-\x7e]{12,512}$/.test(token)) return null
  try {
    const r=await transporte('https://edge-config.vercel.com/'+id+'/item/chefe_custos_diarios_v1',{
      headers:{Authorization:'Bearer '+token,Accept:'application/json'},
      redirect:'error',signal:AbortSignal.timeout(4500),next:{revalidate:900}
    })
    if (!r.ok||!r.body||Number(r.headers.get('content-length'))>8192) return null
    const reader=r.body.getReader(), chunks: Uint8Array[]=[]
    let size=0
    try {
      for (;;) {
        const {done,value}=await reader.read()
        if(done)break
        size+=value.byteLength
        if(size>8192){ void reader.cancel().catch(()=>undefined);return null }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    const texto=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
    return validarResumoCustos(JSON.parse(texto),agora)
  } catch { return null }
}
