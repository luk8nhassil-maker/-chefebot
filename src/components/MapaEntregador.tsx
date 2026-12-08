'use client'

import { useEffect, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import type { CircleMarker, Map, Marker, Polyline } from 'leaflet'
import type { LocalizacaoPublica } from '@/types/entregador'
import { metrosEntrePontos, obterCalculadorDeRota, type PontoEntrega } from '@/lib/trajetoEntrega'

import noite from './mapaNoturno.module.css'
import { edificiosAltoAlegre } from '@/lib/mapaEdificiosAltoAlegre'
import { movimentoRastreioCliente } from './movimentoRastreioCliente'

interface Props {
  localizacao: LocalizacaoPublica
  animarRastreio?: boolean
  modo?: 'entrega' | 'pino'
  onMapaVisivel?: () => void
  rotaTracejada?: boolean
  onConfirmarDestino?: (ponto: PontoEntrega) => void
}

export default function MapaEntregador({ localizacao, animarRastreio = false, modo = 'entrega', onMapaVisivel, rotaTracejada = false, onConfirmarDestino }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const renderizar = useRef<((p: LocalizacaoPublica) => void) | null>(null)
  const ultimo = useRef(localizacao)
  const [descricao, setDescricao] = useState('')
  const [marcando, setMarcando] = useState(false)
  const [pinoRascunho, setPinoRascunho] = useState<PontoEntrega | null>(null)
  const [mapaPronto, setMapaPronto] = useState(false)
  const modoMarcar = Boolean(onConfirmarDestino) && marcando
  const escolherCentro = useRef<(() => void) | null>(null)
  const desenharRascunho = useRef<((p: PontoEntrega | null) => void) | null>(null)

  useEffect(() => { desenharRascunho.current?.(pinoRascunho) }, [pinoRascunho])

  useEffect(() => {
    ultimo.current = localizacao
    renderizar.current?.(localizacao)
  }, [localizacao])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let ativo = true, mapa: Map | undefined, marker: Marker | undefined, destinoMarker: CircleMarker | undefined, linha: Polyline | undefined
    let rascunhoMarker: CircleMarker | undefined
    const animar = animarRastreio && modo === 'entrega' && !modoMarcar
    let via: PontoEntrega[] = []
    let graus = 0
    const movimento = animar ? movimentoRastreioCliente({
      desenhar: ({ ponto, rumo }) => {
        marker?.setLatLng([ponto.lat, ponto.lng])
        const el = marker?.getElement()
        if (!el) return
        el.style.visibility = ''
        const seta = el.querySelector<HTMLElement>('[data-seta-rastreio]')
        if (seta && rumo !== null) {
          graus += (rumo - graus % 360 + 540) % 360 - 180
          if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) seta.style.transition = 'none'
          else seta.style.transition = 'transform 180ms linear'
          seta.style.transform = `rotate(${graus}deg)`
        }
      },
      ocultar: () => { const el = marker?.getElement(); if (el) el.style.visibility = 'hidden' },
      reduzido: () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
      visivel: () => document.visibilityState === 'visible',
      agora: Date.now,
      quadro: cb => window.requestAnimationFrame(cb),
      cancelarQuadro: id => window.cancelAnimationFrame(id),
    }) : undefined
    const pausarOculto = () => { if (document.visibilityState !== 'visible') movimento?.suspender() }
    if (movimento) document.addEventListener('visibilitychange', pausarOculto)
    let consulta = 0, calculado: { origem: PontoEntrega; destino: PontoEntrega; em: number } | undefined

    import('leaflet').then(L => {
      if (!ativo) return
      const inicial = ultimo.current
      mapa = L.map(container).setView([inicial.lat, inicial.lng], modo === 'pino' ? 17 : 16)
      const opcoesMapa = {
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
        // O servidor comunitário identifica o site pela origem, sem caminho,
        // query de pedido ou token. O cache padrão do navegador permanece.
        referrerPolicy: 'strict-origin' as const,
      }
      const ruas = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', opcoesMapa)
      if (modo === 'pino' && onMapaVisivel) ruas.once('tileload', () => { if (ativo) onMapaVisivel() })
      ruas.addTo(mapa)
      for (const [, aneis] of edificiosAltoAlegre) {
        L.polygon(aneis, { className: noite.edificios, color: '#879cad', weight: 1,
          fillColor: '#475c75', fillOpacity: .62, interactive: false }).addTo(mapa)
      }
      setMapaPronto(true)
      if (modoMarcar) {
        mapa.on('click', (evento) => setPinoRascunho({ lat: evento.latlng.lat, lng: evento.latlng.lng }))
        escolherCentro.current = () => {
          const centro = mapa?.getCenter()
          if (centro) setPinoRascunho({ lat: centro.lat, lng: centro.lng })
        }
        desenharRascunho.current = p => {
          if (!mapa) return
          if (!p) { rascunhoMarker?.remove(); rascunhoMarker = undefined; return }
          if (!rascunhoMarker) rascunhoMarker = L.circleMarker([p.lat, p.lng], {
            color: '#211600', fillColor: '#ffcf33', fillOpacity: 1, radius: 9,
          }).addTo(mapa)
          else rascunhoMarker.setLatLng([p.lat, p.lng])
        }
      }
      const icone = L.divIcon({
        html: modo === 'pino' ? '<div style="font-size:27px;line-height:1;">📍</div>' : movimento ? '<div data-seta-rastreio style="display:grid;place-items:center;width:32px;height:32px;border:2px solid white;border-radius:50%" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24"><path fill="white" d="M12 3l8 17-8-4-8 4z"/></svg></div>' : '<div style="font-size:27px;line-height:1;">🛵</div>',
        className: '',
        iconSize: [32, 32],
        iconAnchor: modo === 'pino' ? [16, 28] : [16, 16],
      })
      marker = L.marker([inicial.lat, inicial.lng], { icon: icone }).addTo(mapa)

      renderizar.current = p => {
        if (!ativo || !mapa) return
        const d = p.destino
        const mesmoDestino = d && calculado && d.lat === calculado.destino.lat && d.lng === calculado.destino.lng
        if (movimento) movimento.mover(p, mesmoDestino ? via : [])
        else marker?.setLatLng([p.lat, p.lng])
        if (modo === 'pino' || !d) {
          consulta++
          calculado = undefined
          via = []
          linha?.remove(); linha = undefined
          destinoMarker?.remove(); destinoMarker = undefined
          if (modo === 'entrega' && !modoMarcar) { mapa.panTo([p.lat,p.lng]); setDescricao('') }
          return
        }
        if (!destinoMarker) destinoMarker = L.circleMarker([d.lat,d.lng], { color: '#192330', fillColor: '#ffcf33', fillOpacity: 1, radius: 7 }).addTo(mapa)
        else destinoMarker.setLatLng([d.lat,d.lng])
        const mudouDestino = !calculado || d.lat !== calculado.destino.lat || d.lng !== calculado.destino.lng
        if (!mudouDestino && calculado && (p.timestamp - calculado.em < 8000 || metrosEntrePontos(p, calculado.origem) < 20)) return
        if (mudouDestino) { linha?.remove(); linha = undefined; via = []; }
        if (mudouDestino || !mapa.getBounds().pad(-0.12).contains([p.lat,p.lng])) mapa.fitBounds([[p.lat,p.lng],[d.lat,d.lng]], { padding: [28,28], maxZoom: 17 });
        calculado = { origem: p, destino: d, em: p.timestamp }
        const seq = ++consulta
        obterCalculadorDeRota().then(resolver => {
          if (!ativo || seq !== consulta || !mapa) return
          const trajeto = resolver(p, d)
          linha?.remove(); linha = undefined
          via = trajeto?.shape.map(([lng,lat]) => ({ lat, lng })) ?? []
          if (!trajeto) { setDescricao('Sem trajeto mapeado neste trecho.'); return }
          linha = L.polyline(trajeto.shape.map(([lng,lat]) => [lat,lng]), { className: noite.rota, color: '#59ddff', weight: 5, opacity: .96, ...(rotaTracejada ? { dashArray: '12 10' } : {}) }).addTo(mapa)
          setDescricao(`Trajeto pelo mapa · ${trajeto.km.toLocaleString('pt-BR')} km`)
        }).catch(() => { if (ativo && seq === consulta) { linha?.remove(); linha = undefined; setDescricao('Trajeto indisponível.'); calculado = undefined; via = []; } })
      }
      renderizar.current(ultimo.current)
    }).catch(() => { if (ativo) setDescricao('Mapa indisponível. Use o endereço digitado.'); })

    return () => {
      ativo = false
      renderizar.current = null
      escolherCentro.current = null
      desenharRascunho.current = null
      movimento?.destruir()
      document.removeEventListener('visibilitychange', pausarOculto)
      mapa?.remove()
    }
  }, [modo, onMapaVisivel, rotaTracejada, modoMarcar, animarRastreio])

  return (
    <>
      {onConfirmarDestino && <div style={{ margin: '8px 0', display: 'grid', gap: 8 }}>
        {!marcando ? <button type="button" onClick={() => { setMapaPronto(false); setMarcando(true) }}
          style={{ minHeight: 44, border: '1px solid var(--border)', borderRadius: 10, background: 'var(--primary)', color: 'var(--primary-foreground)', fontWeight: 700 }}>Marcar destino no mapa</button>
          : <><p style={{ margin: 0 }}>Com a moto parada, toque no ponto da entrega no mapa. Confirme só se souber onde fica.</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" disabled={!mapaPronto} onClick={() => escolherCentro.current?.()}>Usar centro do mapa</button>
              <button type="button" disabled={!pinoRascunho} onClick={() => { if (pinoRascunho) onConfirmarDestino(pinoRascunho) }}>Confirmar destino</button>
              <button type="button" onClick={() => { setPinoRascunho(null); setMarcando(false) }}>Cancelar</button>
            </div>
          </>}
      </div>}
      <div ref={containerRef} className={`${noite.superficie} ${noite.fundo} ${noite.raster}`} aria-label={modo === 'pino' ? 'Prévia do ponto de entrega' : 'Mapa da entrega'} style={{ height: modo === 'pino' ? '210px' : '45vh', width: '100%', borderRadius: modo === 'pino' ? 12 : 0 }} />
      {descricao && <p role="status" style={{ margin: '6px 12px 12px', color: 'var(--foreground-secondary)', fontSize: 12 }}>{descricao}</p>}
    </>
  )
}
