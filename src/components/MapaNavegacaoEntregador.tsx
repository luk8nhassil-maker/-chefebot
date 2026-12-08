'use client'

import { useEffect, useRef, useState } from 'react'
import type { LocalizacaoPublica } from '@/types/entregador'
import { metrosEntrePontos, obterCalculadorDeRota, pontoNoRecorte, type PontoEntrega, type RotaEntrega } from '@/lib/trajetoEntrega'
import { mapaDestino, routeForwardBearing, rumoDeNavegacao, type Coordenada } from '@/lib/navegacao/mapa.mjs'
import { pilotGuidance, pilotVoice, type Manobra } from '@/lib/navegacao/orientacao.mjs'
import MapaEntregador from './MapaEntregador'
import type { ProgressoRotaEntregador } from './RotaPedidoEntregador'
import style from './MapaNavegacaoEntregador.module.css'
import noite from './mapaNoturno.module.css'
import { caminhoEdificios } from '@/lib/mapaEdificiosAltoAlegre'

export type PosicaoNavegacao = LocalizacaoPublica & {
  accuracy?: number
  heading?: number | null
  speed?: number | null
}
const ponto = ({ lat, lng }: { lat: number; lng: number }): Coordenada => ({ lat, lon: lng })
const semManobra = (title: string): Manobra => ({ title, detail: '' })

export default function MapaNavegacaoEntregador({ localizacao, onConfirmarDestino, telaCheia, onProgresso }: {
  localizacao: PosicaoNavegacao
  onConfirmarDestino?: (ponto: PontoEntrega) => void
  telaCheia?: boolean
  onProgresso?: (progresso: ProgressoRotaEntregador) => void
}) {
  if (!localizacao.destino || !pontoNoRecorte(localizacao) || !pontoNoRecorte(localizacao.destino)) {
    return <MapaEntregador localizacao={localizacao} rotaTracejada onConfirmarDestino={!localizacao.destino ? onConfirmarDestino : undefined} />
  }
  return <MapaNaRota localizacao={localizacao} telaCheia={telaCheia} onProgresso={onProgresso} />
}

function MapaNaRota({ localizacao, telaCheia, onProgresso }: { localizacao: PosicaoNavegacao; telaCheia?: boolean; onProgresso?: (progresso: ProgressoRotaEntregador) => void }) {
  const surface = useRef<HTMLDivElement>(null)
  const tiles = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLSpanElement>(null)
  const target = useRef<HTMLSpanElement>(null)
  const line = useRef<SVGPolylineElement>(null)
  const edificios = useRef<SVGPathElement>(null)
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
    const map = mapaDestino({
      surface: surface.current, tiles: tiles.current, liveMotion: true, continuous: true, smoothZoom: true,
      onChange() {}, onPan() { following = false; setSolto(true) },
      onCoverage(ok, settled) { if (ok || settled) setProblema(!ok) },
      onDraw(project, pos) {
        if (pos) at(arrow.current, project(pos))
        if (usedPosition?.destino) at(target.current, project(ponto(usedPosition.destino)))
        edificios.current?.setAttribute('d', caminhoEdificios((lat, lon) => project({lat, lon})))
        const points = shape.map(p => { const q = project(p); return q.x.toFixed(1) + ',' + q.y.toFixed(1) }).join(' ')
        line.current?.setAttribute('points', points)
        casing.current?.setAttribute('points', points)
      },
    })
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
      if (!p.destino || (usedPosition && p.timestamp < usedPosition.timestamp)) return
      usedPosition = p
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
        consulta = null; rota = null; shape = []; setRotaIndisponivel(true)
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
      clearTimeout(timer); voz.close(); map.destroy()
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
    <div ref={surface} className={`${style.mapa} ${noite.superficie} ${noite.fundo}`} tabIndex={0} role="region" aria-label="Mapa da entrega">
      <div className={`${style.tiles} ${noite.bloco}`} ref={tiles} aria-hidden="true" />
      <svg className={style.linha} aria-hidden="true"><path ref={edificios} fillRule="evenodd" className={noite.edificios} /><polyline ref={casing} stroke="var(--mapa-noite-contorno)" strokeWidth="10" strokeDasharray="14 11"/><polyline ref={line} className={noite.rota} stroke="var(--mapa-noite-rota)" strokeWidth="6" strokeDasharray="14 11"/></svg>
      <span className={style.pino} ref={target} aria-hidden="true">●</span>
      <span className={style.seta} ref={arrow} aria-hidden="true"><svg viewBox="0 0 32 32" width="31" height="31"><path d="M16 3 27 26l-11-5-11 5L16 3Z" fill="var(--mapa-noite-rota)" stroke="#132b49" strokeWidth="2.3" strokeLinejoin="round"/></svg></span>
      <a className={style.credito} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
      {solto && <button className={style.centro} type="button" aria-label="Recentralizar na rota" onClick={() => driver.current?.centralizar()}>{telaCheia ? <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="m12 7 4 9-4-2-4 2Z" /></svg> : "Centralizar"}</button>}
      {problema && <button className={style.falha} type="button" onClick={() => driver.current?.tentar()}>Recarregar mapa</button>}
    </div>
    {rotaIndisponivel && <p className={style.rodape} role="status">Não encontrei um caminho pelas ruas para esse ponto. Siga pelo endereço do pedido.</p>}
    {!telaCheia && restante !== null && <p className={style.rodape}>{restante.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} km de rota mapeada</p>}
  </section>
}
