'use client'
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { caminhoLinha } from './linhaDados'
import styles from './grafico-linha.module.css'

type Serie = { titulo: string; cor?: 'roxo' | 'azul' | 'laranja'; valores: number[] }
type Amostra = { rotulo: string; detalhe?: string; x?: number; manual?: boolean }
type Props = { titulo: string; amostras: Amostra[]; series: Serie[]; limite?: number; percentual?: boolean; referencias?: number[]; tema?: 'escuro' }

const formato = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

export default function GraficoLinha({ titulo, amostras, series, limite, percentual, referencias = [], tema }: Props) {
  const id = useId()
  const no = useRef<HTMLDivElement>(null)
  const [largura, setLargura] = useState(360)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const el = no.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setLargura(Math.round(entry.contentRect.width))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const ativo = hover !== null && hover < amostras.length ? hover : null
  const altura = largura < 410 ? 184 : 226
  const esquerda = 42, direita = largura - 21, topo = 24, base = altura - 28
  const maior = Math.max(1, ...series.flatMap(s => s.valores))
  const passoBruto = maior / 4
  const escala = 10 ** Math.floor(Math.log10(passoBruto))
  const passo = Math.max(1, ([1, 2, 2.5, 5, 10].find(t => t * escala >= passoBruto) ?? 10) * escala)
  const max = limite ?? Math.ceil(maior / passo) * passo
  const marcas = limite ? [0, max / 4, max / 2, max * .75, max] : Array.from({length: Math.round(max / passo) + 1}, (_, i) => i * passo)
  const y = (value: number) => base - (base - topo) * Math.max(0, Math.min(value, max)) / max
  const xInicial = amostras[0]?.x ?? 0
  const xFinal = amostras.at(-1)?.x ?? amostras.length - 1
  const xs = amostras.map((a, i) => amostras.length === 1 ? (esquerda + direita) / 2 : esquerda + (direita - esquerda) * (xFinal > xInicial ? ((a.x ?? i) - xInicial) / (xFinal - xInicial) : i / (amostras.length - 1)))
  const rotulos = new Set<number>()
  const qtdRotulos = Math.min(amostras.length, largura < 410 ? 4 : 7)
  for (let i = 0; i < qtdRotulos; i++) rotulos.add(qtdRotulos <= 1 ? 0 : Math.round(i * (amostras.length - 1) / (qtdRotulos - 1)))
  const valor = (v: number) => formato.format(v) + (percentual ? '%' : '')
  const selecionar = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const pos = (e.clientX - box.left) / box.width * largura
    if (!xs.length) return
    setHover(xs.reduce((melhor, atual, i) => Math.abs(atual - pos) < Math.abs(xs[melhor] - pos) ? i : melhor, 0))
  }
  return <div className={styles.chart} data-tema={tema}>
    <ul className={styles.legenda} aria-label="Séries do gráfico">
      {series.map((s,i) => <li key={s.titulo} data-cor={s.cor ?? (i ? 'azul' : 'roxo')}><i aria-hidden="true"/>{s.titulo}</li>)}
    </ul>
    <div ref={no} className={styles.plot} tabIndex={0} role="group" aria-label={`${titulo}. Use as setas para consultar os valores.`}
      onFocus={() => setHover(v => v ?? 0)} onBlur={() => setHover(null)}
      onKeyDown={e => {
        if (e.key === 'Escape') { setHover(null); return }
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
        e.preventDefault()
        setHover(v => e.key === 'Home' ? 0 : e.key === 'End' ? amostras.length - 1 : Math.max(0, Math.min(amostras.length - 1, (v ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1))))
      }}>
      <svg viewBox={`0 0 ${largura} ${altura}`} aria-hidden="true"
        onPointerMove={e => { if (e.pointerType !== 'touch') selecionar(e) }} onPointerDown={selecionar}
        onPointerLeave={e => { if (e.pointerType !== 'touch') setHover(null) }}>
        <defs>
          {series.map((s,i) => <linearGradient key={s.titulo} id={`${id}-area-${i}`} x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox" data-cor={s.cor ?? (i ? 'azul' : 'roxo')}>
            <stop offset="0%" stopColor="var(--curva)" stopOpacity=".34"/><stop offset="100%" stopColor="var(--curva)" stopOpacity="0"/>
          </linearGradient>)}
        </defs>
        {marcas.map(m => <g key={m}><line className={styles.grade} x1={esquerda} x2={direita} y1={y(m)} y2={y(m)}/><text className={styles.eixo} x={esquerda - 7} y={y(m) + 4} textAnchor="end">{valor(m)}</text></g>)}
        {xs.map((x,i) => rotulos.has(i) && <g key={i}><line className={styles.grade} x1={x} x2={x} y1={topo} y2={base}/><text x={x} y={altura - 7} className={styles.eixo} textAnchor="middle">{amostras[i].rotulo}</text></g>)}
        {referencias.map((v,i) => <g key={v}><line className={styles.referencia} strokeDasharray="4 4" x1={esquerda} x2={direita} y1={y(v)} y2={y(v)}/><text x={direita - 3} y={topo + 10 + i * 12} textAnchor="end" className={styles.eixo}>{valor(v)}</text></g>)}
        {series.map((s,i) => {
          const pontos = xs.map((x,j) => ({ x, y: y(s.valores[j]) }))
          const d = caminhoLinha(pontos)
          return <g key={s.titulo} data-cor={s.cor ?? (i ? 'azul' : 'roxo')}>
            {pontos.length > 1 && <path d={`${d} L${pontos.at(-1)!.x},${base} L${pontos[0].x},${base} Z`} fill={`url(#${id}-area-${i})`}/>}
            <path d={d} className={styles.curva}/>
            {pontos.map((p,j) => (pontos.length === 1 || amostras[j].manual) && <circle key={j} cx={p.x} cy={p.y} r="3.5" className={styles.ponto} data-manual={amostras[j].manual}/>)}
          </g>
        })}
        {ativo !== null && <g><line className={styles.cursor} x1={xs[ativo]} x2={xs[ativo]} y1={topo} y2={base}/>
          {series.map((s,i) => <circle key={s.titulo} data-cor={s.cor ?? (i ? 'azul' : 'roxo')} className={styles.ponto} cx={xs[ativo]} cy={y(s.valores[ativo])} r="5"/>)}
        </g>}
      </svg>
      {ativo !== null && <div className={styles.balao} style={{left: Math.max(0, Math.min(largura - 178, xs[ativo] - 80))}} role="status">
        <small>{amostras[ativo].detalhe ?? amostras[ativo].rotulo}</small>
        {series.map(s => <div key={s.titulo}><span>{s.titulo}</span><strong>{valor(s.valores[ativo])}</strong></div>)}
      </div>}
    </div>
  </div>
}
