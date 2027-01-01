'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock } from 'lucide-react'
import { detalharCentral, resumirCentral, type SinalGeral, type SnapshotMonitor } from '@/lib/resumoCentralWhatsapp'
import type { Nivel } from '@/lib/sinalWhatsapp'

const COR: Record<Nivel, string> = { ok: 'success', atencao: 'attention', problema: 'danger' }
const ICONE = { ok: CheckCircle2, atencao: Clock, problema: AlertTriangle }
const NOME: Record<Nivel, string> = { ok: 'Ok', atencao: 'Atenção', problema: 'Problema' }

const muted = 'var(--foreground-secondary)'
const border = '1px solid var(--border)'
const panel: React.CSSProperties = { border, background: 'var(--surface)', borderRadius: 16, padding: 18 }
const bloco: React.CSSProperties = { borderTop: border, padding: '14px 0' }
const lista: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }
const texto: React.CSSProperties = { margin: 0, color: muted, fontSize: 14, lineHeight: 1.5 }
const titulo: React.CSSProperties = { fontSize: 15, fontWeight: 700, margin: '0 0 6px', color: 'var(--foreground)' }
const dt = (v: number) => `${new Date(v).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit' })} às ${hora(v)}`
const hora = (v: number) => new Date(v).toLocaleTimeString('pt-BR', { timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit' }).replace(':', 'h')
async function lerSinal(signal?: AbortSignal): Promise<SinalGeral | null> {
  try {
    const res = await fetch('/api/whatsapp/sinal', { cache: 'no-store', signal })
    return res.ok ? (await res.json()).sinal ?? null : null
  } catch { return null }
}

export default function MonitorWhatsappClient() {
  const [dados, setDados] = useState<{ snapshot: SnapshotMonitor; sinal: SinalGeral | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [agora, setAgora] = useState(0)

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const [response, sinal] = await Promise.all([
        fetch('/api/dev/whatsapp/monitoramento', { cache: 'no-store', credentials: 'same-origin', signal }),
        lerSinal(signal),
      ])
      if (!response.ok) throw new Error(response.status === 403 || response.status === 401 ? 'Esta tela é só para desenvolvedores.' : 'O sistema não respondeu.')
      const snapshot = await response.json() as SnapshotMonitor
      if (signal?.aborted) return
      setDados({ snapshot, sinal })
      setError(null)
    } catch (err) {
      if (signal?.aborted) return
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : 'Confira a internet deste aparelho.')
    } finally {
      if (!signal?.aborted) { setAgora(Date.now()); setLoading(false) }
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => { void refresh(controller.signal) })
    // Intervalo econômico: leitura automática a cada 2 minutos só com a aba visível.
    const seVisivel = () => { if (document.visibilityState === 'visible') void refresh(controller.signal) }
    const interval = window.setInterval(seVisivel, 120000)
    document.addEventListener('visibilitychange', seVisivel)
    return () => { controller.abort(); window.clearInterval(interval); document.removeEventListener('visibilitychange', seVisivel) }
  }, [refresh])

  const snapshot = dados?.snapshot
  const resumo = dados ? resumirCentral(dados.snapshot, dados.sinal, agora) : null
  // Falhou a atualização: o último resultado bom não pode continuar verde.
  const faixa = !resumo ? null : error && resumo.nivel !== 'problema'
    ? { nivel: 'atencao' as const, titulo: 'Não consegui atualizar', acao: error }
    : resumo
  const cor = faixa ? COR[faixa.nivel] : ''
  const Icone = faixa ? ICONE[faixa.nivel] : Clock
  const detalhes = snapshot ? detalharCentral(snapshot) : null

  return <div style={{ minHeight: '100vh', background: 'var(--background)', color: 'var(--foreground)', fontFamily: "'Archivo', sans-serif" }}>
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '28px 18px 64px' }}>
      <a href="/dev" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: muted, textDecoration: 'none', fontSize: 13 }}>
        <ArrowLeft size={15} aria-hidden="true" /> Área Dev
      </a>
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: '18px 0 4px' }}>Central WhatsApp</h1>
      <p style={{ color: muted, fontSize: 13, margin: '0 0 18px', lineHeight: 1.5 }}>Está tudo bem? Tem alguma mensagem parada?</p>

      {!dados && (error
        ? <p role="alert" style={{ ...panel, color: 'var(--danger-text)', margin: '0 0 14px' }}>Não consegui abrir os dados. {error}</p>
        : <p style={{ ...panel, margin: '0 0 14px' }}>Carregando…</p>)}

      {faixa && resumo && <section aria-label="Situação da Central WhatsApp" style={{ border: `2px solid var(--${cor}${faixa.nivel === 'ok' ? '-border' : ''})`, borderRadius: 16, overflow: 'hidden', marginBottom: 12 }}>
        <div role={faixa.nivel === 'problema' ? 'alert' : 'status'} style={{ display: 'flex', gap: 12, padding: 16, background: `var(--${cor}-surface)` }}>
          <Icone size={26} aria-hidden="true" style={{ flexShrink: 0, color: `var(--${cor}-text)` }} />
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: 'block', fontSize: 19, lineHeight: 1.35, color: `var(--${cor}-text)` }}>{faixa.titulo}</strong>
            {faixa.acao && <p style={{ margin: '6px 0 0', fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}>{faixa.acao}</p>}
          </div>
        </div>
        <ul style={{ listStyle: 'none', margin: 0, padding: '4px 16px', background: 'var(--surface)' }}>
          {resumo.itens.map((i, n) => {
            const IconeItem = ICONE[i.nivel]
            return <li key={i.nome} style={{ display: 'flex', gap: 10, padding: '12px 0', borderTop: n ? border : 'none', fontSize: 15, lineHeight: 1.45 }}>
              <IconeItem size={19} role="img" aria-label={NOME[i.nivel]} style={{ flexShrink: 0, marginTop: 1, color: `var(--${COR[i.nivel]}-text)` }} />
              <span style={{ minWidth: 0 }}>
                <strong style={{ display: 'block' }}>{i.nome}</strong>
                <span style={{ color: muted, fontSize: 14 }}>{i.texto}</span>
              </span>
            </li>
          })}
        </ul>
      </section>}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '0 0 18px' }}>
        <span style={{ fontSize: 13, color: muted }}>{snapshot ? `Atualizado às ${hora(snapshot.checkedAt)}` : ''}</span>
        <button type="button" onClick={() => { setLoading(true); void refresh() }} disabled={loading}
          style={{ minHeight: 44, padding: '0 16px', borderRadius: 12, border, background: 'var(--surface)', color: 'var(--foreground)', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: loading ? 'wait' : 'pointer' }}>
          {loading ? 'Atualizando…' : 'Atualizar'}
        </button>
      </div>

      {detalhes && <details style={{ ...panel, padding: '4px 18px' }}>
        <summary style={{ cursor: 'pointer', fontSize: 15, fontWeight: 700, padding: '12px 0' }}>Ver mais detalhes</summary>

        <section aria-label="O que faz tudo funcionar" style={bloco}>
          <h2 style={titulo}>O que faz tudo funcionar</h2>
          <ul style={lista}>
            {detalhes.servicos.map(i => {
              const IconeItem = ICONE[i.nivel]
              return <li key={i.tecnico} style={{ display: 'flex', gap: 10, padding: '8px 0', fontSize: 14, lineHeight: 1.45 }}>
                <IconeItem size={19} role="img" aria-label={NOME[i.nivel]} style={{ flexShrink: 0, marginTop: 1, color: `var(--${COR[i.nivel]}-text)` }} />
                <span style={{ minWidth: 0 }}>
                  <strong>{i.nome}</strong> <span style={{ color: muted, fontSize: 12 }}>({i.tecnico})</span>
                  <strong style={{ display: 'block', color: `var(--${COR[i.nivel]}-text)` }}>{i.estado}</strong>
                  <span style={{ color: muted }}>{i.texto}</span>
                </span>
              </li>
            })}
          </ul>
        </section>

        <section aria-label="Mensagens que passaram pela fila" style={bloco}>
          <h2 style={titulo}>Mensagens que passaram pela fila{detalhes.desde ? ` desde ${detalhes.desde}` : ''}</h2>
          {detalhes.contagem.length ? <ul style={lista}>
            {detalhes.contagem.map(c => <li key={c.nome} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 0', fontSize: 14, lineHeight: 1.45 }}>
              <strong style={{ fontSize: 24, fontWeight: 800, minWidth: 44, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{c.valor.toLocaleString('pt-BR')}</strong>
              <span style={{ minWidth: 0 }}><strong style={{ display: 'block' }}>{c.nome}</strong><span style={{ color: muted }}>{c.texto}</span></span>
            </li>)}
          </ul> : <p style={texto}>Não deu para ler os números agora.</p>}
        </section>

        <section aria-label="O que passa pela fila" style={bloco}>
          <h2 style={titulo}>O que passa pela fila?</h2>
          <p style={texto}>{detalhes.uso} Para saber se chegaram no cliente, veja <a href="/dev/entrega-whatsapp" style={{ color: 'var(--foreground)', fontWeight: 700 }}>Entrega do WhatsApp</a>.</p>
        </section>

        {detalhes.falhas.length > 0 && <section aria-label="Últimas falhas" style={bloco}>
          <h2 style={titulo}>Últimas falhas</h2>
          <ul style={lista}>
            {detalhes.falhas.map((f, n) => <li key={n} style={{ padding: '6px 0', fontSize: 14, lineHeight: 1.45 }}>
              <strong>{dt(f.quando)}</strong>: {f.texto}. <span style={{ color: muted, fontSize: 12 }}>Código para o suporte: {f.codigo}</span>
            </li>)}
          </ul>
        </section>}
      </details>}
    </main>
  </div>
}
