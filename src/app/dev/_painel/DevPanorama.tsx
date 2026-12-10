import { useEffect,useRef,useState } from 'react';
import { Activity, ArrowUpRight, CircleCheck, Clock3, MapPin, Radio, Route, ScanLine, UsersRound, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { DadosPanorama } from './carregarPanorama';
import styles from './dev-home.module.css';
import GraficoLinha from './GraficoLinha';
import { BarrasNeon, IndicadoresNeon, PizzaNeon, neon } from './CardsNeon';
const nf=new Intl.NumberFormat('pt-BR');
const n=(v:number|null|undefined)=>v==null?'—':nf.format(v);
const cia='/dev/analytics/mapa-colaborativo';
const gps='/dev/analytics/localizacao';
const tempo=(t:string)=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Fortaleza',hour:'2-digit',minute:'2-digit'}).format(new Date(t));
const estadoMarca=(p:{pendentes:number;confirmados:number})=>p.confirmados&&p.pendentes?'Confirmado e a revisar':p.confirmados?'Confirmado':p.pendentes?'A revisar':'Coletando';
export default function DevPanorama({dados}: {dados: DadosPanorama}) {
  const {erro}=dados;
  const router=useRouter();
  const caixaMapa=useRef<HTMLDivElement|null>(null);
  const [proporcao,setProporcao]=useState(1.7);
  const [marcaSelecionada,setMarcaSelecionada]=useState<string|null>(null);
  useEffect(()=>{
    const no=caixaMapa.current;
    if(!no||typeof ResizeObserver==='undefined')return;
    const obs=new ResizeObserver(([registro])=>{const {width,height}=registro.contentRect;if(width>0&&height>0)setProporcao(width/height)});
    obs.observe(no);return ()=>obs.disconnect();
  },[]);
  const mapa=dados?.mapa,geo=dados?.gps,cob=mapa?.cobertura;
  const perc=cob?.percentual??null;
  const pontos=mapa?.marcas??[];
  const minX=Math.min(-135,...pontos.map(p=>p.x-80)),minY=Math.min(115,...pontos.map(p=>p.y-85));
  const maxX=Math.max(500,...pontos.map(p=>p.x+80)),maxY=Math.max(690,...pontos.map(p=>p.y+85));
  const amplitudeX=maxX-minX,amplitudeY=maxY-minY;
  const largura=Math.max(amplitudeX,amplitudeY*proporcao),altura=largura/proporcao;
  const viewBox=`${(minX+maxX-largura)/2} ${(minY+maxY-altura)/2} ${largura} ${altura}`;
  const atual=pontos.find(p=>`${p.x}:${p.y}`===marcaSelecionada);
  const series=geo?.serie??[];
  const gpsDetalhe=!geo.ativo?'Coleta desativada':geo.visitas===null?'Dados indisponíveis':'Últimos 7 dias';
  const cards=[
    {label:'Visitas no endereço',valor:geo.visitas,dica:gpsDetalhe,icone:UsersRound},
    {label:'Tentaram usar o GPS',valor:geo.tentaram,dica:gpsDetalhe,icone:Radio},
    {label:'Confirmaram pelo GPS',valor:geo.confirmaram,dica:gpsDetalhe,icone:CircleCheck},
    {label:'Contribuições no mapa',valor:mapa?.recebidos,dica:!mapa.ativo?'Coleta desativada':mapa.disponivel?'Últimos 30 dias · Envio opcional':'Dados indisponíveis',icone:MapPin,cor:'ambar'}
  ] as const;
  return <>
    <IndicadoresNeon indicadores={cards.map(({label,valor,dica,icone:Icon})=>({titulo:label,numero:valor,detalhe:dica,icone:<Icon size={18}/>}))}/>
    {erro&&<p className={styles.notice} role="status">Não foi possível atualizar os dados. <button onClick={()=>router.refresh()}>Tentar de novo</button></p>}
    <section className={styles.featureGrid} aria-label="Mapa e cobertura das contribuições">
      <article className={`${styles.card} ${styles.mapCard}`} aria-labelledby="titulo-mapa-dev">
        <div ref={caixaMapa} className={styles.map}>
          <svg viewBox={viewBox} role="group" aria-label="Regiões aproximadas com contribuições. Selecione uma marcação para ver a contagem." preserveAspectRatio="xMidYMid slice">
            <image href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} opacity={.83}/>
            {pontos.map(a=>{const k=`${a.x}:${a.y}`,estado=estadoMarca(a),cor=a.confirmados&&a.pendentes?'#c0a7ff':a.confirmados?'#75deb0':a.pendentes?'#eeb676':'#b5babd';
              const ativar=()=>setMarcaSelecionada(v=>v===k?null:k);
              return <g key={k} role="button" tabIndex={0} aria-label={`${a.total} contribuições, ${estado}`} aria-pressed={marcaSelecionada===k}
                className={styles.mapMarker} onClick={ativar} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();ativar()}}}
                transform={`translate(${a.x} ${a.y})`}>
                <circle r={28} fill="transparent"/><circle r={15} fill={cor} fillOpacity={.22}/>
                <circle className={styles.mapMarkCore} r={8} fill={cor} stroke="#14251f" strokeWidth={2}/>
              </g>})}
          </svg>
          <header className={styles.mapHeader}><div><h2 id="titulo-mapa-dev">Mapa colaborativo</h2><p>Alto Alegre do Maranhão</p></div><a className={styles.mapAction} href={cia}>Abrir mapa <ArrowUpRight size={15} aria-hidden="true"/></a></header>
          {atual&&<div className={styles.mapSelection} role="status"><strong>{n(atual.total)} contribuições</strong><span>{estadoMarca(atual)} · Região aproximada</span><span>{n(atual.pendentes)} para revisar · {n(atual.confirmados)} confirmadas</span><button type="button" onClick={()=>setMarcaSelecionada(null)} aria-label="Fechar detalhes da marcação"><X size={15} aria-hidden="true"/></button></div>}
          {!pontos.length&&<p className={styles.mapEmpty}>{!mapa.ativo?'Coleta desligada.':!mapa.disponivel?'Dados do mapa indisponíveis.':mapa.recebidos===0?'Nenhuma contribuição nos últimos 30 dias.':'Ainda sem contribuições suficientes para marcar no mapa.'}</p>}
          <footer className={styles.mapMeta}><div className={styles.mapFoot}><span><i data-kind="ok"/> Confirmado</span><span><i data-kind="wait"/> A revisar</span><span><i style={{background:'#c0a7ff'}}/> Misto</span><span><i style={{background:'#b5babd'}}/> Coletando</span></div><a className={styles.mapAttribution} href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></footer>
        </div>
      </article>
      <article className={neon.painel}>
        <header className={styles.cardHead}><span className={styles.sectionIcon}><ScanLine size={18} aria-hidden="true"/></span><div><h2>Cobertura das contribuições</h2><p>Bairros com contorno publicado</p></div></header>
        <PizzaNeon centro={perc==null?'—':perc+'%'} legenda="Cobertura" fatias={[
          {nome:'Dados suficientes',numero:cob?.cobertos??null},
          {nome:'Ainda sem dados suficientes',numero:cob?.faltam??null,cor:'azul'}
        ]}/>
        <BarrasNeon base={cob?.total??null} itens={[
          {nome:'Com contribuições suficientes',numero:cob?.cobertos??null,icone:<CircleCheck/>},
          {nome:'Ainda sem dados suficientes',numero:cob?.faltam??null,icone:<MapPin/>}
        ]}/>
        <p className={styles.caption}>{cob?`${n(cob.cobertos)} de ${n(cob.total)} bairros publicados com dados suficientes.`:'Cobertura indisponível.'}</p>
        <p className={styles.caption}>Conta bairros com sugestão suficiente dentro do contorno atual. Não mede ruas nem área da cidade.</p>
      </article>
    </section>
    <section className={styles.featureGrid} aria-label="Evolução da coleta e próximos passos">
      <article className={styles.card}>
        <header className={styles.cardHead}><span className={styles.sectionIcon}><Activity size={18} aria-hidden="true"/></span><div><h2>Uso do GPS</h2><p>Últimos 7 dias · horário do Maranhão</p></div><a className={styles.ghostLink} href={gps}>Ver Analytics <ArrowUpRight size={15} aria-hidden="true"/></a></header>
        {series.length>0&&!!geo.visitas?<>
          <GraficoLinha titulo="Uso do GPS por dia" tema="escuro" amostras={series.map(s=>({rotulo:s.dia.slice(8)+'/'+s.dia.slice(5,7)}))} series={[
            {titulo:'Visitas',cor:'roxo',valores:series.map(s=>s.visitas)},
            {titulo:'Visitas que tentaram',cor:'azul',valores:series.map(s=>s.tentaram)},
            {titulo:'Confirmaram pelo GPS',cor:'laranja',valores:series.map(s=>s.confirmaram)}
          ]}/>
          <details className={styles.dayList}><summary>Ver números por dia</summary><ul>{series.map(s=><li key={s.dia}>{s.dia.slice(8)}/{s.dia.slice(5,7)}: {s.visitas} visitas, {s.tentaram} tentaram, {s.confirmaram} confirmaram</li>)}</ul></details>
        </>:<p className={styles.emptyChart}>{!geo.ativo?'Coleta de GPS desativada.':geo.visitas===null?'Dados do GPS indisponíveis.':'Nenhuma visita registrada no período.'}</p>}
      </article>
      <article className={styles.card}>
        <header className={styles.cardHead}><span className={styles.sectionIcon}><Route size={18} aria-hidden="true"/></span><div><h2>Fila de revisão</h2><p>Confira os nomes de ruas enviados pelos clientes.</p></div></header>
        <dl className={styles.coverageList}><div><dt>Sugestões para revisar</dt><dd>{n(mapa.emRevisao)}</dd></div><div><dt>Sugestões confirmadas</dt><dd>{n(mapa.confirmados)}</dd></div></dl>
        {mapa.emRevisao===0&&<p className={styles.caption}>Nada para revisar agora.</p>}
        {mapa.emRevisao===null&&<p className={styles.caption}>{mapa.ativo?'Fila indisponível.':'Coleta desativada.'}</p>}
        {mapa.emRevisao!==null&&mapa.emRevisao>0&&<a className={styles.action} href={`${cia}#revisar-nomes`}>Revisar sugestões <ArrowUpRight size={16} aria-hidden="true"/></a>}
        <p className={styles.caption}>Confirmar um nome não muda divisas nem taxas.</p>
        {dados.atualizadoEm&&<p className={styles.caption}><Clock3 size={13} aria-hidden="true"/> Atualizado às {tempo(dados.atualizadoEm)}.</p>}
      </article>
    </section>
  </>;
}
