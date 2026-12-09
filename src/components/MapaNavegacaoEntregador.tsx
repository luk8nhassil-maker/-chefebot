'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import 'maplibre-gl/dist/maplibre-gl.css'
import './camadaJogo.css'
import { criarCamadaJogo } from '@/lib/navegacao/camada-jogo'
import { pontoNaJanelaEndereco } from '@/lib/bairroPinoDeclarado'
import type { LocalizacaoPublica } from '@/types/entregador'
import { metrosEntrePontos, obterCalculadorDeRota, pontoNoRecorte, type PontoEntrega, type RotaEntrega } from '@/lib/trajetoEntrega'
import { mapaDestino, routeForwardBearing, rumoDeNavegacao, type Coordenada } from '@/lib/navegacao/mapa.mjs'
import { pilotGuidance, pilotVoice, type Manobra } from '@/lib/navegacao/orientacao.mjs'
import MapaEntregador from './MapaEntregador'
import type { ProgressoRotaEntregador } from './RotaPedidoEntregador'
import style from './MapaNavegacaoEntregador.module.css'

export type PosicaoNavegacao = LocalizacaoPublica & {
  accuracy?: number
  heading?: number | null
  speed?: number | null
}
const ponto = ({ lat, lng }: { lat: number; lng: number }): Coordenada => ({ lat, lon: lng })
const semManobra = (title: string): Manobra => ({ title, detail: '' })

export default function MapaNavegacaoEntregador({ localizacao, onConfirmarDestino, telaCheia, onProgresso, nomeDestino }: {
  localizacao: PosicaoNavegacao
  onConfirmarDestino?: (ponto: PontoEntrega) => void
  telaCheia?: boolean
  onProgresso?: (progresso: ProgressoRotaEntregador) => void
  nomeDestino?: string
}) {
  const dentro = process.env.NEXT_PUBLIC_CHEFE_CHECKOUT_GPS_OBRIGATORIO === "1" ? pontoNaJanelaEndereco : pontoNoRecorte;
  if (!localizacao.destino || !dentro(localizacao) || !dentro(localizacao.destino)) {
    return <MapaEntregador localizacao={localizacao} rotaTracejada onConfirmarDestino={!localizacao.destino ? onConfirmarDestino : undefined} />
  }
  return <MapaNaRota localizacao={localizacao} telaCheia={telaCheia} onProgresso={onProgresso} nomeDestino={nomeDestino} />
}

function MapaNaRota({ localizacao, telaCheia, onProgresso, nomeDestino }: { localizacao: PosicaoNavegacao; telaCheia?: boolean; onProgresso?: (progresso: ProgressoRotaEntregador) => void; nomeDestino?: string }) {
  const surface = useRef<HTMLDivElement>(null)
  const tiles = useRef<HTMLDivElement>(null)
  const host3d = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLSpanElement>(null)
  const moto = useRef<HTMLSpanElement>(null)
  const target = useRef<HTMLSpanElement>(null)
  const line = useRef<SVGPolylineElement>(null)
  const casing = useRef<SVGPolylineElement>(null)
  const voiceButton = useRef<HTMLButtonElement>(null)
  const driver = useRef<{ atualizar(p: PosicaoNavegacao): void; centralizar(): void; tentar(): void } | null>(null)
  const [step, setStep] = useState<Manobra>(semManobra('Localizando sua posição'))
  const [problema, setProblema] = useState(false)
  const [solto, setSolto] = useState(false)
  const [aviso, setAviso] = useState('')
  const [rotaIndisponivel, setRotaIndisponivel] = useState(false)
  const [perto, setPerto] = useState(false)
  const [gpsPreciso, setGpsPreciso] = useState(false)
  const [restante, setRestante] = useState<number | null>(null)

  useEffect(() => {
    if (!surface.current || !tiles.current || !voiceButton.current) return
    const voz = pilotVoice(voiceButton.current, { onUnavailable: () => setAviso('A voz não saiu neste aparelho.'), onToggle: () => setAviso('') })
    let following = true, mounted = true, active = false, usedPosition: PosicaoNavegacao | null = null
    let rota: RotaEntrega | null = null, shape: Coordenada[] = [], seq = 0
    let consulta: PosicaoNavegacao | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const sensor = rumoDeNavegacao()
    const at = (node: HTMLElement | null, p: { x: number; y: number }) => {
      if (node) node.style.transform = `translate3d(${p.x}px,${p.y}px,0) translate(-50%,-50%)`
    }
    let camada: ReturnType<typeof criarCamadaJogo> | undefined
    const map = mapaDestino({
      surface: surface.current, tiles: tiles.current, liveMotion: true, continuous: true, smoothZoom: true,
      onChange() {}, onPan() { following = false; setSolto(true) },
      onCoverage(ok, settled) { if (ok || settled) setProblema(!ok) },
      onDraw(projetoNormal, pos, camera) {
        const project = camera ? camada?.projetor(camera, projetoNormal) ?? projetoNormal : projetoNormal
        if (pos) at(arrow.current, project(pos))
        if (usedPosition?.destino) {
          const alvo=project(ponto(usedPosition.destino))
          const host=surface.current
          if(host&&host.clientWidth>=104&&host.clientHeight>=72){
           const px=Math.max(52,Math.min(host.clientWidth-52,alvo.x)),py=Math.max(36,Math.min(host.clientHeight-36,alvo.y))
           at(target.current,{x:px,y:py})
           if (target.current) target.current.dataset.fora=String(px!==alvo.x||py!==alvo.y)
          }else at(target.current,alvo)
        }
        const trilha = shape.map(project)
        let inicio=0
        if(pos&&trilha.length>1){
         const p=project(pos)
         let melhor=Infinity
         for(let i=0;i<trilha.length-1;i++){
          const a=trilha[i],b=trilha[i+1],dx=b.x-a.x,dy=b.y-a.y
          const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)))
          const dist=(p.x-a.x-t*dx)**2+(p.y-a.y-t*dy)**2
          if(dist<melhor){melhor=dist;inicio=i}
         }
         if(melhor<=100){
          const a=trilha[inicio],b=trilha[inicio+1]
          moto.current?.style.setProperty('transform',`rotate(${Math.atan2(b.x-a.x,a.y-b.y)*180/Math.PI}deg)`)
         }else inicio=-1
        }
        const restantes=pos&&inicio>=0&&trilha.length>1?[project(pos),...trilha.slice(inicio+1)]:trilha
        const points = restantes.map(q=>q.x.toFixed(1)+','+q.y.toFixed(1)).join(' ')
        line.current?.setAttribute('points', points)
        casing.current?.setAttribute('points', points)
      },
    })
    if (host3d.current) camada = criarCamadaJogo(host3d.current, surface.current, () => map.redraw(), 48)
    function guidance(p: PosicaoNavegacao) {
      const d = p.destino
      const accuracy = p.accuracy
      const bom = typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 35
      const stale = document.hidden || Date.now() - p.timestamp > 15000 || p.timestamp > Date.now()+1000
      const aoDestino = Boolean(d && bom && metrosEntrePontos(p, d) <= Math.max(12, Math.min(accuracy!, 24)))
      setPerto(!stale && aoDestino)
      setGpsPreciso(bom && !stale)
      if (!bom || stale) {
        const message = semManobra('Aguardando GPS preciso')
        setStep(message); setRestante(null); voz.suspend()
        if (following) map.guideRoute(null, null)
        return
      }
      const state = aoDestino ? semManobra('Destino próximo') : rota ? pilotGuidance(rota, accuracy, ponto(p)) : semManobra('Siga pelo endereço')
      setStep(state)
      setRestante(rota && !aoDestino && state.title !== 'Confira o trajeto' ? rota.km : null)
      voz.update(aoDestino ? null : state)
      if (!following) return
      const rumbo = sensor.bearing(routeForwardBearing(ponto(p), shape), null)
      map.guideRoute(rota && !aoDestino && state.title !== 'Confira o trajeto' && (!Number.isFinite(p.speed) || p.speed! >= 1.5) ? shape : null, rumbo)
    }
    function atualizar(p: PosicaoNavegacao) {
      if (usedPosition && p.timestamp < usedPosition.timestamp) return
      if (!p.destino && usedPosition?.destino) {
        // O endereço foi invalidado: não continue desenhando o pino antigo.
        ++seq; consulta = null; rota = null; shape = []
        setRotaIndisponivel(false); voz.reset()
      }
      usedPosition = p
      if (target.current) target.current.style.visibility = p.destino ? '' : 'hidden'
      if (!p.destino) map.redraw()
      const accuracy = p.accuracy
      if (typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy <= 45 && accuracy >= 0) {
        sensor.observe({ ...ponto(p), accuracy, heading: p.heading, speed: p.speed, at: p.timestamp })
        if (!active) { map.focusNavigation(ponto(p), { anchorY: .57 }); active = true }
        else if (following) map.followPosition(ponto(p))
        else map.track(ponto(p))
      } else if (!active) {
        map.focusNavigation(ponto(p), { anchorY: .57 }); active = true
      }
      guidance(p)
      clearTimeout(timer)
      timer = setTimeout(() => { if (usedPosition) guidance(usedPosition) }, Math.max(0, 15001 - (Date.now() - p.timestamp)))
      if (accuracy === undefined || accuracy > 100 || accuracy < 0 || !Number.isFinite(accuracy) || !p.destino) return
      const d = p.destino
      const mudou = !consulta?.destino || metrosEntrePontos(d, consulta.destino) > 1
      if (!mudou && consulta && (p.timestamp-consulta.timestamp < 8000 || metrosEntrePontos(p, consulta) < 22)) return
      consulta = p
      const id = ++seq
      if (mudou) { rota = null; shape = []; setRotaIndisponivel(false); voz.reset(); map.redraw() }
      void obterCalculadorDeRota().then(resolver => {
        if (!mounted || id !== seq || !usedPosition) return
        rota = resolver(p, d)
        setRotaIndisponivel(!rota)
        shape = rota?.shape.map(([lon, lat]) => ({ lon, lat })) ?? []
        guidance(usedPosition); map.redraw()
      }).catch(() => {
        if (!mounted || id !== seq || !usedPosition) return
        consulta = null; rota = null; setRotaIndisponivel(true)
        guidance(usedPosition); map.redraw()
      })
    }
    driver.current = {
      atualizar,
      centralizar() {
        if (!usedPosition) return
        following = true; setSolto(false)
        map.followPosition(ponto(usedPosition)); guidance(usedPosition)
      },
      tentar: () => map.retry(),
    }
    const visibilidade = () => { if (usedPosition) guidance(usedPosition) }
    document.addEventListener('visibilitychange', visibilidade)
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => map.redraw()) : null
    resize?.observe(surface.current)
    return () => {
      mounted = false; driver.current = null
      clearTimeout(timer); voz.close(); camada?.remover(); map.destroy()
      resize?.disconnect(); document.removeEventListener('visibilitychange', visibilidade)
    }
  }, [])

  useEffect(() => { driver.current?.atualizar(localizacao) }, [localizacao])

  useEffect(() => { onProgresso?.({ perto, km: restante }) }, [onProgresso, perto, restante])

  return <section className={style.nav} data-tela-cheia={telaCheia || undefined} data-gps-preciso={gpsPreciso} aria-label="Navegação do entregador">
    <header className={style.guia} data-direcao={step.direction}>
      <span className={style.icone} aria-hidden="true">
        <svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d={step.direction ? 'M8 25v-7a5 5 0 0 1 5-5h12m-5-5 5 5-5 5' : 'M16 25V7m-7 7 7-7 7 7'} />
        </svg>
      </span>
      <div className={style.texto}>{step.distance && <small>{step.distance}</small>}<strong>{step.title}</strong></div>
      <button ref={voiceButton} type="button" className={style.voz} aria-pressed="false">Voz desligada</button>
      {aviso && <span className={style.aviso} role="status">{aviso}</span>}
    </header>
    <div ref={surface} className={style.mapa} tabIndex={0} role="region" aria-label="Mapa da entrega">
      <div className={style.tiles} ref={tiles} aria-hidden="true" />
      <div className="chefe-camada-jogo" ref={host3d} aria-hidden="true" />
      <svg className={style.linha} aria-hidden="true"><polyline ref={casing} stroke="white" strokeWidth="10" strokeDasharray="14 11"/><polyline ref={line} stroke="#165bd7" strokeWidth="6" strokeDasharray="14 11"/></svg>
      <span className={style.pino} ref={target} aria-hidden="true"><span className={style.destinoQuadrado} />{nomeDestino&&<small className={style.nomeDestino}>{nomeDestino}</small>}</span>
      <span className={style.seta} ref={arrow} aria-hidden="true"><span ref={moto} className={style.motoOrientada}><Image src="/mapa-entregas/moto.svg" width={52} height={52} alt="" unoptimized /></span></span>
      <a className={style.credito} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
      {solto && <button className={style.centro} type="button" aria-label="Recentralizar na rota" onClick={() => driver.current?.centralizar()}>{telaCheia ? <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="m12 7 4 9-4-2-4 2Z" /></svg> : "Centralizar"}</button>}
      {problema && <button className={style.falha} type="button" onClick={() => driver.current?.tentar()}>Recarregar mapa</button>}
    </div>
    {rotaIndisponivel && <p className={style.rodape} role="status">Não encontrei um caminho pelas ruas para esse ponto. Siga pelo endereço do pedido.</p>}
    {!telaCheia && restante !== null && <p className={style.rodape}>{restante.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} km de rota mapeada</p>}
  </section>
}
