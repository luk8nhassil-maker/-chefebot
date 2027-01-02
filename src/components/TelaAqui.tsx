'use client'
import { Component, createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown } from 'lucide-react'

// Uma tela inteira pode abrir dentro de outra, no lugar do toque. Quem está
// aqui dentro perde o cabeçalho próprio e troca de período sem sair da página.

type Aqui = { dentro: boolean; ir: ((href: string) => boolean) | null }
export const AquiContexto = createContext<Aqui>({ dentro: false, ir: null })

/** Verdadeiro quando a tela está aberta dentro de outra. */
export const useDentro = () => useContext(AquiContexto).dentro
/** `ir` devolve falso quando o endereço não é da própria tela: aí o link segue normal. */
export function Aqui({ ir = null, children }: { ir?: Aqui['ir']; children: ReactNode }) {
  return <AquiContexto.Provider value={{ dentro: true, ir }}>{children}</AquiContexto.Provider>
}

const muted = 'var(--foreground-secondary)'
const border = '1px solid var(--border)'

export function TelaSimples({ nome, pergunta, inicio = false, children }: { nome: string; pergunta: string; inicio?: boolean; children: ReactNode }) {
  const dentro = useDentro()
  if (dentro) return <div>
    <p style={{ color: muted, fontSize: 14, margin: '0 0 12px', lineHeight: 1.5 }}>{pergunta}</p>
    {children}
  </div>
  return <div style={{ minHeight: '100vh', background: 'var(--background)', color: 'var(--foreground)', fontFamily: "'Archivo', sans-serif" }}>
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '28px 18px 64px' }}>
      {!inicio && <a href="/dev" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: muted, textDecoration: 'none', fontSize: 13 }}>
        <ArrowLeft size={15} aria-hidden="true" /> Área Dev
      </a>}
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: inicio ? '0 0 4px' : '18px 0 4px' }}>{nome}</h1>
      <p style={{ color: muted, fontSize: 13, margin: '0 0 18px', lineHeight: 1.5 }}>{pergunta}</p>
      {children}
    </main>
  </div>
}

/** Link que, dentro de outra tela, troca só o conteúdo desta parte. */
export function LinkAqui({ href, children, ...resto }: { href: string; children: ReactNode; style?: CSSProperties; 'aria-current'?: 'page' }) {
  const { ir } = useContext(AquiContexto)
  return <a href={href} {...resto} onClick={e => { if (!e.metaKey && !e.ctrlKey && ir?.(href)) e.preventDefault() }}>{children}</a>
}

/** Uma parte que quebra não pode levar junto a página em volta. */
class Seguro extends Component<{ children: ReactNode }, { quebrou: boolean }> {
  state = { quebrou: false }
  static getDerivedStateFromError() { return { quebrou: true } }
  render() {
    return this.state.quebrou
      ? <p role="alert" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--danger-text)' }}>Não consegui mostrar esta parte. Feche e abra de novo.</p>
      : this.props.children
  }
}

/**
 * Linha que abre ali mesmo. O conteúdo só é montado (e só busca dados) com a
 * linha aberta. `tela` é o endereço da tela completa, quando existe uma.
 */
export function Abre({ id, linha, tela, children }: { id?: string; linha: ReactNode; tela?: { href: string; texto: string }; children: ReactNode }) {
  const [aberto, setAberto] = useState(false)
  const caixa = useRef<HTMLDetailsElement>(null)
  // O navegador pode abrir a linha antes de o React chegar (link com #).
  useEffect(() => { queueMicrotask(() => { if (caixa.current?.open) setAberto(true) }) }, [])
  const botao: CSSProperties = { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 16px', borderRadius: 12, border, background: 'var(--surface)', color: 'var(--foreground)', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, textDecoration: 'none', cursor: 'pointer' }
  function fechar() {
    const c = caixa.current
    if (!c) return
    c.open = false
    c.querySelector('summary')?.focus({ preventScroll: true })
    c.scrollIntoView?.({ block: 'nearest' })
  }
  return <details ref={caixa} id={id} style={{ scrollMarginTop: 90 }} onToggle={e => { if (e.target === e.currentTarget) setAberto(e.currentTarget.open) }}>
    <summary className="[&::-webkit-details-marker]:hidden" style={{ display: 'flex', alignItems: 'center', gap: 10, listStyle: 'none', cursor: 'pointer' }}>
      <span style={{ flex: 1, minWidth: 0 }}>{linha}</span>
      <ChevronDown size={18} aria-hidden="true" style={{ flexShrink: 0, color: muted, transform: aberto ? 'rotate(180deg)' : undefined }} />
    </summary>
    {aberto && <div style={{ padding: '4px 0 16px' }}>
      <Seguro><Aqui>{children}</Aqui></Seguro>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        <button type="button" onClick={fechar} style={botao}>Fechar</button>
        {tela && <a href={tela.href} style={{ ...botao, border: 'none', background: 'transparent', color: 'var(--info-text)', padding: '0 8px' }}>{tela.texto}</a>}
      </div>
    </div>}
  </details>
}
