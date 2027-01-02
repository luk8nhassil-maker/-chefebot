import { border,lista,texto } from '@/components/TelaSimples';
import { celulaNoMapa,estadoAreaColaborativa,PASSO_COLETA_VISIVEL,type resumirMapa } from '@/lib/mapaColaborativo';

export const nSugestoes=(n:number)=>`${n.toLocaleString('pt-BR')} ${n===1?'sugestão':'sugestões'}`;
// Cores fixas: o desenho do mapa é escuro nos dois temas.
const chavesMapa={
  coletando:{texto:'Ainda poucas sugestões',fundo:'#b7c2be',contorno:'#e4eeea'},
  pendente:{texto:'Para conferir',fundo:'#f7b650',contorno:'#ffe7a8'},
  confirmada:{texto:'Confirmado',fundo:'#42d994',contorno:'#abffd5'},
  mista:{texto:'Confirmado e para conferir',fundo:'#9ac8f7',contorno:'#cce9fb'},
};
export type DadosMapa=Pick<ReturnType<typeof resumirMapa>,'areas'|'areasEmColeta'>;

/** Desenho das regiões, igual no Mapa colaborativo e na Visão geral. */
export default function MapaSugestoes({areas:brutas,areasEmColeta}:DadosMapa){
  const areas=brutas.map(c=>({...c,...celulaNoMapa(c.x,c.y)}));
  const emColeta=areasEmColeta.map(c=>({...c,...celulaNoMapa(c.x,c.y)}));
  const margemColeta=(emColeta[0]?.step??0)*PASSO_COLETA_VISIVEL/2;
  const xMin=Math.min(-130,...areas.map(p=>p.x-85),...emColeta.map(p=>p.x-margemColeta-20)),xMax=Math.max(490,...areas.map(p=>p.x+p.step+85),...emColeta.map(p=>p.x+margemColeta+20));
  const yMin=Math.min(120,...areas.map(p=>p.y-65),...emColeta.map(p=>p.y-margemColeta-20)),yMax=Math.max(665,...areas.map(p=>p.y+p.step+65),...emColeta.map(p=>p.y+margemColeta+20));
  return <>
      <p style={{...texto,marginBottom:10}}>O número é quantas sugestões chegaram naquela região. O lugar é aproximado: nunca mostra a casa do cliente.</p>
      <div style={{position:'relative',background:'#273632',borderRadius:12,overflow:'hidden'}}>
        <svg viewBox={`${xMin} ${yMin} ${xMax-xMin} ${yMax-yMin}`} role="img" aria-label="Regiões aproximadas de onde vieram as sugestões, sem marcar casas" style={{width:'100%',height:'clamp(230px,47svh,440px)',display:'block'}} preserveAspectRatio="xMidYMid meet">
          <image href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} opacity={.85} />
          {emColeta.map(a=> <g key={`coleta:${a.x}:${a.y}`}>
            <title>{`${chavesMapa.coletando.texto}: ${nSugestoes(a.total)} nesta região`}</title>
            <rect x={a.x-margemColeta} y={a.y-margemColeta} width={2*margemColeta} height={2*margemColeta} rx={12}
              fill="#b7c2be" fillOpacity={.17} stroke="#e4eeea" strokeOpacity={.8} strokeWidth={2} strokeDasharray="6 4" />
            <circle cx={a.x} cy={a.y} r={18} fill="#e4eeea" />
            <text x={a.x} y={a.y} textAnchor="middle" dominantBaseline="central" fontSize={16} fontWeight={800} fill="#14221c">{a.total}</text>
          </g>)}
          {areas.map(a=>{
            const r=Math.min(30,Math.max(12,8+Math.sqrt(a.total)*5));
            const estado=chavesMapa[estadoAreaColaborativa(a)];
            return <g key={`${a.x}:${a.y}`} transform={`translate(${a.x+a.step/2} ${a.y+a.step/2})`}>
              <title>{`${estado.texto}: ${nSugestoes(a.total)}, ${a.confirmados} ${a.confirmados===1?'nome confirmado':'nomes confirmados'}, ${a.pendentes} para conferir`}</title>
              <circle r={r+5} fill="none" stroke={estado.fundo} strokeWidth={1.5} strokeOpacity={.55} />
              <circle r={r} fill={estado.fundo} stroke={estado.contorno} strokeWidth={1.5} />
              <text textAnchor="middle" dominantBaseline="central" fontSize={Math.max(11,r*.75)} fontWeight={800} fill="#14221c">{a.total||'✓'}</text>
            </g>;
          })}
        </svg>
        <a href="https://www.openstreetmap.org/copyright" style={{position:'absolute',right:7,bottom:6,color:'#f0f4f1',fontSize:11,background:'#16211f',padding:'2px 5px',borderRadius:4}}>© OpenStreetMap</a>
      </div>
      <ul style={{...lista,display:'flex',gap:'6px 16px',flexWrap:'wrap',marginTop:10,fontSize:14}}>
        {Object.values(chavesMapa).map(estado=><li key={estado.texto} style={{display:'inline-flex',alignItems:'center',gap:6}}><span aria-hidden="true" style={{width:12,height:12,borderRadius:6,background:estado.fundo,border}} />{estado.texto}</li>)}
      </ul>
  </>;
}
