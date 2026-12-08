'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { enviarAmostraGps, type AmostraGps } from '@/lib/trajetoEntrega'
import { AtalhosPedidoEntregador, BilhetePedidoEntregador, TelaRotaEntregador, type ProgressoRotaEntregador } from '@/components/RotaPedidoEntregador'
import type { PosicaoNavegacao } from '@/components/MapaNavegacaoEntregador'
import type { PedidoEntregador } from '@/types/entregador'

const MapaNavegacaoEntregador = dynamic(() => import('@/components/MapaNavegacaoEntregador'), { ssr: false })

type EstadoAcesso = 'verificando' | 'trocando' | 'autenticado' | 'legado' | 'sem_sessao'
type EntregadorMinimo = { id: string; nome: string }

export default function EntregadorPage() {
  const router = useRouter()
  const [estado, setEstado] = useState<EstadoAcesso>('verificando')
  const [entregador, setEntregador] = useState<EntregadorMinimo | null>(null)
  const entregadorIdLegadoRef = useRef('')
  const entregadorIdLegado = entregadorIdLegadoRef.current
  const [pedidos, setPedidos] = useState<PedidoEntregador[]>([])
  const [loading, setLoading] = useState(false)
  const [rotaSemPino, setRotaSemPino] = useState(false)
  const [reenviando, setReenviando] = useState(false)
  const [mensagemReenvio, setMensagemReenvio] = useState('')
  const [rastreando, setRastreando] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [mapaAberto, setMapaAberto] = useState(false)
  const [bilheteId, setBilheteId] = useState<string | null>(null)
  const [progressoRota, setProgressoRota] = useState<ProgressoRotaEntregador>({ perto: false, km: null })
  const pedidoMapa = mapaAberto ? pedidos.find(p => p.pedidoId === rastreando && p.status === 'em_rota') : undefined
  const pedidoBilhete = pedidos.find(p => p.pedidoId === bilheteId)
  const [avisoRastreio, setAvisoRastreio] = useState('')
  const [acaoEmAndamento, setAcaoEmAndamento] = useState(false)
  const acaoRef = useRef(false)
  const temEntregaEmRota = rotaSemPino || pedidos.some(p => p.status === 'em_rota')
  const [gpsConfirmado, setGpsConfirmado] = useState(false)
  const [rotaComPino, setRotaComPino] = useState(false)
  const [destinoManual, setDestinoManual] = useState<{ pedidoId: string; lat: number; lng: number } | null>(null)
  const [posicaoRota, setPosicaoRota] = useState<PosicaoNavegacao | null>(null)
  const watchRef = useRef<number | null>(null)
  const sessaoGpsRef = useRef<string | null>(null)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)

  const buscarPedidos = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const res = await fetch('/api/entregador-pedidos', { cache: 'no-store' })
      if (res.status === 401) {
        setEntregador(null)
        setEstado('sem_sessao')
        setPedidos([])
        return
      }
      if (!res.ok) throw new Error('falha')
      const lista = await res.json()
      setRotaSemPino(res.headers.get('X-Chefe-Rota-Sem-Pino') === '1')
      setPedidos(lista)
    } catch {
      setErro('Erro ao carregar pedidos. Tente novamente.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let ativo = true
    const params = new URLSearchParams(window.location.search)
    const fragmento = new URLSearchParams(window.location.hash.slice(1))
    const acesso = fragmento.get('acesso')
    const acessoQueryInseguro = params.has('acesso')
    const idLegado = params.get('id') || ''
    entregadorIdLegadoRef.current = idLegado

    // Remove o segredo da barra e do histórico antes de qualquer chamada de
    // rede. O valor permanece somente nesta closure durante a troca.
    if (acesso) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`
      )
    }

    async function iniciar() {
      if (acesso) {
        setEstado('trocando')
        try {
          const res = await fetch('/api/entregador/auth/trocar-acesso', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ acesso }),
          })
          const data = await res.json().catch(() => null)
          if (!ativo) return
          if (!res.ok || !data?.entregador) {
            setErro('Este acesso é inválido, expirou ou já foi utilizado.')
            setEstado(idLegado ? 'legado' : 'sem_sessao')
            return
          }
          setEntregador(data.entregador)
          setEstado('autenticado')
          router.replace('/entregador')
          await buscarPedidos()
          return
        } catch {
          if (ativo) {
            setErro('Não foi possível validar o acesso. Tente novamente.')
            setEstado(idLegado ? 'legado' : 'sem_sessao')
          }
          return
        }
      }

      try {
        const res = await fetch('/api/entregador/auth/me', { cache: 'no-store' })
        const data = await res.json().catch(() => null)
        if (!ativo) return
        if (res.ok && data?.entregador) {
          setEntregador(data.entregador)
          setEstado('autenticado')
          if (idLegado) router.replace('/entregador')
          await buscarPedidos()
          return
        }
      } catch {}

      if (acessoQueryInseguro && ativo) {
        setErro('Este acesso é inválido. Solicite um novo link seguro à pizzaria.')
      }
      if (ativo) setEstado(idLegado ? 'legado' : 'sem_sessao')
    }

    void iniciar()
    return () => { ativo = false }
  }, [buscarPedidos, router])

  useEffect(() => () => {
    if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current)
    if (wakeLockRef.current) void wakeLockRef.current.release().catch(() => {})
  }, [])

  async function ativarWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await (navigator as Navigator & { wakeLock: { request: (type: string) => Promise<WakeLockSentinel> } }).wakeLock.request('screen')
      }
    } catch {}
  }

  function liberarRastreamento() {
    sessaoGpsRef.current = null
    setMapaAberto(false)
    setProgressoRota({ perto: false, km: null })
    setPosicaoRota(null)
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current)
      watchRef.current = null
    }
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {})
      wakeLockRef.current = null
    }
    setRastreando(null)
    setDestinoManual(null)
  }

  async function executarAcao(pedidoId: string, acao: 'iniciar' | 'entregar' | 'desfazer') {
    const res = await fetch('/api/entregador-pedidos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidoId, acao, ...(acao === 'entregar' && sessaoGpsRef.current ? { sessaoGpsId: sessaoGpsRef.current } : {}) }),
    })
    const data = await res.json().catch(() => null)
    if (res.status === 401) {
      liberarRastreamento()
      setEstado('sem_sessao')
      setEntregador(null)
      setPedidos([])
      throw new Error('Sessão expirada')
    }
    if (!res.ok) throw new Error(data?.error || 'Não foi possível atualizar o pedido')
    return data
  }

  async function iniciarRastreamento(pedidoId: string) {
    if (acaoRef.current) return
    if (!navigator.geolocation) {
      setErro('GPS não disponível neste dispositivo.')
      return
    }
    acaoRef.current = true
    setAcaoEmAndamento(true)
    setErro('')
    setAvisoRastreio('')
    try {
      const resultado = await executarAcao(pedidoId, 'iniciar')
      if (typeof resultado?.aviso === 'string') setAvisoRastreio(resultado.aviso)
      const sessaoGpsId = resultado?.sessaoGpsId
      const destino = resultado?.destino
      if (typeof sessaoGpsId !== 'string' || !sessaoGpsId) throw new Error('Não consegui confirmar a rota. Atualize a página e tente de novo.')
      sessaoGpsRef.current = sessaoGpsId
      setPosicaoRota(null)
      setGpsConfirmado(false)
      setRotaComPino(Boolean(destino))
      setDestinoManual(null)
      await ativarWakeLock()
      setRastreando(pedidoId)
      setProgressoRota({ perto: false, km: null })
      setMapaAberto(Boolean(destino))
      setPedidos(prev => prev.map(p => p.pedidoId === pedidoId ? { ...p, status: 'em_rota' } : p))

      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
      let anterior: AmostraGps | null = null, enviando = false
      watchRef.current = navigator.geolocation.watchPosition(
        async (pos) => {
          if (sessaoGpsRef.current !== sessaoGpsId || document.visibilityState !== 'visible') return
          const amostra = { lat: pos.coords.latitude, lng: pos.coords.longitude, timestamp: pos.timestamp }
          if (!enviarAmostraGps(null, amostra, Date.now())) return
          const visual: PosicaoNavegacao = {
            ...amostra, pedidoId, accuracy: pos.coords.accuracy, heading: pos.coords.heading, speed: pos.coords.speed,
            ...(destino ? { destino } : {}),
          }
          // O mapa local não depende da resposta de rede nem muda a frequência de envio.
          setPosicaoRota(prev => !prev || prev.timestamp <= visual.timestamp ? visual : prev)
          if (enviando || !enviarAmostraGps(anterior, amostra, Date.now())) return
          enviando = true
          anterior = amostra
          try {
            const res = await fetch('/api/localizacao', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                pedidoId, sessaoGpsId,
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
              }),
            })
            if (sessaoGpsRef.current !== sessaoGpsId) return
            if (res.ok) {
              setGpsConfirmado(true)
            } else if (res.status === 401) {
              liberarRastreamento()
              setEstado('sem_sessao')
              setEntregador(null)
              setPedidos([])
            } else if (res.status === 409) {
              liberarRastreamento()
              setErro('Esta não é a entrega ativa. Atualize sua lista antes de retomar o GPS.')
            } else if (res.status !== 429) {
              setGpsConfirmado(false)
            }
          } catch { if (sessaoGpsRef.current === sessaoGpsId) setGpsConfirmado(false) } finally { enviando = false }
        },
        () => setErro('Não foi possível obter a localização do GPS.'),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      )
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível iniciar a entrega.')
    } finally {
      acaoRef.current = false
      setAcaoEmAndamento(false)
    }
  }

  async function confirmarEntrega(pedidoId: string) {
    if (acaoRef.current) return
    acaoRef.current = true
    setAcaoEmAndamento(true)
    setErro('')
    try {
      const resultado = await executarAcao(pedidoId, 'entregar')
      setAvisoRastreio('')
      liberarRastreamento()
      setPedidos(prev => prev.map(p => p.pedidoId === pedidoId ? { ...p, status: 'entregue', podeDesfazerEntrega: resultado?.pedido?.podeDesfazerEntrega === true } : p))
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível confirmar a entrega.')
    } finally {
      acaoRef.current = false
      setAcaoEmAndamento(false)
    }
  }

  async function desfazerEntrega(pedidoId: string) {
    if (acaoRef.current || !window.confirm('Voltar este pedido para pendente? Só é possível desfazer uma vez.')) return
    acaoRef.current = true
    setAcaoEmAndamento(true)
    setErro('')
    try {
      const resultado = await executarAcao(pedidoId, 'desfazer')
      if (resultado?.pedido?.status !== 'pendente') throw new Error('Não consegui confirmar o retorno do pedido.')
      setPedidos(prev => prev.map(p => p.pedidoId === pedidoId
        ? { ...p, status: 'pendente', podeDesfazerEntrega: false } : p))
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível desfazer a entrega.')
    } finally {
      acaoRef.current = false
      setAcaoEmAndamento(false)
    }
  }

  async function reenviarAcesso() {
    if (!entregadorIdLegado || reenviando) return
    setReenviando(true)
    setMensagemReenvio('')
    try {
      const res = await fetch('/api/entregador/auth/reenviar-acesso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entregadorId: entregadorIdLegado }),
      })
      const data = await res.json().catch(() => null)
      setMensagemReenvio(data?.message || 'Se o cadastro estiver ativo, o novo acesso será enviado ao WhatsApp cadastrado.')
    } catch {
      setMensagemReenvio('Se o cadastro estiver ativo, o novo acesso será enviado ao WhatsApp cadastrado.')
    } finally {
      setReenviando(false)
    }
  }

  async function sair() {
    liberarRastreamento()
    await fetch('/api/entregador/auth/logout', { method: 'POST' }).catch(() => null)
    setEntregador(null)
    setPedidos([])
    setEstado('sem_sessao')
  }

  if (estado !== 'autenticado') {
    const trocando = estado === 'verificando' || estado === 'trocando'
    return (
      <div style={{ background: 'var(--background)', minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', fontFamily: 'Archivo, sans-serif' }}>
        <div style={{ fontSize: '48px', marginBottom: '16px' }}>🛵</div>
        <h1 style={{ color: 'var(--brand-text)', fontSize: '24px', fontWeight: 700, marginBottom: '8px', textAlign: 'center' }}>Área do Entregador</h1>
        {trocando ? (
          <p style={{ color: 'var(--foreground-secondary)', fontSize: '14px', textAlign: 'center' }}>
            {estado === 'trocando' ? 'Validando seu acesso seguro…' : 'Verificando sua sessão…'}
          </p>
        ) : estado === 'legado' ? (
          <>
            <p style={{ color: 'var(--foreground-secondary)', fontSize: '14px', maxWidth: '360px', lineHeight: 1.5, textAlign: 'center' }}>
              Este link precisa ser atualizado. Enviaremos um novo acesso seguro para o WhatsApp cadastrado.
            </p>
            <button
              onClick={reenviarAcesso}
              disabled={reenviando}
              style={{ width: '100%', maxWidth: '320px', marginTop: '20px', padding: '14px', borderRadius: '12px', background: 'var(--primary)', color: 'var(--primary-foreground)', fontSize: '16px', fontWeight: 700, border: 'none', cursor: 'pointer', opacity: reenviando ? 0.65 : 1 }}
            >
              {reenviando ? 'Solicitando…' : 'Enviar novo acesso'}
            </button>
          </>
        ) : (
          <p style={{ color: 'var(--foreground-secondary)', fontSize: '14px', maxWidth: '360px', lineHeight: 1.5, textAlign: 'center' }}>
            Solicite à pizzaria um novo link seguro para acessar suas entregas.
          </p>
        )}
        {erro && <div style={{ marginTop: '18px', color: 'var(--danger)', fontSize: '14px', textAlign: 'center' }}>{erro}</div>}
        {mensagemReenvio && <div style={{ marginTop: '18px', color: 'var(--success-text)', fontSize: '14px', textAlign: 'center', maxWidth: '360px' }}>{mensagemReenvio}</div>}
      </div>
    )
  }

  return (
    <div style={{ background: 'var(--background)', minHeight: '100dvh', fontFamily: 'Archivo, sans-serif', color: 'var(--foreground)', paddingBottom: '32px' }}>
      <div style={{ background: 'var(--surface)', borderBottom: '1px solid var(--surface-secondary)', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '12px', position: 'sticky', top: 0, zIndex: 10 }}>
        <span style={{ fontSize: '24px' }}>🛵</span>
        <div>
          <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--brand-text)' }}>Meus Pedidos</div>
          <div style={{ fontSize: '12px', color: 'var(--foreground-secondary)' }}>{entregador?.nome}</div>
        </div>
        <button onClick={buscarPedidos} style={{ marginLeft: 'auto', background: 'var(--surface-secondary)', border: 'none', color: 'var(--foreground)', padding: '8px 12px', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>Atualizar</button>
        <button onClick={sair} style={{ background: 'transparent', border: '1px solid var(--surface-secondary)', color: 'var(--foreground-secondary)', padding: '8px 12px', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>Sair</button>
      </div>

      <div style={{ padding: '20px' }}>
        {erro && <div style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger)', borderRadius: '10px', padding: '12px 16px', marginBottom: '16px', color: 'var(--danger)', fontSize: '14px' }}>{erro}</div>}
        {avisoRastreio && <div role="status" style={{ background: 'var(--attention-surface)', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', color: 'var(--attention-text)', fontSize: '13px' }}>{avisoRastreio}</div>}
        {rotaSemPino && <div role="status" style={{ background: 'var(--attention-surface)', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', color: 'var(--attention-text)', fontSize: '13px' }}>Há uma entrega em andamento sem pino confirmado. Peça à atendente para resolver no painel antes de iniciar outra e depois toque em Atualizar.</div>}
        {loading && <div style={{ textAlign: 'center', color: 'var(--foreground-secondary)', padding: '40px 0', fontSize: '15px' }}>Carregando pedidos...</div>}
        {!loading && pedidos.length === 0 && <div style={{ textAlign: 'center', color: 'var(--foreground-secondary)', padding: '60px 0' }}><div style={{ fontSize: '48px', marginBottom: '12px' }}>📭</div><div style={{ fontSize: '15px' }}>Nenhum pedido com pino confirmado.</div></div>}

        {!loading && pedidos.length > 0 && pedidos.every(p => p.status === 'entregue') && <p>Não há mais entregas pendentes.</p>}
        {pedidos.filter(p => p.status !== 'entregue').map(pedido => (
          <div key={pedido.pedidoId} style={{ background: 'var(--surface)', border: `1px solid ${pedido.status === 'entregue' ? 'var(--success-border)' : pedido.status === 'em_rota' ? 'var(--primary)' : 'var(--attention-border)'}`, borderRadius: '14px', padding: '18px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, padding: '4px 10px', borderRadius: '20px', background: pedido.status === 'entregue' ? 'var(--success-surface)' : pedido.status === 'em_rota' ? 'var(--primary-soft)' : 'var(--attention-surface)', color: pedido.status === 'entregue' ? 'var(--success-text)' : pedido.status === 'em_rota' ? 'var(--brand-text)' : 'var(--attention-text)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                {pedido.status === 'entregue' ? '✓ Entregue' : pedido.status === 'em_rota' ? '🛵 Em Rota' : '⏳ Pendente'}
              </span>
              <span style={{ color: 'var(--brand-text)', fontWeight: 700, fontSize: '18px' }}>R$ {pedido.total.toFixed(2).replace('.', ',')}</span>
            </div>
            <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",marginBottom:8}}><div><div style={{ fontSize: '17px', fontWeight: 700, marginBottom: '2px' }}>{pedido.clienteNome}</div><div style={{ color: 'var(--foreground-secondary)', fontSize: '13px' }}>📞 {pedido.clienteTelefone}</div></div><AtalhosPedidoEntregador pedido={pedido} abrir={() => setBilheteId(pedido.pedidoId)} /></div>
            <div style={{ background: 'var(--surface)', borderRadius: '8px', padding: '10px 12px', marginBottom: '10px' }}><div style={{ color: 'var(--foreground-secondary)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '3px' }}>Endereço</div><div style={{ fontSize: '14px', fontWeight: 500 }}>📍 {pedido.endereco}</div></div>
            <div style={{ marginBottom: '14px' }}><div style={{ color: 'var(--foreground-secondary)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>Itens</div>{pedido.itens.map((item, i) => <div key={i} style={{ fontSize: '13px', color: 'var(--foreground)', paddingLeft: '8px', borderLeft: '2px solid var(--surface-elevated)', marginBottom: '3px' }}>{item}</div>)}</div>
            {pedido.status === 'pendente' && (temEntregaEmRota ? <small style={{ color: 'var(--foreground-secondary)' }}>Disponível após confirmar a entrega atual.</small> : <button disabled={acaoEmAndamento} onClick={() => iniciarRastreamento(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--primary)', color: 'var(--primary-foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>🛵 Iniciar Entrega</button>)}
            {pedido.status === 'em_rota' && rastreando === pedido.pedidoId && <div><div style={{ background: 'var(--background)', borderRadius: '8px', padding: '8px 12px', marginBottom: '10px', fontSize: '12px', color: 'var(--brand-text)', textAlign: 'center' }}>{gpsConfirmado ? '📡 Localização enviada' : posicaoRota ? '📡 Aguardando confirmação do envio' : '📡 Aguardando localização do GPS'}</div>{!rotaComPino && destinoManual?.pedidoId !== pedido.pedidoId && <p role="status" style={{ margin: '0 0 10px', color: 'var(--foreground-secondary)', fontSize: '14px' }}>Sem pino confirmado pelo cliente. Marque o destino se conhecer o endereço.</p>}{rotaComPino && !pedidoMapa && <button type="button" onClick={() => { setProgressoRota({ perto: false, km: null }); setMapaAberto(true) }}>Abrir mapa da entrega</button>}{!rotaComPino && posicaoRota?.pedidoId === pedido.pedidoId && <><MapaNavegacaoEntregador
              key={posicaoRota.pedidoId}
              localizacao={destinoManual?.pedidoId === pedido.pedidoId && !posicaoRota.destino
                ? { ...posicaoRota, destino: { lat: destinoManual.lat, lng: destinoManual.lng } } : posicaoRota}
              onConfirmarDestino={!posicaoRota.destino ? (ponto) => setDestinoManual({ pedidoId: pedido.pedidoId, ...ponto }) : undefined}
            />{destinoManual?.pedidoId === pedido.pedidoId && !posicaoRota.destino && <button type="button" onClick={() => setDestinoManual(null)} style={{ minHeight: 44, marginBlock: 8 }}>Alterar destino marcado</button>}</>}{!pedidoMapa && <button disabled={acaoEmAndamento} onClick={() => confirmarEntrega(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--success)', color: 'var(--foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>✓ Confirmar Entrega</button>}</div>}
            {pedido.status === 'em_rota' && rastreando !== pedido.pedidoId && <button disabled={acaoEmAndamento} onClick={() => iniciarRastreamento(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--surface-elevated)', color: 'var(--foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>Retomar GPS</button>}
          </div>
        ))}
        {pedidos.some(p => p.status === 'entregue') && <details style={{ marginTop: 18 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Entregues ({pedidos.filter(p => p.status === 'entregue').length})</summary>
          {pedidos.filter(p => p.status === 'entregue').map(p => (
            <div key={p.pedidoId} style={{ padding: '8px 0', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ flex: 1 }}>{p.clienteNome}</span>
              <AtalhosPedidoEntregador pedido={p} abrir={() => setBilheteId(p.pedidoId)} />
              {p.podeDesfazerEntrega && <button type="button" disabled={acaoEmAndamento || temEntregaEmRota} onClick={() => desfazerEntrega(p.pedidoId)} style={{ minHeight: 44 }}>Desfazer entrega</button>}
            </div>
          ))}
        </details>}
      </div>
      {pedidoMapa && <TelaRotaEntregador pedido={pedidoMapa} progresso={progressoRota} erro={erro} ocupado={acaoEmAndamento}
        voltar={() => setMapaAberto(false)} abrirBilhete={() => setBilheteId(pedidoMapa.pedidoId)} confirmar={() => confirmarEntrega(pedidoMapa.pedidoId)}>
        {posicaoRota?.pedidoId === pedidoMapa.pedidoId
          ? <MapaNavegacaoEntregador key={pedidoMapa.pedidoId} localizacao={posicaoRota} telaCheia onProgresso={setProgressoRota} />
          : <p role="status" style={{position:"absolute",top:"calc(max(8px, env(safe-area-inset-top)) + 55px)",left:16,right:16,textAlign:"center"}}>Aguardando localização do GPS</p>}
      </TelaRotaEntregador>}
      {pedidoBilhete && <BilhetePedidoEntregador pedido={pedidoBilhete} fechar={() => setBilheteId(null)} />}
    </div>
  )
}
