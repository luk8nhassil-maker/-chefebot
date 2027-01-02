'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import './bilhetesAprovados.css'
import { ChevronLeft } from 'lucide-react'
import { IlustracaoBilhete, PagamentoBilhete } from '@/components/BilheteIconesCliente'
import { FILTROS_BILHETES, emAndamentoBilhete, filtrarBilhetes, moedaBilhete, type FiltroBilhetes } from '@/lib/bilhetesApresentacao'
import ClientBottomNav from '@/components/ClientBottomNav'
import BilheteAcompanhamentoCliente, { PontoAoVivoBilhete, pedidoComRotaAoVivo, statusAcompanhamentoBilhete } from '@/components/BilheteAcompanhamentoCliente'
import PixPendenteBar, { usePixPendente } from '@/components/PixPendenteBar'
import { CF_OPEN_CART_KEY } from '@/lib/pedidoAtivoCliente'
import { fetchCliente, limparSessaoFallback } from '@/lib/clienteSessaoFront'
import { bilhetesPreviaFicticia, previaFicticiaLocalNaUrlAtual } from '@/lib/previaFicticiaLocal'
import { installBehaviorPageExitTracking, trackBehavior } from '@/lib/behaviorClient'
import {
  filtrarPedidosPorBusca,
  faltaPagamento,
  statusVisualPedido,
  type PedidoClienteResumo,
} from '@/lib/clientePedidos'

type Tela = 'carregando' | 'ok' | 'erro' | 'sessao_expirada'

const cores = {
  fundo: 'var(--background)',
  cardBg: 'var(--surface)',
  cardBorda: 'var(--border)',
  navy: 'var(--foreground)',
  textoSecundario: 'var(--foreground-secondary)',
  textoTerciario: 'var(--foreground-muted)',
  amarelo: 'var(--primary)',
  amareloTexto: 'var(--primary-foreground)',
}

function CardPedido({ p, abrir, primeiraDobra }: { p: PedidoClienteResumo; abrir: () => void; primeiraDobra: boolean }) {
  const aoVivo = pedidoComRotaAoVivo(p)
  const cor = faltaPagamento(p) ? 'atencao' : statusVisualPedido(p.status, p.tipoEntrega).cor
  const titulo = p.itensOficiais?.[0]?.nome || p.itens?.[0] || 'Bilhete do pedido'
  const detalhe = [
    p.itensOficiais?.[0]?.detalhe,
    ...((p.itens ?? []).slice(1, 3)),
  ].filter(Boolean).join(' · ')
  return (
    <article className="bilhete-papel-lista">
      <div className="bilhete-papel-corpo">
        <div className="bilhete-lista-cabeca">
          <IlustracaoBilhete nome={titulo} tamanho={43} imediata={primeiraDobra} />
          <div className="bilhete-lista-produto">
            <h2>{titulo}</h2>
            {detalhe && <p>{detalhe}</p>}
          </div>
          <span className="bilhete-lista-selo" data-cor={cor}>{statusAcompanhamentoBilhete(p)}</span>
        </div>
      </div>
      <footer className="bilhete-papel-canhoto">
        <div className="bilhete-lista-total">
          <span>Total</span>
          <div><strong>{moedaBilhete.format(p.total)}</strong><PagamentoBilhete texto={p.pagamento} /></div>
        </div>
        <div className="bilhete-lista-meta">
          <span>#{p.numero ?? p.id}</span>
          {(p.data || p.horario) && <small>{[p.data, p.horario].filter(Boolean).join(' · ')}</small>}
        </div>
        <button type="button" className="bilhete-acao-lista" onClick={abrir} aria-haspopup="dialog" aria-label={aoVivo ? 'Ver bilhete, entrega em rota' : undefined}>
          {aoVivo && <PontoAoVivoBilhete />}Ver bilhete
        </button>
      </footer>
    </article>
  )
}
export default function ClientePedidosPage() {
  // Prévia fictícia local/dev (Lucas): ?previa=ficticia mostra bilhetes de
  // mentira sem pedir acesso. Em produção isto é sempre falso e a sessão
  // real continua sendo exigida pela API, como antes.
  const [previaFicticia] = useState(() => previaFicticiaLocalNaUrlAtual())
  const [tela, setTela] = useState<Tela>('carregando')
  const { pendente: pixPendente } = usePixPendente()
  const [pedidos, setPedidos] = useState<PedidoClienteResumo[]>([])
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<FiltroBilhetes>('todos')
  const [bilheteId, setBilheteId] = useState<string | null>(null)
  const bilhete = pedidos.find(p => p.id === bilheteId)

  useEffect(() => {
    const ler = () => setBilheteId(new URLSearchParams(window.location.search).get('bilhete'))
    queueMicrotask(ler)
    window.addEventListener('popstate', ler)
    return () => window.removeEventListener('popstate', ler)
  }, [])

  function selecionarBilhete(id: string | null) {
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('bilhete', id)
    else url.searchParams.delete('bilhete')
    window.history.replaceState(window.history.state, '', url)
    setBilheteId(id)
    if (id) trackBehavior('screen_view', { source: 'orders', screen: 'pedido_detalhe', target: 'tracking' })
  }
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (previaFicticia) return
    trackBehavior('app_open', { source: 'orders', screen: 'cliente-pedidos' })
    trackBehavior('screen_view', { source: 'orders', screen: 'cliente-pedidos', target: 'orders' })
    return installBehaviorPageExitTracking('orders')
  }, [previaFicticia])

  const carregar = useCallback(async () => {
    if (previaFicticia) {
      // Só olhar: nenhum fetch, nenhuma sessão, nenhum dado real.
      setPedidos(bilhetesPreviaFicticia())
      setTela('ok')
      return
    }
    try {
      const res = await fetchCliente('/api/cliente/pedidos', { cache: 'no-store' })
      if (res.status === 401) {
        setTela('sessao_expirada')
        return
      }
      if (!res.ok) {
        setTela('erro')
        return
      }
      const data = await res.json()
      setPedidos(Array.isArray(data.pedidos) ? data.pedidos : [])
      setTela('ok')
    } catch {
      setTela('erro')
    }
  }, [previaFicticia])

  useEffect(() => {
    // Busca inicial ao montar — setState acontece dentro de `carregar`
    // (async), só após a resposta da API, nunca de forma síncrona no corpo
    // do efeito. Mesmo padrão de supressão já usado no repo (ver
    // src/app/cliente/page.tsx) para esse tipo de fetch-on-mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar()
  }, [carregar])

  // Atualiza a cada ~15s só enquanto a aba está visível, e imediatamente ao
  // voltar para ela — nunca dispara fetch com a página oculta.
  useEffect(() => {
    function talvezAtualizar() {
      if (document.visibilityState === 'visible') carregar()
    }
    intervalRef.current = setInterval(talvezAtualizar, 15000)
    document.addEventListener('visibilitychange', talvezAtualizar)
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
      document.removeEventListener('visibilitychange', talvezAtualizar)
    }
  }, [carregar])

  useEffect(() => {
    if (tela === 'sessao_expirada') {
      window.location.href = '/cliente?next=/cliente/pedidos'
    }
  }, [tela])

  function abrirSacola() {
    try { sessionStorage.setItem(CF_OPEN_CART_KEY, '1') } catch {}
    window.location.href = '/pedido'
  }

  // O perfil saiu junto com os pontos; sair da conta passou a morar aqui.
  async function sair() {
    try { await fetchCliente('/api/cliente/logout', { method: 'POST' }) } catch {}
    limparSessaoFallback()
    window.location.href = '/pedido'
  }

  function tentarNovamente() {
    setTela('carregando')
    carregar()
  }

  const emAndamento = useMemo(() => pedidos.filter(emAndamentoBilhete).length, [pedidos])
  const filtrados = useMemo(() => filtrarPedidosPorBusca(filtrarBilhetes(pedidos, filtro), busca), [pedidos, filtro, busca])

  useEffect(() => {
    const query = busca.trim()
    if (query.length < 2) return
    const timer = setTimeout(() => {
      trackBehavior('search_used', {
        source: 'orders',
        screen: 'cliente-pedidos',
        target: 'orders',
        queryLength: query.length,
        resultCount: filtrados.length,
      })
    }, 600)
    return () => clearTimeout(timer)
  }, [busca, filtrados.length])

  return (
    <div className="pilot-bilhetes wrap-cliente-visual" style={{ background: cores.fundo, minHeight: '100dvh', fontFamily: 'Archivo, sans-serif', color: cores.navy, display: 'flex', flexDirection: 'column' }}>
      <div className="bilhetes-cabecalho-fixo">
        <header className="bilhetes-head">
          <Link href="/pedido" className="bilhetes-back" aria-label="Voltar"><ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></Link>
          <h1>Bilhetes</h1>
        </header>
        {(tela === 'carregando' || (tela === 'ok' && pedidos.length > 0)) && (
          <div className="bilhetes-filtros" role="group" aria-label="Filtrar bilhetes">
            {FILTROS_BILHETES.map(({ id, nome }) => (
              <button key={id} type="button" data-filtro={id} aria-pressed={id === filtro} aria-controls="bilhetes-resultados" disabled={tela === 'carregando'} onClick={() => setFiltro(id)}>
                {nome}{id === 'andamento' && emAndamento > 0 && <span className="bilhetes-filtro-contagem" aria-label={`${emAndamento} pedidos`}>{emAndamento}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <main id="bilhetes-resultados" aria-busy={tela === 'carregando'} className="bilhetes-corpo">
        {tela !== 'sessao_expirada' && !(tela === 'ok' && pedidos.length === 0) && (
          <div style={{ position: 'relative' }}>
            <svg
              style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              width="15" height="15" viewBox="0 0 24 24" fill="none"
            >
              <circle cx="11" cy="11" r="7" stroke="var(--foreground-secondary)" strokeWidth="2.2" />
              <path d="M16.5 16.5l3.5 3.5" stroke="var(--foreground-secondary)" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por número, nome ou informação do pedido..."
              aria-label="Buscar pedido"
              style={{
                width: '100%',
                height: 44,
                boxSizing: 'border-box',
                background: 'rgba(var(--overlay-rgb), 0.06)',
                border: 'none',
                borderRadius: 22,
                padding: '0 40px',
                color: cores.navy,
                fontSize: 14,
                fontWeight: 600,
                fontFamily: 'Archivo, sans-serif',
                boxShadow: '0 1px 3px rgba(0,0,0,.12) inset',
              }}
            />
            {busca && (
              <button
                onClick={() => setBusca('')}
                aria-label="Limpar busca"
                style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: cores.textoSecundario, fontSize: 18, lineHeight: 1, padding: 4, cursor: 'pointer' }}
              >×</button>
            )}
          </div>
        )}

        {tela === 'ok' && pedidos.length > 0 && (
          <div style={{ fontSize: 11, fontWeight: 700, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.6 }}>
            Seus pedidos
          </div>
        )}

        {tela === 'carregando' && (
          <div className="bilhetes-skeleton" role="status" aria-label="Carregando bilhetes">
            {[0, 1, 2].map((i) => (
              <div key={i} style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 16, padding: 16, height: 96, opacity: 0.5 }} />
            ))}
          </div>
        )}

        {tela === 'erro' && (
          <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 14, padding: 22, textAlign: 'center' }}>
            <p style={{ margin: '0 0 12px', fontSize: 14, color: cores.textoSecundario }}>Não foi possível carregar seus pedidos agora.</p>
            <button
              onClick={tentarNovamente}
              style={{ padding: '10px 18px', borderRadius: 12, background: cores.amarelo, color: cores.amareloTexto, fontSize: 14, fontWeight: 700, border: 'none', cursor: 'pointer', fontFamily: 'Archivo, sans-serif' }}
            >
              Tentar novamente
            </button>
          </div>
        )}

        {tela === 'ok' && pedidos.length === 0 && (
          <section className="bilhetes-empty" aria-labelledby="bilhetes-empty-title">
            <Image className="bilhetes-art" src="/cardapio/ilustracoes/bilhetes/bilhetes-vazio-3d.webp" width={320} height={264} alt="" decoding="async" unoptimized />
            <h2 id="bilhetes-empty-title">Nenhum bilhete ainda</h2>
            <p>Seus pedidos aparecem aqui pra você acompanhar.</p>
            <Link className="bilhetes-primary" href="/pedido">Ver cardápio</Link>
          </section>
        )}

        {tela === 'ok' && pedidos.length > 0 && filtrados.length === 0 && (
          <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 14, padding: 24, textAlign: 'center' }}>
            <p style={{ margin: '0 0 12px', fontSize: 14, color: cores.textoSecundario }}>{busca.trim() ? 'Nenhum pedido encontrado para essa busca.' : filtro === 'andamento' ? 'Nenhum bilhete em andamento.' : 'Nenhum bilhete entregue.'}</p>
            <button
              onClick={() => busca.trim() ? setBusca('') : setFiltro('todos')}
              style={{ background: 'none', border: 'none', color: cores.navy, fontWeight: 700, fontSize: 13, cursor: 'pointer', textDecoration: 'underline', fontFamily: 'Archivo, sans-serif' }}
            >
              {busca.trim() ? 'Limpar busca' : 'Ver todos os bilhetes'}
            </button>
          </div>
        )}

        {tela === 'ok' && filtrados.length > 0 && (
          <>
            <div className="bilhetes-papeis">
              {filtrados.map((p, indice) => (
                <CardPedido key={p.id} p={p} primeiraDobra={indice < 4} abrir={() => selecionarBilhete(p.id)} />
              ))}
            </div>
            <p role="status" style={{ margin: '4px 0 0', fontSize: 12, color: cores.textoTerciario, textAlign: 'center' }}>
              {filtrados.length} {filtrados.length === 1 ? 'pedido encontrado' : 'pedidos encontrados'}
            </p>
          </>
        )}

        {tela === 'ok' && !previaFicticia && (
          <button type="button" onClick={sair} style={{ alignSelf: 'center', minHeight: 44, padding: '0 16px', background: 'none', border: 'none', color: cores.textoSecundario, fontSize: 13, fontFamily: 'Archivo, sans-serif', textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>
            Sair da conta
          </button>
        )}
      </main>

      {tela === "ok" && bilhete && <BilheteAcompanhamentoCliente key={bilhete.id} pedido={bilhete} fechar={() => selecionarBilhete(null)} />}
      {!previaFicticia && <PixPendenteBar pendente={pixPendente} />}
      <ClientBottomNav active="pedido" onSacolaClick={abrirSacola} pixPendente={!previaFicticia && !!pixPendente} bilheteEmAndamento={tela === 'ok' && emAndamento > 0} />
    </div>
  )
}
