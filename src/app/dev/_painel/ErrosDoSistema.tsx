'use client'
import { useState } from 'react'
import { AlertTriangle, Clock, Info } from 'lucide-react'
import { border, botao, FiltroPeriodo, dataHora, lista, muted, texto } from '@/components/TelaSimples'
import { inicioDoPeriodo, type Periodo } from '@/lib/periodo'
import { juntarLogs, type Leitura, type LogJunto, type LogSistema } from '@/lib/resumoVisaoGeral'

const NIVEL = {
  erro: { nome: 'Erro', icone: AlertTriangle, cor: 'var(--danger-text)' },
  aviso: { nome: 'Aviso', icone: Clock, cor: 'var(--attention-text)' },
  info: { nome: 'Informação', icone: Info, cor: 'var(--info-text)' },
}

export default function ErrosDoSistema({ logs, aoMudar, tentarDeNovo }: { logs: Leitura<LogSistema[]>; aoMudar: (l: LogSistema[]) => void; tentarDeNovo: () => void }) {
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  const [pedir, setPedir] = useState(false)
  const [limpando, setLimpando] = useState(false)
  const [mensagem, setMensagem] = useState('')

  async function limpar() {
    setLimpando(true); setMensagem('')
    try {
      const r = await fetch('/api/logs', { method: 'DELETE', signal: AbortSignal.timeout?.(7000) })
      if (!r.ok || (await r.json().catch(() => null))?.ok !== true) throw Error('Falha ao limpar')
      aoMudar([])
      setMensagem('Lista limpa.')
    } catch {
      setMensagem('Não consegui confirmar se limpou. Confira a lista antes de tentar de novo.')
      tentarDeNovo()
    }
    setPedir(false); setLimpando(false)
  }

  const juntos = juntarLogs((logs ?? []).filter(l => periodo === 'semana' || Date.parse(l.data) >= inicioDoPeriodo(periodo)))
  const importantes = juntos.filter(l => l.nivel !== 'info')
  const outras = juntos.filter(l => l.nivel === 'info')

  return <div style={{ paddingBottom: 14 }}>
    <p style={{ ...texto, marginBottom: 8 }}>As últimas anotações do sistema, de no máximo 7 dias. Vermelho é erro. Amarelo é aviso.</p>
    {mensagem && <p role="status" style={{ ...texto, fontWeight: 700, color: 'var(--foreground)', marginBottom: 8 }}>{mensagem}</p>}
    {logs === undefined ? <p role="status" style={texto}>Lendo…</p>
      : logs === null ? <p role="status" style={texto}>Não consegui ler os erros. <button type="button" onClick={tentarDeNovo} style={{ ...botao, marginLeft: 8, cursor: 'pointer' }}>Tentar de novo</button></p>
      : logs.length === 0 ? <p style={texto}>Nada anotado.</p>
      : <>
        <FiltroPeriodo atual={periodo} opcoes={['hoje', 'semana']} aoEscolher={setPeriodo} />
        {importantes.length ? <Lista logs={importantes} /> : <p style={texto}>{periodo === 'hoje' ? 'Nenhum erro nem aviso hoje.' : 'Nenhum erro nem aviso nesta lista.'}</p>}
        {outras.length > 0 && <details style={{ borderTop: border, marginTop: 4 }}>
          <summary style={{ cursor: 'pointer', padding: '13px 0', fontSize: 15, fontWeight: 700 }}>Outras anotações, sem problema</summary>
          <Lista logs={outras} />
        </details>}
        {pedir
          ? <div role="group" aria-label="Confirmar limpeza da lista" style={{ borderTop: border, paddingTop: 12 }}>
              <p style={{ ...texto, marginBottom: 10 }}>Apagar toda a lista de erros? Não tem volta.</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" disabled={limpando} onClick={() => setPedir(false)} style={{ ...botao, cursor: 'pointer' }}>Voltar</button>
                <button type="button" disabled={limpando} onClick={() => { void limpar() }} style={{ ...botao, color: 'var(--danger-text)', cursor: 'pointer' }}>{limpando ? 'Limpando…' : 'Apagar a lista'}</button>
              </div>
            </div>
          : <button type="button" onClick={() => { setMensagem(''); setPedir(true) }} style={{ ...botao, marginTop: 8, cursor: 'pointer' }}>Limpar lista</button>}
      </>}
  </div>
}

function Lista({ logs }: { logs: LogJunto[] }) {
  return <ul style={lista}>
    {logs.map((l, n) => {
      const { icone: Icone, nome, cor } = NIVEL[l.nivel]
      return <li key={l.nivel + l.frase} style={{ display: 'flex', gap: 10, padding: '10px 0', borderTop: n ? border : 'none', fontSize: 15, lineHeight: 1.45 }}>
        <Icone size={18} role="img" aria-label={nome} style={{ flexShrink: 0, marginTop: 2, color: cor }} />
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <strong style={{ display: 'block' }}>{l.frase}</strong>
          <span style={{ color: muted, fontSize: 14 }}>{l.vezes > 1 && `${l.vezes} vezes. A última em `}{dataHora(Date.parse(l.ultima))}</span>
          {l.suporte && <span style={{ display: 'block', color: muted, fontSize: 12 }}>Para o suporte: {l.suporte}</span>}
        </span>
      </li>
    })}
  </ul>
}
