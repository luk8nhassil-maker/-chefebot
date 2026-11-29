'use client'
import { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'

import { buscarExtratoFinanceiro, mesFinanceiro, rotuloMesFinanceiro, somarValoresFinanceiros, type ExtratoFinanceiro } from '@/lib/extratoFinanceiro'

type Mensagem = {
  role: 'user' | 'assistant'
  content: string
}


const CATEGORIAS = [
  { key: 'ingredientes', label: '🧄 Ingredientes', cor: 'var(--primary)' },
  { key: 'embalagens', label: '📦 Embalagens', cor: 'var(--info)' },
  { key: 'energia', label: '💡 Energia/Gás', cor: 'var(--primary)' },
  { key: 'funcionarios', label: '👥 Funcionários', cor: 'var(--attention)' },
  { key: 'aluguel', label: '🏠 Aluguel', cor: 'var(--attention)' },
  { key: 'marketing', label: '📱 Marketing', cor: 'var(--info)' },
  { key: 'manutencao', label: '🔧 Manutenção', cor: 'var(--success)' },
  { key: 'outros', label: '📋 Outros', cor: 'var(--foreground-muted)' },
]

export default function ContadorPage() {
  const router = useRouter()
  const [aba, setAba] = useState<'resumo' | 'chat'>('resumo')
  const mesAtual = mesFinanceiro()
  const [mesSelecionado, setMesSelecionado] = useState(mesAtual)
  const [consulta, setConsulta] = useState<{ chave: string; extrato?: ExtratoFinanceiro } | null>(null)
  const [tentativa, setTentativa] = useState(0)
  const chave = [mesSelecionado, tentativa].join(':')
  const resultado = consulta?.chave === chave ? consulta : null
  const extrato = resultado?.extrato
  const custos = extrato?.custos ?? []
  const faturamento = extrato?.faturamento ?? 0
  const mesFechado = extrato?.status.fechado ?? false
  const [fechandoMes, setFechandoMes] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [mensagens, setMensagens] = useState<Mensagem[]>([{
    role: 'assistant',
    content: 'Olá! 👋 Sou o assistente contábil.\n\nEstou pronto para ajudar com as informações fiscais da pizzaria. O que precisa saber?',
  }])
  const [input, setInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const mesLabel = rotuloMesFinanceiro(mesSelecionado)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    buscarExtratoFinanceiro(mesSelecionado, 'mes', controller.signal)
      .then(extrato => { if (!controller.signal.aborted) setConsulta({ chave, extrato }) })
      .catch(() => { if (!controller.signal.aborted) setConsulta({ chave }) })
    return () => controller.abort()
  }, [chave, mesSelecionado])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensagens])

  const msg = (m: string) => { setMensagem(m); setTimeout(() => setMensagem(''), 3000) }

  const fecharMes = async () => {
    if (!extrato || mesFechado || fechandoMes) return
    if (!confirm(`Tem certeza que deseja fechar ${mesLabel}? Após fechar, nenhum lançamento poderá ser editado.`)) return
    setFechandoMes(true)
    try {
      const res = await fetch('/api/financeiro', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mes: mesSelecionado }) })
      if (!res.ok) throw new Error('Falha ao fechar o mês.')
      setTentativa(atual => atual + 1)
      msg('✅ Mês fechado com sucesso!')
    } catch { msg('❌ Erro ao fechar mês.') }
    setFechandoMes(false)
  }

  const enviarChat = async () => {
    if (!input.trim() || chatLoading) return
    const novaMsg: Mensagem = { role: 'user', content: input.trim() }
    const novasMensagens = [...mensagens, novaMsg]
    setMensagens(novasMensagens)
    setInput('')
    setChatLoading(true)
    try {
      const totalCustos = somarValoresFinanceiros(custos, custo => custo.valor)
      const lucro = faturamento - totalCustos
      const res = await fetch('/api/anthropic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system: `Você é um assistente contábil especializado em pequenas empresas brasileiras.\n\nDados financeiros de ${mesLabel}:\n- Faturamento: R$ ${faturamento.toFixed(2)}\n- Total de custos: R$ ${totalCustos.toFixed(2)}\n- Lucro líquido: R$ ${lucro.toFixed(2)}\n- Status do mês: ${mesFechado ? 'FECHADO' : 'Em aberto'}\n\nCustos lançados:\n${custos.map(c => `- ${c.descricao}: R$ ${c.valor.toFixed(2)} (${c.categoria})`).join('\n')}\n\nSeja direto e objetivo. Use linguagem simples.`,
          messages: novasMensagens.map(m => ({ role: m.role, content: m.content }))
        })
      })
      const data = await res.json()
      const resposta = data.content?.[0]?.text || 'Erro ao processar.'
      setMensagens(prev => [...prev, { role: 'assistant', content: resposta }])
    } catch { setMensagens(prev => [...prev, { role: 'assistant', content: 'Erro ao conectar.' }]) }
    setChatLoading(false)
  }

  const totalCustos = somarValoresFinanceiros(custos, custo => custo.valor)
  const lucro = faturamento - totalCustos
  const custosPorCategoria = CATEGORIAS.map(cat => ({ ...cat, total: custos.filter(c => c.categoria === cat.key).reduce((s, c) => s + c.valor, 0) })).filter(c => c.total > 0)

  const inp = { width: '100%', background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', borderRadius: 10, padding: '11px 14px', color: 'var(--foreground)', fontSize: 14, outline: 'none', boxSizing: 'border-box' as const }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--background)', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", paddingBottom: 80 }}>
      <style>{`@keyframes slideUp { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } } @keyframes fadeIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }`}</style>

      {/* Header */}
      <div style={{ background: 'var(--surface)', borderBottom: '1px solid var(--surface)', padding: '14px 16px', position: 'sticky', top: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--success-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>📊</div>
          <div>
            <p style={{ color: 'var(--foreground)', fontSize: 15, fontWeight: 700, margin: 0 }}>Painel do Contador</p>
            <p style={{ color: 'var(--border-strong)', fontSize: 10, margin: 0 }}>{mesLabel} {extrato ? (mesFechado ? '· 🔒 Fechado' : '· Em aberto') : ''}</p>
          </div>
        </div>
        <button onClick={() => fetch('/api/auth/logout', { method: 'POST' }).then(() => router.push('/login'))} style={{ background: 'var(--surface-secondary)', border: '1px solid var(--surface-elevated)', color: 'var(--border-strong)', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: 12 }}>Sair</button>
      </div>

      {mensagem && (
        <div style={{ background: mensagem.includes('✅') ? 'var(--success-soft)' : 'var(--danger)', margin: '12px 16px 0', borderRadius: 10, padding: '10px 14px', color: mensagem.includes('✅') ? 'var(--success)' : 'var(--danger)', fontWeight: 600, fontSize: 13, animation: 'slideUp 0.2s ease' }}>
          {mensagem}
        </div>
      )}

      <div style={{ padding: '12px 16px 0' }}>
        <label>
          Mês do extrato
          <input type="month" value={mesSelecionado} max={mesAtual} disabled={fechandoMes || chatLoading}
            onChange={e => {
              if (!e.target.value || e.target.value > mesAtual) return
              setMesSelecionado(e.target.value)
              setMensagens(atual => atual.slice(0, 1))
            }} />
        </label>
        {!resultado && <p role="status">Carregando extrato…</p>}
        {resultado && !extrato && <p role="alert">Não foi possível carregar o extrato. <button onClick={() => setTentativa(atual => atual + 1)}>Tentar novamente</button></p>}
      </div>
      {extrato && <>
      {/* Abas */}
      <div style={{ display: 'flex', gap: 6, padding: '12px 16px 0' }}>
        {[{ key: 'resumo', label: '📋 Resumo' }, { key: 'chat', label: '🤖 Assistente' }].map(a => (
          <button key={a.key} onClick={() => setAba(a.key as 'resumo' | 'chat')} style={{ flex: 1, padding: '10px', borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, background: aba === a.key ? 'var(--success)' : 'var(--surface-secondary)', color: 'var(--foreground)' }}>
            {a.label}
          </button>
        ))}
      </div>

      <div style={{ padding: '16px' }}>

        {/* ABA RESUMO */}
        {aba === 'resumo' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

            {/* Métricas */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 14, padding: 14 }}>
                <p style={{ color: 'var(--border-strong)', fontSize: 9, fontWeight: 700, textTransform: 'uppercase', margin: '0 0 6px', letterSpacing: 0.5 }}>Faturamento</p>
                <p style={{ color: 'var(--success)', fontSize: 15, fontWeight: 800, margin: 0 }}>R$ {faturamento.toFixed(2).replace('.', ',')}</p>
              </div>
              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 14, padding: 14 }}>
                <p style={{ color: 'var(--border-strong)', fontSize: 9, fontWeight: 700, textTransform: 'uppercase', margin: '0 0 6px', letterSpacing: 0.5 }}>Custos</p>
                <p style={{ color: 'var(--danger)', fontSize: 15, fontWeight: 800, margin: 0 }}>R$ {totalCustos.toFixed(2).replace('.', ',')}</p>
              </div>
              <div style={{ background: 'var(--surface)', border: `1px solid ${lucro >= 0 ? 'color-mix(in srgb, var(--success) 19%, transparent)' : 'color-mix(in srgb, var(--danger) 19%, transparent)'}`, borderRadius: 14, padding: 14 }}>
                <p style={{ color: 'var(--border-strong)', fontSize: 9, fontWeight: 700, textTransform: 'uppercase', margin: '0 0 6px', letterSpacing: 0.5 }}>Lucro</p>
                <p style={{ color: lucro >= 0 ? 'var(--success)' : 'var(--danger)', fontSize: 15, fontWeight: 800, margin: 0 }}>R$ {lucro.toFixed(2).replace('.', ',')}</p>
              </div>
            </div>

            {/* Por categoria */}
            {custosPorCategoria.length > 0 && (
              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 14, padding: 16 }}>
                <p style={{ color: 'var(--border-strong)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, margin: '0 0 12px' }}>Custos por categoria</p>
                {custosPorCategoria.map(cat => (
                  <div key={cat.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ color: 'var(--foreground)', fontSize: 13 }}>{cat.label}</span>
                    <span style={{ color: cat.cor, fontSize: 13, fontWeight: 700 }}>R$ {cat.total.toFixed(2).replace('.', ',')}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Lista de custos */}
            {custos.length > 0 && (
              <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: 14, padding: 16 }}>
                <p style={{ color: 'var(--border-strong)', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, margin: '0 0 12px' }}>Todos os lançamentos</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {custos.slice().reverse().map(c => {
                    const cat = CATEGORIAS.find(cat => cat.key === c.categoria)
                    return (
                      <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface)', borderRadius: 8, padding: '8px 12px' }}>
                        <div>
                          <p style={{ color: 'var(--foreground)', fontSize: 13, fontWeight: 600, margin: 0 }}>{c.descricao}</p>
                          <p style={{ color: 'var(--border-strong)', fontSize: 11, margin: '2px 0 0' }}>{cat?.label} · {c.data}</p>
                        </div>
                        <span style={{ color: 'var(--danger)', fontSize: 13, fontWeight: 700 }}>R$ {c.valor.toFixed(2).replace('.', ',')}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Botão fechar mês */}
            {!mesFechado ? (
              <button onClick={fecharMes} disabled={fechandoMes} style={{ width: '100%', background: fechandoMes ? 'var(--surface-secondary)' : 'var(--success)', border: 'none', borderRadius: 14, padding: '16px', color: 'var(--foreground)', fontSize: 15, fontWeight: 700, cursor: fechandoMes ? 'not-allowed' : 'pointer' }}>
                {fechandoMes ? 'Fechando...' : `🔒 Fechar ${mesLabel}`}
              </button>
            ) : (
              <div style={{ background: 'color-mix(in srgb, var(--success-soft) 13%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 19%, transparent)', borderRadius: 14, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 20 }}>🔒</span>
                <p style={{ color: 'var(--success)', fontSize: 13, fontWeight: 700, margin: 0 }}>Mês fechado — dados protegidos</p>
              </div>
            )}
          </div>
        )}

        {/* ABA CHAT */}
        {aba === 'chat' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 80 }}>
            {mensagens.map((m, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start', animation: 'fadeIn 0.2s ease' }}>
                {m.role === 'assistant' && (
                  <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--success-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, marginRight: 8, flexShrink: 0, marginTop: 2 }}>📊</div>
                )}
                <div style={{ maxWidth: '80%', background: m.role === 'user' ? 'var(--success-soft)' : 'var(--surface)', border: `1px solid ${m.role === 'user' ? 'color-mix(in srgb, var(--success) 19%, transparent)' : 'var(--surface-secondary)'}`, borderRadius: m.role === 'user' ? '18px 18px 4px 18px' : '18px 18px 18px 4px', padding: '12px 16px' }}>
                  <p style={{ color: 'var(--foreground)', fontSize: 14, margin: 0, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{m.content}</p>
                </div>
              </div>
            ))}
            {chatLoading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--success-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>📊</div>
                <div style={{ background: 'var(--surface)', border: '1px solid var(--surface-secondary)', borderRadius: '18px 18px 18px 4px', padding: '12px 16px' }}>
                  <p style={{ color: 'var(--border-strong)', fontSize: 14, margin: 0 }}>Analisando...</p>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Input chat */}
      {aba === 'chat' && (
        <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: 'var(--surface)', borderTop: '1px solid var(--surface-secondary)', padding: '12px 16px' }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && !e.shiftKey && enviarChat()} placeholder="Pergunte algo sobre os dados..." style={{ ...inp, flex: 1 }} />
            <button onClick={enviarChat} disabled={chatLoading || !input.trim()} style={{ background: chatLoading ? 'var(--surface-secondary)' : 'var(--success)', border: 'none', color: 'var(--foreground)', borderRadius: 12, padding: '12px 20px', cursor: chatLoading ? 'not-allowed' : 'pointer', fontSize: 14, fontWeight: 700 }}>
              {chatLoading ? '...' : '➤'}
            </button>
          </div>
        </div>
      )}
      </>}
    </div>
  )
}
