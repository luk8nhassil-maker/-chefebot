'use client'

import { useCallback, useEffect, useState } from 'react'
import { Atualizar, Barras, Bloco, Detalhes, Faixa, Numeros, Painel, panel, SemDados, TelaSimples, texto } from '@/components/TelaSimples'
import { Abre } from '@/components/TelaAqui'
import EntregaWhatsappClient from '../entrega-whatsapp/EntregaWhatsappClient'
import { resumirFilaEntrada, resumirMovimento, type DadosFilaEntrada } from '@/lib/resumoFilaEntrada'

export default function DevWhatsappInboxPage() {
  const [dados, setDados] = useState<DadosFilaEntrada | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  const carregar = useCallback(async () => {
    try {
      const res = await fetch('/api/dev/whatsapp/inbox-status', { cache: 'no-store' })
      if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'Esta tela é só para desenvolvedores.' : 'O sistema não respondeu.')
      setDados(await res.json())
      setErro(null)
    } catch (e) {
      setErro(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Confira a internet deste aparelho.')
    } finally { setCarregando(false) }
  }, [])

  useEffect(() => {
    queueMicrotask(() => { void carregar() })
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void carregar() }, 60_000)
    return () => window.clearInterval(t)
  }, [carregar])

  const resumo = dados && resumirFilaEntrada(dados)
  const mov = dados && resumirMovimento(dados.trafego)
  // Falhou a atualização: o último resultado bom não pode continuar verde.
  const faixa = resumo && (erro && resumo.nivel !== 'problema' ? { nivel: 'atencao' as const, titulo: 'Não consegui atualizar', acao: erro } : resumo)

  return <TelaSimples nome="Fila WhatsApp" pergunta="O robô está lendo as mensagens que os clientes mandam?">
    {!dados && <SemDados erro={erro} />}
    {faixa && resumo && <Faixa rotulo="Situação da Fila WhatsApp" {...faixa} itens={resumo.itens} />}
    <Atualizar em={dados?.checkedAt ?? null} carregando={carregando} aoClicar={() => { setCarregando(true); void carregar() }} />

    {dados && mov && <>
      <Painel nome="Mensagens que os clientes mandaram">
        <p style={{ ...texto, marginBottom: 10 }}>
          <strong style={{ fontSize: 26, fontWeight: 800, color: 'var(--foreground)' }}>{mov.total.toLocaleString('pt-BR')}</strong> nos últimos 7 dias, contando todos os clientes
        </p>
        <Barras linhas={mov.dias} />
        {mov.horaCheia && <p style={{ ...texto, marginTop: 10 }}>Hora mais cheia: <strong style={{ color: 'var(--foreground)' }}>{mov.horaCheia}</strong></p>}
      </Painel>

      <section aria-label="Entrega no cliente" style={{ ...panel, padding: '4px 18px', marginBottom: 12 }}>
        <Abre tela={{ href: '/dev/entrega-whatsapp', texto: 'Abrir em tela cheia' }} linha={<span style={{ display: 'block', padding: '12px 0', fontSize: 15, fontWeight: 700 }}>As mensagens chegaram no cliente?</span>}><EntregaWhatsappClient /></Abre>
      </section>
      <Detalhes>
        <Bloco nome="Hoje, hora a hora">
          {mov.horasHoje.length ? <Barras linhas={mov.horasHoje} /> : <p style={texto}>Nenhuma mensagem hoje ainda.</p>}
        </Bloco>
        {mov.minutoCheio && <Bloco nome="Minuto mais cheio"><p style={texto}>{mov.minutoCheio}</p></Bloco>}
        <Bloco nome="Mensagens que passaram pela fila">
          <Numeros linhas={[
            { nome: 'Entraram', valor: dados.queue.queuedTotal, texto: 'Desde que a fila foi ligada' },
            { nome: 'Lidas pelo robô', valor: dados.queue.doneTotal, texto: 'O robô leu e terminou' },
            { nome: 'Sendo lidas agora', valor: dados.queue.inFlight, texto: 'O robô está cuidando delas' },
          ]} />
        </Bloco>
        <Bloco nome="Para que serve a fila?">
          <p style={texto}>
            Ela guarda a mensagem do cliente até o robô ler. Se o sistema cair, a mensagem não se perde.
            {dados.rollout !== 'all' && ' Antes de colocar todos os clientes na fila, o suporte precisa conferir se ela aguenta a hora mais cheia.'}
          </p>
        </Bloco>
      </Detalhes>
    </>}
  </TelaSimples>
}
