import { gpsCheckoutObrigatorio } from "@/lib/gpsCheckout";
import { emitirGpsCheckout } from "@/lib/gpsCheckoutToken.server";
import { lerMapaEntregaPublicado } from '@/lib/editorAreasMapaPublicacao.server';
import { gravarTentativa } from '@/lib/localizacaoTentativasStore.server';
import type { ResultadoLocalizacaoServidor } from '@/lib/localizacaoTentativas';
import { NextRequest, NextResponse, after } from 'next/server';
import { toleranciaPontoEntrega } from '@/lib/toleranciaPontoEntrega';
import { getMENUDinamico } from '@/lib/menu.server';
import { inferirPontoEntrega } from '@/lib/bairroNaDivisa';
import mapa from '@/lib/delivery-local-fixtures/mapa-teste.json';
import { quadraColaborativa } from '@/lib/mapaColaborativo';
import { criarComprovanteMapa,mapaColaborativoAtivo } from '@/lib/mapaColaborativoToken';

const headers={'Cache-Control':'no-store'};
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers});
const enabled=()=>process.env.CHEFEBOT_ENDERECO_GPS === '1';
export function GET() {
  return reply({status:enabled()?'disponivel':'indisponivel'},enabled()?200:404);
}
function lerPonto(raw: {lat?:unknown;lon?:unknown}|null) {
  const lat=raw?.lat, lon=raw?.lon;
  return typeof lat==='number' && typeof lon==='number' &&
    Number.isFinite(lat) && Number.isFinite(lon) &&
    lat>=-4.30 && lat<=-4.15 && lon>=-44.55 && lon<=-44.36 ? {lat,lon} : null;
}
export async function POST(req:NextRequest) {
  if (!enabled()) return reply({status:'indisponivel'},404);
  const origin=req.headers.get('origin') ?? '';
  const host=req.headers.get('host') ?? '';
  const oficial=host==='chefedapizza.com.br' || host==='www.chefedapizza.com.br';
  const local=process.env.NODE_ENV!=='production' && /^(?:localhost|127\.0\.0\.1):\d+$/.test(host);
  if (!((oficial && origin==='https://'+host) || (local && origin==='http://'+host)) ||
      !req.headers.get('content-type')?.startsWith('application/json')) return reply({status:'indisponivel'},403);
  try {
    const reader=req.body?.getReader();
    if (!reader) return reply({status:'invalido'},400);
    const decoder=new TextDecoder();
    let bytes=0, text='';
    while(true) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>768){void reader.cancel().catch(()=>{});return reply({status:'invalido'},413);}
      text+=decoder.decode(value,{stream:true});
    }
    const raw=JSON.parse(text+decoder.decode()) as {lat?:unknown;lon?:unknown;accuracy?:unknown;origem?:unknown;medicao?:unknown}|null;
    const manual=raw?.origem==="mapa";
    function registrar(evento:ResultadoLocalizacaoServidor){
      const m=raw?.medicao;if(!m)return;
      after(()=>gravarTentativa(m,evento,req.headers.get('user-agent')??'').then(()=>{},()=>{}));
    }
    const p=lerPonto(raw);
    const precisao = toleranciaPontoEntrega({ origem: raw?.origem, precisao: raw?.accuracy }, 35);
    if(!p||precisao===null){registrar(manual?'mapa_rejeitado':'gps_sem_area');return reply({status:'manual',motivo:'fora'});}
    const publicado=await lerMapaEntregaPublicado();
    const menu=await getMENUDinamico({mapaEntrega:publicado});
    const distritos=new Set(menu.neighborhoods.filter(x=>Number.isFinite(x.fee)&&x.fee>=0).map(x=>x.name));
    const found=inferirPontoEntrega({...p,accuracy:precisao},mapa,publicado.areas,(name:string)=>distritos.has(name),raw?.origem);
    if(!found||found.edge||!found.zone||!found.district||!distritos.has(found.district)){registrar(manual?'mapa_rejeitado':found?.edge?'gps_divisa':'gps_sem_area');return reply({status:'manual',motivo:found?.edge?'divisa':'fora'});}
    const exigeGps=gpsCheckoutObrigatorio();
    const gps=exigeGps?emitirGpsCheckout({lat:p.lat,lng:p.lon},found.district,Date.now(),raw?.origem==="mapa"?"mapa":"gps"):null;
    if(exigeGps&&!gps)return reply({status:"manual"},503);
    if(gps)registrar(!manual?'gps_validado':(raw?.medicao as {arrastou?:unknown})?.arrastou===true?'mapa_validado_arrastando':'mapa_validado');
    const quadra=raw?.origem!=='mapa'&&mapaColaborativoAtivo()?quadraColaborativa(found.district,p.lat,p.lon):null;
    return reply({status:found.street?'endereco':'bairro',bairro:found.district,...(found.street?{rua:found.street}:{}),mapRevision:publicado.versao,...gps,...(quadra?{mapaColaborativo:criarComprovanteMapa(quadra,process.env.AUTH_SECRET!)}:{})});
  } catch (err) {
    return reply({status:'manual'},err instanceof SyntaxError?400:503);
  }
}
