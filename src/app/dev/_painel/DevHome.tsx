'use client'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut, Search } from 'lucide-react'
import { Atualizar, border, botao, Detalhes, Faixa, lista, muted, Painel, TelaSimples, texto, type NivelTela } from '@/components/TelaSimples'
import MapaSugestoes from '@/components/dev/MapaSugestoes'
import { resumirCentral, type SinalGeral, type SnapshotMonitor } from '@/lib/resumoCentralWhatsapp'
import { resumirFilaEntrada, type DadosFilaEntrada } from '@/lib/resumoFilaEntrada'
import { resumirPix } from '@/lib/resumoPixDev'
import type { PainelPixDashboard } from '@/lib/pixDashboardMetricas'
import { areaErros, areaLoja, areaPedidos, areaPlano, areaVeredito, resumirLoja, type Leitura, type LogSistema } from '@/lib/resumoVisaoGeral'
import type { DadosPanorama } from './carregarPanorama'
import Aprendizado from './Aprendizado'
import ErrosDoSistema from './ErrosDoSistema'
import { ClientesAcesso, NovoClienteDevForm, ResetOperacional } from './Manutencao'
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

export default function DevHome({ dados, preview = false }: { dados: DadosPanorama; preview?: boolean }) {
  const router = useRouter()
  const [conferido, setConferido] = useState<Conferido>(LENDO)
  const [logs, setLogs] = useState<Leitura<LogSistema[]>>(undefined)
  const [em, setEm] = useState<number | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')
  const [senhasCriadas, setSenhasCriadas] = useState<Record<string, string>>({})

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
      guardar('pix', ler('/api/dev/pix', signal, (v: PainelPixDashboard) => resumirPix(v))),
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
    window.addEventListener('hashchange', abrirParte)
    return () => window.removeEventListener('hashchange', abrirParte)
  }, [])

  const atualizar = () => { setCarregando(true); router.refresh(); void conferir(new AbortController().signal) }

  const agora = em ?? 0
  const memoriaOk = conferido.saude && conferido.saude.redis === 'ok'
  const areas = [
    areaPedidos(conferido.saude),
    areaVeredito({ nome: 'WhatsApp', href: '/dev/whatsapp/monitoramento', botao: 'Abrir a Central WhatsApp', falhou: 'Não consegui conferir o WhatsApp', tudoBem: 'Conectado, enviando e recebendo' }, conferido.whatsapp),
    areaVeredito({ nome: 'Robô lendo as mensagens', href: '/dev/whatsapp-inbox', botao: 'Abrir a Fila WhatsApp', falhou: 'Não consegui conferir se o robô está lendo', tudoBem: 'Nenhuma mensagem parada' }, conferido.fila),
    areaPlano(conferido.travada, conferido.saude === undefined ? undefined : memoriaOk),
    areaErros(em ? logs : undefined, agora),
    ...(em ? [areaLoja(dados.horario, agora)] : []),
  ]
  const loja = resumirLoja(areas)

  const { gps, mapa } = dados
  const { pix } = conferido
  const numeros = [
    { nome: 'Pix', href: '/dev/pix', valor: pix === undefined ? 'Lendo…' : pix === null ? 'Não deu para ler agora' : pix.titulo, texto: pix?.frase ?? 'Na lista de pedidos guardada' },
    {
      nome: 'Lugar da entrega', href: '/dev/analytics/localizacao',
      valor: !gps.ativo ? 'A contagem está desligada' : gps.visitas === null || gps.marcaram === null ? 'Não deu para ler agora' : gps.visitas === 0 ? 'Nenhuma visita' : `${br(gps.marcaram)} de ${br(gps.visitas)} visitas marcaram o lugar`,
      texto: 'Nos últimos 7 dias',
    },
    {
      nome: 'Nomes de rua', href: '/dev/analytics/mapa-colaborativo',
      valor: !mapa.ativo ? 'As sugestões estão desligadas' : mapa.emRevisao === null ? 'Não deu para ler agora' : mapa.emRevisao === 0 ? 'Nada para conferir' : `${br(mapa.emRevisao)} ${mapa.emRevisao === 1 ? 'nome' : 'nomes'} para conferir`,
      texto: [
        mapa.recebidos !== null && `${br(mapa.recebidos)} ${mapa.recebidos === 1 ? 'sugestão' : 'sugestões'} em 30 dias`,
        mapa.cobertura && `${br(mapa.cobertura.cobertos)} de ${br(mapa.cobertura.total)} bairros já têm nome sugerido`,
      ].filter(Boolean).join('. ') || 'Sugestões dos clientes',
    },
  ]

  const termo = busca.trim()
  const achadas = buscarFerramentasDev(termo, preview)

  return <TelaSimples inicio nome="Visão geral" pergunta="Está tudo bem na loja? Toque em uma linha para abrir a tela dela.">
    <Faixa rotulo="Situação da loja" nivel={loja.nivel} titulo={loja.titulo} acao={loja.acao} link={loja.link}
      itens={areas.map(a => ({ nome: a.nome, texto: a.texto, href: a.href, nivel: (a.nivel === 'espera' ? 'neutro' : a.nivel) as NivelTela }))} />
    <Atualizar em={em} carregando={carregando} aoClicar={atualizar} />

    <Painel nome="Números da loja">
      <Atalhos itens={numeros.map(n => ({ nome: n.nome, href: n.href, destaque: n.valor, texto: n.texto }))} />
    </Painel>

    {mapa.desenho && <Painel nome="Mapa dos nomes de rua">
      <MapaSugestoes {...mapa.desenho} />
      <a href="/dev/analytics/mapa-colaborativo" style={{ ...botao, display: 'inline-flex', alignItems: 'center', marginTop: 12, textDecoration: 'none' }}>Abrir o mapa</a>
    </Painel>}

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

    <Detalhes id="erros-dev" nome="Erros do sistema"><ErrosDoSistema logs={logs} aoMudar={setLogs} tentarDeNovo={() => { setLogs(undefined); void lerLogs(new AbortController().signal) }} /></Detalhes>
    <Detalhes id="diagnostico-dev" nome="O que o robô aprendeu"><Aprendizado /></Detalhes>
    <Detalhes id="acessos-dev" nome="Acessos de teste">
      <p role="note" style={{ margin: '4px 0 12px', padding: '10px 14px', borderRadius: 12, background: 'var(--attention-surface)', color: 'var(--attention-text)', fontSize: 14, fontWeight: 700, lineHeight: 1.45 }}>
        Ainda não funciona: a tela de login não aceita os acessos criados aqui. Não mande para ninguém por enquanto.
      </p>
      <ClientesAcesso senhasCriadas={senhasCriadas} />
      <NovoClienteDevForm onCriado={(usuario, senha) => setSenhasCriadas(prev => ({ ...prev, [usuario]: senha }))} />
    </Detalhes>
    <Detalhes id="reset-dev" nome="Apagar pedidos e conversas"><ResetOperacional /></Detalhes>

    <button type="button" style={{ ...botao, display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8, cursor: 'pointer' }}
      onClick={() => { void fetch('/api/auth/logout', { method: 'POST' }).then(() => router.push('/login')) }}>
      <LogOut size={16} aria-hidden="true" /> Sair da conta
    </button>
  </TelaSimples>
}

function Atalhos({ itens }: { itens: Array<{ nome: string; href: string; destaque?: string; texto: string }> }) {
  return <ul style={lista}>
    {itens.map((i, n) => <li key={i.href} style={{ borderTop: n ? border : 'none' }}>
      <a href={i.href} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 0', color: 'inherit', textDecoration: 'none', fontSize: 15, lineHeight: 1.45 }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          {i.destaque && <span style={{ display: 'block', color: muted, fontSize: 13 }}>{i.nome}</span>}
          <strong style={{ display: 'block' }}>{i.destaque ?? i.nome}</strong>
          <span style={{ color: muted, fontSize: 14 }}>{i.texto}</span>
        </span>
        <span aria-hidden="true" style={{ color: muted, fontSize: 20 }}>›</span>
      </a>
    </li>)}
  </ul>
}
