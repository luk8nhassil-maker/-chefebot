'use client'
import { useState } from 'react'
import type { PedidoEntregador } from '@/types/entregador'
import css from './CozinhaEntregas.module.css'
const calendario=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'})
const moeda=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const periodos=[['dia','Dia'],['semana','Semana'],['mes','Mês']] as const
type Periodo=(typeof periodos)[number][0]
function dia(data:number){
 const p=Object.fromEntries(calendario.formatToParts(data).map(x=>[x.type,x.value]))
 return new Date(Date.UTC(+p.year,+p.month-1,+p.day))
}
export function resumirCorridas(pedidos:PedidoEntregador[],periodo:Periodo,agora=Date.now()){
 const inicio=dia(agora)
 if(periodo==='semana')inicio.setUTCDate(inicio.getUTCDate()-((inicio.getUTCDay()+6)%7))
 if(periodo==='mes')inicio.setUTCDate(1)
 let totalCentavos=0,contagem=0,comTaxa=0
 for(const p of pedidos){
  if(p.status!=='entregue'||!p.entregueEm)continue
  const ts=Date.parse(p.entregueEm)
  if(!Number.isFinite(ts)||ts>agora||dia(ts)<inicio)continue
  contagem++
  if(typeof p.taxaEntrega==='number'&&Number.isFinite(p.taxaEntrega)&&p.taxaEntrega>=0){comTaxa++;totalCentavos+=Math.round(p.taxaEntrega*100)}
 }
 return {totalCentavos,contagem,comTaxa}
}
export default function ResumoCorridas({pedidos}:{pedidos:PedidoEntregador[]}){
 const [periodo,setPeriodo]=useState<Periodo>('dia')
 const {totalCentavos,contagem,comTaxa}=resumirCorridas(pedidos,periodo)
 return <section className={css.resumoCorridas} aria-label="Resumo das corridas">
  <h2>Resumo das corridas</h2>
  <div className={css.periodos} role="group" aria-label="Período">{periodos.map(([k,v])=><button type="button" aria-pressed={periodo===k} key={k} onClick={()=>setPeriodo(k)}>{v}</button>)}</div>
  <dl aria-live="polite"><div><dt>Taxas de entrega</dt><dd>{comTaxa?moeda.format(totalCentavos/100):'Não registradas'}</dd></div><div><dt>Corridas concluídas</dt><dd>{contagem}</dd></div></dl>
  <p>Mostra só o histórico disponível. Taxa de entrega não é confirmação de repasse.</p>
 </section>
}
export function MenuInferiorEntregas({aba,mudar}:{aba:'pedidos'|'resumo';mudar:(v:'pedidos'|'resumo')=>void}){
 return <nav className={css.menu} aria-label="Área do entregador"><div>
  <button type="button" aria-label="Pedidos" aria-current={aba==='pedidos'?'page':undefined} onClick={()=>mudar('pedidos')}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 8.2 12 4l8 4.2v8.1L12 21l-8-4.7V8.2Zm0 0 8 4.5 8-4.5M12 12.7V21M8 6l8 4.5"/></svg></button>
  <button type="button" aria-label="Meus ganhos" aria-current={aba==='resumo'?'page':undefined} onClick={()=>mudar('resumo')}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path strokeWidth="2.5" d="M12 2.75v18.5m5-14.7h-7.1a2.8 2.8 0 0 0 0 5.6h4.2a2.8 2.8 0 0 1 0 5.6h-7.1"/></svg></button>
 </div></nav>
}
