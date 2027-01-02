import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { AtualizarLink, Bloco, border, botao, Detalhes, Faixa, lista, muted, Numeros, Painel, TelaSimples, texto, type NivelTela } from '@/components/TelaSimples';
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
const LIMITE_LISTA=40;
const br=(n:number)=>n.toLocaleString('pt-BR');
const nSugestoes=(n:number)=>`${br(n)} ${n===1?'sugestão':'sugestões'}`;
// Cores fixas: o desenho do mapa é escuro nos dois temas.
const chavesMapa={
  coletando:{texto:'Ainda poucas sugestões',fundo:'#b7c2be',contorno:'#e4eeea'},
  pendente:{texto:'Para conferir',fundo:'#f7b650',contorno:'#ffe7a8'},
  confirmada:{texto:'Confirmado',fundo:'#42d994',contorno:'#abffd5'},
  mista:{texto:'Confirmado e para conferir',fundo:'#9ac8f7',contorno:'#cce9fb'},
};
const mensagensRevisao={
  confirmada:{nivel:'success',texto:'Nome confirmado.'},
  ignorada:{nivel:'success',texto:'Pronto, o nome saiu da lista.'},
  indisponivel:{nivel:'danger',texto:'Não consegui salvar. Veja se o nome ainda está na lista e tente de novo.'},
};

function resposta(dados:ReturnType<typeof resumirMapa>,pendentes:number):{nivel:NivelTela;titulo:string;acao:string|null}{
  if(pendentes>0)return {nivel:'atencao',titulo:pendentes===1?'1 nome de rua para conferir':`${br(pendentes)} nomes de rua para conferir`,acao:'Veja a lista logo abaixo e toque em Confirmar ou Ignorar.'};
  if(dados.itens.length>0)return {nivel:'ok',titulo:'Nada para conferir agora',acao:null};
  if(dados.recebidos>0)return {nivel:'neutro',titulo:'Chegaram sugestões, mas ainda são poucas',acao:`Um nome só entra na lista depois de ${MIN_VISITAS} sugestões iguais.`};
  return {nivel:'neutro',titulo:'Nenhuma sugestão nos últimos 30 dias',acao:null};
}

export default async function MapaColaborativoDev({searchParams}:{searchParams:Promise<{demo?:string;revisao?:string}>}){
  await exigeDev();
  const {demo:modoDemo,revisao}=await searchParams;
  const simulado=modoDemo==='1';
  const mensagem=!simulado&&revisao&&Object.hasOwn(mensagensRevisao,revisao)
    ?mensagensRevisao[revisao as keyof typeof mensagensRevisao]:null;
  const ativo=mapaColaborativoAtivo();
  const dados=simulado?demo():ativo?await lerColaboracoes().catch(()=>null):null;
  const agora=new Date().getTime();
  const troca=<p style={{...texto,margin:'0 0 18px'}}><a href={simulado?url:url+'?demo=1'} style={{color:'var(--info-text)',fontWeight:700}}>{simulado?'Voltar para os dados da loja':'Ver um exemplo com dados inventados'}</a></p>;
  const aviso=mensagem&&<p role={mensagem.nivel==='danger'?'alert':'status'} style={{margin:'0 0 12px',padding:'10px 14px',borderRadius:12,background:`var(--${mensagem.nivel}-surface)`,color:`var(--${mensagem.nivel}-text)`,fontSize:14,fontWeight:700}}>{mensagem.texto}</p>;
  const moldura={nome:'Mapa colaborativo',pergunta:'Quais nomes de rua os clientes estão ensinando para a loja?'};
  if(!dados)return <TelaSimples {...moldura}>
    {aviso}
    <Faixa rotulo="Resumo do mapa" nivel="atencao" titulo={ativo?'Não consegui abrir as sugestões':'As sugestões estão desligadas'}
      acao={ativo?'Tente de novo daqui a pouco.':'Os clientes não estão mandando nomes de rua agora.'} />
    <AtualizarLink em={null} href={url} />
    {troca}
  </TelaSimples>;

  const areas=dados.areas.map(c=>({...c,...celulaNoMapa(c.x,c.y)}));
  const emColeta=dados.areasEmColeta.map(c=>({...c,...celulaNoMapa(c.x,c.y)}));
  const margemColeta=(emColeta[0]?.step??0)*PASSO_COLETA_VISIVEL/2;
  const pendentes=dados.itens.filter(i=>!i.aprovado);
  const ok=dados.itens.length-pendentes.length;
  const xMin=Math.min(-130,...areas.map(p=>p.x-85),...emColeta.map(p=>p.x-margemColeta-20)),xMax=Math.max(490,...areas.map(p=>p.x+p.step+85),...emColeta.map(p=>p.x+margemColeta+20));
  const yMin=Math.min(120,...areas.map(p=>p.y-65),...emColeta.map(p=>p.y-margemColeta-20)),yMax=Math.max(665,...areas.map(p=>p.y+p.step+65),...emColeta.map(p=>p.y+margemColeta+20));
  const r=resposta(dados,pendentes.length);
  return <TelaSimples {...moldura}>
    {simulado&&<p role="status" style={{margin:'0 0 12px',padding:'10px 14px',borderRadius:12,background:'var(--info-surface)',color:'var(--info-text)',fontSize:14,fontWeight:700}}>Isto é um exemplo: os dados são inventados.</p>}
    <Faixa rotulo="Resumo do mapa" nivel={r.nivel} titulo={r.titulo} acao={simulado?'No exemplo, os botões de conferir não aparecem.':r.acao}>
      <div style={{padding:'8px 16px',background:'var(--surface)'}}><Numeros linhas={[
        {nome:'Para conferir',valor:pendentes.length,texto:'Nomes que esperam você'},
        {nome:'Confirmados',valor:ok,texto:'Nomes que a equipe já aceitou'},
        {nome:dados.recebidos===1?'Sugestão recebida':'Sugestões recebidas',valor:dados.recebidos,texto:'Nos últimos 30 dias'},
      ]} /></div>
    </Faixa>
    <AtualizarLink em={agora} href={simulado?url+'?demo=1':url} />

    <div id="revisar-nomes" style={{scrollMarginTop:80}}>
      {aviso}
      {pendentes.length>0&&<Painel nome="Nomes para conferir">
        <p style={texto}>O nome está certo? <strong style={{color:'var(--foreground)'}}>Confirmar</strong> aceita o nome. <strong style={{color:'var(--foreground)'}}>Ignorar</strong> tira da lista.</p>
        <ul style={lista}>
          {pendentes.slice(0,LIMITE_LISTA).map((i,n)=><li key={i.chave} style={{borderTop:n?border:'none',padding:'12px 0',display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap',fontSize:15,lineHeight:1.45}}>
            <div style={{minWidth:0}}><strong>{i.rua}</strong><div style={{color:muted,fontSize:14}}>{i.bairro}, {nSugestoes(i.total)}</div></div>
            {!simulado&&ativo&&<form action={revisar} style={{display:'flex',gap:8}}>
              <input type="hidden" name="chave" value={idRevisaoMapa(i.chave)} />
              <button name="acao" value="confirmar" aria-label={`Confirmar ${i.rua}`} style={{...botao,cursor:'pointer',background:'var(--primary)',color:'var(--primary-foreground)',border:'none'}}>Confirmar</button>
              <button name="acao" value="ignorar" aria-label={`Ignorar ${i.rua}`} style={{...botao,cursor:'pointer'}}>Ignorar</button>
            </form>}
          </li>)}
        </ul>
        {pendentes.length>LIMITE_LISTA&&<p style={texto}>Mostrando {LIMITE_LISTA} de {br(pendentes.length)}. Os outros aparecem conforme você confere.</p>}
      </Painel>}
    </div>

    <Painel nome="De onde vieram as sugestões">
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
    </Painel>

    {dados.porBairro.length>0&&<Painel nome="Por bairro">
      <ul style={lista}>
        {dados.porBairro.map((b,n)=><li key={b.bairro} style={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:'2px 12px',padding:'10px 0',borderTop:n?border:'none',fontSize:15}}>
          <strong>{b.bairro}</strong><span style={{color:muted}}>{br(b.confirmados)} de {br(b.trechos)} {b.trechos===1?'trecho confirmado':'trechos confirmados'}</span>
        </li>)}
      </ul>
    </Painel>}

    {troca}
    <Detalhes>
      <Bloco nome="Como funciona"><p style={texto}>O cliente pode sugerir o nome da rua dele ao pedir. Quando o mesmo nome chega {MIN_VISITAS} vezes no mesmo lugar, ele entra na lista para você conferir.</p></Bloco>
      <Bloco nome="O que acontece ao confirmar"><p style={texto}>O nome fica guardado como certo só nesta tela. Não muda o mapa do cliente, os bairros nem as taxas de entrega.</p></Bloco>
      <Bloco nome="O que o mapa não mostra"><p style={texto}>Não mostra o quanto da cidade já foi coberto, só de onde chegaram sugestões. Uma região do mapa pode pegar mais de um bairro. Na lista por bairro só entram lugares com {MIN_VISITAS} sugestões ou mais, ou já confirmados.</p></Bloco>
    </Detalhes>
  </TelaSimples>;
}
