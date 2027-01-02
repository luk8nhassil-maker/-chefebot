import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AtualizarLink, Barras, Bloco, botao, Detalhes, Faixa, lista, muted, Numeros, Painel, panel, TelaSimples, texto } from '@/components/TelaSimples';
import { Abre, LinkAqui } from '@/components/TelaAqui';
import TelaServidor from '../../_painel/TelaServidor';
import { abrirMapa } from '../mapa-colaborativo/abrirAqui';
import { verifyToken } from '@/lib/auth';
import { analyticsLocalizacaoAtivo } from '@/lib/localizacaoCheckoutToken';
import { lerLocalizacaoCheckout } from '@/lib/localizacaoCheckoutStore';
import { consultarTentativas, medicaoTentativasAtiva } from '@/lib/localizacaoTentativasStore.server';
import { resumirContagemAntiga, resumirEvolucao, resumirTentativas } from '@/lib/resumoLocalizacao';

const PERIODOS = [{ dias: 1, nome: 'Hoje' }, { dias: 7, nome: '7 dias' }, { dias: 30, nome: '30 dias' }] as const;
const forte = { color: 'var(--foreground)' };
const br = (n: number) => n.toLocaleString('pt-BR');

export default async function AnalyticsLocalizacao({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const token = (await cookies()).get('auth-token')?.value;
  const auth = token ? await verifyToken(token) : null;
  if (!auth || auth.role !== 'dev') redirect('/login');
  const { periodo } = await searchParams;
  const dias = periodo === '1' ? 1 : periodo === '30' ? 30 : 7;
  const diasAntiga = Math.min(dias, 7);
  const ativa = medicaoTentativasAtiva(), antigaAtiva = analyticsLocalizacaoAtivo();
  const agora = new Date().getTime();
  const [antiga, medicao, semana, anterior] = await Promise.all([
    lerLocalizacaoCheckout(diasAntiga).catch(() => null),
    ativa ? consultarTentativas(dias).catch(() => null) : null,
    ativa && dias !== 7 ? consultarTentativas(7).catch(() => null) : null,
    ativa ? consultarTentativas(7, agora - 7 * 86400000).catch(() => null) : null,
  ]);
  const r = medicao && resumirTentativas(medicao);
  const base = dias === 7 ? medicao : semana;
  const ev = base && anterior && resumirEvolucao(base, anterior);
  const a = antiga && resumirContagemAntiga(antiga);

  return <TelaSimples nome="Analytics de localização" pergunta="Na hora do pedido, os clientes conseguem marcar o lugar da entrega?">
    <nav aria-label="Período" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
      {PERIODOS.map(p => <LinkAqui key={p.dias} href={`?periodo=${p.dias}`} aria-current={dias === p.dias ? 'page' : undefined}
        style={{ ...botao, display: 'inline-flex', alignItems: 'center', textDecoration: 'none', ...(dias === p.dias && { background: 'var(--foreground)', color: 'var(--surface)' }) }}>{p.nome}</LinkAqui>)}
    </nav>
    {r
      ? <Faixa rotulo="Resumo da localização" nivel="neutro" titulo={r.titulo} acao={r.frase}>
          {r.visitas > 0 && <div style={{ padding: '8px 16px', background: 'var(--surface)' }}><Numeros linhas={r.situacao} /></div>}
        </Faixa>
      : <Faixa rotulo="Resumo da localização" nivel="atencao" titulo={ativa ? 'Não consegui abrir os números' : 'A contagem está desligada'}
          acao={ativa ? 'Tente de novo daqui a pouco.' : 'O sistema não está contando as visitas agora.'} />}
    <AtualizarLink em={r ? agora : null} href={`?periodo=${dias}`} />

    {ev && <Painel nome="Está melhorando?">
      <p style={{ ...texto, marginBottom: 6 }}><strong style={forte}>{ev.titulo}</strong></p>
      <Numeros linhas={ev.linhas} />
      {ev.trava && <p style={{ ...texto, marginTop: 6 }}>{ev.trava}</p>}
    </Painel>}

    {r && r.visitas > 0 && <>
      {r.gps && <Painel nome="O GPS acerta de primeira?">
        <Numeros linhas={r.gps.linhas} />
        {r.gps.segundos && <p style={{ ...texto, marginTop: 6 }}>Quando dá certo, leva em média <strong style={forte}>{r.gps.segundos} segundos</strong>.</p>}
      </Painel>}
      <Painel nome="Por que não deu certo">
        {r.falhas.length > 0 ? <>
          <p style={{ ...texto, marginBottom: 6 }}>Cada linha conta as vezes que aconteceu. O mesmo cliente pode aparecer em mais de uma, e pode ter conseguido depois.</p>
          <Numeros linhas={r.falhas} />
        </> : <p style={texto}>Nenhum problema guardado neste período.</p>}
      </Painel>
    </>}

    <section aria-label="Ruas que os clientes sugeriram" style={{ ...panel, padding: '4px 18px', marginBottom: 12 }}>
      <Abre tela={{ href: '/dev/analytics/mapa-colaborativo', texto: 'Abrir em tela cheia' }} linha={<span style={{ display: 'block', padding: '12px 0', fontSize: 15, fontWeight: 700 }}>Ruas que os clientes sugeriram</span>}>
        <TelaServidor montar={abrirMapa} caminho="/dev/analytics/mapa-colaborativo" />
      </Abre>
    </section>

    <Detalhes>
      <Bloco nome="O que esta tela mostra">
        <p style={texto}>Conta visitas, não pessoas: quem volta outro dia conta de novo. Não entram retirada, salão e quem usou a casa já salva. Nada aqui guarda nome, telefone, endereço ou o lugar do cliente. Os dias seguem o horário do Maranhão.</p>
      </Bloco>
      {r && r.visitas > 0 && <>
        <Bloco nome="Quem usou o mapa"><Numeros linhas={r.mapa} /></Bloco>
        {r.celulares.length > 0 && <Bloco nome="Por aparelho">
          <ul style={lista}>{r.celulares.map(c => <li key={c.nome} style={{ padding: '6px 0', fontSize: 14, lineHeight: 1.45 }}>
            <strong>{c.nome}</strong><span style={{ display: 'block', color: muted }}>{br(c.marcaram)} de {br(c.visitas)} {c.visitas === 1 ? 'visita marcou' : 'visitas marcaram'} o lugar</span>
          </li>)}</ul>
        </Bloco>}
      </>}
    </Detalhes>

    <div style={{ marginTop: 12 }}><Detalhes nome="Ver a contagem antiga">
      <p style={{ ...texto, padding: '0 0 14px' }}>
        {antigaAtiva ? '' : 'Esta contagem está desligada. '}Conta de outro jeito, por isso os números não batem com os de cima. Aqui entra também quem digita o endereço.{dias > 7 ? ' Mostra só os últimos 7 dias.' : ''}
      </p>
      {!a && <p role="alert" style={{ ...texto, paddingBottom: 14, color: 'var(--danger-text)' }}>Não consegui abrir estes números. Tente de novo daqui a pouco.</p>}
      {a?.visitas === 0 && <p style={{ ...texto, paddingBottom: 14 }}>Nenhuma visita neste período.</p>}
      {a && a.visitas > 0 && <>
        <Bloco nome="Até onde chegaram"><Numeros linhas={a.caminho} /></Bloco>
        <Bloco nome="Como informaram o endereço"><Numeros linhas={a.resultado} /></Bloco>
        <Bloco nome="Onde o GPS travou"><Numeros linhas={a.travou} /></Bloco>
        <Bloco nome="O que aconteceu depois"><Numeros linhas={a.depois} /></Bloco>
        {a.dias.length > 1 && <Bloco nome="Tentaram usar o GPS, por dia"><Barras linhas={a.dias.map(d => ({ nome: d.nome, valor: d.tentaram }))} /></Bloco>}
        {a.dias.length > 1 && <Bloco nome="O GPS achou o lugar, por dia"><Barras linhas={a.dias.map(d => ({ nome: d.nome, valor: d.acharam }))} /></Bloco>}
      </>}
    </Detalhes></div>
  </TelaSimples>;
}
