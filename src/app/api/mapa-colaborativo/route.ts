import { NextRequest,NextResponse } from 'next/server';
import { nomeDeRua } from '@/lib/mapaColaborativo';
import { lerComprovanteMapa,mapaColaborativoAtivo } from '@/lib/mapaColaborativoToken';
import { registrarContribuicao } from '@/lib/mapaColaborativoStore';

export const dynamic='force-dynamic';
const resposta=(status:number)=>new NextResponse(null,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(req:NextRequest){
  if(!mapaColaborativoAtivo())return resposta(404);
  const host=req.headers.get('host')??'';
  const oficial=host==='chefedapizza.com.br'||host==='www.chefedapizza.com.br';
  const local=process.env.NODE_ENV!=='production'&&/^(?:localhost|127\.0\.0\.1):\d+$/.test(host);
  if((!oficial&&!local)||req.headers.get('origin')!==(oficial?'https://':'http://')+host||
    !req.headers.get('content-type')?.startsWith('application/json'))return resposta(403);
  try{
    const reader=req.body?.getReader();
    if(!reader)return resposta(400);
    const d=new TextDecoder();let bytes=0,raw='';
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((bytes+=value.byteLength)>480){void reader.cancel().catch(()=>{});return resposta(413);}
      raw+=d.decode(value,{stream:true});
    }
    const data=JSON.parse(raw+d.decode());
    if(!data||Object.keys(data).sort().join(',')!=='colaborador,comprovante,rua')return resposta(400);
    const zona=lerComprovanteMapa(data.comprovante,process.env.AUTH_SECRET!);
    const rua=nomeDeRua(data.rua);
    const colaborador=data.colaborador;
    if(!zona||!rua||typeof colaborador!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(colaborador))return resposta(400);
    return resposta(await registrarContribuicao(zona,rua,colaborador)?204:429);
  }catch(e){return resposta(e instanceof SyntaxError?400:503);}
}
