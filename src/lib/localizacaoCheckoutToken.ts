import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
const validade = 2 * 60 * 60 * 1000;

export function analyticsLocalizacaoAtivo() {
  return process.env.CHEFEBOT_ANALYTICS_LOCALIZACAO === '1' &&
    typeof process.env.AUTH_SECRET === 'string' && process.env.AUTH_SECRET.length >= 32;
}
function assinatura(valor:string, segredo:string) {
  return createHmac('sha256', segredo).update('chefe:analytics:localizacao:v1:'+valor).digest('base64url');
}
export function criarVisita(segredo:string, agora=Date.now()) {
  const base=agora+'.'+randomUUID();
  return base+'.'+assinatura(base,segredo);
}
export function lerVisita(token:unknown, segredo:string, agora=Date.now()) {
  if(typeof token!=='string'|| !/^[0-9]{13}\.[a-f0-9-]{36}\.[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  const [ts,id,hash]=token.split('.');
  const inicio=Number(ts);
  if(inicio>agora || agora-inicio>=validade) return null;
  if(!timingSafeEqual(Buffer.from(hash),Buffer.from(assinatura(ts+'.'+id,segredo)))) return null;
  return {id,inicio};
}
