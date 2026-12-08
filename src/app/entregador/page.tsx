'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { enviarAmostraGps, type AmostraGps } from '@/lib/trajetoEntrega'
import { AtalhosPedidoEntregador, BilhetePedidoEntregador, TelaRotaEntregador, type ProgressoRotaEntregador } from '@/components/RotaPedidoEntregador'
import type { PosicaoNavegacao } from '@/components/MapaNavegacaoEntregador'
import type { PedidoEntregador } from '@/types/entregador'

const MapaNavegacaoEntregador = dynamic(() => import('@/components/MapaNavegacaoEntregador'), { ssr: false, loading: () => <p role="status">Carregando mapa…</p> })

type EstadoAcesso = 'verificando' | 'trocando' | 'autenticado' | 'legado' | 'sem_sessao'
type EntregadorMinimo = { id: string; nome: string }
type EstadoGps = 'aguardando' | 'enviando' | 'confirmado' | 'instavel' | 'offline' | 'pausado' | 'sem_gps'
const TEXTO_GPS: Record<EstadoGps, string> = {
  aguardando: 'Aguardando localização do GPS',
  enviando: 'Aguardando confirmação do envio',
  confirmado: 'Localização recente enviada',
  instavel: 'Envio da localização sem confirmação recente. Mantenha esta tela aberta.',
  offline: 'Sem internet. Sua posição pode aparecer aqui sem ser enviada ao cliente.',
  pausado: 'Envio da localização pausado enquanto a tela está em segundo plano.',
  sem_gps: 'GPS indisponível. Confira a permissão e toque em Retomar GPS.',
}
const ABA_VISIVEL = () => document.visibilityState === 'visible'
const COM_INTERNET = () => navigator.onLine !== false
const MS_LISTA = 20000
const MS_ENVIO = 6000
const MS_GPS_RECENTE = 15000
const confirmarGpsDisponivel = () => new Promise<GeolocationPosition>((resolve, reject) => {
  // Alguns navegadores podem esperar indefinidamente pela escolha de permissão.
  const limite = setTimeout(() => reject(Error('GPS sem resposta. Permita a localização e tente de novo.')), 14000)
  navigator.geolocation.getCurrentPosition((p) => {
    clearTimeout(limite)
    const {latitude:lat,longitude:lng,accuracy}=p.coords
    const timestamp=p.timestamp
    if (!enviarAmostraGps(null, {lat,lng,timestamp}, Date.now()) || !(accuracy > 0 && accuracy <= 100)) {
      reject(Error('GPS impreciso. Espere um sinal melhor antes de iniciar.'))
      return
    }
    resolve(p)
  }, (e) => {
    clearTimeout(limite)
    reject(Error(e.code === 1
      ? 'Permita a localização nas configurações do navegador e tente de novo.'
      : 'Não consegui obter sua localização. Tente novamente antes de iniciar.'))
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 })
})
const TEXTO_PIN = 'O pino confirmado não está disponível. Peça à atendente para confirmar ou corrigir o endereço no painel e toque em Atualizar.'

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
  const [inicioEntrega, setInicioEntrega] = useState<{ pedidoId: string; etapa: 'gps' | 'confirmacao' } | null>(null)
  const textoInicio = inicioEntrega?.etapa === 'gps'
    ? 'Buscando GPS…'
    : inicioEntrega?.etapa === 'confirmacao' ? 'Confirmando início…' : ''
  const acaoRef = useRef(false)
  const temEntregaEmRota = pedidos.some(p => p.status === 'em_rota')
  const [estadoGps, setEstadoGps] = useState<EstadoGps>('aguardando')
  const [erroLista, setErroLista] = useState('')
  const listaRef = useRef<AbortController | null>(null)
  const versaoLista = useRef(0)
  const rastreandoRef = useRef<string | null>(null)
  const envioGpsRef = useRef<AbortController | null>(null)
  const ultimoEnvio = useRef(0)
  const ultimaLeitura = useRef(0)
  const [rotaComPino, setRotaComPino] = useState(false)
  const [destinoManual, setDestinoManual] = useState<{ pedidoId: string; lat: number; lng: number } | null>(null)
  const [posicaoRota, setPosicaoRota] = useState<PosicaoNavegacao | null>(null)
  const watchRef = useRef<number | null>(null)
  const sessaoGpsRef = useRef<string | null>(null)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)

  const liberarWakeLock = useCallback(() => {
    const trava = wakeLockRef.current
    wakeLockRef.current = null
    if (trava) void trava.release().catch(() => {})
  }, [])

  const liberarRastreamento = useCallback(() => {
    sessaoGpsRef.current = null
    rastreandoRef.current = null
    envioGpsRef.current?.abort()
    envioGpsRef.current = null
    ultimoEnvio.current = 0
    ultimaLeitura.current = 0
    setEstadoGps('aguardando')
    setMapaAberto(false)
    setProgressoRota({ perto: false, km: null })
    setPosicaoRota(null)
    if (watchRef.current !== null) {
      navigator.geolocation?.clearWatch(watchRef.current)
      watchRef.current = null
    }
    liberarWakeLock()
    setRastreando(null)
    setDestinoManual(null)
  }, [liberarWakeLock])

  const ativarWakeLock = useCallback(async () => {
    const sessao = sessaoGpsRef.current
    if (!sessao || !ABA_VISIVEL() || (wakeLockRef.current && !wakeLockRef.current.released)) return
    try {
      if ('wakeLock' in navigator) {
        const trava = await navigator.wakeLock.request('screen')
        if (sessaoGpsRef.current !== sessao || !ABA_VISIVEL()) await trava.release()
        else if (wakeLockRef.current && !wakeLockRef.current.released) await trava.release()
        else wakeLockRef.current = trava
      }
    } catch {}
  }, [])

  const buscarPedidos = useCallback(async (manual = false) => {
    if (listaRef.current || acaoRef.current || !ABA_VISIVEL()) return
    if (!COM_INTERNET()) { setErroLista('Sem internet. A lista exibida pode estar desatualizada.'); return }
    const controller = new AbortController()
    listaRef.current = controller
    const versao = versaoLista.current
    const timeout = setTimeout(() => controller.abort(), MS_ENVIO)
    if (manual) setLoading(true)
    const respostaAtual = () => listaRef.current === controller && versao === versaoLista.current
    try {
      const res = await fetch('/api/entregador-pedidos', { cache: 'no-store', signal: controller.signal })
      if (!respostaAtual() || controller.signal.aborted || acaoRef.current) return
      if (res.status === 401) {
        liberarRastreamento()
        setEntregador(null)
        setEstado('sem_sessao')
        setPedidos([])
        return
      }
      if (!res.ok) throw new Error('falha')
      const lista: PedidoEntregador[] = await res.json()
      if (!respostaAtual() || controller.signal.aborted || acaoRef.current) return
      if (!Array.isArray(lista)) throw Error('lista inválida')
      const idAtivo = rastreandoRef.current
      if (idAtivo && !lista.some(p => p.pedidoId === idAtivo && p.status === 'em_rota')) {
        liberarRastreamento()
        setAvisoRastreio('A entrega ativa mudou. Confira os pedidos atualizados antes de seguir.')
      }
      setRotaSemPino(res.headers.get('X-Chefe-Rota-Sem-Pino') === '1')
      setPedidos([...new Map(lista.map(p => [p.pedidoId, p])).values()])
      setErroLista('')
    } catch {
      if (respostaAtual() && ABA_VISIVEL()) setErroLista('Não consegui atualizar os pedidos. Mantive a última lista carregada.')
    } finally {
      clearTimeout(timeout)
      if (listaRef.current === controller) {
        listaRef.current = null
        if (manual) setLoading(false)
      }
    }
  }, [liberarRastreamento])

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
          await buscarPedidos(true)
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
        const res = await fetch('/api/entregador/auth/me', { cache: 'no-store', signal: AbortSignal.timeout(MS_ENVIO) })
        const data = await res.json().catch(() => null)
        if (!ativo) return
        if (res.ok && data?.entregador) {
          setEntregador(data.entregador)
          setEstado('autenticado')
          if (idLegado) router.replace('/entregador')
          await buscarPedidos(true)
          return
        }
      } catch {
        if (ativo) setErro('Não consegui verificar sua sessão. Atualize a página para tentar de novo.')
      }

      if (acessoQueryInseguro && ativo) {
        setErro('Este acesso é inválido. Solicite um novo link seguro à pizzaria.')
      }
      if (ativo) setEstado(idLegado ? 'legado' : 'sem_sessao')
    }

    void iniciar()
    return () => { ativo = false }
  }, [buscarPedidos, router])

  useEffect(() => () => {
    sessaoGpsRef.current = null
    versaoLista.current++
    listaRef.current?.abort()
    listaRef.current = null
    envioGpsRef.current?.abort()
    if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current)
    liberarWakeLock()
  }, [liberarWakeLock])

  useEffect(() => {
    if (estado !== 'autenticado') return
    const lista = () => { if (ABA_VISIVEL()) void buscarPedidos() }
    const visibilidade = () => {
      if (!ABA_VISIVEL()) {
        envioGpsRef.current?.abort()
        ultimoEnvio.current = 0
        liberarWakeLock()
        if (sessaoGpsRef.current && watchRef.current !== null) setEstadoGps('pausado')
        return
      }
      if (sessaoGpsRef.current && watchRef.current !== null) {
        setEstadoGps(COM_INTERNET() ? 'aguardando' : 'offline')
        void ativarWakeLock()
      }
      lista()
    }
    const offline = () => {
      setErroLista('Sem internet. A lista exibida pode estar desatualizada.')
      envioGpsRef.current?.abort()
      ultimoEnvio.current = 0
      if (sessaoGpsRef.current && watchRef.current !== null && ABA_VISIVEL()) setEstadoGps('offline')
    }
    const online = () => {
      if (sessaoGpsRef.current && watchRef.current !== null && ABA_VISIVEL()) setEstadoGps('aguardando')
      lista()
    }
    const intervaloLista = setInterval(lista, MS_LISTA)
    const intervaloGps = setInterval(() => {
      if (!sessaoGpsRef.current || watchRef.current === null || !ABA_VISIVEL() || !COM_INTERNET()) return
      if (ultimoEnvio.current && Date.now() - ultimoEnvio.current > MS_GPS_RECENTE) {
        ultimoEnvio.current = 0
        setEstadoGps('instavel')
      } else if (ultimaLeitura.current && Date.now() - ultimaLeitura.current > MS_GPS_RECENTE) {
        setEstadoGps('instavel')
      }
    }, 1000)
    document.addEventListener('visibilitychange', visibilidade)
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      clearInterval(intervaloLista)
      clearInterval(intervaloGps)
      document.removeEventListener('visibilitychange', visibilidade)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [estado, buscarPedidos, ativarWakeLock, liberarWakeLock])

  async function executarAcao(pedidoId: string, acao: 'iniciar' | 'entregar' | 'desfazer') {
    const res = await fetch('/api/entregador-pedidos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidoId, acao, ...(acao === 'entregar' && sessaoGpsRef.current ? { sessaoGpsId: sessaoGpsRef.current } : {}) }),
      signal: AbortSignal.timeout(10000),
    }).catch(() => { throw new Error('A rede falhou. Toque em Atualizar para conferir o estado do pedido.') })
    const data = await res.json().catch(() => null)
    if (res.status === 401) {
      liberarRastreamento()
      setEstado('sem_sessao')
      setEntregador(null)
      setPedidos([])
      throw new Error('Sessão expirada')
    }
    if (!res.ok) {
      if (['PINO_EXPIRADO', 'PIN_EXPIRADO', 'PINO_INDISPONIVEL'].includes(data?.code ?? data?.codigo)) throw new Error(TEXTO_PIN)
      throw new Error(data?.error || 'Não foi possível atualizar o pedido')
    }
    return data
  }

  async function iniciarRastreamento(pedidoId: string) {
    if (acaoRef.current) return
    if (!COM_INTERNET()) { setErro('Sem internet. A entrega não foi iniciada.'); return }
    if (!ABA_VISIVEL()) return
    if (!navigator.geolocation?.getCurrentPosition || !navigator.geolocation?.watchPosition) {
      setErro('GPS não disponível neste dispositivo.')
      return
    }
    acaoRef.current = true
    const versao = ++versaoLista.current
    setInicioEntrega({ pedidoId, etapa: 'gps' })
    setAcaoEmAndamento(true)
    setErro('')
    setAvisoRastreio('')
    try {
      const primeira = await confirmarGpsDisponivel()
      if (versaoLista.current !== versao) return
      if (!ABA_VISIVEL() || !COM_INTERNET()) throw new Error('A entrega não foi iniciada. Volte à tela com internet e tente de novo.')
      setInicioEntrega({ pedidoId, etapa: 'confirmacao' })
      const resultado = await executarAcao(pedidoId, 'iniciar')
      if (versaoLista.current !== versao) return
      if (typeof resultado?.aviso === 'string') setAvisoRastreio(resultado.aviso)
      const sessaoGpsId = resultado?.sessaoGpsId
      const destino = resultado?.destino
      if (typeof sessaoGpsId !== 'string' || !sessaoGpsId) throw new Error('Não consegui confirmar a rota. Atualize a página e tente de novo.')
      sessaoGpsRef.current = sessaoGpsId
      setPosicaoRota({
        pedidoId, lat: primeira.coords.latitude, lng: primeira.coords.longitude, timestamp: primeira.timestamp,
        accuracy: primeira.coords.accuracy, heading: primeira.coords.heading, speed: primeira.coords.speed,
        ...(destino ? { destino } : {}),
      })
      envioGpsRef.current?.abort()
      ultimoEnvio.current = 0
      ultimaLeitura.current = 0
      setEstadoGps('aguardando')
      setRotaComPino(Boolean(destino))
      setDestinoManual(null)
      void ativarWakeLock()
      rastreandoRef.current = pedidoId
      setRastreando(pedidoId)
      setProgressoRota({ perto: false, km: null })
      setMapaAberto(Boolean(destino))
      setPedidos(prev => prev.map(p => p.pedidoId === pedidoId ? { ...p, status: 'em_rota' } : p))

      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
      let anterior: AmostraGps | null = null, enviando = false
      watchRef.current = navigator.geolocation.watchPosition(
        async (pos) => {
          if (sessaoGpsRef.current !== sessaoGpsId || !ABA_VISIVEL()) return
          const amostra = { lat: pos.coords.latitude, lng: pos.coords.longitude, timestamp: pos.timestamp }
          if (!enviarAmostraGps(null, amostra, Date.now())) return
          ultimaLeitura.current = Date.now()
          const visual: PosicaoNavegacao = {
            ...amostra, pedidoId, accuracy: pos.coords.accuracy, heading: pos.coords.heading, speed: pos.coords.speed,
            ...(destino ? { destino } : {}),
          }
          // O mapa local não depende da resposta de rede nem muda a frequência de envio.
          setPosicaoRota(prev => !prev || prev.timestamp <= visual.timestamp ? visual : prev)
          if (!COM_INTERNET()) { setEstadoGps('offline'); return }
          if (enviando || !enviarAmostraGps(anterior, amostra, Date.now())) return
          enviando = true
          anterior = amostra
          const controller = new AbortController()
          envioGpsRef.current = controller
          const timer = setTimeout(() => controller.abort(), MS_ENVIO)
          if (!ultimoEnvio.current) setEstadoGps('enviando')
          try {
            const res = await fetch('/api/localizacao', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                pedidoId, sessaoGpsId,
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
              }),
              signal: controller.signal,
            })
            if (sessaoGpsRef.current !== sessaoGpsId || !ABA_VISIVEL()) return
            if (!COM_INTERNET()) { setEstadoGps('offline'); return }
            if (controller.signal.aborted) { setEstadoGps('instavel'); return }
            if (res.ok) {
              ultimoEnvio.current = Date.now()
              setEstadoGps('confirmado')
            } else if (res.status === 401) {
              liberarRastreamento()
              setEstado('sem_sessao')
              setEntregador(null)
              setPedidos([])
            } else if (res.status === 409) {
              liberarRastreamento()
              setErro('Esta não é a entrega ativa. Atualize sua lista antes de retomar o GPS.')
            } else if (res.status !== 429 || !ultimoEnvio.current) {
              ultimoEnvio.current = 0
              setEstadoGps('instavel')
            }
          } catch {
            if (sessaoGpsRef.current === sessaoGpsId && ABA_VISIVEL()) {
              ultimoEnvio.current = 0
              setEstadoGps(COM_INTERNET() ? 'instavel' : 'offline')
            }
          } finally {
            clearTimeout(timer)
            if (envioGpsRef.current === controller) envioGpsRef.current = null
            enviando = false
          }
        },
        (e) => {
          if (sessaoGpsRef.current !== sessaoGpsId || !ABA_VISIVEL()) return
          ultimoEnvio.current = 0
          if (e.code === 1 && watchRef.current !== null) {
            navigator.geolocation.clearWatch(watchRef.current)
            watchRef.current = null
          }
          setEstadoGps('sem_gps')
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      )
    } catch (error) {
      if (versaoLista.current !== versao) return
      if (rastreandoRef.current === pedidoId && watchRef.current === null) setEstadoGps('sem_gps')
      setErro(error instanceof Error ? error.message : 'Não foi possível iniciar a entrega.')
    } finally {
      acaoRef.current = false
      setAcaoEmAndamento(false)
      setInicioEntrega(null)
    }
  }

  async function confirmarEntrega(pedidoId: string) {
    if (acaoRef.current) return
    acaoRef.current = true
    versaoLista.current++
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
    versaoLista.current++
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
    versaoLista.current++
    listaRef.current?.abort()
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
          <p role="status" style={{ color: 'var(--foreground-secondary)', fontSize: '14px', textAlign: 'center' }}>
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
        {erro && <div role="alert" style={{ marginTop: '18px', color: 'var(--danger)', fontSize: '14px', textAlign: 'center' }}>{erro}</div>}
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
        <button onClick={() => { setErro(''); void buscarPedidos(true) }} style={{ marginLeft: 'auto', background: 'var(--surface-secondary)', border: 'none', color: 'var(--foreground)', padding: '8px 12px', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>Atualizar</button>
        <button onClick={sair} style={{ background: 'transparent', border: '1px solid var(--surface-secondary)', color: 'var(--foreground-secondary)', padding: '8px 12px', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>Sair</button>
      </div>

      <div style={{ padding: '20px' }}>
        {erro && <div role="alert" style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger)', borderRadius: '10px', padding: '12px 16px', marginBottom: '16px', color: 'var(--danger)', fontSize: '14px' }}>{erro}</div>}
        {inicioEntrega && <span role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>{textoInicio}</span>}
        {erroLista && <p role="status">{erroLista}</p>}
        {avisoRastreio && <div role="status" style={{ background: 'var(--attention-surface)', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', color: 'var(--attention-text)', fontSize: '13px' }}>{avisoRastreio}</div>}
        {rotaSemPino && <div role="status" style={{ background: 'var(--attention-surface)', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', color: 'var(--attention-text)', fontSize: '13px' }}>{TEXTO_PIN}</div>}
        {loading && <div role="status" style={{ textAlign: 'center', color: 'var(--foreground-secondary)', padding: '40px 0', fontSize: '15px' }}>Carregando pedidos...</div>}
        {!loading && !erroLista && pedidos.length === 0 && <div style={{ textAlign: 'center', color: 'var(--foreground-secondary)', padding: '60px 0' }}><div style={{ fontSize: '48px', marginBottom: '12px' }}>📭</div><div style={{ fontSize: '15px' }}>Nenhum pedido com pino confirmado.</div></div>}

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
            {pedido.status === 'pendente' && (temEntregaEmRota ? <small style={{ color: 'var(--foreground-secondary)' }}>Disponível após confirmar a entrega atual.</small> : <button disabled={acaoEmAndamento} onClick={() => iniciarRastreamento(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--primary)', color: 'var(--primary-foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>{inicioEntrega?.pedidoId === pedido.pedidoId ? textoInicio : '🛵 Iniciar Entrega'}</button>)}
            {pedido.status === 'em_rota' && rastreando === pedido.pedidoId && <div><div style={{ background: 'var(--background)', borderRadius: '8px', padding: '8px 12px', marginBottom: '10px', fontSize: '12px', color: 'var(--brand-text)', textAlign: 'center' }}>{TEXTO_GPS[estadoGps]}{estadoGps === 'sem_gps' && <button type="button" disabled={acaoEmAndamento} onClick={() => iniciarRastreamento(pedido.pedidoId)}>{inicioEntrega?.pedidoId === pedido.pedidoId ? textoInicio : 'Retomar GPS'}</button>}</div>{!rotaComPino && destinoManual?.pedidoId !== pedido.pedidoId && <p role="status" style={{ margin: '0 0 10px', color: 'var(--foreground-secondary)', fontSize: '14px' }}>Sem pino confirmado pelo cliente. Marque o destino se conhecer o endereço.</p>}{rotaComPino && !pedidoMapa && <button type="button" onClick={() => { setProgressoRota({ perto: false, km: null }); setMapaAberto(true) }}>Abrir mapa da entrega</button>}{!rotaComPino && posicaoRota?.pedidoId === pedido.pedidoId && <><MapaNavegacaoEntregador
              key={posicaoRota.pedidoId}
              localizacao={destinoManual?.pedidoId === pedido.pedidoId && !posicaoRota.destino
                ? { ...posicaoRota, destino: { lat: destinoManual.lat, lng: destinoManual.lng } } : posicaoRota}
              onConfirmarDestino={!posicaoRota.destino ? (ponto) => setDestinoManual({ pedidoId: pedido.pedidoId, ...ponto }) : undefined}
            />{destinoManual?.pedidoId === pedido.pedidoId && !posicaoRota.destino && <button type="button" onClick={() => setDestinoManual(null)} style={{ minHeight: 44, marginBlock: 8 }}>Alterar destino marcado</button>}</>}{!pedidoMapa && <button disabled={acaoEmAndamento} onClick={() => confirmarEntrega(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--success)', color: 'var(--foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>✓ Confirmar Entrega</button>}</div>}
            {pedido.status === 'em_rota' && rastreando !== pedido.pedidoId && <button disabled={acaoEmAndamento} onClick={() => iniciarRastreamento(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--surface-elevated)', color: 'var(--foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>{inicioEntrega?.pedidoId === pedido.pedidoId ? textoInicio : 'Retomar GPS'}</button>}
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
        estadoGps={TEXTO_GPS[estadoGps]} retomarGps={estadoGps === 'sem_gps' ? () => iniciarRastreamento(pedidoMapa.pedidoId) : undefined}
        voltar={() => setMapaAberto(false)} abrirBilhete={() => setBilheteId(pedidoMapa.pedidoId)} confirmar={() => confirmarEntrega(pedidoMapa.pedidoId)}>
        {posicaoRota?.pedidoId === pedidoMapa.pedidoId
          ? <MapaNavegacaoEntregador key={pedidoMapa.pedidoId} localizacao={posicaoRota} telaCheia onProgresso={setProgressoRota} />
          : <p role="status" style={{position:"absolute",top:"calc(max(8px, env(safe-area-inset-top)) + 55px)",left:16,right:16,textAlign:"center"}}>Aguardando posição no mapa</p>}
      </TelaRotaEntregador>}
      {pedidoBilhete && <BilhetePedidoEntregador pedido={pedidoBilhete} fechar={() => setBilheteId(null)} />}
    </div>
  )
}
