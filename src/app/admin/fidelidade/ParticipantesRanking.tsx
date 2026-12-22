'use client'
import { useCallback, useEffect, useState } from 'react'
import type { ParticipantesTemporada } from '@/lib/ranking3/participantes'

const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit' })
const celula = { padding: '9px 10px', textAlign: 'left' as const, borderBottom: '1px solid var(--border)', fontSize: 13, whiteSpace: 'nowrap' as const }

/** Compara só temporadas encerradas: a atual ainda está enchendo. */
function mudanca(atual: ParticipantesTemporada, anterior?: ParticipantesTemporada) {
  if (atual.emAndamento) return 'Em andamento'
  if (atual.participantes === null) return 'Apurando'
  if (!anterior || anterior.participantes === null) return '-'
  const diferenca = atual.participantes - anterior.participantes
  return diferenca === 0 ? 'Igual' : `${diferenca > 0 ? '+' : ''}${diferenca}`
}

export default function ParticipantesRanking() {
  const [temporadas, setTemporadas] = useState<ParticipantesTemporada[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const buscar = useCallback(async () => {
    try {
      const resposta = await fetch('/api/admin/fidelidade/ranking3-participantes', { cache: 'no-store' })
      const dados = await resposta.json().catch(() => null)
      if (!resposta.ok || !dados?.ok) throw new Error(dados?.error ?? 'Não consegui ler o ranking agora. Tente de novo.')
      setTemporadas(dados.temporadas)
      setErro(null)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui ler o ranking agora. Tente de novo.')
    }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void buscar() }, [buscar])

  const maior = Math.max(1, ...(temporadas ?? []).map((t) => t.participantes ?? 0))
  return (
    <section aria-labelledby="participantes-ranking" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <h2 id="participantes-ranking" style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>Participantes do ranking por mês</h2>
      <p style={{ fontSize: 13, color: 'var(--foreground-muted)', margin: '4px 0 12px' }}>Cada temporada dura 30 dias. Conta quem aceitou participar e fez pontos. Fica guardado para sempre.</p>
      {erro && <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', margin: 0 }}>{erro} <button type="button" onClick={() => void buscar()} style={{ textDecoration: 'underline', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 13 }}>Tentar de novo</button></p>}
      {!erro && !temporadas && <p role="status" style={{ fontSize: 13, margin: 0 }}>Carregando…</p>}
      {temporadas?.length === 0 && <p style={{ fontSize: 13, margin: 0 }}>O ranking ainda não começou.</p>}
      {temporadas && temporadas.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Temporada', 'Participantes', 'Mudança', 'Novos', 'Voltaram', 'Pontos feitos'].map((t) => <th key={t} scope="col" style={celula}>{t}</th>)}</tr></thead>
            <tbody>{temporadas.map((t, i) => (
              <tr key={t.numero}>
                <td style={celula}>{data(t.inicio)} a {data(t.fim)}{t.desligado && <small style={{ display: 'block', color: 'var(--foreground-muted)' }}>Ranking desligado, sem ganhador</small>}</td>
                <td style={celula}>
                  <span style={{ display: 'inline-block', minWidth: 32, fontWeight: 800 }}>{t.participantes ?? '-'}</span>
                  <span aria-hidden="true" style={{ display: 'inline-block', height: 8, borderRadius: 4, background: 'var(--primary)', opacity: t.emAndamento ? 0.45 : 1, width: Math.round(((t.participantes ?? 0) / maior) * 120) }} />
                </td>
                <td style={celula}>{mudanca(t, temporadas[i + 1])}</td>
                <td style={celula}>{t.novos}</td><td style={celula}>{t.voltaram}</td><td style={celula}>{t.pontos}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}
