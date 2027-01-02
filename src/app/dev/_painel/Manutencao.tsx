'use client'
import { useEffect, useState } from 'react'
import { border, botao, lista, muted, texto } from '@/components/TelaSimples'
import { campo } from './Aprendizado'

type Acesso = { name: string; username: string; role: string }
const rotulo = { display: 'block', marginBottom: 10, fontSize: 14, fontWeight: 700 } as const

/** Desligado por escolha do dono (02/01/2027): o login seria de administrador da loja real. */
export function AcessosDeTeste() {
  const [acessos, setAcessos] = useState<Acesso[] | null | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    fetch('/api/funcionarios').then(async r => {
      const v: unknown = r.ok ? await r.json() : null
      return Array.isArray(v) ? (v as Acesso[]).filter(f => f.role === 'admin') : null
    }).catch(() => null).then(v => { if (vivo) setAcessos(v) })
    return () => { vivo = false }
  }, [])

  return <>
    <p style={{ ...texto, marginBottom: 8 }}><strong style={{ color: 'var(--foreground)' }}>Desligado por enquanto.</strong> Um acesso criado aqui abriria a sua loja de verdade, com seus pedidos, suas vendas e os telefones dos clientes.</p>
    <p style={texto}>Para mostrar o sistema a outra pizzaria, o certo é ter uma loja de demonstração, com dados inventados. Ela ainda não existe.</p>
    <p role="status" style={{ ...texto, marginTop: 8 }}>{acessos === undefined ? 'Conferindo se ficou algum acesso criado…'
      : acessos === null ? 'Não consegui conferir se ficou algum acesso criado.'
      : acessos.length === 0 ? 'Nenhum acesso de teste foi criado.'
      : 'Criados antes, sem entrada liberada:'}</p>
    {!!acessos?.length && <ul style={lista}>
      {acessos.map((c, n) => <li key={c.username} style={{ padding: '10px 0', borderTop: n ? border : 'none', fontSize: 15, lineHeight: 1.45 }}><strong style={{ display: 'block' }}>{c.name}</strong><span style={{ color: muted, fontSize: 14 }}>Usuário: {c.username}</span></li>)}
    </ul>}
  </>
}

const FRASE = 'RESETAR CHEFEBOT'

export function ResetOperacional() {
  const [senha, setSenha] = useState('')
  const [frase, setFrase] = useState('')
  const [apagando, setApagando] = useState(false)
  const [resultado, setResultado] = useState<{ ok: boolean; msg: string } | null>(null)
  const [previa, setPrevia] = useState<{ senhaCadastrada: boolean; pedidos: number | null } | null | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    fetch('/api/dev/reset', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null).then(v => { if (vivo) setPrevia(v) })
    return () => { vivo = false }
  }, [])
  const semSenha = previa?.senhaCadastrada === false
  const pronto = frase === FRASE && !!senha && !apagando && !semSenha

  async function apagar() {
    if (!pronto) return
    setApagando(true); setResultado(null)
    try {
      const r = await fetch('/api/dev/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha, frase }) })
      const d = await r.json()
      if (d.ok) { setResultado({ ok: true, msg: `Pronto. Os pedidos foram apagados, e o robô antigo esqueceu onde parou com ${d.detalhes?.sessoes ?? 0} clientes.` }); setSenha(''); setFrase('') }
      else setResultado({ ok: false, msg: d.error || 'Não consegui apagar. Confira a senha.' })
    } catch { setResultado({ ok: false, msg: 'Não sei se apagou: a internet caiu no meio. Confira os pedidos antes de tentar de novo.' }) }
    setApagando(false)
  }

  return <form onSubmit={e => { e.preventDefault(); void apagar() }} style={{ paddingBottom: 14 }}>
    <p style={{ margin: '4px 0 12px', padding: '10px 14px', borderRadius: 12, background: 'var(--danger-surface)', color: 'var(--danger-text)', fontSize: 14, fontWeight: 700, lineHeight: 1.45 }}>
      Apaga de verdade todos os pedidos da loja, os de hoje e os antigos. Não tem volta.
    </p>
    <p role="status" style={{ ...texto, marginBottom: 8 }}>{previa === undefined ? 'Contando os pedidos…'
      : typeof previa?.pedidos === 'number' ? <>Hoje seriam apagados <strong style={{ color: 'var(--foreground)' }}>{previa.pedidos.toLocaleString('pt-BR')} {previa.pedidos === 1 ? 'pedido' : 'pedidos'}</strong>.</>
      : 'Não consegui contar quantos pedidos seriam apagados.'}</p>
    <p style={{ ...texto, marginBottom: 12 }}>Também esquece em que ponto o robô antigo parou com cada cliente e quais conversas o atendente tinha assumido. Ficam o cardápio, os ajustes, as senhas, o histórico das mensagens e a memória do robô novo.</p>
    {semSenha && <p role="note" style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 12, background: 'var(--info-surface)', color: 'var(--info-text)', fontSize: 14, lineHeight: 1.45 }}>
      <strong>Travado:</strong> a senha para apagar ainda não foi cadastrada no servidor. Enquanto isso, ninguém apaga nada por aqui. <span style={{ display: 'block', fontSize: 12, marginTop: 4 }}>Para o suporte: cadastrar DEV_RESET_PASSWORD na Vercel.</span>
    </p>}
    {!semSenha && <><label style={rotulo}>Senha para apagar<input type="password" autoComplete="off" value={senha} onChange={e => setSenha(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
    <label style={rotulo}>Para confirmar, escreva {FRASE}<input value={frase} autoComplete="off" onChange={e => setFrase(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
    <button type="submit" disabled={!pronto} style={{ ...botao, ...(pronto ? { background: 'var(--danger)', color: '#fff', cursor: 'pointer' } : { color: muted, cursor: 'not-allowed' }) }}>{apagando ? 'Apagando…' : 'Apagar pedidos e conversas'}</button></>}
    {resultado && <p role={resultado.ok ? 'status' : 'alert'} style={{ ...texto, marginTop: 10, fontWeight: 700, color: resultado.ok ? 'var(--success-text)' : 'var(--danger-text)' }}>{resultado.msg}</p>}
  </form>
}
