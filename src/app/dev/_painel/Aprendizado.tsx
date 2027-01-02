'use client'
import { useEffect, useState, type CSSProperties } from 'react'
import { border, botao, lista, muted, texto } from '@/components/TelaSimples'
import type { Leitura } from '@/lib/resumoVisaoGeral'

type Padrao = { original: string; interpretado: string; vezes: number; criadoEm: string }
export const campo: CSSProperties = { width: '100%', minHeight: 44, boxSizing: 'border-box', padding: '0 12px', border, borderRadius: 12, background: 'var(--background)', color: 'var(--foreground)', fontFamily: 'inherit', fontSize: 16 }
const LIMITE = 40

export default function Aprendizado() {
  const [padroes, setPadroes] = useState<Leitura<Padrao[]>>(undefined)
  const [ciclo, setCiclo] = useState(0)
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<string | null>(null)
  const [novoValor, setNovoValor] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    let ativo = true
    const tempo = setTimeout(() => controller.abort(), 5000)
    fetch('/api/padroes', { signal: controller.signal, cache: 'no-store' })
      .then(async r => {
        const v: unknown = r.ok ? await r.json() : null
        if (ativo) setPadroes(Array.isArray(v) ? v : null)
      })
      .catch(() => { if (ativo) setPadroes(null) })
      .finally(() => clearTimeout(tempo))
    return () => { ativo = false; clearTimeout(tempo); controller.abort() }
  }, [ciclo])

  async function salvar(original: string) {
    if (salvando || !novoValor.trim()) return
    setSalvando(true); setMensagem('')
    try {
      const r = await fetch('/api/padroes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ original, interpretado: novoValor.trim() }), signal: AbortSignal.timeout?.(7000) })
      const v = await r.json().catch(() => null)
      if (!r.ok || v?.ok !== true || v?.padrao?.original !== original || typeof v.padrao.interpretado !== 'string') throw Error('Falha ao salvar')
      setPadroes(l => l?.map(p => p.original === original ? { ...p, interpretado: v.padrao.interpretado } : p))
      setEditando(null); setMensagem('Salvo!')
    } catch { setMensagem('Não consegui confirmar que salvou. Confira e tente de novo.') }
    setSalvando(false)
  }

  if (padroes === undefined) return <p role="status" style={{ ...texto, paddingBottom: 14 }}>Lendo…</p>
  if (padroes === null) return <p role="status" style={{ ...texto, paddingBottom: 14 }}>Não consegui ler o que o robô aprendeu. <button type="button" onClick={() => { setPadroes(undefined); setCiclo(c => c + 1) }} style={{ ...botao, marginLeft: 8, cursor: 'pointer' }}>Tentar de novo</button></p>

  const q = busca.trim().toLowerCase()
  const achados = padroes.filter(p => !q || p.original.toLowerCase().includes(q) || p.interpretado.toLowerCase().includes(q))
  return <div style={{ paddingBottom: 14 }}>
    <p style={{ ...texto, marginBottom: 10 }}>{padroes.length
      ? `${padroes.length.toLocaleString('pt-BR')} ${padroes.length === 1 ? 'frase aprendida' : 'frases aprendidas'}. Se o robô entendeu errado, toque em Corrigir.`
      : 'Nenhuma frase guardada.'}</p>
    <p style={{ ...texto, marginBottom: 10 }}>Só o robô antigo guarda frases aqui, quando está ligado. O robô de hoje responde por regras prontas e não aprende sozinho. Para ver o que ele faz com as mensagens, abra a <a href="/dev/mcp" style={{ color: 'var(--info-text)', fontWeight: 700 }}>IA do robô</a>.</p>
    {mensagem && <p role="status" style={{ ...texto, fontWeight: 700, color: 'var(--foreground)', marginBottom: 8 }}>{mensagem}</p>}
    {padroes.length > 0 && <input type="search" aria-label="Buscar frase" placeholder="Buscar frase" value={busca} onChange={e => setBusca(e.target.value)} style={campo} />}
    <ul style={lista}>
      {achados.slice(0, LIMITE).map((p, n) => <li key={p.original} style={{ padding: '12px 0', borderTop: n ? border : 'none', fontSize: 15, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
        <span style={{ color: muted, fontSize: 14 }}>Cliente escreveu</span>
        <strong style={{ display: 'block' }}>{p.original}</strong>
        <span style={{ color: muted, fontSize: 14 }}>O robô entende</span>
        {editando === p.original
          ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
              <input aria-label="O robô deve entender" maxLength={1000} disabled={salvando} value={novoValor} onChange={e => setNovoValor(e.target.value)} style={{ ...campo, flex: '1 1 180px', width: 'auto', minWidth: 0 }} />
              <button type="button" disabled={salvando || !novoValor.trim()} onClick={() => { void salvar(p.original) }} style={{ ...botao, border: 'none', background: 'var(--primary)', color: 'var(--primary-foreground)', cursor: 'pointer' }}>{salvando ? 'Salvando…' : 'Salvar'}</button>
              <button type="button" disabled={salvando} onClick={() => setEditando(null)} style={{ ...botao, cursor: 'pointer' }}>Voltar</button>
            </div>
          : <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span style={{ minWidth: 0 }}><strong style={{ display: 'block' }}>{p.interpretado}</strong><span style={{ color: muted, fontSize: 14 }}>Usou {p.vezes.toLocaleString('pt-BR')} {p.vezes === 1 ? 'vez' : 'vezes'}</span></span>
              <button type="button" aria-label={`Corrigir ${p.original}`} onClick={() => { setMensagem(''); setEditando(p.original); setNovoValor(p.interpretado) }} style={{ ...botao, flexShrink: 0, cursor: 'pointer' }}>Corrigir</button>
            </div>}
      </li>)}
    </ul>
    {q && achados.length === 0 && <p style={{ ...texto, marginTop: 10 }}>Nenhuma frase encontrada.</p>}
    {achados.length > LIMITE && <p style={texto}>Mostrando as {LIMITE} mais usadas de {achados.length.toLocaleString('pt-BR')}. Use a busca para achar as outras.</p>}
  </div>
}
