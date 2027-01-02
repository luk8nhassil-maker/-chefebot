'use client'

import { useCallback, useEffect, useState } from 'react'
import { Atualizar, Bloco, dataHora, Detalhes, Faixa, lista, muted, Numeros, panel, SemDados, TelaSimples, texto, Itens } from '@/components/TelaSimples'
import { Abre } from '@/components/TelaAqui'
import EntregaWhatsappClient from '../../entrega-whatsapp/EntregaWhatsappClient'
import { detalharCentral, resumirCentral, type SinalGeral, type SnapshotMonitor } from '@/lib/resumoCentralWhatsapp'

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
  const detalhes = snapshot ? detalharCentral(snapshot) : null

  return <TelaSimples nome="Central WhatsApp" pergunta="Está tudo bem? Tem alguma mensagem parada?">
    {!dados && <SemDados erro={error} />}
    {faixa && resumo && <Faixa rotulo="Situação da Central WhatsApp" {...faixa} itens={resumo.itens} />}
    <Atualizar em={snapshot?.checkedAt ?? null} carregando={loading} aoClicar={() => { setLoading(true); void refresh() }} />

    <section aria-label="Entrega no cliente" style={{ ...panel, padding: '4px 18px', marginBottom: 12 }}>
      <Abre tela={{ href: '/dev/entrega-whatsapp', texto: 'Abrir em tela cheia' }} linha={<span style={{ display: 'block', padding: '12px 0', fontSize: 15, fontWeight: 700 }}>As mensagens chegaram no cliente?</span>}><EntregaWhatsappClient /></Abre>
    </section>
    {detalhes && <Detalhes>
      <Bloco nome="O que faz tudo funcionar">
        <Itens itens={detalhes.servicos.map(i => ({ nome: `${i.nome} (${i.tecnico})`, nivel: i.nivel, texto: `${i.estado}. ${i.texto}` }))} />
      </Bloco>
      <Bloco nome={`Mensagens que passaram pela fila${detalhes.desde ? ` desde ${detalhes.desde}` : ''}`}>
        {detalhes.contagem.length ? <Numeros linhas={detalhes.contagem} /> : <p style={texto}>Não deu para ler os números agora.</p>}
      </Bloco>
      <Bloco nome="O que passa pela fila?">
        <p style={texto}>{detalhes.uso}</p>
      </Bloco>
      {detalhes.falhas.length > 0 && <Bloco nome="Últimas falhas">
        <ul style={lista}>
          {detalhes.falhas.map((f, n) => <li key={n} style={{ padding: '6px 0', fontSize: 14, lineHeight: 1.45 }}>
            <strong>{dataHora(f.quando)}</strong>: {f.texto}. <span style={{ color: muted, fontSize: 12 }}>Código para o suporte: {f.codigo}</span>
          </li>)}
        </ul>
      </Bloco>}
    </Detalhes>}
  </TelaSimples>
}
