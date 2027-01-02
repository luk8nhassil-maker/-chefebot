'use client'
import { useEffect, useState } from 'react'
import { border, botao, lista, muted, texto } from '@/components/TelaSimples'
import { campo } from './Aprendizado'

type Acesso = { name: string; username: string; role: string; ativo: boolean }
const LINK = 'https://chefebot-pjif.vercel.app/login'
const abrirWhatsapp = (mensagem: string) => window.open('https://wa.me/?text=' + encodeURIComponent(mensagem), '_blank')
const rotulo = { display: 'block', marginBottom: 10, fontSize: 14, fontWeight: 700 } as const

export function ClientesAcesso({ senhasCriadas }: { senhasCriadas: Record<string, string> }) {
  const [acessos, setAcessos] = useState<Acesso[] | null>([])
  useEffect(() => {
    fetch('/api/funcionarios').then(async r => {
      const v: unknown = r.ok ? await r.json() : null
      setAcessos(Array.isArray(v) ? (v as Acesso[]).filter(f => f.role === 'admin') : null)
    }).catch(() => setAcessos(null))
  }, [])

  if (acessos === null) return <p role="status" style={{ ...texto, marginBottom: 12 }}>Não consegui ler os acessos já criados.</p>
  if (!acessos.length) return null
  return <section aria-label="Acessos já criados" style={{ marginBottom: 14 }}>
    <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>Já criados</h2>
    <ul style={lista}>
      {acessos.map((c, n) => <li key={c.username} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 0', borderTop: n ? border : 'none', fontSize: 15, lineHeight: 1.45 }}>
        <span style={{ minWidth: 0 }}><strong style={{ display: 'block' }}>{c.name}</strong><span style={{ color: muted, fontSize: 14 }}>Usuário: {c.username}. {c.ativo ? 'Ativo' : 'Desligado'}</span></span>
        <button type="button" aria-label={`Enviar o acesso de ${c.name} pelo WhatsApp`} style={{ ...botao, flexShrink: 0, cursor: 'pointer' }}
          onClick={() => abrirWhatsapp(`*ChefeBot — Acesso de Teste* 🍕\n\n*Pizzaria:* ${c.name}\n*Link:* ${LINK}\n*Usuario:* ${c.username}\n*Senha:* ${senhasCriadas[c.username] || '(senha definida no cadastro)'}\n\nExplore o painel, teste o cardapio e veja como funciona. Qualquer duvida e so chamar! 😊`)}>Enviar</button>
      </li>)}
    </ul>
  </section>
}

export function NovoClienteDevForm({ onCriado }: { onCriado: (usuario: string, senha: string) => void }) {
  const [nome, setNome] = useState('')
  const [usuario, setUsuario] = useState('')
  const [senha, setSenha] = useState('')
  const [criando, setCriando] = useState(false)
  const [erro, setErro] = useState('')
  const [criado, setCriado] = useState<string | null>(null)

  async function criar() {
    if (!nome || !usuario || !senha || criando) return
    setCriando(true); setErro(''); setCriado(null)
    try {
      const r = await fetch('/api/funcionarios', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome, username: usuario, password: senha, role: 'admin' }) })
      if (r.ok) { onCriado(usuario, senha); setCriado(usuario); setNome(''); setUsuario(''); setSenha('') }
      else setErro(r.status === 400 ? 'Não criei. Talvez esse usuário já exista.' : 'Não consegui criar. Tente de novo.')
    } catch { setErro('Não consegui criar. Confira a internet.') }
    setCriando(false)
  }

  return <form onSubmit={e => { e.preventDefault(); void criar() }} style={{ paddingBottom: 14 }}>
    <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 8px' }}>Criar acesso</h2>
    <label style={rotulo}>Nome da pizzaria<input value={nome} onChange={e => setNome(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
    <label style={rotulo}>Usuário<input value={usuario} autoCapitalize="none" autoComplete="off" onChange={e => setUsuario(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
    <label style={rotulo}>Senha<input type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
    <button type="submit" disabled={criando || !nome || !usuario || !senha} style={{ ...botao, cursor: 'pointer' }}>{criando ? 'Criando…' : 'Criar acesso'}</button>
    {erro && <p role="alert" style={{ ...texto, marginTop: 10, color: 'var(--danger-text)', fontWeight: 700 }}>{erro}</p>}
    {criado && <div role="status" style={{ marginTop: 12 }}>
      <p style={{ ...texto, marginBottom: 8 }}>Acesso de <strong>{criado}</strong> guardado.</p>
      <button type="button" style={{ ...botao, cursor: 'pointer' }}
        onClick={() => abrirWhatsapp(`Ola! Aqui e a Ominix IA. 👋\n\nSeu acesso ao *ChefeBot* esta pronto para teste!\n\n🍕 *O que e o ChefeBot?*\nUm sistema completo de pedidos via WhatsApp para sua pizzaria. Seu cliente faz o pedido direto pelo WhatsApp — sem app, sem complicacao.\n\n🔗 *Link de acesso:*\n${LINK}\n\n👤 *Usuario:* ${criado}\n🔑 *Senha:* (a que voce definiu)\n\n📱 *O que explorar:*\n• Painel de pedidos em tempo real\n• Dashboard com faturamento\n• Cardapio dinamico\n• Configuracoes da pizzaria\n\nQualquer duvida e so chamar! 😊`)}>Enviar pelo WhatsApp</button>
    </div>}
  </form>
}

const FRASE = 'RESETAR CHEFEBOT'

export function ResetOperacional() {
  const [senha, setSenha] = useState('')
  const [frase, setFrase] = useState('')
  const [apagando, setApagando] = useState(false)
  const [resultado, setResultado] = useState<{ ok: boolean; msg: string } | null>(null)
  const pronto = frase === FRASE && !!senha && !apagando

  async function apagar() {
    if (!pronto) return
    setApagando(true); setResultado(null)
    try {
      const r = await fetch('/api/dev/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha, frase }) })
      const d = await r.json()
      if (d.ok) { setResultado({ ok: true, msg: `Pronto. Os pedidos e as conversas foram apagados. Conversas: ${d.detalhes?.sessoes ?? 0}.` }); setSenha(''); setFrase('') }
      else setResultado({ ok: false, msg: d.error || 'Não consegui apagar. Confira a senha.' })
    } catch { setResultado({ ok: false, msg: 'Não sei se apagou: a internet caiu no meio. Confira os pedidos antes de tentar de novo.' }) }
    setApagando(false)
  }

  return <form onSubmit={e => { e.preventDefault(); void apagar() }} style={{ paddingBottom: 14 }}>
    <p style={{ margin: '4px 0 12px', padding: '10px 14px', borderRadius: 12, background: 'var(--danger-surface)', color: 'var(--danger-text)', fontSize: 14, fontWeight: 700, lineHeight: 1.45 }}>
      Apaga de verdade todos os pedidos da loja, inclusive os de hoje, e as conversas do robô. Não tem volta. O cardápio, as configurações e as senhas ficam.
    </p>
    <label style={rotulo}>Senha para apagar<input type="password" autoComplete="off" value={senha} onChange={e => setSenha(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
    <label style={rotulo}>Para confirmar, escreva {FRASE}<input value={frase} autoComplete="off" onChange={e => setFrase(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
    <button type="submit" disabled={!pronto} style={{ ...botao, ...(pronto ? { background: 'var(--danger)', color: '#fff', cursor: 'pointer' } : { color: muted, cursor: 'not-allowed' }) }}>{apagando ? 'Apagando…' : 'Apagar pedidos e conversas'}</button>
    {resultado && <p role={resultado.ok ? 'status' : 'alert'} style={{ ...texto, marginTop: 10, fontWeight: 700, color: resultado.ok ? 'var(--success-text)' : 'var(--danger-text)' }}>{resultado.msg}</p>}
  </form>
}
