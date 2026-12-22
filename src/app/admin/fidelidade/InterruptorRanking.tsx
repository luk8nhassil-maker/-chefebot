'use client'
import { useCallback, useEffect, useState } from 'react'

type Estado = { ligado: boolean; desde: string | null }
const ROTA = '/api/admin/fidelidade/ranking3-interruptor'
const dia = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const botao = { minHeight: 44, padding: '10px 16px', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer', border: '1px solid var(--border)', background: 'var(--background)', color: 'var(--foreground)' }

export default function InterruptorRanking() {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const chamar = useCallback(async (ligado?: boolean) => {
    try {
      const resposta = await fetch(ROTA, ligado === undefined ? { cache: 'no-store' } : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ligado }),
      })
      const dados = await resposta.json().catch(() => null)
      if (!resposta.ok || !dados?.ok) throw new Error(dados?.error)
      setEstado({ ligado: dados.ligado, desde: dados.desde })
      setErro(null)
      setConfirmando(false)
    } catch (e) {
      setErro((e instanceof Error && e.message) || 'Sem conexão. Tente de novo.')
    }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void chamar() }, [chamar])

  async function mudar(ligado: boolean) {
    setSalvando(true)
    await chamar(ligado)
    setSalvando(false)
  }

  return (
    <section aria-labelledby="interruptor-ranking" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div role="status">
          <h2 id="interruptor-ranking" style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
            {estado ? `Ranking ${estado.ligado ? 'ligado' : 'desligado'}` : 'Ranking'}
          </h2>
          <p style={{ fontSize: 13, color: 'var(--foreground-muted)', margin: '4px 0 0' }}>
            {!estado ? (erro ? 'Não consegui ver a situação.' : 'Carregando…')
              : estado.ligado ? 'Os clientes veem o ranking e disputam a pizza da temporada.'
                : `Os clientes só veem os pontos.${estado.desde ? ` Desligado em ${dia(estado.desde)}.` : ''}`}
          </p>
        </div>
        {!estado && erro && <button type="button" onClick={() => void chamar()} style={botao}>Tentar de novo</button>}
        {estado?.ligado && !confirmando && <button type="button" onClick={() => setConfirmando(true)} style={botao}>Desligar ranking</button>}
        {estado && !estado.ligado && <button type="button" disabled={salvando} onClick={() => void mudar(true)} style={{ ...botao, border: 'none', background: 'var(--primary)', color: 'var(--primary-foreground)' }}>{salvando ? 'Ligando…' : 'Ligar ranking'}</button>}
      </div>
      {estado?.ligado && confirmando && (
        <div role="group" aria-label="Confirmar desligamento do ranking" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)', fontSize: 13, lineHeight: 1.6 }}>
          <strong>O que acontece ao desligar:</strong>
          <ul style={{ margin: '6px 0 12px', paddingLeft: 18, listStyle: 'disc' }}>
            <li>O ranking some para os clientes. Os pontos continuam iguais.</li>
            <li>Quem já ganhou pizza ainda pode usar.</li>
            <li>Se estiver desligado no dia em que a temporada acaba, ninguém ganha a pizza dela.</li>
            <li>Você pode ligar de novo quando quiser.</li>
          </ul>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" disabled={salvando} onClick={() => void mudar(false)} style={{ ...botao, border: '1px solid var(--danger)', color: 'var(--danger)' }}>{salvando ? 'Desligando…' : 'Sim, desligar'}</button>
            <button type="button" disabled={salvando} onClick={() => { setConfirmando(false); setErro(null) }} style={botao}>Cancelar</button>
          </div>
        </div>
      )}
      {estado && erro && <p role="alert" style={{ fontSize: 13, color: 'var(--danger)', margin: '10px 0 0' }}>{erro}</p>}
    </section>
  )
}
