import type { CSSProperties, ReactNode } from 'react'
import styles from './cards-neon.module.css'

const fmt = new Intl.NumberFormat('pt-BR')
const valor = (n: number | null | undefined) => n == null ? '—' : fmt.format(n)
type Cor = 'ciano' | 'azul' | 'violeta' | 'neutro' | 'verde' | 'ambar' | 'vermelho'
type Fatia = { nome: string; numero: number | null; cor?: Cor }

export function IndicadoresNeon({ indicadores }: { indicadores: { titulo: string; numero?: number | null; detalhe: string; icone: ReactNode }[] }) {
  return <section className={styles.indicadores} aria-label="Indicadores">
    {indicadores.map(i => <article className={styles.indicador} key={i.titulo}>
      <span className={styles.icone} aria-hidden="true">{i.icone}</span>
      <h2>{i.titulo}</h2><strong>{valor(i.numero)}</strong><small>{i.detalhe}</small>
    </article>)}
  </section>
}

export function PizzaNeon({ fatias, centro, legenda, compacta = false, ocultarLegenda = false }: {
  fatias: Fatia[]; centro: string; legenda: string; compacta?: boolean; ocultarLegenda?:boolean
}) {
  const total = fatias.reduce((s,f) => s + Math.max(0, f.numero ?? 0), 0)
  const cores: Cor[] = ['ciano', 'azul', 'violeta']
  let usado = 0
  return <div className={styles.pizza} data-compacta={compacta}>
    <div className={styles.donut} role="img" aria-label={`${centro} ${legenda}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className={styles.trilho} cx="60" cy="60" r="45"/>
        {total > 0 && fatias.map((f,i) => {
          const proporcao = 100 * Math.max(0, f.numero ?? 0) / total
          const inicio = usado
          usado += proporcao
          return proporcao > 0 && <circle key={f.nome} cx="60" cy="60" r="45" pathLength="100" transform="rotate(-90 60 60)"
            className={styles.fatia} data-cor={f.cor ?? cores[i % cores.length]}
            strokeDasharray={`${proporcao} ${100 - proporcao}`} strokeDashoffset={-inicio}/>
        })}
      </svg>
      <div className={styles.centro} aria-hidden="true"><strong>{centro}</strong>{!compacta&&<span>{legenda}</span>}</div>
    </div>
    {!compacta&&!ocultarLegenda&&<dl className={styles.legenda}>{fatias.map((f,i)=><div key={f.nome} data-cor={f.cor ?? cores[i % cores.length]}>
      <dt><i aria-hidden="true"/>{f.nome}</dt><dd>{valor(f.numero)}</dd>
    </div>)}</dl>}
  </div>
}

export function BarrasNeon({ itens, base }: { itens: {nome:string;numero:number|null;icone:ReactNode;valorFormatado?:string}[]; base: number | null }) {
  return <ul className={styles.barras}>{itens.map(item => {
    const pct = base && item.numero != null ? Math.min(100, Math.max(0, item.numero * 100 / base)) : null
    return <li key={item.nome}>
      <span className={styles.icone} aria-hidden="true">{item.icone}</span>
      <div className={styles.preenchimento}><span>{item.nome}</span>
        <div className={styles.trilhoBarra} aria-hidden="true"><i style={{'--progresso':`${pct ?? 0}%`} as CSSProperties}/></div>
      </div>
      <div className={styles.valorBarra}><strong>{pct === null ? '—' : `${Math.round(pct)}%`}</strong><small>{item.valorFormatado??valor(item.numero)}</small></div>
    </li>
  })}</ul>
}

export { styles as neon }
