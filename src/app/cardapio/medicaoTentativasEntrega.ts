import type {EventoLocalizacaoCliente,MedicaoLocalizacao} from '@/lib/localizacaoTentativas';
import {enviarComNovaTentativa} from './enviarMedicaoLocalizacao';

const endpoint='/api/localizacao-tentativas',chave='cf_loc_tentativas_v2',validade=30*60000;
type Sessao={token:string;horario:number;gps:number;mapa:number};
export function criarMedicaoTentativasEntrega(fetcher:typeof fetch) {
 let memoria:Sessao|null=null,pendente:Promise<Sessao|null>|null=null,geracao=0;
 function guardar(v:Sessao){memoria=v;try{sessionStorage.setItem(chave,JSON.stringify(v))}catch{}}
 function limpar(){geracao++;memoria=null;pendente=null;try{sessionStorage.removeItem(chave)}catch{}}
 function sessao(){
  const agora=Date.now();
  if(!memoria)try{const v=JSON.parse(sessionStorage.getItem(chave)??'null') as Sessao|null;if(v&&typeof v.token==='string'&&Number.isFinite(v.horario)&&Number.isInteger(v.gps)&&Number.isInteger(v.mapa))memoria=v}catch{}
  if(memoria&&agora-memoria.horario<validade){memoria.horario=agora;guardar(memoria);return Promise.resolve(memoria)}
  if(!pendente){
   const g=geracao;
   pendente=enviarComNovaTentativa(fetcher,endpoint,{credentials:'omit',cache:'no-store',headers:{'X-Chefe-Etapa':'localizacao'}}).then(async r=>{
    if(!r?.ok||g!==geracao)return null;
    const x=await r.json();if(typeof x?.visita!=='string'||g!==geracao)return null;
    const nova={token:x.visita,horario:Date.now(),gps:0,mapa:0};guardar(nova);return nova;
   }).catch(()=>null).finally(()=>{if(g===geracao)pendente=null});
  }
  return pendente;
 }
 async function enviar(evento:EventoLocalizacaoCliente,medicao?:MedicaoLocalizacao|null){
  const m=medicao===undefined?await sessao().then(s=>s?{visita:s.token,tentativa:0}:null):medicao;
  if(!m)return;
  void enviarComNovaTentativa(fetcher,endpoint,{method:'POST',credentials:'omit',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({evento,medicao:m})});
 }
 async function clique(modo:'gps'|'mapa',arrastou=false){
  const g=geracao,s=await sessao();if(!s||g!==geracao)return null;
  const tentativa=modo==='gps'?++s.gps:++s.mapa;
  guardar(s);
  if(tentativa>20)return null;
  const m={visita:s.token,tentativa,...(modo==='mapa'?{arrastou}:{})};
  void enviar(modo==='gps'?'gps_clique':'mapa_enviou',m);
  return m;
 }
 return {enviar,clique,limpar};
}
export function aguardarMedicao(m:Promise<MedicaoLocalizacao|null>):Promise<MedicaoLocalizacao|null>{
 return new Promise(resolve=>{const t=setTimeout(()=>resolve(null),350);m.then(x=>{clearTimeout(t);resolve(x)},()=>{clearTimeout(t);resolve(null)})});
}
