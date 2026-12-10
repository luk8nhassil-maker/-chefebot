import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyToken } from '@/lib/auth';
import { analyticsLocalizacaoAtivo } from '@/lib/localizacaoCheckoutToken';
import { lerLocalizacaoCheckout } from '@/lib/localizacaoCheckoutStore';

import { UsersRound, Radio, MapPin, CreditCard, CircleX, Clock3, LocateFixed, MapPinOff, CircleHelp } from 'lucide-react';
import { BarrasNeon, IndicadoresNeon, PizzaNeon, neon } from '../../_painel/CardsNeon';
import GraficoLinha from '../../_painel/GraficoLinha';

export default async function AnalyticsLocalizacao({searchParams}:{searchParams:Promise<{periodo?:string; tema?:string}>}) {
  const token=(await cookies()).get('auth-token')?.value;
  const auth=token?await verifyToken(token):null;
  if(!auth || auth.role!=='dev') redirect('/login');
  const params=await searchParams;
  const dias=params.periodo==='1'?1:7;
  const ativo=analyticsLocalizacaoAtivo();
  const consulta=await lerLocalizacaoCheckout(dias).catch(()=>null);
  const d=consulta?.totals;
  const series=consulta?.series??[];
  return <main className="detail" data-theme={params.tema==='claro'?'light':'dark'}>
    <header><div><h1>Analytics de localização</h1><p>Horário do Maranhão</p></div>
      <a href={`?periodo=${dias}&tema=${params.tema==='claro'?'escuro':'claro'}`}>{params.tema==='claro'?'Ver tema escuro':'Ver tema claro'}</a></header>
    <div className="neon-overview">
    <p role="status">{ativo?'Coleta ativa':'Coleta desativada'} · <a href="/dev/analytics/mapa-colaborativo">Ver mapa colaborativo de Alto Alegre</a></p>
    <nav className="periodo periodo-externo" aria-label="Período">
      <a href={`?periodo=1&tema=${params.tema==='claro'?'claro':'escuro'}`} aria-current={dias===1?'page':undefined}>Hoje</a>
      <a href={`?periodo=7&tema=${params.tema==='claro'?'claro':'escuro'}`} aria-current={dias===7?'page':undefined}>Últimos 7 dias</a>
    </nav>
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
  </main>
}
