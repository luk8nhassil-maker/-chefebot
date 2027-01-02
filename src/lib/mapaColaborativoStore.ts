import { createHash,createHmac } from 'node:crypto';
import { redis } from '@/lib/redis';
import { diaLocalizacaoCheckout } from './localizacaoCheckoutMetricas';
import { chaveContribuicao, lerItemMapa, MIN_VISITAS, resumirMapa, type ZonaColaborativa } from './mapaColaborativo';
const prefix='mapa-colab:{v2}:';
const LIMITE_CONTRIBUICOES_DIA=450;
export const idRevisaoMapa=(chave:string)=>createHmac('sha256',process.env.AUTH_SECRET??'').update('mapa:revisao:'+chave).digest('hex');
const script=`
if redis.call('HEXISTS',KEYS[1],ARGV[1])==1 or redis.call('EXISTS',KEYS[3])==1 then return 1 end
if redis.call('HLEN',KEYS[1])>=tonumber(ARGV[3]) then return 0 end
redis.call('SET',KEYS[3],1,'EX',2592000)
redis.call('HSET',KEYS[1],ARGV[1],1)
redis.call('HINCRBY',KEYS[2],ARGV[2],1)
redis.call('EXPIRE',KEYS[1],172800,'NX')
redis.call('EXPIRE',KEYS[2],2592000,'NX')
return 1
`;
export async function registrarContribuicao(zona:ZonaColaborativa&{id:string;inicio:number},rua:string,colaborador:string){
  const dia=diaLocalizacaoCheckout(new Date(zona.inicio));
  const hash=createHash('sha256').update('mapa:'+zona.id).digest('hex');
  const browser=createHmac('sha256',process.env.AUTH_SECRET!).update('mapa:browser:'+colaborador).digest('hex');
  return redis.eval(script,[prefix+dia+':visitas',prefix+dia+':nomes',prefix+'browser:'+browser],[hash,chaveContribuicao(zona,rua),LIMITE_CONTRIBUICOES_DIA]);
}
// As chaves são JSON, e o cliente do Redis já as devolve abertas em lista no
// HKEYS. Sem voltar para texto, nada que foi confirmado ou ignorado valia.
const chaveDoRedis=(valor:unknown)=>typeof valor==='string'?valor:JSON.stringify(valor);
export async function lerColaboracoes(agora=new Date()){
  const dias=Array.from({length:30},(_,i)=>diaLocalizacaoCheckout(new Date(agora.getTime()-i*86400000)));
  const [grupos,aprovados,ignorados]=await Promise.all([
    Promise.all(dias.map(d=>redis.hgetall<Record<string,unknown>>(prefix+d+':nomes'))),
    redis.hkeys(prefix+'aprovados'),
    redis.hkeys(prefix+'ignorados'),
  ]);
  const totais=new Map<string,number>();
  for(const g of grupos){
    if(g===null)continue; // hash inexistente é um dia sem contribuições
    if(!g || typeof g!=='object' || Array.isArray(g))throw new Error('Contador do mapa indisponível');
    let recebidasNoDia=0;
    for(const [k,valor] of Object.entries(g)){
      const n=typeof valor==='number'?valor:
        typeof valor==='string'&&/^[1-9]\d*$/.test(valor)?Number(valor):NaN;
      recebidasNoDia+=n;
      if(!lerItemMapa(k)||!Number.isSafeInteger(n)||n<1||recebidasNoDia>LIMITE_CONTRIBUICOES_DIA)
        throw new Error('Contador do mapa indisponível');
      totais.set(k,(totais.get(k)??0)+n);
    }
  }
  return resumirMapa(totais,new Set((aprovados??[]).map(chaveDoRedis)),new Set((ignorados??[]).map(chaveDoRedis)));
}
export async function revisarContribuicao(id:string,acao:'confirmar'|'ignorar'){
  if(!/^[a-f0-9]{64}$/.test(id))return false;
  const {itens}=await lerColaboracoes();
  const pendente=itens.find(i=>idRevisaoMapa(i.chave)===id&&!i.aprovado&&i.total>=MIN_VISITAS);
  if(!pendente||!lerItemMapa(pendente.chave))return false;
  const chave=pendente.chave;
  const resultado=acao==='confirmar'?'aprovados':'ignorados';
  const outra=acao==='confirmar'?'ignorados':'aprovados';
  const script=`
    if redis.call('HLEN',KEYS[1])+#ARGV>=5000 then return 0 end
    for i=1,#ARGV do if redis.call('HEXISTS',KEYS[2],ARGV[i])==1 then return 0 end end
    for i=1,#ARGV do redis.call('HSET',KEYS[1],ARGV[i],1) end
    return 1
  `;
  return Boolean(await redis.eval(script,[prefix+resultado,prefix+outra],acao==='confirmar'?[chave]:pendente.origens));
}
