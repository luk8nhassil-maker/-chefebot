'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock } from 'lucide-react'
import { resumirCentral, type SinalGeral, type SnapshotMonitor } from '@/lib/resumoCentralWhatsapp'
import type { Nivel } from '@/lib/sinalWhatsapp'

const COR: Record<Nivel, string> = { ok: 'success', atencao: 'attention', problema: 'danger' }
const ICONE = { ok: CheckCircle2, atencao: Clock, problema: AlertTriangle }
const NOME: Record<Nivel, string> = { ok: 'Ok', atencao: 'Atenção', problema: 'Problema' }

const muted = 'var(--foreground-secondary)'
const border = '1px solid var(--border)'
const panel: React.CSSProperties = { border, background: 'var(--surface)', borderRadius: 16, padding: 18 }
const bloco: React.CSSProperties = { borderTop: border, padding: '14px 0' }
const titulo: React.CSSProperties = { fontSize: 14, fontWeight: 700, margin: '0 0 6px', color: 'var(--foreground)' }
const dt = (v: number | null | undefined) => v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }) : 'Sem evidência'
const hora = (v: number) => new Date(v).toLocaleTimeString('pt-BR', { timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit' }).replace(':', 'h')
const count = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString('pt-BR')
const duration = (ms: number | null | undefined) => ms == null ? 'Sem medida' : ms < 60000 ? Math.ceil(ms / 1000) + ' s' : Math.ceil(ms / 60000) + ' min'
const evidenceLabels: Record<string, string> = {
  not_recorded: 'Contador ainda não registrado; não comprova ausência de envios.',
  read_failed: 'Leitura indisponível; não é confirmação de falha de envio.',
  not_linked: 'Canário sem vínculo com job da outbox; HTTP isolado não comprova passagem pela fila.',
  job_missing: 'Job vinculado não encontrado; confirmação da outbox não disponível.',
  invalid_state: 'Estado do job inconsistente; exige investigação, sem reenvio.',
  pending: 'Job aguardando processamento.',
  leased: 'Job reservado para processamento.',
  delivered: 'Job aceito pela Evolution; não equivale a entrega no aparelho.',
  failed: 'Job com falha definitiva.',
  ambiguous: 'Resultado incerto em quarentena; não reenviar automaticamente.',
  suppressed: 'Job suprimido pela política de envio.',
  expired: 'Job expirado sem envio.',
}

function Dado({ nome, valor }: { nome: string; valor: string }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0' }}>
    <span>{nome}</span><strong style={{ textAlign: 'right' }}>{valor}</strong>
  </div>
}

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
  const m = snapshot?.metrics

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

      {snapshot && <>
        {snapshot.mode === 'canary' && <p style={{ color: muted, fontSize: 13, lineHeight: 1.6, margin: '0 0 18px' }}>
          Pela fila passam só os avisos de saída para entrega, os de prêmio do ranking e os do número de teste. O resto sai direto, na hora: veja em <a href="/dev/entrega-whatsapp" style={{ color: 'var(--foreground)', fontWeight: 700 }}>Entrega do WhatsApp</a>.
        </p>}

        <details style={{ ...panel, padding: '4px 18px' }}>
          <summary style={{ cursor: 'pointer', fontSize: 15, fontWeight: 700, padding: '12px 0' }}>Detalhes técnicos</summary>
          <div style={{ fontSize: 13, lineHeight: 1.6, color: muted }}>
            <section aria-label="Números da fila" style={bloco}>
              <h2 style={titulo}>Números da fila</h2>
              <p style={{ margin: '0 0 6px' }}>{snapshot.since ? `Contadores desde ${dt(snapshot.since)}.` : 'Contadores sem data de início.'} Aceita pela Evolution não quer dizer que chegou no aparelho.</p>
              <Dado nome="Pendentes" valor={count(m?.pending)} />
              <Dado nome="Em processamento" valor={count(m?.inFlight)} />
              <Dado nome="Resultado incerto (quarentena)" valor={count(m?.ambiguous)} />
              <Dado nome="Inconsistências" valor={count(m?.unresolved)} />
              <Dado nome="Maior espera observada" valor={duration(m?.oldestWaitingMs)} />
              <Dado nome="Enfileiradas" valor={count(m?.queued)} />
              <Dado nome="Aceitas pela Evolution" valor={count(m?.accepted)} />
              <Dado nome="Falhas definitivas" valor={count(m?.failed)} />
              <Dado nome="Leases recuperados (sem reenvio)" valor={count(m?.recovered)} />
              <Dado nome="Testes antigos encerrados" valor={count(m?.closedCanaryNoRetry)} />
              {snapshot.diagnostics.acceptedCounter !== 'available' && <p style={{ margin: '6px 0 0' }}>{evidenceLabels[snapshot.diagnostics.acceptedCounter]}</p>}
            </section>

            <section aria-label="Serviços" style={bloco}>
              <h2 style={titulo}>Serviços</h2>
              <Dado nome="Evolution" valor={snapshot.health.evolution === 'connected' ? 'Conectada' : snapshot.health.evolution === 'unverified' ? 'Não verificada' : 'Desconectada'} />
              <Dado nome="Redis" valor={snapshot.health.redis === 'ok' ? 'Disponível' : 'Indisponível'} />
              <Dado nome="QStash" valor={snapshot.health.qstash === 'configured_not_verified' ? 'Configurado' : 'Configuração incompleta'} />
              <Dado nome="Último callback assinado" valor={dt(snapshot.health.lastSignedWorkerSuccessAt)} />
              {snapshot.health.qstashMissing.length > 0 && <p style={{ margin: '6px 0 0' }}>Falta: {snapshot.health.qstashMissing.join(', ')}.</p>}
              <p style={{ margin: '6px 0 0' }}>A agenda não é lida no QStash. A prova usada é o último callback assinado.</p>
            </section>

            <section aria-label="Etapas de liberação" style={bloco}>
              <h2 style={titulo}>Etapas de liberação da fila</h2>
              <p style={{ margin: '0 0 8px' }}>Etapa {snapshot.stage} de 4, modo {snapshot.mode}. {snapshot.recommendation} Esta tela não altera a liberação.</p>
              <p style={{ margin: '0 0 8px' }}>Canário na fila: {evidenceLabels[snapshot.diagnostics.canaryOutbox] ?? 'Estado não verificado.'}</p>
              {snapshot.stages.map(stage => <div key={stage.step} style={{ marginTop: 10 }}>
                <strong style={{ color: 'var(--foreground)' }}>{stage.step}. {stage.title}{stage.step === snapshot.stage ? ' (atual)' : ''}</strong>
                <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0 }}>
                  {stage.checks.map(c => <li key={c.text}>{c.ok === true ? '✓' : c.ok === false ? '×' : '•'} {c.text}{c.ok === null ? ' (sem prova)' : ''}</li>)}
                </ul>
              </div>)}
            </section>

            <section aria-label="Histórico de falhas" style={bloco}>
              <h2 style={titulo}>Falhas dos últimos 7 dias</h2>
              {!snapshot.diagnostics.historyRead ? <p style={{ margin: 0 }}>Não deu para ler o histórico.</p>
                : !snapshot.incidents.length ? <p style={{ margin: 0 }}>Nenhum registro.</p>
                : <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{snapshot.incidents.map((inc, i) => <li key={i}>
                  {dt(inc.at)}: {inc.state === 'ambiguous' ? 'resultado incerto' : 'falha definitiva'}, {inc.reason.replaceAll('_', ' ')}{inc.statusHttp ? ` (HTTP ${inc.statusHttp})` : ''}
                </li>)}</ul>}
            </section>

            <section aria-label="Consumo e custos" style={bloco}>
              <h2 style={titulo}>Consumo e custos</h2>
              <p style={{ margin: 0 }}>Não disponível nesta leitura. {snapshot.limits.note}</p>
            </section>
            <p style={{ ...bloco, margin: 0 }}>O teste controlado fica no <a href="/dev/whatsapp" style={{ color: 'var(--foreground)', fontWeight: 700 }}>WhatsApp técnico</a>.</p>
          </div>
        </details>
      </>}
    </main>
  </div>
}
