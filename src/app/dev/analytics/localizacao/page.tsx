import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyToken } from '@/lib/auth';
import { analyticsLocalizacaoAtivo } from '@/lib/localizacaoCheckoutToken';
import { lerLocalizacaoCheckout } from '@/lib/localizacaoCheckoutStore';

const card={padding:20,border:'1px solid var(--border, #7775)',borderRadius:15,minWidth:0};
const palette=['#30a46c','#4476df','#a4adbb'];
const labels=['Confirmaram a sugestão','Digitaram o endereço','Sem confirmação registrada'];
const fmt=new Intl.NumberFormat('pt-BR');
const pct=(x:number,n:number)=>n?Math.round(100*x/n):0;

export default async function AnalyticsLocalizacao({searchParams}:{searchParams:Promise<{periodo?:string}>}) {
  const token=(await cookies()).get('auth-token')?.value;
  const auth=token?await verifyToken(token):null;
  if (!auth || auth.role !== 'dev') redirect('/login');
  const dias=(await searchParams).periodo==='7'?7:1;
  const ativo=analyticsLocalizacaoAtivo();
  const consulta=await lerLocalizacaoCheckout(dias).catch(()=>null);
  const d=consulta?.totals;
  const values=d?[d.gpsConfirmadoExclusivo,d.manualExclusivo,d.semConfirmar]:[];
  let soma=0;
  const pie=values.map((v,i)=>{
    const inicio=soma;soma+=v/(d?.abriram||1)*360;
    return `${palette[i]} ${inicio}deg ${soma}deg`;
  }).join(',');
  const bars=d?[
    ['Permissão negada',d.negaramPermissao],
    ['Erro ou demora no GPS',d.falhaGps],
    ['GPS impreciso',d.impreciso],
    ['Sem sugestão de endereço',d.semSugestao],
    ['Sem resposta registrada',d.aguardandoGps],
  ] as const:[];
  const maxBar=Math.max(1,...bars.map(x=>x[1]));
  const series=consulta?.series??[];
  const maxLine=Math.max(1,...series.map(x=>x.abriram));
  const points=(k:'tentaram'|'gpsEncontrado')=>series.map((x,i)=>`${series.length===1?180:26+i*308/(series.length-1)},${128-x[k]*102/maxLine}`).join(' ');
  return <main style={{maxWidth:1000,margin:'auto',padding:'28px 16px',color:'var(--foreground)',fontFamily:'system-ui'}}>
    <a href="/dev">‹ Dev</a>
    <h1 style={{fontSize:32,margin:'12px 0 6px'}}>Localização</h1>
    <p>Visitas na etapa do endereço de entrega. O painel não identifica pessoas.</p>
    <p><a href="/dev/analytics/mapa-colaborativo">Ver mapa colaborativo de Alto Alegre →</a></p>
    <p role="status"><strong>{ativo?'Coleta ativa':'Coleta desativada'}</strong> · Horário do Maranhão</p>
    <nav aria-label="Período" style={{display:'flex',gap:16,margin:'16px 0'}}>
      <a href="?periodo=1" aria-current={dias===1?'page':undefined}>Hoje</a>
      <a href="?periodo=7" aria-current={dias===7?'page':undefined}>Últimos 7 dias</a>
    </nav>
    {!d ? <p>Não foi possível carregar os dados. Tente novamente.</p> : d.abriram===0 ?
      <p>{ativo?'Nenhuma visita registrada neste período. O painel conta apenas visitas na etapa do endereço.':'Não há visitas anteriores no período e a coleta está desativada.'}</p> : <>
      <section aria-label="Indicadores" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(165px,1fr))',gap:12}}>
        {([['Visitas',d.abriram],['Tentaram usar o GPS',d.tentaram],['Sugestões mostradas',d.sugestaoExibida],['Chegaram ao pagamento',d.pagamento]] as const).map(([label,v])=>
          <div key={label} style={card}><span>{label}</span><strong style={{display:'block',fontSize:26}}>{fmt.format(v)}</strong></div>)}
      </section>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,300px),1fr))',gap:12,marginTop:12}}>
        <section style={card}><h2>Resultado do endereço</h2>
          <div aria-hidden="true" style={{width:130,aspectRatio:'1',margin:'12px auto',borderRadius:'50%',background:`conic-gradient(${pie})`}} />
          <ul>{labels.map((label,i)=><li key={label}>{label}: <strong>{fmt.format(values[i])}</strong> ({pct(values[i],d.abriram)}%)</li>)}</ul>
          <small>Cada visita entra em apenas um grupo. Sugestão confirmada tem prioridade se a pessoa também usou o modo manual.</small>
        </section>
        <section style={card}><h2>Onde travou</h2>
          <div aria-hidden="true" style={{display:'flex',alignItems:'end',gap:8,height:118,marginTop:18}}>
            {bars.map(([name,n])=><div key={name} style={{flex:1,background:'#df8d33',height:n?n/maxBar*100+'%':2,borderRadius:'4px 4px 0 0'}} />)}
          </div>
          <ol>{bars.map(([name,n])=><li key={name}>{name}: <strong>{fmt.format(n)}</strong></li>)}</ol>
          <small>Uma visita pode ter mais de um problema se tentar novamente.</small>
        </section>
      </div>
      <section style={{...card,marginTop:12}}><h2>GPS ao longo dos dias</h2>
        <svg viewBox="0 0 360 150" role="img" aria-label="Linha azul: tentaram. Linha verde: localização encontrada." style={{maxWidth:620,width:'100%'}}>
          <path d="M26 24v104h308" fill="none" stroke="currentColor" opacity=".35" />
          {(['tentaram','gpsEncontrado'] as const).map((key,i)=><g key={key} fill={palette[1-i]}>
            <polyline points={points(key)} fill="none" stroke={palette[1-i]} strokeWidth="3" />
            {points(key).split(' ').map((t,j)=>{const [cx,cy]=t.split(',');return <circle key={j} cx={cx} cy={cy} r="3.5" />;})}
          </g>)}
        </svg>
        <details><summary>Ver números por dia</summary><ul>{series.map(x=><li key={x.dia}>{x.dia}: {x.tentaram} tentaram, {x.gpsEncontrado} encontraram.</li>)}</ul></details>
      </section>
      <section style={{...card,marginTop:12}}><h2>O que aconteceu depois</h2>
        <ul><li>{d.recuperaramNoManual} seguiram digitando depois de uma falha ou falta de sugestão.</li><li>{d.alterouSugestao} confirmaram um endereço diferente após aplicar uma sugestão.</li><li>GPS útil: {d.gpsAte3s} visitas em até 3 segundos e {d.gpsAcima3s} acima de 3 segundos. Conta a faixa mais rápida quando houve mais de uma tentativa.</li></ul>
        <small>Não guarda rua, bairro, nome, telefone, coordenadas ou identificação do pedido. Métricas disponíveis por até 30 dias.</small>
      </section>
    </>}
  </main>;
}
