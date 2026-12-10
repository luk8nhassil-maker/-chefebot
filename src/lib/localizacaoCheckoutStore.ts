import { createHash } from 'node:crypto';
import { redis } from '@/lib/redis';
import { diaLocalizacaoCheckout, resumirLocalizacaoCheckout } from './localizacaoCheckoutMetricas';

const atualizar = `
local anterior = tonumber(redis.call("HGET", KEYS[1], ARGV[1])) or 0
if anterior == 0 and redis.call("HLEN", KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
local atual = bit.bor(anterior, tonumber(ARGV[2]))
if atual == anterior then return 1 end
if anterior > 0 then redis.call("HINCRBY", KEYS[2], tostring(anterior), -1) end
redis.call("HSET", KEYS[1], ARGV[1], atual)
redis.call("HINCRBY", KEYS[2], tostring(atual), 1)
redis.call("EXPIRE", KEYS[1], 172800, "NX")
redis.call("EXPIRE", KEYS[2], 2592000, "NX")
return 1
`;
const keys = (dia:string) => [`loc-checkout:{${dia}}:visitas`,`loc-checkout:{${dia}}:total`];

export async function registrarLocalizacaoCheckout(visita:string, mascara:number, inicio=new Date()) {
  const dia=diaLocalizacaoCheckout(inicio);
  const hash=createHash('sha256').update(dia+':'+visita).digest('hex');
  return redis.eval(atualizar,keys(dia),[hash,mascara,20000]);
}

export async function lerLocalizacaoCheckout(dias:number, agora=new Date()) {
  const periodos = Array.from({length:dias},(_,i)=>diaLocalizacaoCheckout(new Date(agora.getTime()-i*86400000)));
  const hashes=await Promise.all(periodos.map(d=>redis.hgetall<Record<string,unknown>>(keys(d)[1])));
  const result=hashes.map(hash=>{
    if(hash===null)return {};
    if(!hash||typeof hash!=='object'||Array.isArray(hash))throw new Error('Contador de localização indisponível');
    const dia:Record<string,number>={};
    let total=0;
    for(const [key,value] of Object.entries(hash)){
      const mascara=/^[1-9]\d{0,4}$/.test(key)?Number(key):0;
      const n=typeof value==='number'?value:typeof value==='string'&&/^\d+$/.test(value)?Number(value):NaN;
      total+=n;
      // A atualização atômica admite contadores antigos com zero após mover a visita.
      if(mascara>32767||!(mascara&1)||!Number.isSafeInteger(n)||n<0||total>20000||
        (n>0&&(((mascara&64)&&((mascara&18)!==18))||((mascara&16)&&!(mascara&2)))))
        throw new Error('Contador de localização indisponível');
      dia[key]=n;
    }
    return dia;
  });
  const grupos:Record<string, number>={};
  for (const r of result) for (const [key,value] of Object.entries(r)) grupos[key]=(grupos[key]??0)+value;
  return { totals:resumirLocalizacaoCheckout(grupos), series:periodos.map((dia,i)=>({dia,...resumirLocalizacaoCheckout(result[i])})).reverse() };
}
