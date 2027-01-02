import type { CSSProperties, ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, Info } from 'lucide-react'
import type { Nivel } from '@/lib/sinalWhatsapp'
import { COR_CANCELADO } from '@/lib/corCancelado'
import { PERIODOS, TODOS_PERIODOS, type Periodo } from '@/lib/periodo'
import { Abre, LinkAqui } from './TelaAqui'

export { TelaSimples } from './TelaAqui'

// Peças das telas de acompanhamento: pergunta no topo, faixa com a resposta,
// lista curta e detalhes fechados. Só desenham; quem decide é src/lib/resumo*.

/** `neutro` é informação sem veredito: nem verde, nem alerta. */
export type NivelTela = Nivel | 'neutro'
/** Com `abre`, a linha mostra o assunto ali mesmo, sem trocar de tela. */
export type Item = { nome: string; nivel: NivelTela; texto: string; abre?: { id: string; conteudo: ReactNode; tela?: { href: string; texto: string } } }

const COR: Record<NivelTela, string> = { ok: 'success', atencao: 'attention', problema: 'danger', neutro: 'info' }
const ICONE = { ok: CheckCircle2, atencao: Clock, problema: AlertTriangle, neutro: Info }
const NOME: Record<NivelTela, string> = { ok: 'Ok', atencao: 'Atenção', problema: 'Problema', neutro: 'Informação' }

export const muted = 'var(--foreground-secondary)'
export const border = '1px solid var(--border)'
export const panel: CSSProperties = { border, background: 'var(--surface)', borderRadius: 16, padding: 18 }
export const lista: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }
export const texto: CSSProperties = { margin: 0, color: muted, fontSize: 14, lineHeight: 1.5 }
export const titulo: CSSProperties = { fontSize: 15, fontWeight: 700, margin: '0 0 6px', color: 'var(--foreground)' }
export const botao: CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, border, background: 'var(--surface)', color: 'var(--foreground)', fontFamily: 'inherit', fontSize: 14, fontWeight: 700 }

const FUSO = 'America/Fortaleza'
export const hora = (v: number) => new Date(v).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' }).replace(':', 'h')
export const dataHora = (v: number) => `${new Date(v).toLocaleDateString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' })} às ${hora(v)}`

/** Enquanto não há dados: carregando, ou o motivo de não ter aberto. */
export function SemDados({ erro }: { erro: string | null }) {
  return erro
    ? <p role="alert" style={{ ...panel, color: 'var(--danger-text)', margin: '0 0 14px' }}>Não consegui abrir os dados. {erro}</p>
    : <p style={{ ...panel, margin: '0 0 14px' }}>Carregando…</p>
}

export function Faixa({ rotulo, nivel, titulo: frase, acao, link, itens = [], children }: {
  rotulo: string; nivel: NivelTela; titulo: string; acao?: string | null; link?: { href: string; texto: string } | null; itens?: Item[]; children?: ReactNode
}) {
  const cor = COR[nivel]
  const Icone = ICONE[nivel]
  const forte = nivel === 'atencao' || nivel === 'problema'
  return <section aria-label={rotulo} style={{ border: `2px solid var(--${cor}${forte ? '' : '-border'})`, borderRadius: 16, overflow: 'hidden', marginBottom: 12 }}>
    <div role={nivel === 'problema' ? 'alert' : 'status'} style={{ display: 'flex', gap: 12, padding: 16, background: `var(--${cor}-surface)` }}>
      <Icone size={26} aria-hidden="true" style={{ flexShrink: 0, color: `var(--${cor}-text)` }} />
      <div style={{ minWidth: 0 }}>
        <strong style={{ display: 'block', fontSize: 19, lineHeight: 1.35, color: `var(--${cor}-text)` }}>{frase}</strong>
        {acao && <p style={{ margin: '6px 0 0', fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}>{acao}</p>}
        {link && <a href={link.href} style={{ ...botao, display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 12, textDecoration: 'none' }}>{link.texto} <ChevronRight size={16} aria-hidden="true" /></a>}
      </div>
    </div>
    {itens.length > 0 && <div style={{ padding: '4px 16px', background: 'var(--surface)' }}><Itens itens={itens} /></div>}
    {children}
  </section>
}

export function Itens({ itens }: { itens: Item[] }) {
  return <ul style={lista}>
    {itens.map((i, n) => {
      const Icone = ICONE[i.nivel]
      const linha: CSSProperties = { display: 'flex', gap: 10, padding: '12px 0', fontSize: 15, lineHeight: 1.45 }
      const conteudo = <>
        <Icone size={19} role="img" aria-label={NOME[i.nivel]} style={{ flexShrink: 0, marginTop: 1, color: `var(--${COR[i.nivel]}-text)` }} />
        <span style={{ minWidth: 0 }}>
          <strong style={{ display: 'block' }}>{i.nome}</strong>
          <span style={{ color: muted, fontSize: 14 }}>{i.texto}</span>
        </span>
      </>
      return <li key={i.nome} style={{ borderTop: n ? border : 'none' }}>
        {i.abre ? <Abre id={i.abre.id} tela={i.abre.tela} linha={<span style={linha}>{conteudo}</span>}>{i.abre.conteudo}</Abre> : <div style={linha}>{conteudo}</div>}
      </li>
    })}
  </ul>
}

export function Atualizar({ em, carregando, aoClicar }: { em: number | null; carregando: boolean; aoClicar: () => void }) {
  return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '0 0 18px' }}>
    <span style={{ fontSize: 13, color: muted }}>{em ? `Atualizado às ${hora(em)}` : ''}</span>
    <button type="button" onClick={aoClicar} disabled={carregando} style={{ ...botao, cursor: carregando ? 'wait' : 'pointer' }}>
      {carregando ? 'Atualizando…' : 'Atualizar'}
    </button>
  </div>
}

/** Igual ao Atualizar, para páginas montadas no servidor: o link recarrega os dados. */
export function AtualizarLink({ em, href }: { em: number | null; href: string }) {
  return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '0 0 18px' }}>
    <span style={{ fontSize: 13, color: muted }}>{em ? `Atualizado às ${hora(em)}` : ''}</span>
    <LinkAqui href={href} style={{ ...botao, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Atualizar</LinkAqui>
  </div>
}

/**
 * Botões de período, iguais em todas as telas. Com `href` viram links, para
 * páginas montadas no servidor.
 */
export function FiltroPeriodo({ atual, opcoes = TODOS_PERIODOS, aoEscolher, aoVerTudo, href, desligado }: {
  atual: Periodo | null; opcoes?: readonly Periodo[]; aoEscolher?: (p: Periodo) => void
  /** Nas buscas: mostra também "Tudo" (atual = null), que procura em qualquer data. */
  aoVerTudo?: () => void; href?: (p: Periodo) => string; desligado?: boolean
}) {
  const estilo = (p: Periodo | null): CSSProperties => ({
    ...botao, flex: '1 1 auto', padding: '0 5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', cursor: 'pointer',
    ...(p === atual && { background: 'var(--foreground)', color: 'var(--surface)' }),
  })
  return <div role="group" aria-label="Período" style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxWidth: 440, marginBottom: 14 }}>
    {aoVerTudo && <button type="button" aria-pressed={atual === null} disabled={desligado} onClick={aoVerTudo} style={estilo(null)}>Tudo</button>}
    {opcoes.map(p => href
      ? <LinkAqui key={p} href={href(p)} aria-current={p === atual ? 'page' : undefined} style={estilo(p)}>{PERIODOS[p].nome}</LinkAqui>
      : <button key={p} type="button" aria-pressed={p === atual} disabled={desligado} onClick={() => aoEscolher?.(p)} style={estilo(p)}>{PERIODOS[p].nome}</button>)}
  </div>
}

export function Detalhes({ nome = 'Ver mais detalhes', id, children }: { nome?: string; id?: string; children: ReactNode }) {
  return <details id={id} style={{ ...panel, padding: '4px 18px', ...(id && { marginBottom: 12, scrollMarginTop: 90 }) }}>
    <summary style={{ cursor: 'pointer', fontSize: 15, fontWeight: 700, padding: '12px 0' }}>{nome}</summary>
    {children}
  </details>
}

export function Bloco({ nome, children }: { nome: string; children: ReactNode }) {
  return <section aria-label={nome} style={{ borderTop: border, padding: '14px 0' }}>
    <h2 style={titulo}>{nome}</h2>
    {children}
  </section>
}

/** Painel aberto, sempre visível, com título próprio. */
export function Painel({ nome, children }: { nome: string; children: ReactNode }) {
  return <section aria-label={nome} style={{ ...panel, marginBottom: 18 }}>
    <h2 style={{ ...titulo, fontSize: 16 }}>{nome}</h2>
    {children}
  </section>
}

/** `perda` pinta a linha de vermelho suave: dá para achar sem parecer alarme. */
export function Numeros({ linhas }: { linhas: Array<{ nome: string; valor: number; texto: string; perda?: boolean }> }) {
  return <ul style={lista}>
    {linhas.map(c => <li key={c.nome} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 0', fontSize: 14, lineHeight: 1.45, ...(c.perda && { margin: '0 -10px', padding: '8px 10px', borderRadius: 10, background: COR_CANCELADO.fundo }) }}>
      <strong style={{ ...(c.perda && { color: COR_CANCELADO.texto }), fontSize: 24, fontWeight: 800, minWidth: 44, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{c.valor.toLocaleString('pt-BR')}</strong>
      <span style={{ minWidth: 0 }}><strong style={{ display: 'block', ...(c.perda && { color: COR_CANCELADO.texto }) }}>{c.nome}</strong><span style={{ color: muted }}>{c.texto}</span></span>
    </li>)}
  </ul>
}

/** Uma linha por faixa, com barra e valor escrito: dá para ler sem eixo nem legenda. */
export function Barras({ linhas }: { linhas: Array<{ nome: string; valor: number | null; destaque?: boolean }> }) {
  const maior = Math.max(1, ...linhas.map(l => l.valor ?? 0))
  return <ul style={lista}>
    {linhas.map(l => <li key={l.nome} style={{ display: 'grid', gridTemplateColumns: 'min(130px, 34%) minmax(0, 1fr) min(74px, 26%)', alignItems: 'center', gap: 10, padding: '6px 0', fontSize: 14 }}>
      <span style={{ fontWeight: l.destaque ? 700 : 400 }}>{l.nome}</span>
      <span aria-hidden="true" style={{ height: 12, borderRadius: 4, background: 'var(--surface-secondary)' }}>
        {!!l.valor && <span style={{ display: 'block', height: 12, minWidth: 4, width: `${(l.valor / maior) * 100}%`, borderRadius: 4, background: 'var(--info)' }} />}
      </span>
      <span style={{ textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontWeight: l.valor ? 700 : 400, color: l.valor ? 'var(--foreground)' : muted }}>
        {l.valor === null ? 'sem dados' : l.valor.toLocaleString('pt-BR')}
      </span>
    </li>)}
  </ul>
}
