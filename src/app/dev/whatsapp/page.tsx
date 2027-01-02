'use client'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Atualizar, Bloco, botao, dataHora, Detalhes, Faixa, lista, muted, Painel, SemDados, TelaSimples, texto } from '@/components/TelaSimples'
import { explicarDuvida, explicarRecusaTeste, proximaConsulta, resumirTecnico, resumirTeste, testeEmAberto, testeMaisNovo, type DadosTecnico, type Teste } from '@/lib/resumoWhatsappTecnico'

const forte = { color: 'var(--foreground)' }

function getUserRole(): string | null {
  if (typeof document === 'undefined') return null
  try {
    const cookies = document.cookie.split(';')
    for (const c of cookies) {
      const trimmed = c.trim()
      if (trimmed.startsWith('auth-user=')) {
        const raw = trimmed.substring('auth-user='.length)
        let decoded = raw
        try { decoded = decodeURIComponent(raw) } catch { decoded = raw }
        if (decoded.startsWith('%7B')) try { decoded = decodeURIComponent(decoded) } catch {}
        const user = JSON.parse(decoded)
        return user?.role ?? null
      }
    }
  } catch { return null }
  return null
}

export default function WhatsappDiagPage() {
  const router = useRouter()
  const [lido, setLido] = useState<{ dados: DadosTecnico; em: number } | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const [semAcompanhar, setSemAcompanhar] = useState(false)
  const [visto, setVisto] = useState<{ teste: Teste | null; em: number }>({ teste: null, em: 0 })
  const receberTeste = useCallback((t: Teste | null) => setVisto(v => ({ teste: testeMaisNovo(v.teste, t), em: Date.now() })), [])

  const buscar = useCallback(() => {
    fetch('/api/dev/whatsapp/canary', { cache: 'no-store' })
      .then((r) => {
        if (!r.ok) throw new Error('O sistema não respondeu.')
        return r.json()
      })
      .then((dados: DadosTecnico) => { setLido({ dados, em: Date.now() }); receberTeste(dados.canary); setErro(null) })
      .catch((e) => setErro(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Confira a internet deste aparelho.'))
      .finally(() => setCarregando(false))
  }, [receberTeste])

  useEffect(() => {
    const role = getUserRole()
    if (role !== 'dev' && role !== 'admin') { router.push('/login'); return }
    // O diagnóstico completo só carrega ao abrir e no botão Atualizar.
    buscar()
  }, [router, buscar])

  // Com teste em aberto, acompanha só o registro do teste e para quando ele
  // termina. Aba escondida não consulta; ao voltar, confere na hora.
  const teste = visto.teste
  const esperandoToken = testeEmAberto(teste) ? teste!.token : null
  useEffect(() => {
    if (!esperandoToken) return
    const inicio = Date.now()
    let vivo = true, lendo = false, falhas = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const agendar = () => {
      clearTimeout(timer)
      const espera = proximaConsulta(Date.now() - inicio)
      if (!vivo || document.hidden) return
      if (espera === null) setSemAcompanhar(true)
      else timer = setTimeout(olhar, espera)
    }
    const olhar = async () => {
      if (!vivo || lendo || document.hidden) return
      lendo = true
      try {
        const r = await fetch('/api/dev/whatsapp/canary?so=teste', { cache: 'no-store' })
        if (!r.ok) throw new Error('sem resposta')
        const { canary } = await r.json() as { canary: Teste | null }
        if (!vivo) return
        falhas = 0
        setSemAcompanhar(false)
        receberTeste(canary)
      } catch {
        if (vivo && ++falhas >= 3) setSemAcompanhar(true)
      } finally {
        lendo = false
        agendar()
      }
    }
    const aoTrocarAba = () => { if (document.hidden) clearTimeout(timer); else void olhar() }
    document.addEventListener('visibilitychange', aoTrocarAba)
    agendar()
    return () => { vivo = false; clearTimeout(timer); document.removeEventListener('visibilitychange', aoTrocarAba) }
  }, [esperandoToken, receberTeste])

  const executarTeste = () => {
    setEnviando(true)
    setAviso(null)
    fetch('/api/dev/whatsapp/canary', { method: 'POST' })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        // O resultado de um teste feito aparece no quadro "Último teste".
        if (!r.ok) setAviso(explicarRecusaTeste(r.status, body?.retryAfterSeconds))
        else if (body?.canary) { setSemAcompanhar(false); receberTeste(body.canary) }
      })
      .catch(() => setAviso('Não sei se o teste foi feito. Toque em Atualizar antes de tentar de novo.'))
      .finally(() => {
        setEnviando(false)
        buscar()
      })
  }

  const dados = lido?.dados
  const resumo = dados && resumirTecnico(dados)
  // Falhou a atualização: o último resultado bom não pode continuar verde.
  const faixa = resumo && (erro && resumo.nivel !== 'problema' ? { nivel: 'atencao' as const, titulo: 'Não consegui atualizar', acao: erro } : resumo)
  const resultado = teste ? resumirTeste(teste, visto.em) : null
  const parado = enviando || !dados?.canaryPhoneConfigured
  const duvidas = dados?.quarantine?.items ?? []

  return <TelaSimples nome="WhatsApp técnico" pergunta="O WhatsApp está pronto? Uma mensagem de verdade vai e volta?">
    {!dados && <SemDados erro={erro} />}
    {faixa && resumo && <Faixa rotulo="Situação do WhatsApp" {...faixa} itens={resumo.itens} />}
    <Atualizar em={lido?.em ?? null} carregando={carregando} aoClicar={() => { setCarregando(true); buscar() }} />

    {dados && <>
      <Painel nome="Fazer um teste de verdade">
        {dados.canaryPhoneConfigured ? <ol style={{ ...texto, margin: '0 0 14px', paddingLeft: 20, listStyle: 'decimal' }}>
          <li>Pegue o celular de teste ({dados.canaryPhoneMascarado}).</li>
          <li>Toque no botão. O robô manda um código para esse celular.</li>
          <li>Responda só com o código.</li>
          <li>Volte aqui: a tela mostra sozinha quando a resposta chegar.</li>
        </ol> : <p style={{ ...texto, marginBottom: 14 }}>Falta cadastrar o número do celular de teste. Peça ao suporte.</p>}
        <button type="button" onClick={executarTeste} disabled={parado}
          style={{ ...botao, width: '100%', minHeight: 50, border: 'none', background: parado ? 'var(--disabled-background)' : 'var(--primary)', color: parado ? 'var(--disabled-foreground)' : 'var(--primary-foreground)', fontSize: 16, cursor: parado ? 'not-allowed' : 'pointer' }}>
          {enviando ? 'Enviando…' : 'Mandar mensagem de teste'}
        </button>
        <p style={{ ...texto, fontSize: 13, marginTop: 8 }}>Nenhum cliente recebe esta mensagem.</p>
        {aviso && <p role="alert" style={{ margin: '12px 0 0', padding: '12px 14px', borderRadius: 12, background: 'var(--attention-surface)', color: 'var(--attention-text)', fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}>{aviso}</p>}
      </Painel>

      {teste && resultado && <>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px' }}>Último teste, {dataHora(teste.createdAt)}</h2>
        <Faixa rotulo="Último teste" nivel={resultado.nivel} titulo={resultado.titulo} acao={resultado.acao} itens={resultado.passos} />
        {semAcompanhar && esperandoToken && <p role="status" style={{ ...texto, margin: '0 0 14px', fontWeight: 700, color: 'var(--attention-text)' }}>Não estou conseguindo acompanhar. Toque em Atualizar para ver o resultado.</p>}
      </>}

      <Detalhes>
        <Bloco nome="Último movimento">
          <p style={texto}>Último cliente que escreveu: <strong style={forte}>{dados.inboundLastSeenAt ? dataHora(dados.inboundLastSeenAt) : 'sem registro'}</strong></p>
          <p style={texto}>Último envio do robô: <strong style={forte}>{dados.outboundLastSuccessAt ? dataHora(dados.outboundLastSuccessAt) : 'sem registro'}</strong></p>
        </Bloco>
        {dados.canaryPhoneConfigured && <Bloco nome="Celular de teste">
          <p style={texto}>{dados.manualConversation ? 'Uma pessoa assumiu a conversa neste número, mas o teste funciona mesmo assim.' : 'O robô responde normalmente neste número.'}</p>
        </Bloco>}
        {teste && <Bloco nome="Dados do último teste">
          <p style={texto}>Código usado: <strong style={forte}>{teste.token}</strong>. Valia até {dataHora(teste.expiresAt)}.</p>
          {typeof teste.outboundLatencyMs === 'number' && <p style={texto}>O envio levou {(teste.outboundLatencyMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} segundos.</p>}
          <p style={{ ...texto, fontSize: 12, overflowWrap: 'anywhere' }}>Código para o suporte: {[
            teste.state,
            `envio ${teste.outboundHttpStatus ?? '-'}/${teste.outboundAttempts ?? 0}/${teste.outboundMessageIdMasked || '-'}/${teste.outboundError || '-'}`,
            `confirmação ${teste.ackHttpStatus ?? '-'}/${teste.ackAttempts ?? 0}/${teste.ackMessageIdMasked || '-'}/${teste.ackError || '-'}`,
          ].join(' · ')}</p>
        </Bloco>}
        {duvidas.length > 0 && <Bloco nome="Mensagens com dúvida">
          <p style={texto}>O sistema não sabe se elas foram enviadas. Ele não manda de novo sozinho, para o cliente não receber duas vezes.</p>
          <ul style={lista}>
            {duvidas.map((item, n) => {
              const d = explicarDuvida(item)
              return <li key={n} style={{ padding: '8px 0', fontSize: 14, lineHeight: 1.45 }}>
                <strong>Mensagem {n + 1}:</strong> {d.texto}. <span style={{ color: muted, fontSize: 12 }}>Código para o suporte: {d.codigo}</span>
              </li>
            })}
          </ul>
        </Bloco>}
      </Detalhes>
    </>}
  </TelaSimples>
}
