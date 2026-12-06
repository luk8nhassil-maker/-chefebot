import { NextRequest, NextResponse } from 'next/server';
import { lerEventoLocalizacaoCheckout } from '@/lib/localizacaoCheckoutMetricas';
import { registrarLocalizacaoCheckout } from '@/lib/localizacaoCheckoutStore';
import { analyticsLocalizacaoAtivo, criarVisita, lerVisita } from '@/lib/localizacaoCheckoutToken';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
const empty=(status:number)=>new NextResponse(null,{status,headers});
function origin(req:NextRequest) {
  const host=req.headers.get('host') ?? '';
  if(host==='chefedapizza.com.br'||host==='www.chefedapizza.com.br')return 'https://'+host;
  if(process.env.NODE_ENV!=='production'&&/^(?:localhost|127\.0\.0\.1):\d+$/.test(host))return 'http://'+host;
  return null;
}
export function GET(req:NextRequest) {
  if(!analyticsLocalizacaoAtivo())return empty(404);
  const local=origin(req);
  const remetente=req.headers.get('origin'), site=req.headers.get('sec-fetch-site');
  if(!local || (remetente && remetente!==local) || (site && site!=='same-origin') ||
      req.headers.get('x-chefe-etapa')!=='localizacao')return empty(403);
  return NextResponse.json({visita:criarVisita(process.env.AUTH_SECRET!)},{headers});
}
export async function POST(req:NextRequest) {
  if(!analyticsLocalizacaoAtivo())return empty(404);
  const local=origin(req);
  if(!local||req.headers.get('origin')!==local||!req.headers.get('content-type')?.startsWith('application/json'))
    return empty(403);
  try {
    const reader=req.body?.getReader();
    if(!reader)return empty(400);
    let bytes=0,text='';
    const decoder=new TextDecoder();
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>256){void reader.cancel().catch(()=>{});return empty(413);}
      text+=decoder.decode(value,{stream:true});
    }
    const raw=JSON.parse(text+decoder.decode());
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2)return empty(400);
    const v=lerVisita(raw.visita,process.env.AUTH_SECRET!);
    const evento=v?lerEventoLocalizacaoCheckout({visita:v.id,evento:raw.evento}):null;
    if(!v||!evento)return empty(400);
    return empty(await registrarLocalizacaoCheckout(evento.visita,evento.mascara,new Date(v.inicio))?204:429);
  }catch(err){return empty(err instanceof SyntaxError?400:503);}
}
