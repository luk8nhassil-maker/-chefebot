'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { enviarAmostraGps, metrosEntrePontos, obterCalculadorDeRota, pontoNoRecorte, type AmostraGps } from '@/lib/trajetoEntrega'
import { aguardarGpsSaida, gpsSaidaUtil } from '@/lib/gpsSaidaEntregador'
import { AtalhosPedidoEntregador, BilhetePedidoEntregador, TelaRotaEntregador, type ProgressoRotaEntregador } from '@/components/RotaPedidoEntregador'
import type { PosicaoNavegacao } from '@/components/MapaNavegacaoEntregador'
import type { PedidoEntregador } from '@/types/entregador'
import CozinhaEntregas, {type BilheteCozinha,type LinhaCozinha} from './CozinhaEntregas'
import ResumoCorridas, {MenuInferiorEntregas} from './ResumoCorridas'
import listaStyle from './ProximasEntregas.module.css'
import EntregaSalva from './EntregaSalva'
import { amostrarTrajeto, estadoPendente, guardarPedidoEmRota, guardarRotaOffline, lerRotaOffline, limparRotaOffline } from './rotaOffline'

function ordenarPorProximidade<T extends { destino?: { lat: number; lng: number } | null }>(fila: T[], gps: GeolocationPosition | null) {
  if (!gps) return fila
  const origem = { lat: gps.coords.latitude, lng: gps.coords.longitude }
  return fila.map(pedido => ({ pedido, metros: pedido.destino ? metrosEntrePontos(origem, pedido.destino) : Infinity }))
    .sort((a, b) => a.metros - b.metros)
    .map(item => item.pedido)
}

const MapaNavegacaoEntregador = dynamic(() => import('@/components/MapaNavegacaoEntregador'), { ssr: false, loading: () => <p role="status">Carregando mapa…</p> })

// Carrega os mesmos arquivos da navegação, sem pedir GPS nem iniciar o pedido.
function carregarMapaAntecipadamente() {
  void import('@/components/MapaNavegacaoEntregador').catch(() => {})
}

type EstadoAcesso = 'verificando' | 'trocando' | 'autenticado' | 'legado' | 'sem_sessao' | 'sem_conexao'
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
class InicioRotaSemResposta extends Error {
  constructor() {
    super('Não consegui confirmar a saída. Vou conferir a lista; não inicie outro pedido até verificar.')
  }
}
class EntregaSemResposta extends Error {
  constructor() {
    super('Não recebi a confirmação. Vou conferir se a entrega foi registrada; não precisa apertar de novo.')
  }
}
const TEXTO_PIN = 'O pino confirmado não está disponível. Peça à atendente para confirmar ou corrigir o endereço no painel e toque em Atualizar.'

export default function EntregadorPage() {
  const router = useRouter()
  const [estado, setEstado] = useState<EstadoAcesso>('verificando')
  const [entregador, setEntregador] = useState<EntregadorMinimo | null>(null)
  const entregadorIdLegadoRef = useRef('')
  const entregadorIdLegado = entregadorIdLegadoRef.current
  const [pedidos, setPedidos] = useState<PedidoEntregador[]>([])
  const [loading, setLoading] = useState(false)
  const [tentativaAcesso, setTentativaAcesso] = useState(0)
  const [cozinhaHabilitada,setCozinhaHabilitada] = useState(false)
  const [abaEntregas,setAbaEntregas] = useState<'pedidos'|'resumo'>('pedidos')
  const [cozinhaBilhetes,setCozinhaBilhetes] = useState<LinhaCozinha[]>([])
  const [cozinhaFalhou,setCozinhaFalhou] = useState(false)
  const [previaId,setPreviaId] = useState<string|null>(null)
  const [previaGps,setPreviaGps] = useState<GeolocationPosition|null>(null)
  const buscaGpsPreviaRef = useRef<AbortController|null>(null)
  const [previaErro,setPreviaErro] = useState('')
  const [avisoManual,setAvisoManual] = useState<{id:string;texto:string}|null>(null)
  const previaVersao = useRef(0)
  const [visaoFila,setVisaoFila] = useState<'pegar'|'reservados'|'entregues'>('pegar')
  const visaoFilaRef=useRef<'pegar'|'reservados'|'entregues'>('pegar')
  function trocarFila(v:'pegar'|'reservados'|'entregues') {
    visaoFilaRef.current=v
    setVisaoFila(v)
  }
  const [rotaSemPino, setRotaSemPino] = useState(false)
  const [reenviando, setReenviando] = useState(false)
  const [mensagemReenvio, setMensagemReenvio] = useState('')
  const [rastreando, setRastreando] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [mapaAberto, setMapaAberto] = useState(false)
  const [bilheteId, setBilheteId] = useState<string | null>(null)
  const [progressoRota, setProgressoRota] = useState<ProgressoRotaEntregador>({ perto: false, km: null })
  const pedidoMapa = mapaAberto ? pedidos.find(p => p.pedidoId === rastreando && p.status === 'em_rota') : undefined
  const paraSair = useMemo(() => cozinhaHabilitada ? pedidos.filter(p=>p.status==='pendente'&&!p.saidaSemPinoId&&p.reservaCozinha&&p.destino) : [], [cozinhaHabilitada, pedidos])
  const temMapaDisponivel = paraSair.length > 0 || pedidos.some(p => p.status !== 'entregue' && p.destino)
  useEffect(() => {
    if (estado !== 'autenticado' || !temMapaDisponivel || !ABA_VISIVEL() || !COM_INTERNET()) return
    const rede = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (rede?.saveData || rede?.effectiveType?.includes('2g')) return
    // Dá prioridade à primeira pintura da fila; nunca espera esse download para abrir o painel.
    const tarefa = setTimeout(carregarMapaAntecipadamente, 300)
    return () => clearTimeout(tarefa)
  }, [estado, temMapaDisponivel])

  const listaProximas = useMemo(() => ordenarPorProximidade(paraSair, previaGps), [paraSair, previaGps])
  const pedidoPrevia = !pedidoMapa && listaProximas.find(p=>p.pedidoId===previaId)
  const pedidoTela = pedidoMapa || pedidoPrevia
  const coordenadaPrevia = pedidoPrevia && previaGps && pedidoPrevia.destino ? {
    pedidoId:pedidoPrevia.pedidoId,lat:previaGps.coords.latitude,lng:previaGps.coords.longitude,
    accuracy:previaGps.coords.accuracy,timestamp:previaGps.timestamp,
    destino:pedidoPrevia.destino,
  } : null
  const pedidoBilhete = pedidos.find(p => p.pedidoId === bilheteId)
  const [avisoRastreio, setAvisoRastreio] = useState('')
  const [baixaPendente, setBaixaPendente] = useState(false)
  const sincronizandoRef = useRef<AbortController | null>(null)
  const [acaoEmAndamento, setAcaoEmAndamento] = useState(false)
  const [confirmaEntregaId, setConfirmaEntregaId] = useState<string | null>(null)
  const [inicioEntrega, setInicioEntrega] = useState<{ pedidoId: string; etapa: 'gps' | 'confirmacao' } | null>(null)
  const textoInicio = inicioEntrega?.etapa === 'gps'
    ? 'Buscando GPS…'
    : inicioEntrega?.etapa === 'confirmacao' ? 'Confirmando início…' : ''
  const acaoRef = useRef(false)
  const temEntregaEmRota = pedidos.some(p => p.status === 'em_rota' && !p.saidaSemPinoId && (!p.pinoRotaIndisponivel || p.rotaGpsAtivaSemPino))
  const [estadoGps, setEstadoGps] = useState<EstadoGps>('aguardando')
  const [erroLista, setErroLista] = useState('')
  const listaRef = useRef<AbortController | null>(null)
  const ultimaConsultaCozinhaRef = useRef(0)
  const versaoLista = useRef(0)
  const inicioIncertoRef = useRef<string | null>(null)
  const entregaIncertaRef = useRef<string | null>(null)
  const rastreandoRef = useRef<string | null>(null)
  const envioGpsRef = useRef<AbortController | null>(null)
  const ultimoEnvio = useRef(0)
  const ultimaLeitura = useRef(0)
  const [rotaComPino, setRotaComPino] = useState(false)
  const [destinoManual, setDestinoManual] = useState<{ pedidoId: string; lat: number; lng: number } | null>(null)
  const [posicaoRota, setPosicaoRota] = useState<PosicaoNavegacao | null>(null)
  const watchRef = useRef<number | null>(null)
  const sessaoGpsRef = useRef<string | null>(null)
  const destinoAtivoRef = useRef<PedidoEntregador['destino']>(undefined)
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)

  const liberarWakeLock = useCallback(() => {
    const trava = wakeLockRef.current
    wakeLockRef.current = null
    if (trava) void trava.release().catch(() => {})
  }, [])

  const liberarRastreamento = useCallback(() => {
    sessaoGpsRef.current = null
    destinoAtivoRef.current = undefined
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
  }, [liberarWakeLock, setMapaAberto, setProgressoRota])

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

  const sincronizarRotaOffline = useCallback(async (lista: PedidoEntregador[]) => {
    if (sincronizandoRef.current) return
    const rota = lerRotaOffline()
    if (!rota) { setBaixaPendente(false); return }
    const pendencia = estadoPendente(rota, lista)
    if (pendencia !== 'enviar') {
      limparRotaOffline()
      setBaixaPendente(false)
      if (rota.pendente) setAvisoRastreio(pendencia === 'confirmada' ? 'Entrega confirmada na loja.' :
        'A entrega mudou. A confirmação salva não foi enviada; confira com o Atendimento.')
      return
    }
    if (!rota.pendente) return
    setBaixaPendente(true)
    const controller = new AbortController()
    sincronizandoRef.current = controller
    acaoRef.current = true
    setAcaoEmAndamento(true)
    try {
      const res = await fetch('/api/entregador-pedidos', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(MS_ENVIO)]),
        body: JSON.stringify({ pedidoId: rota.pedidoId, acao: 'entregar', ...(rota.semPino ?
          { saidaSemPinoId: rota.versao } : { versaoConclusao: rota.versao }) }),
      })
      if (controller.signal.aborted) return
      if (res.status === 401) {
        setBaixaPendente(false)
        liberarRastreamento()
        setEntregador(null)
        setEstado('sem_sessao')
        setPedidos([])
        return
      }
      if ([403, 404, 409].includes(res.status)) {
        limparRotaOffline()
        setBaixaPendente(false)
        setAvisoRastreio('A entrega mudou. A confirmação salva não foi enviada; confira com o Atendimento.')
        return
      }
      if (!res.ok) return
      const data = await res.json()
      if (controller.signal.aborted || data?.ok !== true || data.pedido?.pedidoId !== rota.pedidoId || data.pedido.status !== 'entregue') return
      limparRotaOffline()
      setBaixaPendente(false)
      setErro('')
      if (rastreandoRef.current === rota.pedidoId) liberarRastreamento()
      setPedidos(prev => prev.map(p => p.pedidoId === rota.pedidoId ? { ...p, status: 'entregue', podeDesfazerEntrega: data.pedido.podeDesfazerEntrega === true } : p))
      setAvisoRastreio('Entrega confirmada na loja.')
    } catch { /* A mesma versão continua guardada até a próxima consulta autenticada. */ }
    finally {
      setAcaoEmAndamento(false)
      acaoRef.current = false
      sincronizandoRef.current = null
    }
  }, [liberarRastreamento])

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
        setBaixaPendente(false)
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
      const entregaAtiva = idAtivo ? lista.find(p => p.pedidoId === idAtivo && p.status === 'em_rota') : undefined
      if (idAtivo && !entregaAtiva) {
        liberarRastreamento()
        setAvisoRastreio('A entrega ativa mudou. Confira os pedidos atualizados antes de seguir.')
      }
      if (entregaAtiva?.pinoRotaIndisponivel || entregaAtiva?.destino) {
        const ponto = entregaAtiva.pinoRotaIndisponivel ? undefined : entregaAtiva.destino
        const anterior = destinoAtivoRef.current
        if (ponto?.lat !== anterior?.lat || ponto?.lng !== anterior?.lng) {
          destinoAtivoRef.current = ponto
          setRotaComPino(Boolean(ponto))
          setProgressoRota({ perto: false, km: null })
          setPosicaoRota(prev => prev && prev.pedidoId === idAtivo ? { ...prev, destino: ponto } : prev)
        }
      }
      setRotaSemPino(res.headers.get('X-Chefe-Rota-Sem-Pino') === '1')
      setPedidos([...new Map(lista.map(p => [p.pedidoId, p])).values()])
      const atualOffline = lerRotaOffline()
      void sincronizarRotaOffline(lista)
      const escolhaOffline = entregaAtiva ?? (atualOffline ? lista.find(p => p.pedidoId === atualOffline.pedidoId && p.status === 'em_rota') :
        lista.find(p => p.status === 'em_rota' && !p.pinoRotaIndisponivel))
      if (escolhaOffline && !atualOffline?.pendente) guardarPedidoEmRota(escolhaOffline)
      const entregaIncerta = entregaIncertaRef.current
      if (entregaIncerta) {
        entregaIncertaRef.current = null
        const confirmada = lista.find(p => p.pedidoId === entregaIncerta)
        if (confirmada?.status === 'entregue') {
          setErro('')
          setAvisoRastreio('Entrega confirmada. Você já pode seguir para a próxima.')
          setAvisoManual(prev => prev?.id === entregaIncerta ? null : prev)
        } else if (confirmada?.status === 'em_rota') {
          setErro('A entrega ainda não foi registrada. Quando estiver com internet, toque em Confirmar entrega novamente.')
        } else {
          setErro('Não consegui verificar essa entrega na lista. Confira o pedido no Atendimento antes de seguir.')
        }
      }
      const inicioIncerto = inicioIncertoRef.current
      if (inicioIncerto && lista.some(p => p.pedidoId === inicioIncerto && p.status === 'em_rota')) {
        inicioIncertoRef.current = null
        // A consulta confirma o estado, mas não prova uma sessão de GPS.
        // Nenhum POST ou watchPosition é refeito sem o toque explícito.
        ++previaVersao.current
        setPreviaId(null)
        setPreviaGps(null)
        visaoFilaRef.current = 'reservados'
        setVisaoFila('reservados')
        setErro('')
        setAvisoRastreio('A rota já foi iniciada. Toque em Retomar GPS para continuar.')
      }
      const habilitada=res.headers.get('X-Chefe-Cozinha-Reserva')==='1'
      setCozinhaHabilitada(habilitada)
      setErroLista('')
      if(!habilitada) {ultimaConsultaCozinhaRef.current=0;setCozinhaBilhetes([]);setCozinhaFalhou(false)}
      else if(visaoFilaRef.current==='pegar'){
        try{
          const cozinha=await fetch('/api/entregador-pedidos?cozinha=1',{cache:'no-store',signal:controller.signal})
          if(!cozinha.ok)throw Error('lista da cozinha')
          const body=await cozinha.json()
          if(!body?.ok||!Array.isArray(body.bilhetes))throw Error('lista inválida')
          if(respostaAtual()&&!controller.signal.aborted&&!acaoRef.current){
           setCozinhaBilhetes(body.bilhetes.filter((p: LinhaCozinha)=>typeof p?.pedidoId==='string'&&Number.isSafeInteger(p.numeroPedido)))
           ultimaConsultaCozinhaRef.current=Date.now()
           setCozinhaFalhou(false)
          }
        }catch{if(respostaAtual()&&ABA_VISIVEL())setCozinhaFalhou(true)}
      }
    } catch {
      if (respostaAtual() && ABA_VISIVEL()) setErroLista('Não consegui atualizar os pedidos. Mantive a última lista carregada.')
    } finally {
      clearTimeout(timeout)
      if (listaRef.current === controller) {
        listaRef.current = null
        if (manual) setLoading(false)
      }
    }
  }, [liberarRastreamento, sincronizarRotaOffline])

  function abrirFilaParaPegar() {
    trocarFila('pegar')
    if(ultimaConsultaCozinhaRef.current===0||cozinhaFalhou)void buscarPedidos()
  }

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
          if (lerRotaOffline()?.dono !== data.entregador.id) limparRotaOffline()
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
          if (lerRotaOffline()?.dono !== data.entregador.id) limparRotaOffline()
          setEntregador(data.entregador)
          setEstado('autenticado')
          if (idLegado) router.replace('/entregador')
          setErro('')
          await buscarPedidos(true)
          return
        }
        if (res.status !== 401) throw new Error('sessão não verificada')
      } catch {
        // Sinal fraco ou servidor fora não é sessão vencida: só um 401 pede
        // link novo. A tela tenta de novo sozinha e mostra a entrega salva.
        if (ativo) setEstado('sem_conexao')
        return
      }

      if (acessoQueryInseguro && ativo) {
        setErro('Este acesso é inválido. Solicite um novo link seguro à pizzaria.')
      }
      if (ativo) setEstado(idLegado ? 'legado' : 'sem_sessao')
    }

    void iniciar()
    return () => { ativo = false }
  }, [buscarPedidos, router, tentativaAcesso])

  useEffect(() => {
    if (estado !== 'sem_conexao') return
    const tentar = () => { if (ABA_VISIVEL() && COM_INTERNET()) setTentativaAcesso(n => n + 1) }
    const intervalo = setInterval(tentar, MS_LISTA)
    window.addEventListener('online', tentar)
    document.addEventListener('visibilitychange', tentar)
    return () => {
      clearInterval(intervalo)
      window.removeEventListener('online', tentar)
      document.removeEventListener('visibilitychange', tentar)
    }
  }, [estado])

  useEffect(() => () => {
    sessaoGpsRef.current = null
    sincronizandoRef.current?.abort()
    versaoLista.current++
    listaRef.current?.abort()
    listaRef.current = null
    buscaGpsPreviaRef.current?.abort()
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

  async function executarAcao(pedidoId: string, acao: 'iniciar' | 'entregar' | 'desfazer' | 'reservar' | 'sair_sem_pino', saidaSemPinoId?:string, versaoConclusao?:string) {
    const res = await fetch('/api/entregador-pedidos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidoId, acao, ...(acao === 'entregar' && (saidaSemPinoId ? { saidaSemPinoId } : versaoConclusao ? { versaoConclusao } : sessaoGpsRef.current ? { sessaoGpsId: sessaoGpsRef.current } : {})) }),
      signal: AbortSignal.timeout(10000),
    }).catch(() => {
      if (acao === 'iniciar') throw new InicioRotaSemResposta()
      if (acao === 'entregar') throw new EntregaSemResposta()
      throw new Error('A rede falhou. Toque em Atualizar para conferir o estado do pedido.')
    })
    const data = await res.json().catch(() => null)
    if (res.status === 401) {
      setBaixaPendente(false)
      liberarRastreamento()
      setEstado('sem_sessao')
      setEntregador(null)
      setPedidos([])
      throw new Error('Sessão expirada')
    }
    if (!res.ok) {
      if (acao === 'iniciar' && res.status >= 500) throw new InicioRotaSemResposta()
      if (acao === 'entregar' && res.status >= 500) throw new EntregaSemResposta()
      if (['PINO_EXPIRADO', 'PIN_EXPIRADO', 'PINO_INDISPONIVEL'].includes(data?.code ?? data?.codigo)) throw new Error(TEXTO_PIN)
      throw new Error(data?.error || 'Não foi possível atualizar o pedido')
    }
    if (acao === 'entregar' && data?.ok !== true) throw new EntregaSemResposta()
    return data
  }

  const carregarBilheteCozinha=useCallback(async (id:string,signal:AbortSignal):Promise<BilheteCozinha>=>{
    const res=await fetch('/api/entregador-pedidos?cozinha=1&pedidoId='+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(MS_ENVIO)])})
    const body=await res.json().catch(()=>null)
    if(!res.ok||body?.ok!==true||body.bilhete?.pedidoId!==id||!Array.isArray(body.bilhete.itens))throw Error('Bilhete indisponível.')
    return body.bilhete
  },[])
  async function reservarDaCozinha(id:string){
    if(!cozinhaHabilitada||acaoRef.current)throw Error('Aguarde a atualização da fila.')
    acaoRef.current=true;++versaoLista.current
    setAcaoEmAndamento(true)
    try{
      const body=await executarAcao(id,'reservar')
      if(body?.pedido?.pedidoId!==id||body.pedido.status!=='pendente')throw Error('Não consegui confirmar a reserva. Confira a fila.')
      setPedidos(lista=>[...lista.filter(p=>p.pedidoId!==id),body.pedido])
      setCozinhaBilhetes(lista=>lista.filter(p=>p.pedidoId!==id))
    }finally{
      acaoRef.current=false
      setAcaoEmAndamento(false)
      if(!listaRef.current)void buscarPedidos()
    }
  }

  async function sairSemPino(id:string) {
    if(!cozinhaHabilitada||acaoRef.current)throw Error('Aguarde a atualização da fila.')
    acaoRef.current=true;++versaoLista.current
    setAcaoEmAndamento(true)
    try {
      const r=await executarAcao(id,'sair_sem_pino')
      if(r?.pedido?.pedidoId!==id||r.pedido.status!=='em_rota'||!r.pedido.saidaSemPinoId)throw Error('Não consegui confirmar a saída. Confira a lista.')
      if (!lerRotaOffline()) guardarPedidoEmRota(r.pedido)
      setPedidos(lista=>[...lista.filter(p=>p.pedidoId!==id),r.pedido])
      setCozinhaBilhetes(lista=>lista.filter(p=>p.pedidoId!==id))
      setAvisoManual(r.aviso ? {id,texto:r.aviso} : null)
    } finally {
      acaoRef.current=false
      setAcaoEmAndamento(false)
      if(!listaRef.current)void buscarPedidos()
    }
  }
  async function tentarAvisoSemPino(id:string) {
    try { await sairSemPino(id) } catch(e) { setErro(e instanceof Error ? e.message : 'Não consegui conferir o aviso.') }
  }

  async function mostrarPrevia(pedidoId: string, selecionarMaisProximo = false) {
    const versao = ++previaVersao.current
    buscaGpsPreviaRef.current?.abort()
    setPreviaId(pedidoId);setPreviaGps(null);setPreviaErro('')
    if(!navigator.geolocation?.watchPosition){setPreviaErro('GPS indisponível. Confira a permissão.');return}
    carregarMapaAntecipadamente()
    const destino = paraSair.find(p => p.pedidoId === pedidoId)?.destino
    if (destino && pontoNoRecorte(destino)) void obterCalculadorDeRota().catch(() => {})
    const busca = new AbortController()
    buscaGpsPreviaRef.current = busca
    try {
      const gps = await aguardarGpsSaida(navigator.geolocation, busca.signal)
      if (versao !== previaVersao.current) return
      setPreviaGps(gps)
      if (selecionarMaisProximo) {
        const primeiro = ordenarPorProximidade(paraSair, gps)[0]
        if (primeiro) setPreviaId(atual => atual === pedidoId ? primeiro.pedidoId : atual)
      }
    } catch(e) {
      if (versao === previaVersao.current && !busca.signal.aborted) setPreviaErro(e instanceof Error?e.message:'Não consegui obter a localização.')
    } finally {
      if(buscaGpsPreviaRef.current===busca)buscaGpsPreviaRef.current=null
    }
  }
  async function abrirPreviaEntrega(pedidoId:string){
    if(!paraSair.some(p=>p.pedidoId===pedidoId)||acaoRef.current||temEntregaEmRota)return
    await mostrarPrevia(pedidoId)
  }
  function concluirSelecaoCozinha(){
    trocarFila('reservados')
    if(paraSair[0]&&!temEntregaEmRota&&!acaoRef.current)void mostrarPrevia(paraSair[0].pedidoId, true)
  }

  async function iniciarRastreamento(pedidoId: string) {
    if (acaoRef.current) return
    if (!COM_INTERNET()) { setErro('Sem internet. A entrega não foi iniciada.'); return }
    if (!ABA_VISIVEL()) return
    if (!navigator.geolocation?.watchPosition) {
      setErro('GPS não disponível neste dispositivo.')
      return
    }
    const destinoInicial = pedidos.find(p => p.pedidoId === pedidoId)?.destino
    if (destinoInicial) {
      carregarMapaAntecipadamente()
      if (pontoNoRecorte(destinoInicial)) void obterCalculadorDeRota().catch(() => {})
    }
    acaoRef.current = true
    const versao = ++versaoLista.current
    inicioIncertoRef.current = null
    let conferirInicio = false
    setInicioEntrega({ pedidoId, etapa: 'gps' })
    setAcaoEmAndamento(true)
    setErro('')
    setAvisoRastreio('')
    try {
      const primeira = gpsSaidaUtil(previaGps) ? previaGps : await aguardarGpsSaida(navigator.geolocation)
      if (versaoLista.current !== versao) return
      if (!ABA_VISIVEL() || !COM_INTERNET()) throw new Error('A entrega não foi iniciada. Volte à tela com internet e tente de novo.')
      setInicioEntrega({ pedidoId, etapa: 'confirmacao' })
      const resultado = await executarAcao(pedidoId, 'iniciar')
      if (versaoLista.current !== versao) return
      if (typeof resultado?.aviso === 'string') setAvisoRastreio(resultado.aviso)
      const sessaoGpsId = resultado?.sessaoGpsId
      const destino = resultado?.destino
      if (typeof sessaoGpsId !== 'string' || !sessaoGpsId) throw new InicioRotaSemResposta()
      sessaoGpsRef.current = sessaoGpsId
      destinoAtivoRef.current = destino ?? undefined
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
      setMapaAberto(Boolean(destino) || resultado?.pedido?.pinoRotaIndisponivel === true)
      setPreviaId(null);setPreviaGps(null)
      setPedidos(prev => prev.map(p => p.pedidoId === pedidoId ? { ...p, status: 'em_rota', versaoConclusao: resultado.pedido?.versaoConclusao } : p))
      const atual = pedidos.find(p => p.pedidoId === pedidoId)
      if (atual && guardarPedidoEmRota({ ...atual, status: 'em_rota', destino, versaoConclusao: resultado.pedido?.versaoConclusao }) && destino) {
        void obterCalculadorDeRota().then(resolver => {
          const salvo = lerRotaOffline()
          if (salvo?.pedidoId !== pedidoId || salvo.versao !== resultado.pedido?.versaoConclusao) return
          const trajeto = resolver({ lat: primeira.coords.latitude, lng: primeira.coords.longitude }, destino)?.shape
          if (trajeto) guardarRotaOffline({ ...salvo, trajeto: amostrarTrajeto(trajeto) })
        }).catch(() => {})
      }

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
            ...(destinoAtivoRef.current ? { destino: destinoAtivoRef.current } : {}),
          }
          // O mapa local não depende da resposta de rede nem muda a frequência de envio.
          setPosicaoRota(prev => !prev || prev.timestamp <= visual.timestamp ? visual : prev)
          if (!COM_INTERNET()) { setEstadoGps('offline'); return }
          if (!Number.isFinite(pos.coords.accuracy) || pos.coords.accuracy < 0 || pos.coords.accuracy > 100) {
            if (!ultimoEnvio.current) setEstadoGps('instavel')
            return
          }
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
                accuracy: pos.coords.accuracy,
                timestamp: pos.timestamp,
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
              setBaixaPendente(false)
              liberarRastreamento()
              setEstado('sem_sessao')
              setEntregador(null)
              setPedidos([])
            } else if (res.status === 409) {
              if (watchRef.current !== null) {
                navigator.geolocation.clearWatch(watchRef.current)
                watchRef.current = null
              }
              ultimoEnvio.current = 0
              setEstadoGps('sem_gps')
              void buscarPedidos()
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
      if (error instanceof InicioRotaSemResposta) {
        inicioIncertoRef.current = pedidoId
        conferirInicio = true
      }
      if (rastreandoRef.current === pedidoId && watchRef.current === null) setEstadoGps('sem_gps')
      setErro(error instanceof Error ? error.message : 'Não foi possível iniciar a entrega.')
    } finally {
      acaoRef.current = false
      setAcaoEmAndamento(false)
      setInicioEntrega(null)
      if (conferirInicio) {
        // Uma leitura anterior ao clique não pode impedir a reconciliação.
        listaRef.current?.abort()
        listaRef.current = null
        void buscarPedidos(true)
      }
    }
  }

  async function confirmarEntrega(pedidoId: string) {
    if (acaoRef.current) return
    const pedido = pedidos.find(p => p.pedidoId === pedidoId)
    if (!pedido || pedido.status !== 'em_rota') return
    const guardou = guardarPedidoEmRota(pedido, true)
    if (!COM_INTERNET()) {
      if (guardou) { setBaixaPendente(true); setErro('') }
      else setErro('Sem internet. Não consegui guardar esta confirmação; tente quando a conexão voltar.')
      return
    }
    if (entregaIncertaRef.current) {
      void buscarPedidos(true)
      return
    }
    let conferirEntrega = false
    acaoRef.current = true
    const versao = ++versaoLista.current
    setAcaoEmAndamento(true)
    setConfirmaEntregaId(pedidoId)
    setErro('')
    try {
      const manual = pedido.saidaSemPinoId
      const resultado = await executarAcao(pedidoId, 'entregar', manual, pedido?.versaoConclusao)
      if (versaoLista.current !== versao) return
      if (!manual || rastreandoRef.current === pedidoId) {
        setAvisoRastreio('')
        liberarRastreamento()
      }
      if (avisoManual?.id === pedidoId) setAvisoManual(null)
      if (lerRotaOffline()?.pedidoId === pedidoId) limparRotaOffline()
      setBaixaPendente(Boolean(lerRotaOffline()?.pendente))
      setPedidos(prev => prev.map(p => p.pedidoId === pedidoId ? { ...p, status: 'entregue', podeDesfazerEntrega: resultado?.pedido?.podeDesfazerEntrega === true } : p))
      const proximo = paraSair.find(p => p.pedidoId !== pedidoId)
      if (proximo && (!manual || !temEntregaEmRota)) {
        trocarFila('reservados')
        void mostrarPrevia(proximo.pedidoId, true)
      }
    } catch (error) {
      if (versaoLista.current !== versao) return
      if (error instanceof EntregaSemResposta) {
        if (guardou) setBaixaPendente(true)
        else entregaIncertaRef.current = pedidoId
        conferirEntrega = true
      } else if (guardou && lerRotaOffline()?.pedidoId === pedidoId) {
        limparRotaOffline()
        setBaixaPendente(false)
      }
      setErro(error instanceof Error ? error.message : 'Não foi possível confirmar a entrega.')
    } finally {
      acaoRef.current = false
      setConfirmaEntregaId(null)
      setAcaoEmAndamento(false)
      if (conferirEntrega && COM_INTERNET()) {
        // Uma consulta anterior pode ser mais velha que o toque de confirmar.
        listaRef.current?.abort()
        listaRef.current = null
        setLoading(false)
        void buscarPedidos()
      }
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
      const salvo = resultado?.pedido as PedidoEntregador | undefined
      if (salvo?.status !== 'pendente' && !(salvo?.status === 'em_rota' && salvo.saidaSemPinoId)) throw new Error('Não consegui confirmar o retorno do pedido.')
      setPedidos(prev => prev.map(p => p.pedidoId === pedidoId
        ? { ...p, status: salvo.status, saidaSemPinoId: salvo.saidaSemPinoId, podeDesfazerEntrega: false } : p))
      if (salvo.saidaSemPinoId) trocarFila('pegar')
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
    sincronizandoRef.current?.abort()
    limparRotaOffline()
    setBaixaPendente(false)
    inicioIncertoRef.current = null
    entregaIncertaRef.current = null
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
        ) : estado === 'sem_conexao' ? (
          <>
            <p role="status" style={{ color: 'var(--foreground-secondary)', fontSize: '14px', maxWidth: '360px', lineHeight: 1.5, textAlign: 'center' }}>
              Sinal fraco. Ainda não consegui abrir suas entregas e vou continuar tentando. Você não precisa de um link novo.
            </p>
            <button
              onClick={() => setTentativaAcesso(n => n + 1)}
              style={{ width: '100%', maxWidth: '320px', marginTop: '20px', padding: '14px', borderRadius: '12px', background: 'var(--primary)', color: 'var(--primary-foreground)', fontSize: '16px', fontWeight: 700, border: 'none', cursor: 'pointer' }}
            >
              Tentar agora
            </button>
          </>
        ) : (
          <p style={{ color: 'var(--foreground-secondary)', fontSize: '14px', maxWidth: '360px', lineHeight: 1.5, textAlign: 'center' }}>
            Solicite à pizzaria um novo link seguro para acessar suas entregas.
          </p>
        )}
        {!trocando && <EntregaSalva semSessao={estado !== 'sem_conexao'} />}
        {erro && <div role="alert" style={{ marginTop: '18px', color: 'var(--danger)', fontSize: '14px', textAlign: 'center' }}>{erro}</div>}
        {mensagemReenvio && <div style={{ marginTop: '18px', color: 'var(--success-text)', fontSize: '14px', textAlign: 'center', maxWidth: '360px' }}>{mensagemReenvio}</div>}
      </div>
    )
  }

  return (
    <div style={{ background: 'var(--background)', minHeight: '100dvh', fontFamily: 'Archivo, sans-serif', color: 'var(--foreground)', paddingBottom: cozinhaHabilitada?'calc(92px + env(safe-area-inset-bottom))':'32px' }}>
      <div style={{ background: 'var(--surface)', borderBottom: '1px solid var(--surface-secondary)', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '12px', position: 'sticky', top: 0, zIndex: 10 }}>
        <span style={{ fontSize: '24px' }}>🛵</span>
        <div>
          <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--brand-text)' }}>Meus Pedidos</div>
          <div style={{ fontSize: '12px', color: 'var(--foreground-secondary)' }}>{entregador?.nome}</div>
        </div>
        <button onClick={() => { setErro(''); void buscarPedidos(true) }} style={{ marginLeft: 'auto', background: 'var(--surface-secondary)', border: 'none', color: 'var(--foreground)', padding: '8px 12px', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>Atualizar</button>
        <button onClick={sair} style={{ background: 'transparent', border: '1px solid var(--surface-secondary)', color: 'var(--foreground-secondary)', padding: '8px 12px', borderRadius: '8px', fontSize: '13px', cursor: 'pointer' }}>Sair</button>
      </div>

      {cozinhaHabilitada&&<MenuInferiorEntregas aba={abaEntregas} mudar={setAbaEntregas}/>}
      {cozinhaHabilitada&&abaEntregas==='resumo'&&<div style={{padding:20}}><ResumoCorridas pedidos={pedidos}/></div>}
      <div hidden={cozinhaHabilitada&&abaEntregas!=='pedidos'} style={{ padding: '20px' }}>
        {erro && <div role="alert" style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger)', borderRadius: '10px', padding: '12px 16px', marginBottom: '16px', color: 'var(--danger)', fontSize: '14px' }}>{erro}</div>}
        {inicioEntrega && <span role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>{textoInicio}</span>}
        {erroLista && <p role="status">{erroLista}</p>}
        {erroLista && pedidos.length === 0 && <EntregaSalva />}
        {baixaPendente && <p role="status">Entrega aguardando confirmação na loja. O envio será retomado com internet.</p>}
        {avisoRastreio && <div role="status" style={{ background: 'var(--attention-surface)', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', color: 'var(--attention-text)', fontSize: '13px' }}>{avisoRastreio}</div>}
        {rotaSemPino && <div role="status" style={{ background: 'var(--attention-surface)', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px', color: 'var(--attention-text)', fontSize: '13px' }}>{TEXTO_PIN}</div>}
        {loading && <div role="status" style={{ textAlign: 'center', color: 'var(--foreground-secondary)', padding: '40px 0', fontSize: '15px' }}>Carregando pedidos...</div>}
        {cozinhaHabilitada&&<nav className="mx-auto mt-[10px] flex w-full max-w-[540px] gap-[6px] rounded-[11px] bg-(--surface-secondary) p-1" aria-label="Minhas entregas">
          <button className="min-h-11 min-w-0 flex-1 cursor-pointer rounded-lg border-0 bg-transparent px-2 text-(--foreground) [font-weight:750] aria-pressed:bg-(--primary) aria-pressed:text-(--primary-foreground)" type="button" aria-pressed={visaoFila!=='entregues'} onClick={abrirFilaParaPegar}>Para pegar</button>
          <button className="min-h-11 min-w-0 flex-1 cursor-pointer rounded-lg border-0 bg-transparent px-2 text-(--foreground) [font-weight:750] aria-pressed:bg-(--primary) aria-pressed:text-(--primary-foreground)" type="button" aria-pressed={visaoFila==='entregues'} onClick={()=>trocarFila('entregues')}>Entregues</button>
        </nav>}
        {cozinhaHabilitada&&visaoFila==='pegar'&&<CozinhaEntregas bilhetes={cozinhaBilhetes}
          reservados={pedidos.filter(x=>x.status!=='entregue'&&!x.saidaSemPinoId).length} indisponivel={cozinhaFalhou}
          carregar={carregarBilheteCozinha} reservar={reservarDaCozinha} sairSemPino={sairSemPino} concluir={concluirSelecaoCozinha} />}
        {cozinhaHabilitada&&visaoFila==='entregues'&&!pedidos.some(p=>p.status==='entregue')&&<p>Nenhuma entrega concluída ainda.</p>}
        {(!cozinhaHabilitada||visaoFila==='reservados')&&!loading && !erroLista && pedidos.length === 0 && <div style={{ textAlign: 'center', color: 'var(--foreground-secondary)', padding: '60px 0' }}><div style={{ fontSize: '48px', marginBottom: '12px' }}>📭</div><div style={{ fontSize: '15px' }}>Nenhum pedido atribuído.</div></div>}

        {(!cozinhaHabilitada||visaoFila==='reservados')&&!loading && pedidos.length > 0 && pedidos.every(p => p.status === 'entregue') && <p>Não há mais entregas pendentes.</p>}
        {pedidos.filter(p => p.status !== 'entregue' && (!cozinhaHabilitada || visaoFila==='reservados' || visaoFila==='pegar' && (temEntregaEmRota || p.saidaSemPinoId || p.pinoRotaIndisponivel))).map(pedido => (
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
            {pedido.status === 'pendente' && (pedido.pinoRotaIndisponivel ? <small>Pino indisponível. Confira o endereço e peça ajuda ao Atendimento para iniciar.</small> : temEntregaEmRota ? <small style={{ color: 'var(--foreground-secondary)' }}>Disponível após confirmar a entrega atual.</small> : <button disabled={acaoEmAndamento} onClick={() => cozinhaHabilitada&&pedido.reservaCozinha&&pedido.destino?void abrirPreviaEntrega(pedido.pedidoId):void iniciarRastreamento(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--primary)', color: 'var(--primary-foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>{inicioEntrega?.pedidoId === pedido.pedidoId ? textoInicio : cozinhaHabilitada&&pedido.reservaCozinha&&pedido.destino?'Ver rota':'🛵 Iniciar Entrega'}</button>)}
            {pedido.status === 'em_rota' && rastreando === pedido.pedidoId && <div><div style={{ background: 'var(--background)', borderRadius: '8px', padding: '8px 12px', marginBottom: '10px', fontSize: '12px', color: 'var(--brand-text)', textAlign: 'center' }}>{TEXTO_GPS[estadoGps]}{estadoGps === 'sem_gps' && <button type="button" disabled={acaoEmAndamento} onClick={() => iniciarRastreamento(pedido.pedidoId)}>{inicioEntrega?.pedidoId === pedido.pedidoId ? textoInicio : 'Retomar GPS'}</button>}</div>{!rotaComPino && destinoManual?.pedidoId !== pedido.pedidoId && <p role="status" style={{ margin: '0 0 10px', color: 'var(--foreground-secondary)', fontSize: '14px' }}>Sem pino confirmado pelo cliente. Marque o destino se conhecer o endereço.</p>}{rotaComPino && !pedidoMapa && <button type="button" onClick={() => { setProgressoRota({ perto: false, km: null }); setMapaAberto(true) }}>Abrir mapa da entrega</button>}{!rotaComPino && posicaoRota?.pedidoId === pedido.pedidoId && <><MapaNavegacaoEntregador
              key={posicaoRota.pedidoId}
              localizacao={destinoManual?.pedidoId === pedido.pedidoId && !posicaoRota.destino
                ? { ...posicaoRota, destino: { lat: destinoManual.lat, lng: destinoManual.lng } } : posicaoRota}
              onConfirmarDestino={!posicaoRota.destino ? (ponto) => setDestinoManual({ pedidoId: pedido.pedidoId, ...ponto }) : undefined}
            />{destinoManual?.pedidoId === pedido.pedidoId && !posicaoRota.destino && <button type="button" onClick={() => setDestinoManual(null)} style={{ minHeight: 44, marginBlock: 8 }}>Alterar destino marcado</button>}</>}{!pedidoMapa && <button disabled={acaoEmAndamento} onClick={() => confirmarEntrega(pedido.pedidoId)} style={{ width: '100%', padding: '14px', borderRadius: '10px', background: 'var(--success)', color: 'var(--foreground)', fontSize: '15px', fontWeight: 700, border: 'none', cursor: 'pointer' }}>✓ Confirmar Entrega</button>}</div>}
            {pedido.status === 'em_rota' && pedido.saidaSemPinoId && <div className="grid gap-2">
              <small>Em rota pelo endereço, sem mapa.</small>
              {avisoManual?.id === pedido.pedidoId && <><p role="status">{avisoManual.texto}</p>
                {avisoManual.texto.includes('pendente') && <button type="button" disabled={acaoEmAndamento} onClick={()=>void tentarAvisoSemPino(pedido.pedidoId)}>Tentar aviso novamente</button>}</>}
              <button className="min-h-11 rounded-lg bg-(--success) px-3 font-bold" type="button" disabled={acaoEmAndamento} onClick={()=>void confirmarEntrega(pedido.pedidoId)}>Confirmar entrega</button>
            </div>}
            {pedido.status === 'em_rota' && !pedido.saidaSemPinoId && rastreando !== pedido.pedidoId && <div className="grid gap-2">
              {pedido.pinoRotaIndisponivel ? <small>Pino indisponível. A entrega continua atribuída a você.</small> :
                <button className="min-h-11 rounded-lg bg-(--surface-elevated) px-3 font-bold" type="button" disabled={acaoEmAndamento} onClick={() => void iniciarRastreamento(pedido.pedidoId)}>{inicioEntrega?.pedidoId === pedido.pedidoId ? textoInicio : 'Retomar GPS'}</button>}
              {pedido.versaoConclusao && <button className="min-h-11 rounded-lg bg-(--success) px-3 font-bold" type="button" disabled={acaoEmAndamento} onClick={() => void confirmarEntrega(pedido.pedidoId)}>Confirmar entrega</button>}
            </div>}
          </div>
        ))}
        {(!cozinhaHabilitada||visaoFila==='entregues')&&pedidos.some(p => p.status === 'entregue') && <details open={cozinhaHabilitada||undefined} style={{ marginTop: 18 }}>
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
      {pedidoTela && <TelaRotaEntregador pedido={pedidoTela} progresso={progressoRota} erro={erro} ocupado={acaoEmAndamento} confirmando={confirmaEntregaId===pedidoTela.pedidoId}
        estadoGps={pedidoMapa?.pinoRotaIndisponivel ? 'Pino indisponível. Confira o endereço no bilhete.' : TEXTO_GPS[estadoGps]} retomarGps={estadoGps === 'sem_gps' && pedidoMapa ? () => iniciarRastreamento(pedidoMapa.pedidoId) : undefined}
        voltar={() => {previaVersao.current++;buscaGpsPreviaRef.current?.abort();setMapaAberto(false);setPreviaId(null);setPreviaGps(null)}} abrirBilhete={() => setBilheteId(pedidoTela.pedidoId)} confirmar={() => confirmarEntrega(pedidoTela.pedidoId)}
        previa={pedidoPrevia?<div className="grid gap-2 rounded-xl bg-(--surface) p-3">
          <h2 className="font-bold">Qual é a próxima entrega?</h2>
          <div className={listaStyle.lista} role="group" aria-label="Entregas reservadas">
            {listaProximas.map(p=><button className={listaStyle.opcao} type="button" aria-pressed={p.pedidoId===pedidoTela.pedidoId}
              disabled={acaoEmAndamento} key={p.pedidoId} onClick={()=>setPreviaId(p.pedidoId)}>
              <span className={listaStyle.detalhes}><strong>{p.clienteNome}</strong> · {p.ruaEntrega||p.endereco}</span>
              {typeof p.taxaEntrega==='number'&&Number.isFinite(p.taxaEntrega)&&<small>Taxa: {p.taxaEntrega.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</small>}
            </button>)}
          </div>
          {previaErro&&<p role="status">{previaErro}</p>}
          {previaErro
            ? <button className="min-h-11 rounded-lg bg-(--primary) px-3 font-bold" type="button" disabled={acaoEmAndamento}
                onClick={()=>void mostrarPrevia(pedidoTela.pedidoId)}>Tentar GPS novamente</button>
            : <button className="min-h-11 rounded-lg bg-(--primary) px-3 font-bold disabled:bg-(--surface-secondary) disabled:text-(--foreground-secondary)" type="button"
                disabled={acaoEmAndamento||!previaGps} onClick={()=>void iniciarRastreamento(pedidoTela.pedidoId)}>
                {inicioEntrega?.pedidoId===pedidoTela.pedidoId?textoInicio:previaGps?'Confirmar saída':'Buscando GPS…'}
              </button>}
        </div>:undefined}>
          {(pedidoMapa&&posicaoRota?.pedidoId===pedidoTela.pedidoId?posicaoRota:coordenadaPrevia)
            ? <MapaNavegacaoEntregador key={cozinhaHabilitada?'rota':pedidoTela.pedidoId} localizacao={(pedidoMapa?posicaoRota:coordenadaPrevia)!} telaCheia onProgresso={setProgressoRota} nomeDestino={pedidoTela.clienteNome} />
            : <p role="status" style={{position:"absolute",top:"calc(max(8px, env(safe-area-inset-top)) + 55px)",left:16,right:16,textAlign:"center"}}>Aguardando posição no mapa</p>}
      </TelaRotaEntregador>}
      {pedidoBilhete && <BilhetePedidoEntregador pedido={pedidoBilhete} fechar={() => setBilheteId(null)} />}
    </div>
  )
}
