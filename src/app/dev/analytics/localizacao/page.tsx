import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyToken } from '@/lib/auth';
import { analyticsLocalizacaoAtivo } from '@/lib/localizacaoCheckoutToken';
import { consultarTentativas,medicaoTentativasAtiva } from "@/lib/localizacaoTentativasStore.server";
import { lerLocalizacaoCheckout } from '@/lib/localizacaoCheckoutStore';

import { UsersRound, Radio, MapPin, CreditCard, CircleX, Clock3, LocateFixed, MapPinOff, CircleHelp } from 'lucide-react';
import { BarrasNeon, IndicadoresNeon, PizzaNeon, neon } from '../../_painel/CardsNeon';
import GraficoLinha from '../../_painel/GraficoLinha';

export default async function AnalyticsLocalizacao({searchParams}:{searchParams:Promise<{periodo?:string; tema?:string}>}) {
  const token=(await cookies()).get('auth-token')?.value;
  const auth=token?await verifyToken(token):null;
  if(!auth || auth.role!=='dev') redirect('/login');
  const params=await searchParams;
  const dias=params.periodo==='1'?1:params.periodo==='30'?30:7;
  const ativo=analyticsLocalizacaoAtivo(),detalhadaAtiva=medicaoTentativasAtiva();
  const [consulta,medicao]=await Promise.all([lerLocalizacaoCheckout(Math.min(dias,7)).catch(()=>null),detalhadaAtiva?consultarTentativas(dias).catch(()=>null):Promise.resolve(null)]);
  const d=consulta?.totals;
  const series=consulta?.series??[];
  const v=medicao?.total;
  const n=(k:string)=>v?.[k]??0;
  const pct=(a:number,b:number)=>b?new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(a/b):"—";
  const motivos:Record<string,string>={gps_negado:"Permissão negada",gps_impreciso:"GPS impreciso",gps_tempo:"Tempo esgotado",gps_indisponivel:"GPS indisponível",gps_erro:"Outra falha",gps_sem_area:"Ponto fora da área",gps_divisa:"Ponto em divisa",mapa_rejeitado:"Pino não validado"};
  const aparelhos:Record<string,string>={chrome_ios:"Chrome no iPhone/iPad",safari_ios:"Safari no iPhone/iPad",outro_ios:"Outro no iPhone/iPad",chrome_android:"Chrome no Android",outro_android:"Outro no Android",outro:"Computador ou outro"};
  const falhas=Object.entries(v??{}).flatMap(([chave,total])=>{const [grupo,motivo,tentativa]=chave.split(':');return grupo==='evento'&&motivos[motivo]?[{chave,motivo:motivos[motivo],tentativa:Number(tentativa),total}]:[]}).sort((a,b)=>a.tentativa-b.tentativa||b.total-a.total);
  return <main className="detail" data-theme={params.tema==='claro'?'light':'dark'}>
    <header><div><h1>Analytics de localização</h1><p>Horário do Maranhão</p></div>
      <a href={`?periodo=${dias}&tema=${params.tema==='claro'?'escuro':'claro'}`}>{params.tema==='claro'?'Ver tema escuro':'Ver tema claro'}</a></header>
    <div className="neon-overview">
    <p role="status">{detalhadaAtiva?'Medição por tentativa ativa':'Medição por tentativa desativada'} · <a href="/dev/analytics/mapa-colaborativo">Ver mapa colaborativo de Alto Alegre</a></p>
    <nav className="periodo periodo-externo" aria-label="Período">
      <a href={`?periodo=1&tema=${params.tema==='claro'?'claro':'escuro'}`} aria-current={dias===1?'page':undefined}>Hoje</a>
      <a href={`?periodo=7&tema=${params.tema==='claro'?'claro':'escuro'}`} aria-current={dias===7?'page':undefined}>Últimos 7 dias</a>
      <a href={`?periodo=30&tema=${params.tema==='claro'?'claro':'escuro'}`} aria-current={dias===30?'page':undefined}>30 dias</a>
    </nav>
    <section className={neon.painel} aria-label="Medição por clique">
      <h2>Como o cliente confirmou a localização</h2>
      {!v&&<p role="status">{detalhadaAtiva?'Não foi possível consultar as tentativas.':'A medição por tentativa está desativada.'}</p>}
      {v&&<>
        {!n('sessoes')&&<p>Ainda não há sessões registradas neste período.</p>}
        <IndicadoresNeon indicadores={[
          {titulo:'GPS no 1º clique',numero:n('gps1'),detalhe:pct(n('gps1'),n('cliques:1'))+' dos primeiros cliques',icone:<Radio/>},
          {titulo:'GPS no 2º clique',numero:n('gps2'),detalhe:pct(n('gps2'),n('cliques:2'))+' dos segundos cliques',icone:<Radio/>},
          {titulo:'GPS no 3º clique ou depois',numero:n('gps3'),detalhe:'Primeiro ponto validado',icone:<MapPin/>},
          {titulo:'Confirmaram arrastando',numero:n('mapa_com_arrasto'),detalhe:pct(n('mapa_com_arrasto'),n('mapa_arrastado'))+' das sessões com arrasto',icone:<MapPin/>}
        ]}/>
        <p><b>{n('sessoes')}</b> sessões na localização · <b>{n('gps_usaram')}</b> tentaram GPS · <b>{n('evento:avancou:0')}</b> avançaram ao pagamento.</p>
        <p><b>{n('mapa_aberto')}</b> abriram o mapa · <b>{n('mapa_arrastado')}</b> arrastaram · <b>{n('mapa_enviado')}</b> tentaram confirmar · <b>{n('mapa_sem_arrasto')}</b> confirmaram sem arrastar.</p>
        <p><b>{medicao?.semConfirmacao??0}</b> sem confirmação após 30 min · <b>{medicao?.andamento??0}</b> em andamento · {n('gps_tempos')?('GPS validado em '+(n('gps_ms')/n('gps_tempos')/1000).toFixed(1).replace('.',',')+' s em média'): 'Sem tempo de GPS medido'}.</p>
        <details><summary>Falhas por tentativa</summary>{falhas.length?<ul>{falhas.map(f=><li key={f.chave}>{f.tentativa}ª · {f.motivo}: <b>{f.total}</b></li>)}</ul>:<p>Sem falhas registradas.</p>}</details>
        <details><summary>Navegador e aparelho</summary><ul>{Object.entries(aparelhos).filter(([k])=>n('aparelho:'+k)>0).map(([k,nome])=><li key={k}>{nome}: {n('validaram:'+k)} de {n('aparelho:'+k)} sessões confirmaram</li>)}</ul></details>
        <small>Contagem por sessão, não por pessoa. Só o primeiro ponto validado entra no grupo de sucesso. Casa salva, retirada e salão ficam de fora. Sem nome, telefone, endereço, bairro ou coordenadas na medição.</small>
      </>}
    </section>
    <details><summary>Ver indicadores anteriores {ativo?'':'(coleta anterior desativada)'}</summary>
    {!d&&<p role="status">Não foi possível carregar os dados. Tente novamente.</p>}
    {d?.abriram===0&&<p role="status">Nenhuma visita registrada neste período.</p>}
    <IndicadoresNeon indicadores={[
      {titulo:'Visitas',numero:d?.abriram,detalhe:'Etapa do endereço',icone:<UsersRound/>},
      {titulo:'Tentaram usar o GPS',numero:d?.tentaram,detalhe:'Uso da localização',icone:<Radio/>},
      {titulo:'Sugestões mostradas',numero:d?.sugestaoExibida,detalhe:'Endereço sugerido',icone:<MapPin/>},
      {titulo:'Chegaram ao pagamento',numero:d?.pagamento,detalhe:'Etapa de pagamento',icone:<CreditCard/>}
    ]}/>
    <div className="neon-grid">
      <section className={neon.painel}><h2>Resultado do endereço</h2>
        <PizzaNeon centro={String(d?.abriram??'—')} legenda="Visitas" fatias={[
          {nome:'Confirmaram a sugestão',numero:d?.gpsConfirmadoExclusivo??null},
          {nome:'Digitaram o endereço',numero:d?.manualExclusivo??null},
          {nome:'Sem confirmação registrada',numero:d?.semConfirmar??null}
        ]}/>
        <small>Cada visita entra em um único resultado.</small>
      </section>
      <section className={neon.painel}><h2>Onde travou</h2>
        <BarrasNeon base={d?.tentaram??null} itens={[
          {nome:'Permissão negada',numero:d?.negaramPermissao??null,icone:<CircleX/>},
          {nome:'Erro ou demora no GPS',numero:d?.falhaGps??null,icone:<Clock3/>},
          {nome:'GPS impreciso',numero:d?.impreciso??null,icone:<LocateFixed/>},
          {nome:'Sem sugestão de endereço',numero:d?.semSugestao??null,icone:<MapPinOff/>},
          {nome:'Sem resposta registrada',numero:d?.aguardandoGps??null,icone:<CircleHelp/>}
        ]}/>
        <small>Percentual de quem tentou usar o GPS. Uma visita pode ter mais de um motivo.</small>
      </section>
    </div>
    {series.length>0&&d&&d.abriram>0&&<section className="chart-detail"><h2>GPS ao longo dos dias</h2>
      <GraficoLinha titulo="GPS ao longo dos dias" amostras={series.map(x=>({rotulo:x.dia.slice(8)+'/'+x.dia.slice(5,7)}))}
        series={[{titulo:'Tentaram usar o GPS',valores:series.map(x=>x.tentaram)},{titulo:'Localização encontrada',valores:series.map(x=>x.gpsEncontrado)}]}/>
      <details><summary>Ver números por dia</summary><ul>{series.map(x=><li key={x.dia}>{x.dia}: {x.tentaram} tentaram, {x.gpsEncontrado} encontraram.</li>)}</ul></details>
    </section>}
    {d&&(      <section><h2>O que aconteceu depois</h2>
        <ul><li>{d.recuperaramNoManual} seguiram digitando depois de uma falha ou falta de sugestão.</li><li>{d.alterouSugestao} confirmaram um endereço diferente após aplicar uma sugestão.</li><li>GPS útil: {d.gpsAte3s} visitas em até 3 segundos e {d.gpsAcima3s} acima de 3 segundos. Conta a faixa mais rápida quando houve mais de uma tentativa.</li></ul>
        <small>Não guarda rua, bairro, nome, telefone, coordenadas ou identificação do pedido. Métricas disponíveis por até 30 dias.</small>
      </section>
)}
    </details>
    </div>
  </main>
}
