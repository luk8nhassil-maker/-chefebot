'use client'
import { useEffect, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import type { Map as LeafletMap, Marker } from 'leaflet'
import {
  CENTRO_AREA_PIZZARIA,
  LIMITES_PONTO_PIZZARIA,
  mesmoPonto,
  moverPonto,
  pontoPizzariaValido,
  pontoSalvoDaConfig,
  type PontoPizzaria as Ponto,
} from './pontoPizzaria'

// Um pino só (Lucas, 2027-01-01): o botão "Usar minha localização"
// usa o MESMO ícone que está dentro do mapa — mesma cor, borda,
// forma girada, sombra e pontinho branco, vindos desta fonte única.
const PINO_MAPA = {
  cor: '#d92323',
  borda: '3px solid #ffffff',
  raio: '50% 50% 50% 0',
  sombra: '0 3px 8px rgba(0,0,0,.45)',
  ponto: '#ffffff',
}

// Marcar o ponto da pizzaria uma vez (Lucas, 2027-01-01): o pino já
// nasce fixo no centro do mapa ao abrir, para o atendente só arrastar,
// tocar no lugar certo ou ajustar nas setinhas dentro do mapa e salvar.
// Sem ponto salvo, o pino do centro é só o ponto de partida visual:
// nada é salvo sozinho; salvar continua sendo o toque explícito dela.
export default function PontoPizzaria({
  config,
  onSalvo,
  previaFicticia = false,
}: {
  config: { enderecoLat?: number; enderecoLng?: number }
  onSalvo: (ponto: { enderecoLat: number; enderecoLng: number }) => void
  // Prévia fictícia local/dev: salvar só finge na tela, nunca chama a API.
  previaFicticia?: boolean
}) {
  const salvo = pontoSalvoDaConfig(config)
  const [rascunho, setRascunho] = useState<Ponto | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [localizando, setLocalizando] = useState(false)
  const [mapaErro, setMapaErro] = useState(false)
  const [mensagem, setMensagem] = useState<{ ok: boolean; texto: string } | null>(null)

  // Pino já fixo no centro ao abrir (Lucas): sem ponto salvo, o centro
  // da área é só onde o pino começa — rascunho/salvar só nascem quando
  // a atendente mexe (arrastar, tocar, setinhas ou localização).
  const exibido = rascunho ?? salvo ?? CENTRO_AREA_PIZZARIA
  const alterado = !!rascunho && !mesmoPonto(rascunho, salvo)

  const mapaElRef = useRef<HTMLDivElement | null>(null)
  const mapaRef = useRef<LeafletMap | null>(null)
  const marcadorRef = useRef<Marker | null>(null)
  const leafletRef = useRef<typeof import('leaflet') | null>(null)
  const salvoInicialRef = useRef(salvo)
  const salvoAnteriorRef = useRef(salvo)
  const exibidoRef = useRef(exibido)
  exibidoRef.current = exibido

  function escolher(ponto: Ponto) {
    if (!pontoPizzariaValido(ponto)) {
      setMensagem({ ok: false, texto: 'Esse ponto fica fora da área da cidade. Toque dentro do mapa.' })
      return
    }
    setMensagem(null)
    setRascunho({ lat: ponto.lat, lng: ponto.lng })
  }

  // Mapa uma vez só. Ao abrir, o pino já está fixo no centro: no ponto
  // salvo, se houver; senão, no centro da área da cidade.
  useEffect(() => {
    let ativo = true
    import('leaflet')
      .then(L => {
        if (!ativo || !mapaElRef.current || mapaRef.current) return
        leafletRef.current = L
        const inicial = salvoInicialRef.current
        const mapa = L.map(mapaElRef.current, {
          scrollWheelZoom: false,
          minZoom: 13,
          maxZoom: 19,
          maxBounds: L.latLngBounds(
            [LIMITES_PONTO_PIZZARIA.latMin, LIMITES_PONTO_PIZZARIA.lngMin],
            [LIMITES_PONTO_PIZZARIA.latMax, LIMITES_PONTO_PIZZARIA.lngMax],
          ),
          maxBoundsViscosity: 1,
          attributionControl: true,
        }).setView(inicial ? [inicial.lat, inicial.lng] : [CENTRO_AREA_PIZZARIA.lat, CENTRO_AREA_PIZZARIA.lng], inicial ? 17 : 14)
        mapa.attributionControl.setPrefix(false)
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(mapa)
        mapa.on('click', e => escolher({ lat: e.latlng.lat, lng: e.latlng.lng }))
        mapaRef.current = mapa
        // Pino já fixo no centro ao abrir: salvo, rascunho ou centro da
        // área — entra agora, sem esperar toque nenhum.
        criarOuMoverMarcador(exibidoRef.current)
      })
      .catch(() => { if (ativo) setMapaErro(true) })
    return () => {
      ativo = false
      mapaRef.current?.remove()
      mapaRef.current = null
      marcadorRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function criarOuMoverMarcador(ponto: Ponto) {
    const L = leafletRef.current
    const mapa = mapaRef.current
    if (!L || !mapa) return
    if (!marcadorRef.current) {
      const icone = L.divIcon({
        className: '',
        iconSize: [38, 38],
        iconAnchor: [19, 36],
        html: `<div aria-hidden="true" style="width:32px;height:32px;margin:3px;background:${PINO_MAPA.cor};border:${PINO_MAPA.borda};border-radius:${PINO_MAPA.raio};transform:rotate(-45deg);box-shadow:${PINO_MAPA.sombra};display:flex;align-items:center;justify-content:center"><span style="width:11px;height:11px;background:${PINO_MAPA.ponto};border-radius:50%"></span></div>`,
      })
      const marcador = L.marker([ponto.lat, ponto.lng], {
        icon: icone,
        draggable: true,
        keyboard: true,
        title: 'Ponto da pizzaria. Arraste para ajustar.',
      }).addTo(mapa)
      marcador.on('dragend', () => {
        const p = marcador.getLatLng()
        escolher({ lat: p.lat, lng: p.lng })
      })
      marcadorRef.current = marcador
    } else {
      const atual = marcadorRef.current.getLatLng()
      if (Math.abs(atual.lat - ponto.lat) > 0.000001 || Math.abs(atual.lng - ponto.lng) > 0.000001) {
        marcadorRef.current.setLatLng([ponto.lat, ponto.lng])
      }
    }
  }

  useEffect(() => {
    criarOuMoverMarcador(exibido)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exibido?.lat, exibido?.lng])

  // Ponto salvo trocou por fora (outra tela/atendente): recentra sem
  // atropelar um rascunho que este atendente esteja ajustando.
  useEffect(() => {
    const anterior = salvoAnteriorRef.current
    salvoAnteriorRef.current = salvo
    if (!rascunho && salvo && !mesmoPonto(anterior, salvo) && mapaRef.current) {
      mapaRef.current.panTo([salvo.lat, salvo.lng])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salvo?.lat, salvo?.lng])

  function usarMinhaLocalizacao() {
    if (!('geolocation' in navigator)) {
      setMensagem({ ok: false, texto: 'Este aparelho não mostra a localização. Toque no mapa onde fica a pizzaria.' })
      return
    }
    setLocalizando(true)
    navigator.geolocation.getCurrentPosition(
      pos => {
        setLocalizando(false)
        const ponto = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        if (!pontoPizzariaValido(ponto)) {
          setMensagem({ ok: false, texto: 'Você não está na área da pizzaria agora. Toque no mapa onde ela fica.' })
          return
        }
        escolher(ponto)
        mapaRef.current?.setView([ponto.lat, ponto.lng], Math.max(mapaRef.current.getZoom(), 17))
      },
      () => {
        setLocalizando(false)
        setMensagem({ ok: false, texto: 'Não consegui pegar sua localização. Toque no mapa onde fica a pizzaria.' })
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  async function salvarPonto() {
    if (!rascunho || salvando) return
    if (!pontoPizzariaValido(rascunho)) {
      setMensagem({ ok: false, texto: 'Esse ponto fica fora da área da cidade. Toque dentro do mapa.' })
      return
    }
    if (previaFicticia) {
      onSalvo({ enderecoLat: rascunho.lat, enderecoLng: rascunho.lng })
      setRascunho(null)
      setMensagem(null) // trava interna: ponto só nesta tela, sem aviso
      return
    }
    setSalvando(true)
    setMensagem(null)
    try {
      // Relê o que está salvo antes de gravar: salvar o ponto nunca
      // apaga nome, WhatsApp, Pix ou horário, nem grava edição que o
      // atendente ainda não salvou nos outros campos desta tela.
      const leitura = await fetch('/api/configuracoes')
      if (!leitura.ok) throw new Error('leitura')
      const atual = await leitura.json()
      const res = await fetch('/api/configuracoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...atual,
          horaAbertura: undefined,
          minutoAbertura: undefined,
          horaFechamento: undefined,
          minutoFechamento: undefined,
          horariosSemana: undefined,
          diasDiferentes: undefined,
          enderecoLat: rascunho.lat,
          enderecoLng: rascunho.lng,
        }),
      })
      const dados = await res.json().catch(() => null)
      const gravado = dados?.config ? pontoSalvoDaConfig(dados.config) : null
      if (!res.ok || !mesmoPonto(gravado, rascunho)) throw new Error('gravacao')
      onSalvo({ enderecoLat: rascunho.lat, enderecoLng: rascunho.lng })
      setRascunho(null)
      setMensagem({ ok: true, texto: 'Ponto salvo ✓' })
    } catch {
      setMensagem({ ok: false, texto: 'Não consegui salvar o ponto. Confira a internet e tente de novo.' })
    }
    setSalvando(false)
  }

  const btnSecundario: React.CSSProperties = {
    minHeight: 48, borderRadius: 12, border: '1px solid var(--border)',
    background: 'var(--background)', color: 'var(--foreground)',
    fontWeight: 800, fontSize: 13, cursor: 'pointer', padding: '10px 12px',
    fontFamily: "'Archivo', sans-serif",
  }
  // Setinhas do ajuste fino dentro do mapa, parte inferior (Lucas):
  // menores para caber, sólidas e clean, sem vidro. Todas iguais —
  // mesmo desenho e mesma espessura, só muda a direção (giro).
  const btnSeta: React.CSSProperties = {
    width: 36, height: 36, minWidth: 36, minHeight: 36, padding: 0,
    borderRadius: 10, border: '1px solid var(--border)',
    background: 'var(--background)', color: 'var(--foreground)',
    cursor: 'pointer', display: 'inline-flex', alignItems: 'center',
    justifyContent: 'center', boxShadow: '0 2px 6px rgba(0,0,0,.18)',
    fontFamily: "'Archivo', sans-serif",
  }
  const seta = (graus: number) => (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${graus}deg)`, flexShrink: 0 }}>
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  )
  const passo = 0.00009 // ~10 metros
  const moverComSeta = (e: React.MouseEvent, dLat: number, dLng: number) => {
    // A setinha fica sobre o mapa: tocar nela não pode virar toque no mapa.
    e.stopPropagation()
    escolher(moverPonto(exibido, dLat, dLng))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 900, color: 'var(--foreground)', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
          Ponto da pizzaria
        </span>
        <span
          style={{
            fontSize: 11, fontWeight: 900, borderRadius: 20, padding: '4px 10px',
            background: alterado ? '#b45309' : salvo ? '#15803d' : 'var(--surface-secondary)',
            color: alterado || salvo ? '#ffffff' : 'var(--foreground)',
          }}
        >
          {alterado ? 'Não salvo' : salvo ? 'Salvo ✓' : 'Sem ponto'}
        </span>
      </div>


      {mapaErro ? (
        <p role="alert" style={{ margin: 0, color: 'var(--danger)', fontSize: 13, fontWeight: 800, lineHeight: 1.5 }}>
          O mapa não carregou. Confira a internet e recarregue a página.
        </p>
      ) : (
        <div style={{ position: 'relative', height: 320, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--border)', background: 'var(--surface-secondary)' }}>
          <div
            ref={mapaElRef}
            role="application"
            aria-label="Mapa para marcar o ponto da pizzaria"
            style={{ position: 'absolute', inset: 0, zIndex: 0 }}
          />
          {/* Ajuste fino dentro do mapa, parte inferior (Lucas): setinhas
              menores para caber, todas iguais, só muda a direção. */}
          <div
            role="group"
            aria-label="Ajuste fino do ponto"
            style={{
              position: 'absolute', left: 10, bottom: 10, zIndex: 1000,
              display: 'grid', gridTemplateColumns: '36px 36px 36px',
              gridTemplateRows: '36px 36px', gap: 4,
            }}
            onMouseDown={e => e.stopPropagation()}
            onTouchStart={e => e.stopPropagation()}
            onDoubleClick={e => e.stopPropagation()}
          >
            <span />
            <button type="button" aria-label="Mover pino para o norte" style={btnSeta} onClick={e => moverComSeta(e, passo, 0)}>{seta(0)}</button>
            <span />
            <button type="button" aria-label="Mover pino para o oeste" style={btnSeta} onClick={e => moverComSeta(e, 0, -passo)}>{seta(-90)}</button>
            <button type="button" aria-label="Mover pino para o sul" style={btnSeta} onClick={e => moverComSeta(e, -passo, 0)}>{seta(180)}</button>
            <button type="button" aria-label="Mover pino para o leste" style={btnSeta} onClick={e => moverComSeta(e, 0, passo)}>{seta(90)}</button>
          </div>
        </div>
      )}


      {alterado && salvo && (
        <button type="button" style={{ ...btnSecundario, alignSelf: 'flex-start' }} onClick={() => { setRascunho(null); setMensagem(null) }}>
          Voltar ao ponto salvo
        </button>
      )}

      {/* Um botão abaixo do outro (Lucas): Usar minha localização, depois Salvar. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button type="button" style={{ ...btnSecundario, width: '100%', minHeight: 52, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 9 }} onClick={usarMinhaLocalizacao} disabled={localizando}>
          <span aria-hidden="true" style={{ width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <span style={{ width: 32, height: 32, background: PINO_MAPA.cor, border: PINO_MAPA.borda, borderRadius: PINO_MAPA.raio, transform: 'scale(0.84) rotate(-45deg)', boxShadow: PINO_MAPA.sombra, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <span style={{ width: 11, height: 11, background: PINO_MAPA.ponto, borderRadius: '50%' }} />
            </span>
          </span>
          {localizando ? 'Pegando localização...' : 'Usar minha localização'}
        </button>
        <button
          type="button"
          onClick={salvarPonto}
          disabled={!alterado || salvando}
          style={{
            width: '100%', minHeight: 52, borderRadius: 12, border: 'none',
            background: alterado && !salvando ? 'var(--primary)' : 'var(--surface-secondary)',
            color: alterado && !salvando ? 'var(--primary-foreground)' : 'var(--foreground-secondary)',
            fontWeight: 900, fontSize: 15, cursor: alterado && !salvando ? 'pointer' : 'not-allowed',
            fontFamily: "'Archivo', sans-serif", padding: '10px 12px',
          }}
        >
          {salvando ? 'Salvando...' : salvo ? 'Salvar novo ponto' : 'Salvar ponto da pizzaria'}
        </button>
      </div>

      {mensagem && (
        <p
          role={mensagem.ok ? 'status' : 'alert'}
          aria-live="polite"
          style={{ margin: 0, textAlign: 'center', fontWeight: 800, fontSize: 13, color: mensagem.ok ? 'var(--success, #15803d)' : 'var(--danger)' }}
        >
          {mensagem.texto}
        </p>
      )}
    </div>
  )
}
