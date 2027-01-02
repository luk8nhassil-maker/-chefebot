'use client'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut, Search } from 'lucide-react'
import { Atualizar, border, botao, Faixa, lista, muted, Painel, TelaSimples, texto, type NivelTela } from '@/components/TelaSimples'
import { Abre } from '@/components/TelaAqui'
import MapaSugestoes from '@/components/dev/MapaSugestoes'
import { resumirCentral, type SinalGeral, type SnapshotMonitor } from '@/lib/resumoCentralWhatsapp'
import { resumirFilaEntrada, type DadosFilaEntrada } from '@/lib/resumoFilaEntrada'
import { resumirPix } from '@/lib/resumoPixDev'
import type { PainelPixDashboard } from '@/lib/pixDashboardMetricas'
import { areaErros, areaLoja, areaPedidos, areaPlano, areaVeredito, resumirLoja, type Leitura, type LogSistema } from '@/lib/resumoVisaoGeral'
import type { DadosPanorama } from './carregarPanorama'
import Aprendizado from './Aprendizado'
import EnsinarRobo from './EnsinarRobo'
import ErrosDoSistema from './ErrosDoSistema'
import { AcessosDeTeste, ResetOperacional } from './Manutencao'
import { PedidosAqui, PlanoAqui } from './ResumosAqui'
import TelaServidor, { type Montar } from './TelaServidor'
import MonitorWhatsappClient from '../whatsapp/monitoramento/MonitorWhatsappClient'
import FilaWhatsapp from '../whatsapp-inbox/page'
import Pix from '../pix/page'
import IaDoRobo from '../mcp/page'
import Memoria from '../redis-status/page'
import { buscarFerramentasDev, navegacaoDev } from './devModulos'

const INTERVALO_MS = 5 * 60_000
const PRAZO_MS = 12_000
const br = (n: number) => n.toLocaleString('pt-BR')

type Conferido = {
  saude: Leitura<{ redis: string; orders: string }>
  whatsapp: Leitura<ReturnType<typeof resumirCentral>>
  fila: Leitura<ReturnType<typeof resumirFilaEntrada>>
  travada: Leitura<boolean>
  pix: Leitura<ReturnType<typeof resumirPix>>
}
const LENDO: Conferido = { saude: undefined, whatsapp: undefined, fila: undefined, travada: undefined, pix: undefined }

/** Lê e traduz; qualquer falha vira `null`, que a tela mostra como "não deu para conferir". */
async function ler<T>(rota: string, signal: AbortSignal, montar: (v: never) => T | null | Promise<T | null>): Promise<T | null> {
  const controller = new AbortController()
  const parar = () => controller.abort()
  signal.addEventListener('abort', parar)
  const tempo = setTimeout(parar, PRAZO_MS)
  try {
    const r = await fetch(rota, { cache: 'no-store', credentials: 'same-origin', signal: controller.signal })
    return r.ok ? await montar(await r.json() as never) : null
  } catch { return null }
  finally { clearTimeout(tempo); signal.removeEventListener('abort', parar) }
}

/** O endereço com # abre a parte fechada da página antes de rolar até ela. */
function abrirParte() {
  const alvo = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null
  if (!(alvo instanceof HTMLDetailsElement)) return
  alvo.open = true
  alvo.scrollIntoView?.()
}

export default function DevHome({ dados, montar, preview = false }: { dados: DadosPanorama; montar: { localizacao: Montar; mapa: Montar }; preview?: boolean }) {
  const router = useRouter()
  const [conferido, setConferido] = useState<Conferido>(LENDO)
  const [logs, setLogs] = useState<Leitura<LogSistema[]>>(undefined)
  const [em, setEm] = useState<number | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')

  const lerLogs = useCallback(async (signal: AbortSignal) => {
    const l = await ler<LogSistema[]>('/api/logs', signal, (v: unknown) => Array.isArray(v) ? v as LogSistema[] : null)
    if (!signal.aborted) setLogs(l)
  }, [])

  const conferir = useCallback(async (signal: AbortSignal) => {
    // Cada linha aparece assim que fica pronta: uma leitura lenta não segura as outras.
    const guardar = async <K extends keyof Conferido>(chave: K, leitura: Promise<Conferido[K]>) => {
      const valor = await leitura
      if (!signal.aborted) setConferido(c => ({ ...c, [chave]: valor }))
    }
    const sinal = ler<SinalGeral>('/api/whatsapp/sinal', signal, (v: { sinal?: SinalGeral }) => v.sinal ?? null)
    await Promise.all([
      guardar('saude', ler('/api/dev/health', signal, (v: { redis: { status: string }; orders: { status: string } }) => ({ redis: v.redis.status, orders: v.orders.status }))),
      guardar('whatsapp', ler('/api/dev/whatsapp/monitoramento', signal, async (v: SnapshotMonitor) => resumirCentral(v, await sinal))),
      guardar('fila', ler('/api/dev/whatsapp/inbox-status', signal, (v: DadosFilaEntrada) => resumirFilaEntrada(v))),
      guardar('travada', ler('/api/dev/assinatura-bloqueio', signal, (v: { bloqueioManual: { blocked: unknown } }) => typeof v.bloqueioManual.blocked === 'boolean' ? v.bloqueioManual.blocked : null)),
      guardar('pix', ler('/api/dev/pix?periodo=mes', signal, (v: PainelPixDashboard) => resumirPix(v))),
      lerLogs(signal),
    ])
    if (!signal.aborted) { setEm(Date.now()); setCarregando(false) }
  }, [lerLogs])

  useEffect(() => {
    const controller = new AbortController()
    let ultima = Date.now()
    queueMicrotask(() => { void conferir(controller.signal) })
    const seVisivel = () => {
      if (document.visibilityState !== 'visible' || Date.now() - ultima < INTERVALO_MS - 1000) return
      ultima = Date.now()
      void conferir(controller.signal)
    }
    const t = window.setInterval(seVisivel, INTERVALO_MS)
    document.addEventListener('visibilitychange', seVisivel)
    return () => { controller.abort(); window.clearInterval(t); document.removeEventListener('visibilitychange', seVisivel) }
  }, [conferir])

  useEffect(() => {
    abrirParte()
    // Tocar de novo no mesmo link não muda o endereço: o clique também abre.
    const aoTocar = (e: MouseEvent) => { const href = (e.target as Element).closest?.('a')?.getAttribute('href'); if (location.hash && href === location.hash) queueMicrotask(abrirParte) }
    window.addEventListener('hashchange', abrirParte)
    document.addEventListener('click', aoTocar)
    return () => { window.removeEventListener('hashchange', abrirParte); document.removeEventListener('click', aoTocar) }
  }, [])

  const atualizar = () => { setCarregando(true); router.refresh(); void conferir(new AbortController().signal) }

  const agora = em ?? 0
  const memoriaOk = conferido.saude && conferido.saude.redis === 'ok'
  const areas = [
    areaPedidos(conferido.saude),
    areaVeredito({ nome: 'WhatsApp', href: '#whatsapp-dev', botao: 'Ver o que houve', falhou: 'Não consegui conferir o WhatsApp', tudoBem: 'Conectado, enviando e recebendo' }, conferido.whatsapp),
    areaVeredito({ nome: 'Robô lendo as mensagens', href: '#fila-dev', botao: 'Ver o que houve', falhou: 'Não consegui conferir se o robô está lendo', tudoBem: 'Nenhuma mensagem parada' }, conferido.fila),
    areaPlano(conferido.travada, conferido.saude === undefined ? undefined : memoriaOk),
    areaErros(em ? logs : undefined, agora),
    ...(em ? [areaLoja(dados.horario, agora)] : []),
  ]
  const loja = resumirLoja(areas)
  const cheia = (href: string, texto = 'Abrir em tela cheia') => ({ href, texto })
  const abre: Record<string, { conteudo: ReactNode; tela?: { href: string; texto: string } }> = {
    '#pedidos-dev': { conteudo: <PedidosAqui saude={conferido.saude} />, tela: cheia('/dev/redis-status', 'Ver a memória do sistema') },
    '#whatsapp-dev': { conteudo: <MonitorWhatsappClient />, tela: cheia('/dev/whatsapp/monitoramento') },
    '#fila-dev': { conteudo: <FilaWhatsapp />, tela: cheia('/dev/whatsapp-inbox') },
    '#plano-dev': { conteudo: <PlanoAqui />, tela: cheia('/dev/assinatura-bloqueio', 'Ir para travar ou destravar') },
    '#erros-dev': { conteudo: <ErrosDoSistema logs={logs} aoMudar={setLogs} tentarDeNovo={() => { setLogs(undefined); void lerLogs(new AbortController().signal) }} /> },
  }

  const { gps, mapa } = dados
  const { pix } = conferido
  const numeros = [
    { nome: 'Pix', id: 'pix-dev', conteudo: <Pix />, tela: cheia('/dev/pix'), valor: pix === undefined ? 'Lendo…' : pix === null ? 'Não deu para ler agora' : pix.titulo, texto: pix?.frase ? `Nos últimos 30 dias. ${pix.frase}` : 'Nos últimos 30 dias' },
    {
      nome: 'Lugar da entrega', id: 'entrega-dev', conteudo: <TelaServidor montar={montar.localizacao} caminho="/dev/analytics/localizacao" />, tela: cheia('/dev/analytics/localizacao'),
      valor: !gps.ativo ? 'A contagem está desligada' : gps.visitas === null || gps.marcaram === null ? 'Não deu para ler agora' : gps.visitas === 0 ? 'Nenhuma visita' : `${br(gps.marcaram)} de ${br(gps.visitas)} visitas marcaram o lugar`,
      texto: 'Nos últimos 7 dias',
    },
  ]
  const nomesDeRua = {
    nome: 'Nomes de rua', id: 'nomes-dev', conteudo: <TelaServidor montar={montar.mapa} caminho="/dev/analytics/mapa-colaborativo" fixo={mapa.desenho ? 'desenho=0' : ''} />, tela: cheia('/dev/analytics/mapa-colaborativo'),
    valor: !mapa.ativo ? 'As sugestões estão desligadas' : mapa.emRevisao === null ? 'Não deu para ler agora' : mapa.emRevisao === 0 ? 'Nada para conferir' : `${br(mapa.emRevisao)} ${mapa.emRevisao === 1 ? 'nome' : 'nomes'} para conferir`,
    texto: [
      mapa.recebidos !== null && `${br(mapa.recebidos)} ${mapa.recebidos === 1 ? 'sugestão' : 'sugestões'} em 30 dias`,
      mapa.cobertura && `${br(mapa.cobertura.cobertos)} de ${br(mapa.cobertura.total)} bairros já têm nome sugerido`,
    ].filter(Boolean).join('. ') || 'Sugestões dos clientes',
  }

  const termo = busca.trim()
  const achadas = buscarFerramentasDev(termo, preview)

  return <TelaSimples inicio nome="Visão geral" pergunta="Está tudo bem na loja? Toque em uma linha para ver mais, aqui mesmo.">
    <Faixa rotulo="Situação da loja" nivel={loja.nivel} titulo={loja.titulo} acao={loja.acao} link={loja.link}
      itens={areas.map(a => ({ nome: a.nome, texto: a.texto, nivel: (a.nivel === 'espera' ? 'neutro' : a.nivel) as NivelTela, abre: a.href ? { id: a.href.slice(1), ...abre[a.href] } : undefined }))} />
    <Atualizar em={em} carregando={carregando} aoClicar={atualizar} />

    <Painel nome="Números da loja">
      {numeros.map((n, i) => <LinhaNumero key={n.id} {...n} borda={i > 0} />)}
    </Painel>

    <Painel nome="Mapa dos nomes de rua">
      {mapa.desenho && <MapaSugestoes {...mapa.desenho} />}
      <div style={{ marginTop: mapa.desenho ? 12 : 0 }}><LinhaNumero {...nomesDeRua} borda={!!mapa.desenho} /></div>
    </Painel>

    <Painel nome="Sistema">
      <Parte id="robo-dev" nome="IA do robô" frase="O que ele fez com as mensagens dos clientes" tela={cheia('/dev/mcp')}><IaDoRobo /></Parte>
      <Parte id="memoria-dev" nome="Memória do sistema" frase="Onde ficam os pedidos. Está funcionando?" tela={cheia('/dev/redis-status')}><Memoria /></Parte>
      <Parte id="diagnostico-dev" nome="O que o robô aprendeu" frase="Ensine as frases que ele não conhece">
        <EnsinarRobo />
        <div style={{ borderTop: border }}><Abre id="robo-antigo-dev" linha={<Resumo nome="Frases do robô antigo" texto="A lista de antes continua aqui" />}><Aprendizado /></Abre></div>
      </Parte>
      <Parte id="acessos-dev" nome="Acessos de teste" frase="Desligado por enquanto. Veja o motivo"><AcessosDeTeste /></Parte>
      <Parte id="reset-dev" nome="Apagar pedidos e conversas" frase="Não tem volta. Pede senha"><ResetOperacional /></Parte>
    </Painel>

    <Painel nome="Todas as telas">
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '0 12px', margin: '8px 0', border, borderRadius: 12, background: 'var(--background)', color: muted }}>
        <Search size={17} aria-hidden="true" style={{ flexShrink: 0 }} />
        <input type="search" aria-label="Buscar tela" placeholder="Buscar tela" value={busca} onChange={e => setBusca(e.target.value)}
          style={{ flex: 1, minWidth: 0, minHeight: 42, border: 'none', background: 'transparent', color: 'var(--foreground)', fontFamily: 'inherit', fontSize: 16 }} />
      </label>
      {termo
        ? <div role="region" aria-label="Telas encontradas">{achadas.length ? <Atalhos itens={achadas.map(i => ({ nome: i.nome, href: i.href, texto: i.descricao }))} /> : <p style={texto}>Nenhuma tela com esse nome.</p>}</div>
        : navegacaoDev(preview).map(g => <details key={g.nome} style={{ borderTop: border }}>
            <summary style={{ cursor: 'pointer', padding: '13px 0', fontSize: 15, fontWeight: 700 }}>{g.nome}</summary>
            <Atalhos itens={g.itens.map(i => ({ nome: i.nome, href: i.href, texto: i.descricao }))} />
          </details>)}
    </Painel>

    <button type="button" style={{ ...botao, display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8, cursor: 'pointer' }}
      onClick={() => { void fetch('/api/auth/logout', { method: 'POST' }).then(() => router.push('/login')) }}>
      <LogOut size={16} aria-hidden="true" /> Sair da conta
    </button>
  </TelaSimples>
}

function Parte({ id, nome, frase, tela, children }: { id: string; nome: string; frase: string; tela?: { href: string; texto: string }; children: ReactNode }) {
  return <div style={{ borderTop: id === 'robo-dev' ? 'none' : border }}>
    <Abre id={id} tela={tela} linha={<Resumo nome={nome} texto={frase} />}>{children}</Abre>
  </div>
}

function LinhaNumero({ id, nome, valor, texto: frase, conteudo, tela, borda }: { id: string; nome: string; valor: string; texto: string; conteudo: ReactNode; tela: { href: string; texto: string }; borda: boolean }) {
  return <div style={{ borderTop: borda ? border : 'none' }}>
    <Abre id={id} tela={tela} linha={<Resumo nome={nome} destaque={valor} texto={frase} />}>{conteudo}</Abre>
  </div>
}

function Resumo({ nome, destaque, texto }: { nome: string; destaque?: string; texto: string }) {
  return <span style={{ display: 'block', padding: '11px 0', fontSize: 15, lineHeight: 1.45 }}>
    {destaque && <span style={{ display: 'block', color: muted, fontSize: 13 }}>{nome}</span>}
    <strong style={{ display: 'block' }}>{destaque ?? nome}</strong>
    <span style={{ color: muted, fontSize: 14 }}>{texto}</span>
  </span>
}

function Atalhos({ itens }: { itens: Array<{ nome: string; href: string; texto: string }> }) {
  return <ul style={lista}>
    {itens.map((i, n) => <li key={i.href} style={{ borderTop: n ? border : 'none' }}>
      <a href={i.href} style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'inherit', textDecoration: 'none' }}>
        <span style={{ flex: 1, minWidth: 0 }}><Resumo nome={i.nome} texto={i.texto} /></span>
        <span aria-hidden="true" style={{ color: muted, fontSize: 20 }}>›</span>
      </a>
    </li>)}
  </ul>
}
