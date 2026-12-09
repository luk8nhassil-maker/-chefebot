'use client'

import { createContext,useContext,useEffect,useMemo,useRef,useState,type ReactNode } from 'react'
import { obterCalculadorDeRota,type PontoEntrega } from '@/lib/trajetoEntrega'
import css from './mapa-entregas-atendimento.module.css'

const Flag=createContext(false)
export function MapaEntregasProvider({enabled,children}:{enabled:boolean;children:ReactNode}) {
 return <Flag.Provider value={enabled}>{children}</Flag.Provider>
}
export const useMapaEntregasAtendimento=()=>useContext(Flag)

type Alvo={pedidoId:string;destino:PontoEntrega;estado:'pendente'|'em_rota';localizacao?:PontoEntrega&{timestamp:number}}
type Par=[number,number]
const limiteCoordenada=(x:unknown):x is PontoEntrega=>{
 if(typeof x!=='object'||!x)return false
 const p=x as PontoEntrega
 return Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lng)&&Math.abs(p.lng)<=180
}
function alvos(val:unknown):Alvo[]|null{
 if(!Array.isArray(val))return null
 return val.slice(0,40).filter((v):v is Alvo=>typeof v?.pedidoId==='string'&&limiteCoordenada(v.destino)&&(v.estado==='pendente'||v.estado==='em_rota'))
}
function estaRecente(p:Alvo,agora:number){
 return p.estado==='em_rota'&&limiteCoordenada(p.localizacao)&&Number.isFinite(p.localizacao.timestamp)
  && p.localizacao.timestamp<=agora+1000 && agora-p.localizacao.timestamp<30000
}
const emLinha=(a:Par[],projetar:(p:Par)=>Par)=>a.map(projetar).map(p=>p.map(n=>n.toFixed(1)).join(',')).join(' ')

export default function MapaEntregasAtendimento({numeros, informarSemPino, somenteSemPino=false}:{numeros:ReadonlyMap<string,number>; informarSemPino?:(ids:readonly string[])=>void; somenteSemPino?:boolean}) {
 const enabled=useMapaEntregasAtendimento()
 const cartao=useRef<HTMLElement>(null)
 const [destinos,setDestinos]=useState<Alvo[]|null>(null)
 const [ruas,setRuas]=useState<Par[][]>([])
 const [aviso,setAviso]=useState('')
 const [agora,setAgora]=useState(0)
 const [semPino,setSemPino]=useState(0)
 const [rotas,setRotas]=useState<{origem:Alvo[];caminhos:Map<string,Par[]>}|null>(null)
 useEffect(()=>{
  if(!enabled||somenteSemPino)return
  const ctrl=new AbortController()
  void fetch('/mapa-entregas/alto-alegre.geojson',{cache:'force-cache',signal:ctrl.signal}).then(r=>r.ok?r.json():null).then(data=>{
   if(ctrl.signal.aborted||!Array.isArray(data?.features))return
   setRuas(data.features.flatMap((f:{properties?:{tipo?:string};geometry?:{type:string;coordinates:unknown}})=>{
    if(f?.properties?.tipo!=='via'||!f.geometry)return []
    if(f.geometry.type==='LineString')return [f.geometry.coordinates as Par[]]
    return f.geometry.type==='MultiLineString'?f.geometry.coordinates as Par[][]:[]
   }).slice(0,600))
  }).catch(()=>undefined)
  return()=>ctrl.abort()
 },[enabled,somenteSemPino])
 useEffect(()=>{
  if(!enabled||(!cartao.current&&!somenteSemPino))return
  let ativo=true,visivel=true,emCurso:AbortController|null=null,espera:ReturnType<typeof setTimeout>|undefined,paro=false
  let semPinoAnterior = ''
  function anotarSemPino(val:unknown) {
   const ids = Array.isArray(val) ? [...new Set(val.slice(0,24).filter((id):id is string=>typeof id==='string'&&id.length<=100))].sort() : []
   const chave = JSON.stringify(ids)
   if(chave === semPinoAnterior)return
   semPinoAnterior = chave
   setSemPino(ids.length)
   informarSemPino?.(ids)
  }
  const solicitar=async()=>{
   if(!ativo||paro||!visivel||document.hidden||emCurso)return
   const ctrl=new AbortController();emCurso=ctrl
   const abortar=setTimeout(()=>ctrl.abort(),6000)
   try{
    const r=await fetch('/api/orders/mapa-entregas',{cache:'no-store',signal:ctrl.signal})
    if(!ativo||ctrl.signal.aborted)return
    if(r.status===401||r.status===403||r.status===404){setDestinos(null);anotarSemPino([]);setAviso('Mapa indisponível');paro=true;return}
    if(!r.ok){anotarSemPino([]);setAviso('Aguardando atualização');return}
    const corpo=await r.json()
    const lista=corpo?.ok===true?alvos(corpo.destinos):null
    if(ativo&&!ctrl.signal.aborted&&lista){anotarSemPino(corpo.semPino);if(!somenteSemPino){setDestinos(lista);setAgora(Date.now());setAviso('')}}
   }catch{if(ativo&&!ctrl.signal.aborted){anotarSemPino([]);setAviso('Sem atualização do mapa')}}
   finally{
    clearTimeout(abortar);if(emCurso===ctrl)emCurso=null
    if(ativo&&!paro&&visivel&&!document.hidden)espera=setTimeout(()=>void solicitar(),10000)
   }
  }
  const parar=()=>{clearTimeout(espera);emCurso?.abort()}
  const visibilidade=()=>{if(document.hidden)parar();else{clearTimeout(espera);void solicitar()}}
  const observer=!somenteSemPino&&typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
   visivel=entries[0]?.isIntersecting??true
   if(!visivel)parar();else void solicitar()
  }):null
  if(observer){visivel=false;observer.observe(cartao.current!)}else void solicitar()
  document.addEventListener('visibilitychange',visibilidade)
  const relogio=somenteSemPino?undefined:setInterval(()=>{if(visivel&&!document.hidden)setAgora(Date.now())},3000)
  return()=>{ativo=false;parar();clearInterval(relogio);observer?.disconnect();document.removeEventListener('visibilitychange',visibilidade)}
 },[enabled,informarSemPino,somenteSemPino])
 useEffect(()=>{
  let ok=true
  if(somenteSemPino||!destinos?.some(p=>estaRecente(p,Date.now())))return
  void obterCalculadorDeRota().then(resolver=>{
   if(!ok)return
   setRotas({origem:destinos,caminhos:new Map(destinos.flatMap(p=>{
    if(!estaRecente(p,Date.now())||!p.localizacao)return []
    const caminho=resolver(p.localizacao,p.destino)
    return caminho?.shape.length?[[p.pedidoId,caminho.shape] as const]:[]
   }))})
  }).catch(()=>{if(ok)setRotas(null)})
  return()=>{ok=false}
 },[destinos,somenteSemPino])
 const projetar=useMemo(()=>{
  const ps=destinos?.flatMap(p=>[p.destino,...(estaRecente(p,agora)&&p.localizacao?[p.localizacao]:[])])??[]
  const lngs=ps.map(p=>p.lng),lats=ps.map(p=>p.lat)
  const x0=ps.length?Math.min(...lngs): -44.451, x1=ps.length?Math.max(...lngs): -44.448
  const y0=ps.length?Math.min(...lats): -4.212, y1=ps.length?Math.max(...lats): -4.209
  const centroX=(x0+x1)/2,centroY=(y0+y1)/2
  const escala=Math.min(246/Math.max(x1-x0,.0014),65/Math.max(y1-y0,.0010))
  return ([lon,lat]:Par):Par=>[191+(lon-centroX)*escala,65-(lat-centroY)*escala]
 },[destinos,agora])
 if(!enabled||somenteSemPino)return null
 const fila=destinos??[]
 const ativas=fila.filter(p=>p.estado==='em_rota')
 const etiqueta=aviso||(!destinos?'Carregando mapa…':ativas.length?ativas.length===1?'1 em rota':ativas.length+' em rota':fila.length?'Aguardando saída':'Sem entregas pendentes')
 return <section ref={cartao} className={css.card} aria-label="Mapa de entregas">
  <svg className={css.mapa} viewBox="0 0 350 125" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
   <g className={css.vias}>{ruas.map((linha,i)=><polyline key={i} points={emLinha(linha,projetar)}/>)}</g>
   {ativas.filter(p=>estaRecente(p,agora)).map(p=>rotas?.origem===destinos?rotas?.caminhos.get(p.pedidoId):undefined).filter((l):l is Par[]=>!!l).map((l,i)=><polyline className={css.rota} key={i} points={emLinha(l,projetar)}/>)}
   {fila.map(p=>{
    const [x,y]=projetar([p.destino.lng,p.destino.lat]),n=numeros.get(p.pedidoId)
    return <g key={p.pedidoId} transform={`translate(${x} ${y})`} className={p.estado==='em_rota'?css.ativo:css.pendente}>
      <circle r={n===undefined?7:13}/>{n!==undefined&&<text y="3.5" textAnchor="middle">#{n}</text>}
    </g>
   })}
   {ativas.filter(p=>estaRecente(p,agora)).map(p=>{const pos=p.localizacao!;const [x,y]=projetar([pos.lng,pos.lat]);
    return <image key={p.pedidoId} x={x-12} y={y-13} width={24} height={26} href="/mapa-entregas/moto.svg"/>
   })}
  </svg>
  <header><h2>Mapa de entregas</h2><strong>{fila.length} {fila.length===1?'destino':'destinos'}</strong><p role="status">{etiqueta}</p>{semPino>0&&<small>{semPino} {semPino===1?"entrega":"entregas"} sem pino</small>}</header>
  <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
 </section>
}
