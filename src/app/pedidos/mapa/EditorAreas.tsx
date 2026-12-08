"use client"

import { useEffect, useRef, useState, type PointerEvent } from "react"
import { MAX_PONTOS_AREA, projetarArea, recuperarPontoArea, type AreaMapa, type PontoArea, type RascunhoArea } from "@/lib/editorAreasMapa"
import styles from "./mapa.module.css"

const endpoint = "/api/atendimento/mapa"
const quadroInicial = { x: 197, y: 385, escala: 1 }
const serial = (points: PontoArea[]) => points.map(projetarArea).map(p => `${p.x},${p.y}`).join(" ")
type SessaoBairro = { bairro: string; points: PontoArea[]; revisao: number; salvoEm?: string }

export default function EditorAreas({ areas, base }: { areas: AreaMapa[]; base: number }) {
  const [bairro, setBairro] = useState("")
  const [sessao, setSessao] = useState<SessaoBairro | null>(null)
  const [quadro, setQuadro] = useState(quadroInicial)
  const [modo, setModo] = useState<"mover" | "inserir">("mover")
  const [indice, setIndice] = useState<number | null>(null)
  const [alterado, setAlterado] = useState(false)
  const [carregando, setCarregando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState("")
  const [status, setStatus] = useState("")
  const svg = useRef<SVGSVGElement>(null)
  const gesto = useRef<{ id: number; indice: number | null; x: number; y: number; escala: number } | null>(null)
  const ativo = areas.find(a => a.bairro === bairro)
  const points = sessao?.points ?? []
  const ponto = indice === null ? undefined : points[indice]
  const editavel = !!sessao && !carregando && !salvando
  const largura = 710 / quadro.escala
  const altura = 570 / quadro.escala

  useEffect(() => {
    if (!alterado) return
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = "" }
    window.addEventListener("beforeunload", avisar)
    return () => window.removeEventListener("beforeunload", avisar)
  }, [alterado])

  async function abrir(nome: string) {
    if (carregando || salvando) return
    if (alterado && !window.confirm("Descartar as alterações que ainda não foram salvas?")) return
    const area = areas.find(a => a.bairro === nome)
    setBairro(nome); setSessao(null); setAlterado(false); setIndice(null); setModo("mover"); setStatus(""); setErro("")
    if (!area) return
    if (area.points.length) {
      const coords = area.points.map(projetarArea)
      const xs = coords.map(p => p.x), ys = coords.map(p => p.y)
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
      setQuadro({ x: (minX + maxX) / 2, y: (minY + maxY) / 2,
        escala: Math.max(.35, Math.min(3, 575 / Math.max(1, maxX - minX), 465 / Math.max(1, maxY - minY))) })
    } else setQuadro(quadroInicial)
    setCarregando(true)
    try {
      const r = await fetch(`${endpoint}?bairro=${encodeURIComponent(nome)}`, { cache: "no-store", signal: AbortSignal.timeout(9000) })
      const v = await r.json() as { rascunho?: RascunhoArea | null; erro?: string }
      if (!r.ok) throw new Error(v.erro || "Não consegui abrir este bairro.")
      const draft = v.rascunho
      setSessao({ bairro: nome, points: draft?.points ?? area.points, revisao: draft?.revisao ?? 0, salvoEm: draft?.salvoEm })
      if (draft && draft.base !== base) setStatus("Rascunho da versão anterior do mapa. Confira o contorno antes de salvar.")
      if (!(draft?.points ?? area.points).length) setModo("inserir")
    } catch (e) {
      setErro(e instanceof Error && e.name === "Error" ? e.message : "Não consegui abrir este bairro. Tente de novo.")
    } finally { setCarregando(false) }
  }

  function editar(transformar: (p: PontoArea[]) => PontoArea[]) {
    if (!editavel) return
    setSessao(prev => prev && ({ ...prev, points: transformar(prev.points) }))
    setAlterado(true); setStatus(""); setErro("")
  }

  function inserirPonto(p: PontoArea) {
    if (!editavel || points.length >= MAX_PONTOS_AREA) return
    const pos = indice === null ? points.length : indice + 1
    editar(prev => [...prev.slice(0, pos), p, ...prev.slice(pos)])
    setIndice(pos)
  }

  function moverQuadro(dx: number, dy: number) {
    setQuadro(q => ({ ...q, x: Math.min(2400, Math.max(-2000, q.x + dx)), y: Math.min(2800, Math.max(-2000, q.y + dy)) }))
  }

  function coords(e: PointerEvent<SVGSVGElement>) {
    const inversa = svg.current?.getScreenCTM()?.inverse()
    if (!inversa) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inversa)
    return recuperarPontoArea(p.x, p.y)
  }

  function comecar(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || carregando || salvando) return
    const no = (e.target as Element).closest("[data-vertice]")
    const vertice = no ? Number(no.getAttribute("data-vertice")) : null
    if (vertice !== null) setIndice(vertice)
    if (vertice === null && editavel && modo === "inserir") {
      const p = coords(e)
      if (p) inserirPonto(p)
      return
    }
    const escala = svg.current?.getScreenCTM()?.a || 1
    gesto.current = { id: e.pointerId, indice: vertice, x: e.clientX, y: e.clientY, escala }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  function mover(e: PointerEvent<SVGSVGElement>) {
    const g = gesto.current
    if (!g || g.id !== e.pointerId) return
    if (g.indice !== null) {
      const p = coords(e)
      if (p) editar(prev => prev.map((old, i) => i === g.indice ? p : old))
    } else {
      const dx = (e.clientX - g.x) / g.escala, dy = (e.clientY - g.y) / g.escala
      moverQuadro(-dx, -dy)
    }
    g.x = e.clientX; g.y = e.clientY
  }

  async function salvar() {
    if (!sessao || !editavel || !alterado || points.length < 3) return
    setSalvando(true); setErro(""); setStatus("")
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10000), body: JSON.stringify({ ...sessao, base }) })
      const v = await r.json() as { rascunho?: RascunhoArea; erro?: string }
      if (!r.ok || !v.rascunho) throw new Error(v.erro || "Não consegui salvar o rascunho.")
      setSessao({ bairro, points: v.rascunho.points, revisao: v.rascunho.revisao, salvoEm: v.rascunho.salvoEm })
      setAlterado(false); setStatus("Rascunho salvo. O mapa dos clientes não mudou.")
    } catch (e) {
      setErro(e instanceof Error && e.name === "Error" ? e.message : "Não confirmei o salvamento. Confira a versão salva antes de repetir.")
    } finally { setSalvando(false) }
  }

  return (
    <section className={styles.editor} aria-label="Editor de limites dos bairros">
      <div className={styles.selecao}>
        <label htmlFor="bairro-mapa">Bairro</label>
        <select id="bairro-mapa" value={bairro} onChange={e => void abrir(e.target.value)} disabled={carregando || salvando}>
          <option value="">Escolha um bairro</option>
          {areas.map(a => <option key={a.bairro} value={a.bairro}>{a.bairro}{!a.points.length ? " · sem contorno na loja" : ""}</option>)}
        </select>
        {bairro && !carregando && <button type="button" disabled={salvando} onClick={() => void abrir(bairro)}>Reabrir versão salva</button>}
      </div>
      <div className={styles.quadro}>
        <svg ref={svg} className={styles.mapa} aria-label="Mapa dos limites de entrega. Use as setas para mover o mapa." tabIndex={0}
          onKeyDown={e => {
            const deslocamentos = { ArrowLeft: [-38, 0], ArrowRight: [38, 0], ArrowUp: [0, -38], ArrowDown: [0, 38] } as Record<string, number[]>
            const passo = deslocamentos[e.key]
            if (!passo) return
            e.preventDefault()
            moverQuadro(passo[0] / quadro.escala, passo[1] / quadro.escala)
          }}
          viewBox={`${quadro.x - largura / 2} ${quadro.y - altura / 2} ${largura} ${altura}`}
          onPointerDown={comecar} onPointerMove={mover}
          onPointerUp={() => { gesto.current = null }} onPointerCancel={() => { gesto.current = null }}
          onLostPointerCapture={() => { gesto.current = null }}>
          <image href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} pointerEvents="none" />
          {areas.filter(a => a.bairro !== bairro && a.points.length).map(a => <polygon key={a.bairro} points={serial(a.points)}
            fill="#77a3dc22" stroke="#9cb6da" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
          {ativo?.points.length ? <polygon points={serial(ativo.points)} fill="none" stroke="#fff" strokeDasharray="5 4"
            strokeWidth="1.5" vectorEffect="non-scaling-stroke" /> : null}
          {points.length >= 3 ? <polygon points={serial(points)} fill="#f6cb4b40" stroke="#ffd35f" strokeWidth="2" vectorEffect="non-scaling-stroke" /> :
            <polyline points={serial(points)} fill="none" stroke="#ffd35f" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          {points.map((p, i) => {
            const { x, y } = projetarArea(p)
            return <circle key={i} data-vertice={i} cx={x} cy={y} r={8 / quadro.escala} fill={i === indice ? "#fff" : "#ffd35f"}
              stroke="#382600" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          })}
        </svg>
        {modo === "inserir" && <span className={styles.mira} aria-hidden="true">+</span>}
        <div className={styles.zoom} aria-label="Zoom do mapa">
          <button type="button" aria-label="Aproximar mapa" onClick={() => setQuadro(q => ({ ...q, escala: Math.min(8, q.escala * 1.5) }))}>+</button>
          <button type="button" aria-label="Afastar mapa" onClick={() => setQuadro(q => ({ ...q, escala: Math.max(.32, q.escala / 1.5) }))}>−</button>
          <button type="button" onClick={() => setQuadro(quadroInicial)}>Centro</button>
        </div>
        <small className={styles.credito}>© OpenStreetMap</small>
      </div>
      <div className={styles.ferramentas}>
        <button type="button" disabled={!editavel} aria-pressed={modo === "mover"} onClick={() => setModo("mover")}>Mover mapa e pontos</button>
        <button type="button" disabled={!editavel || points.length >= MAX_PONTOS_AREA} aria-pressed={modo === "inserir"} onClick={() => setModo("inserir")}>Adicionar ponto</button>
        {modo === "inserir" && <button type="button" disabled={!editavel || points.length >= MAX_PONTOS_AREA}
          onClick={() => inserirPonto(recuperarPontoArea(quadro.x, quadro.y))}>Marcar centro</button>}
        <button type="button" disabled={!editavel || indice === null} onClick={() => {
          editar(prev => prev.filter((_, i) => i !== indice)); setIndice(null)
        }}>Remover ponto</button>
      </div>
      <p className={styles.dica}>
        {carregando ? "Carregando bairro…" : !sessao ? "Escolha o bairro para começar." : modo === "inserir"
          ? "Clique no mapa para adicionar um ponto. Para inserir entre dois, selecione primeiro o ponto anterior."
          : "Arraste os pontos amarelos para ajustar o limite. A linha branca indica o contorno atual da loja."}
      </p>
      {editavel && points.length > 0 && (
        <label className={styles.dica}>Ponto selecionado{" "}
          <select value={indice ?? ""} onChange={e => setIndice(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Nenhum</option>
            {points.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
          </select>
        </label>
      )}
      {ponto && <div className={styles.ferramentas} aria-label="Ajustar ponto com o teclado">
        {([{ label: "Norte", lat: .00004, lon: 0 }, { label: "Sul", lat: -.00004, lon: 0 },
          { label: "Oeste", lat: 0, lon: -.00004 }, { label: "Leste", lat: 0, lon: .00004 }]).map(dir =>
          <button key={dir.label} type="button" disabled={!editavel} onClick={() => editar(prev =>
            prev.map((p, i) => i === indice ? { lat: p.lat + dir.lat, lon: p.lon + dir.lon } : p))}>{dir.label}</button>)}
      </div>}
      <footer className={styles.rodape}>
        <button className={styles.salvar} type="button" disabled={!editavel || !alterado || points.length < 3} onClick={() => void salvar()}>
          {salvando ? "Salvando…" : "Salvar rascunho"}
        </button>
        <span>{alterado ? "Alterações não salvas" : sessao?.salvoEm ? "Rascunho salvo" : ""}</span>
      </footer>
      {erro && <p className={styles.erro} role="alert">{erro}</p>}
      {status && <p className={styles.dica} role="status">{status}</p>}
    </section>
  )
}
