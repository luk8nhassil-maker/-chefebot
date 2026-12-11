import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { verifyToken } from '@/lib/auth';
import { celulaNoMapa,chaveContribuicao,estadoAreaColaborativa,MIN_VISITAS,PASSO_COLETA_VISIVEL,quadraColaborativa,resumirMapa } from '@/lib/mapaColaborativo';
import { mapaColaborativoAtivo } from '@/lib/mapaColaborativoToken';
import { idRevisaoMapa,lerColaboracoes,revisarContribuicao } from '@/lib/mapaColaborativoStore';

const url='/dev/analytics/mapa-colaborativo';
async function exigeDev(){
  const raw=(await cookies()).get('auth-token')?.value;
  if(!raw||(await verifyToken(raw))?.role!=='dev')redirect('/login');
}
async function revisar(form:FormData){
  'use server';
  await exigeDev();
  const acao=form.get('acao'),chave=form.get('chave');
  if(!mapaColaborativoAtivo()||typeof chave!=='string'||chave.length!==64||(acao!=='confirmar'&&acao!=='ignorar'))return;
  const atualizou=await revisarContribuicao(chave,acao).catch(()=>false);
  revalidatePath(url);
  redirect(url+'?revisao='+(atualizou?(acao==='confirmar'?'confirmada':'ignorada'):'indisponivel')+'#revisar-nomes');
}
const demo=()=>{
  const itens=[
    {bairro:'Centro',lat:-4.211,lon:-44.451,rua:'Rua Inventada do Centro',total:8,ok:true},
    {bairro:'Centro',lat:-4.208,lon:-44.450,rua:'Travessa de Exemplo',total:5,ok:true},
    {bairro:'Tucum',lat:-4.217,lon:-44.456,rua:'Rua Fictícia do Tucum',total:2,ok:false},
    {bairro:'Tucum',lat:-4.2168,lon:-44.456,rua:'Rua Fictícia do Tucum',total:2,ok:false},
    {bairro:'Santa Luzia',lat:-4.216,lon:-44.454,rua:'Rua das Palmeiras',total:3,ok:false},
    {bairro:'Centro',lat:-4.207,lon:-44.448,rua:'Rua de Demonstração',total:2,ok:false},
  ];
  const totais=new Map<string,number>(),aprovados=new Set<string>();
  for(const i of itens){const z=quadraColaborativa(i.bairro,i.lat,i.lon);if(z){const k=chaveContribuicao(z,i.rua);totais.set(k,i.total);if(i.ok)aprovados.add(k);}}
  return resumirMapa(totais,aprovados,new Set());
};
const format=new Intl.NumberFormat('pt-BR');
const corTexto='var(--dev-text, #E1F2FA)';
const corLink='var(--dev-muted, #98D5EE)';
const card={border:'1px solid #77847a50',borderRadius:16,padding:18,minWidth:0} as const;
const chavesMapa={
  coletando:{texto:'Coletando',fundo:'#b7c2be',contorno:'#e4eeea'},
  pendente:{texto:'A revisar',fundo:'#f7b650',contorno:'#ffe7a8'},
  confirmada:{texto:'Confirmado',fundo:'#42d994',contorno:'#abffd5'},
  mista:{texto:'Confirmados e a revisar',fundo:'#9ac8f7',contorno:'#cce9fb'},
};
const mensagensRevisao={
  confirmada:'Nome confirmado.',
  ignorada:'Sugestão removida da fila.',
  indisponivel:'Não foi possível salvar. Confira se a sugestão ainda está na lista antes de tentar de novo.',
};

export default async function MapaColaborativoDev({searchParams}:{searchParams:Promise<{demo?:string;revisao?:string}>}){
  await exigeDev();
  const {demo:modoDemo,revisao}=await searchParams;
  const simulado=modoDemo==='1';
  const mensagem=!simulado&&revisao&&Object.hasOwn(mensagensRevisao,revisao)
    ?mensagensRevisao[revisao as keyof typeof mensagensRevisao]:null;
  const ativo=mapaColaborativoAtivo();
  const dados=simulado?demo():ativo?await lerColaboracoes().catch(()=>null):null;
  const indisponivel=ativo&&!simulado&&!dados;
  const areas=(dados?.areas??[]).map(c=>({...c,...celulaNoMapa(c.x,c.y)}));
  const emColeta=(dados?.areasEmColeta??[]).map(c=>({...c,...celulaNoMapa(c.x,c.y)}));
  const margemColeta=(emColeta[0]?.step??0)*PASSO_COLETA_VISIVEL/2;
  const pendentes=dados?.itens.filter(i=>!i.aprovado)??[];
  const total=dados?.itens.length??0,ok=total-pendentes.length;
  const xMin=Math.min(-130,...areas.map(p=>p.x-85),...emColeta.map(p=>p.x-margemColeta-20)),xMax=Math.max(490,...areas.map(p=>p.x+p.step+85),...emColeta.map(p=>p.x+margemColeta+20));
  const yMin=Math.min(120,...areas.map(p=>p.y-65),...emColeta.map(p=>p.y-margemColeta-20)),yMax=Math.max(665,...areas.map(p=>p.y+p.step+65),...emColeta.map(p=>p.y+margemColeta+20));
  return <main style={{maxWidth:1000,margin:'auto',padding:'26px 16px 46px',color:corTexto,fontFamily:'system-ui'}}>
    <a href="/dev/analytics/localizacao" style={{color:corLink}}>‹ Analytics de localização</a>
    <header style={{margin:'20px 0 17px'}}>
      <small style={{fontWeight:700,letterSpacing:'.09em'}}>DEV · ALTO ALEGRE</small>
      <h1 style={{fontSize:'clamp(24px,5vw,34px)',lineHeight:1.1,margin:'8px 0'}}>Mapa colaborativo</h1>
      <p style={{margin:'8px 0'}}>Veja onde já chegaram sugestões e quais trechos a equipe confirmou.</p>
      <p role="status"><strong>{simulado?'Demonstração · dados fictícios':ativo?'Coleta opcional ativa':'Coleta colaborativa desativada'}</strong> · <a href={simulado?url:url+'?demo=1'} style={{color:corLink}}>{simulado?'Ver dados reais':'Abrir demonstração'}</a></p>
    </header>
    {!dados ? <section role={indisponivel?'alert':undefined} style={card}>
      <h2>{indisponivel?'Dados do mapa indisponíveis':'Coleta desativada'}</h2>
      <p>{indisponivel?'Não foi possível consultar as contribuições. Tente novamente mais tarde.':'O painel não está recebendo novas contribuições.'}</p>
    </section> : <>
    <section aria-labelledby="andamento-mapa" style={card}>
      <h2 id="andamento-mapa" style={{margin:'0 0 6px'}}>Avanço da revisão</h2>
      {total>0 ? <>
        <p style={{margin:'0 0 7px'}}><strong>{format.format(ok)} de {format.format(total)}</strong> sugestões confirmadas</p>
        <progress aria-label="Sugestões confirmadas entre as sugestões elegíveis" value={ok} max={total} style={{width:'100%',height:12,accentColor:'#2cad77'}} />
        <p style={{margin:'6px 0 0',fontSize:13}}>{Math.round(ok*100/total)}% das sugestões elegíveis foram confirmadas. Não mede a cobertura da cidade.</p>
      </> : <p>{dados.recebidos?'Já chegaram contribuições, mas ainda não há sugestões prontas para revisar.':'Nenhuma contribuição recebida nos últimos 30 dias.'}</p>}
    </section>
    {dados.porBairro.length>0 && <section aria-labelledby="bairros-mapa" style={{...card,marginTop:14}}>
      <h2 id="bairros-mapa" style={{margin:'0 0 6px'}}>Trechos por bairro</h2>
      <p style={{margin:'0 0 10px',fontSize:13}}>Só aparecem bairros com trechos que já podem ser exibidos no mapa.</p>
      <ul style={{padding:0,listStyle:'none'}}>
        {dados.porBairro.map(b=><li key={b.bairro} style={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:'4px 12px',padding:'8px 0'}}>
          <strong>{b.bairro}</strong><span>{format.format(b.confirmados)} de {format.format(b.trechos)} confirmados</span>
        </li>)}
      </ul>
    </section>}
    <section aria-labelledby="mapa-da-cidade" style={{...card,marginTop:14}}>
      <h2 id="mapa-da-cidade" style={{margin:'0 0 6px'}}>Gotas no mapa</h2>
      <p style={{display:'flex',gap:16,flexWrap:'wrap',margin:'0 0 12px',fontSize:14}}>
        {Object.values(chavesMapa).map(estado=><span key={estado.texto}><b aria-hidden style={{color:estado.fundo}}>■</b> {estado.texto}</span>)}
      </p>
      <div style={{position:'relative',background:'#273632',borderRadius:12,overflow:'hidden'}}>
        <svg viewBox={`${xMin} ${yMin} ${xMax-xMin} ${yMax-yMin}`} role="img" aria-label="Grupos aproximados de contribuições, sem pontos de residência" style={{width:'100%',height:'clamp(230px,47svh,440px)',display:'block'}} preserveAspectRatio="xMidYMid meet">
          <image href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} opacity={.85} />
          {emColeta.map(a=> <g key={`coleta:${a.x}:${a.y}`}>
            <title>{`Coletando · ${a.total} ${a.total===1?'contribuição':'contribuições'} na região aproximada`}</title>
            <rect x={a.x-margemColeta} y={a.y-margemColeta} width={2*margemColeta} height={2*margemColeta} rx={12}
              fill="#b7c2be" fillOpacity={.17} stroke="#e4eeea" strokeOpacity={.8} strokeWidth={2} strokeDasharray="6 4" />
            <circle cx={a.x} cy={a.y} r={18} fill="#e4eeea" />
            <text x={a.x} y={a.y} textAnchor="middle" dominantBaseline="central" fontSize={16} fontWeight={800} fill="#14221c">{a.total}</text>
          </g>)}
          {areas.map(a=>{
            const r=Math.min(30,Math.max(12,8+Math.sqrt(a.total)*5));
            const estado=chavesMapa[estadoAreaColaborativa(a)];
            return <g key={`${a.x}:${a.y}`} transform={`translate(${a.x+a.step/2} ${a.y+a.step/2})`}>
              <title>{`${estado.texto} · ${a.total} contribuições na região · ${a.confirmados} ${a.confirmados===1?'nome confirmado':'nomes confirmados'} · ${a.pendentes} a revisar`}</title>
              <circle r={r+5} fill="none" stroke={estado.fundo} strokeWidth={1.5} strokeOpacity={.55} />
              <circle r={r} fill={estado.fundo} stroke={estado.contorno} strokeWidth={1.5} />
              <text textAnchor="middle" dominantBaseline="central" fontSize={Math.max(11,r*.75)} fontWeight={800} fill="#14221c">{a.total||'✓'}</text>
            </g>;
          })}
        </svg>
        <a href="https://www.openstreetmap.org/copyright" style={{position:'absolute',right:7,bottom:6,color:'#f0f4f1',fontSize:11,background:'#16211f',padding:'2px 5px',borderRadius:4}}>© OpenStreetMap</a>
      </div>
      <p style={{margin:'10px 0 0',fontSize:13}}>{format.format(dados.recebidos)} contribuições nos últimos 30 dias. Os blocos mostram onde chegaram contribuições, sem marcar residências. Um bloco pode atravessar mais de um bairro; ele não muda o bairro salvo, os limites ou as taxas.</p>
    </section>
    <section aria-labelledby="revisar-nomes" style={{...card,marginTop:14,scrollMarginTop:80}}>
      <h2 id="revisar-nomes" style={{margin:'0 0 8px'}}>Sugestões para conferir</h2>
      {mensagem&&<p role="status">{mensagem}</p>}
      {pendentes.length===0?<p>Nenhum trecho tem sugestões suficientes pra revisar.</p>:<ul style={{padding:0,margin:0,listStyle:'none'}}>
        {pendentes.slice(0,40).map(i=><li key={i.chave} style={{borderTop:'1px solid #77847a50',padding:'10px 0',display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}>
          <div><strong>{i.rua}</strong><div style={{fontSize:13}}>{i.bairro} · {i.total} contribuições</div></div>
          {!simulado&&ativo&&<form action={revisar} style={{display:'flex',gap:8}}>
            <input type="hidden" name="chave" value={idRevisaoMapa(i.chave)} />
            <button name="acao" value="confirmar">Confirmar nome</button><button name="acao" value="ignorar">Ignorar</button>
          </form>}
        </li>)}
      </ul>}
      <p style={{fontSize:13,marginBottom:0}}>Nomes entram em revisão após {MIN_VISITAS} contribuições. Confirmar aqui não publica no mapa administrativo nem na tela do cliente.</p>
    </section>
    </>}
  </main>;
}
