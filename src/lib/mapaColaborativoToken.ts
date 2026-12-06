import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { validarZona, type ZonaColaborativa } from './mapaColaborativo';

export function mapaColaborativoAtivo(){
  return process.env.CHEFEBOT_MAPA_COLABORATIVO==='1' && (process.env.AUTH_SECRET?.length??0)>=32;
}
const assinar=(b:string,s:string)=>createHmac('sha256',s).update('chefe:mapa-colaborativo:v1:'+b).digest('base64url');
export function criarComprovanteMapa(zona:ZonaColaborativa,segredo:string,agora=Date.now()){
  const a=Buffer.from(JSON.stringify({...zona,n:randomUUID(),i:agora})).toString('base64url');
  return a+'.'+assinar(a,segredo);
}
export function lerComprovanteMapa(token:unknown,segredo:string,agora=Date.now()){
  if(typeof token!=='string'||!/^[a-zA-Z0-9_-]{30,220}\.[a-zA-Z0-9_-]{43}$/.test(token))return null;
  const [b,a]=token.split('.');
  if(!timingSafeEqual(Buffer.from(a),Buffer.from(assinar(b,segredo))))return null;
  try{
    const d=JSON.parse(Buffer.from(b,'base64url').toString());
    const zona=validarZona(d);
    if(!zona||!Number.isSafeInteger(d.i)||d.i>agora||agora-d.i>=2*60*60*1000||!/^[a-f0-9-]{36}$/.test(d.n))return null;
    return {...zona,id:d.n as string,inicio:d.i as number};
  }catch{return null;}
}
