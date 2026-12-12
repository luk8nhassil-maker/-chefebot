import { NextRequest, NextResponse } from 'next/server';
import { criarVisitaTentativas,gravarTentativa,medicaoTentativasAtiva } from '@/lib/localizacaoTentativasStore.server';
import { eventosLocalizacaoCliente,type EventoLocalizacaoCliente } from '@/lib/localizacaoTentativas';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
const vazio=(status:number)=>new NextResponse(null,{status,headers});
function local(req:NextRequest) {
 const host=req.headers.get('host')??'';
 if(host==='chefedapizza.com.br'||host==='www.chefedapizza.com.br')return 'https://'+host;
 return process.env.NODE_ENV!=='production'&&/^(?:localhost|127\.0\.0\.1):\d+$/.test(host)?'http://'+host:null;
}
export function GET(req:NextRequest){
 if(!medicaoTentativasAtiva())return vazio(404);
 const origin=local(req),rem=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
 if(!origin||(rem&&rem!==origin)||(site&&site!=='same-origin')||req.headers.get('x-chefe-etapa')!=='localizacao')return vazio(403);
 return NextResponse.json({visita:criarVisitaTentativas()},{headers});
}
export async function POST(req:NextRequest){
 if(!medicaoTentativasAtiva())return vazio(404);
 const origin=local(req);
 if(!origin||req.headers.get('origin')!==origin||!req.headers.get('content-type')?.startsWith('application/json'))return vazio(403);
 try{
  const reader=req.body?.getReader();if(!reader)return vazio(400);
  let bytes=0,text='';const decoder=new TextDecoder();
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>512){void reader.cancel().catch(()=>{});return vazio(413)}text+=decoder.decode(value,{stream:true})}
  const raw=JSON.parse(text+decoder.decode());
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).sort().join()!=='evento,medicao'||
    !eventosLocalizacaoCliente.includes(raw.evento as EventoLocalizacaoCliente))return vazio(400);
  return vazio(await gravarTentativa(raw.medicao,raw.evento,req.headers.get('user-agent')??'')?204:422);
 }catch(error){return vazio(error instanceof SyntaxError?400:503)}
}
