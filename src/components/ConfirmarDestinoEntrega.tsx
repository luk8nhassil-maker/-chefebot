'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { fetchCliente } from '@/lib/clienteSessaoFront'
import { pontoNoRecorte, type AmostraGps } from '@/lib/trajetoEntrega'

const Mapa = dynamic(() => import('./MapaEntregador'), { ssr: false })
type Escolha = AmostraGps & { precisao: number }
type Props = { pedidoId: string; token: string | null }

export default function ConfirmarDestinoEntrega({ pedidoId, token }: Props) {
  const rota = `/api/destino-entrega?pedidoId=${encodeURIComponent(pedidoId)}`
  const [disponivel, setDisponivel] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [escolha, setEscolha] = useState<Escolha | null>(null)
  const [aviso, setAviso] = useState('')
  const [mapaVisivel, setMapaVisivel] = useState(false)
  const mostrarConfirmacao = useCallback(() => setMapaVisivel(true), [])
  const viva = useRef(false)
  const envio = useRef<AbortController | null>(null)

  useEffect(() => {
    viva.current = true
    const controller = new AbortController()
    fetchCliente(rota, { signal: controller.signal, cache: 'no-store', headers: token ? { 'X-Chefe-Pedido': token } : {} })
      .then(r => r.ok ? r.json() : null)
      .then(v => {
        if (!viva.current || controller.signal.aborted) return
        setDisponivel(v?.ok === true)
        setGuardado(v?.confirmado === true)
      })
      .catch(() => {})
    return () => { viva.current = false; controller.abort(); envio.current?.abort() }
  }, [rota, token])

  function mostrarPonto() {
    if (!navigator.geolocation || buscando || salvando) {
      if (!navigator.geolocation) setAviso('GPS indisponível. Seu endereço digitado continua valendo.')
      return
    }
    setAviso('')
    setBuscando(true)
    setMapaVisivel(false)
    navigator.geolocation.getCurrentPosition(p => {
      if (!viva.current) return
      setBuscando(false)
      const novo = { lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy, timestamp: p.timestamp }
      if (!pontoNoRecorte(novo) || !Number.isFinite(novo.precisao) || novo.precisao <= 0 || novo.precisao > 45) {
        setEscolha(null)
        setAviso('Não deu pra localizar com precisão. Seu endereço digitado continua valendo.')
        return
      }
      setEscolha(novo)
    }, () => {
      if (!viva.current) return
      setBuscando(false)
      setAviso('Não deu pra abrir o GPS. Seu endereço digitado continua valendo.')
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 })
  }

  async function salvar() {
    if (!escolha || !mapaVisivel || envio.current) return
    if (Date.now() - escolha.timestamp > 120_000) {
      setEscolha(null)
      setAviso('O ponto ficou antigo. Toque em Ver meu ponto pra conferir novamente.')
      return
    }
    const c = new AbortController()
    envio.current = c
    setSalvando(true)
    setAviso('')
    try {
      const r = await fetchCliente(rota, {
        method: 'POST', signal: c.signal, cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Chefe-Pedido': token } : {}) },
        body: JSON.stringify({ lat: escolha.lat, lng: escolha.lng, precisao: escolha.precisao, confirmado: true }),
      })
      const dados = await r.json().catch(() => null)
      if (viva.current && !c.signal.aborted && r.ok && dados?.confirmado === true) {
        setGuardado(true); setEscolha(null)
      } else if (viva.current && !c.signal.aborted) {
        setAviso(dados?.erro || 'Não consegui salvar. Seu endereço digitado continua valendo.')
      }
    } catch {
      if (viva.current && !c.signal.aborted) setAviso('Sem conexão. Seu endereço digitado continua valendo.')
    } finally {
      if (envio.current === c) envio.current = null
      if (viva.current && !c.signal.aborted) setSalvando(false)
    }
  }

  if (!disponivel) return null
  return (
    <section aria-label="Local da entrega" style={{ borderRadius: 14, background: 'var(--surface)', boxShadow: '0 5px 22px rgba(0,0,0,.07)', padding: 14, marginBottom: 16 }}>
      <p style={{ fontWeight: 800, margin: '0 0 5px' }}>{guardado ? 'Local confirmado' : 'Marcar o local da entrega'}</p>
      <p style={{ fontSize: 13, color: 'var(--foreground-secondary)', margin: '0 0 10px' }}>
        {guardado ? 'O local fica disponível na entrega. Seu endereço digitado não mudou.' : 'Opcional. Se você estiver no endereço, marque o ponto para ajudar o motoboy.'}
      </p>
      {!escolha && !guardado && <button type="button" className="btn" disabled={buscando} onClick={mostrarPonto}>{buscando ? 'Localizando…' : 'Ver meu ponto'}</button>}
      {escolha && (
        <>
          <Mapa modo="pino" localizacao={{ ...escolha, pedidoId }} onMapaVisivel={mostrarConfirmacao} />
          <p style={{ fontSize: 12, color: 'var(--foreground-secondary)' }}>Confira no mapa. Precisão aproximada: {Math.ceil(escolha.precisao)} m.</p>
          <button type="button" className="btn btn-primary" disabled={salvando || !mapaVisivel} onClick={salvar}>{salvando ? 'Salvando…' : 'Confirmar local da entrega'}</button>
          <button type="button" className="btn" disabled={salvando} onClick={() => { setEscolha(null); setAviso('') }}>Usar endereço digitado</button>
        </>
      )}
      {aviso && <p role="status" style={{ fontSize: 13 }}>{aviso}</p>}
    </section>
  )
}
