import {createHash} from 'node:crypto';
import {redis} from '@/lib/redis';
import {gpsCheckoutObrigatorio} from '@/lib/gpsCheckout';
import {diaLocalizacaoCheckout} from './localizacaoCheckoutMetricas';
import {criarVisita,lerVisita} from './localizacaoCheckoutToken';
import {grupoLocalizacao,lerMedicaoLocalizacao,type EventoLocalizacaoCliente,type ResultadoLocalizacaoServidor} from './localizacaoTentativas';

const atualizar=`
  local estado=redis.call("HGET",KEYS[1],ARGV[1])
  local novo=not estado
  if novo and redis.call("HLEN",KEYS[1])>=20000 then return 0 end
  local s=estado and cjson.decode(estado) or {e={},ok=false,g=ARGV[5]}
  local event=ARGV[2]
  local n=ARGV[3]
  local function contar(k,v) redis.call("HINCRBY",KEYS[2],k,v or 1) end
  local key=event..":"..n
  if s.e[key] then return 1 end
  if novo then contar("sessoes");contar("aparelho:"..s.g) end
  s.e[key]=1
  local gps=string.sub(event,1,4)=="gps_"
  if gps and not s.e["teve_gps"] then contar("gps_usaram");s.e["teve_gps"]=1 end
  if gps and not s.e["clique:"..n] then contar("cliques:"..n);s.e["clique:"..n]=1 end
  if string.sub(event,1,5)=="mapa_" and not s.e["mapa"] then contar("mapa_aberto");s.e["mapa"]=1 end
  if (event=="mapa_arrastou" or event=="mapa_validado_arrastando") and not s.e["arrastou"] then contar("mapa_arrastado");s.e["arrastou"]=1 end
  if (event=="mapa_enviou" or event=="mapa_rejeitado" or string.sub(event,1,13)=="mapa_validado") and not s.e["mapa_envio"] then contar("mapa_enviado");s.e["mapa_envio"]=1 end
  contar("evento:"..key)
  if not s.ok and (event=="gps_validado" or string.sub(event,1,13)=="mapa_validado") then
    s.ok=true
    contar("validaram");contar("validaram:"..s.g)
    if gps then
      contar(n=="1" and "gps1" or n=="2" and "gps2" or "gps3")
      if tonumber(ARGV[4])>=0 then contar("gps_ms",tonumber(ARGV[4]));contar("gps_tempos") end
    else contar(event=="mapa_validado_arrastando" and "mapa_com_arrasto" or "mapa_sem_arrasto") end
  end
  redis.call("HSET",KEYS[1],ARGV[1],cjson.encode(s))
  if s.ok then redis.call("ZREM",KEYS[3],ARGV[1])
  else redis.call("ZADD",KEYS[3],ARGV[6],ARGV[1]) end
  redis.call("EXPIRE",KEYS[1],172800,"NX")
  redis.call("EXPIRE",KEYS[2],2592000,"NX")
  redis.call("EXPIRE",KEYS[3],2592000,"NX")
  return 1
`;
const chaves=(dia:string)=>['sessoes','totais','pendentes'].map(k=>`loc-tentativas-v2:{${dia}}:${k}`);
export function medicaoTentativasAtiva(){
 return gpsCheckoutObrigatorio()&&typeof process.env.AUTH_SECRET==='string'&&process.env.AUTH_SECRET.length>=32;
}
export function criarVisitaTentativas(){
 return criarVisita(process.env.AUTH_SECRET!);
}
export async function gravarTentativa(valor:unknown,evento:EventoLocalizacaoCliente|ResultadoLocalizacaoServidor,ua:string){
 if(!medicaoTentativasAtiva())return false;
 const m=lerMedicaoLocalizacao(valor);
 if(!m||(/^gps_|^mapa_(?:enviou|validado|rejeitado)/.test(evento)?m.tentativa<1:m.tentativa!==0))return false;
 const v=lerVisita(m.visita,process.env.AUTH_SECRET!);
 if(!v)return false;
 const dia=diaLocalizacaoCheckout(new Date(v.inicio));
 const hash=createHash('sha256').update('gps-v2:'+dia+':'+v.id).digest('hex');
 return Number(await redis.eval(atualizar,chaves(dia),[hash,evento,m.tentativa,m.tempo??-1,grupoLocalizacao(ua),Date.now()]))===1;
}
export async function consultarTentativas(dias:1|7|30,agora=Date.now()){
 const periodos=Array.from({length:dias},(_,i)=>diaLocalizacaoCheckout(new Date(agora-i*86400000)));
 const result=await Promise.all(periodos.map(async (dia,i)=>{
  const [,total,pendentes]=chaves(dia);
  const [contagens,emAndamento]=await Promise.all([
    redis.hgetall<Record<string,number>>(total),
    i<=1?redis.zcount(pendentes,agora-30*60000,'+inf'):Promise.resolve(0),
  ]);
  return {dia,contagens:contagens??{},emAndamento:Number(emAndamento)||0};
 }));
 const total:Record<string,number>={};
 for(const r of result)for(const [k,v] of Object.entries(r.contagens)){
   const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw Error('Contagem inválida');
   total[k]=(total[k]??0)+n;
 }
 const andamento=result.reduce((n,x)=>n+x.emAndamento,0);
 return {total,andamento,semConfirmacao:Math.max(0,(total.sessoes??0)-(total.validaram??0)-andamento)};
}
