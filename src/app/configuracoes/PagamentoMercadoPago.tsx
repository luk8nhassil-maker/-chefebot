'use client'
import { useEffect, useState } from 'react'

// Pagamento (Lucas, 2027-01-02): Pix manual não é usado — fora.
// O que vale é o Pix automático do Mercado Pago, que já existe no
// sistema (/api/admin/integracoes/mercadopago). A chave de acesso
// nunca aparece: só mascarada (••••1234), guardada criptografada.
// Botões essenciais (os que funcionam hoje, Lucas 2027-01-02):
// Salvar no Mercado Pago · Desligar Pix automático ·
// Testar Mercado Pago · Desconectar Mercado Pago.
type MpPublico = {
  enabled: boolean
  configured: boolean
  tokenMasked: string | null
  payerEmailFallback?: string
  lastTestAt?: string
  lastTestOk?: boolean
  lastTestMessage?: string
}

const FONT = "'Archivo', sans-serif"
const TEXT = 'var(--foreground)'
const TEXT2 = 'var(--foreground-secondary)'
const BORDER = '1px solid var(--border)'
const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--background)', border: '1px solid var(--surface-secondary)',
  borderRadius: 10, padding: '13px 14px', color: TEXT, fontSize: 16, outline: 'none',
  boxSizing: 'border-box', minHeight: 50, fontFamily: FONT,
}
const labelStyle: React.CSSProperties = {
  color: TEXT2, fontSize: 12, fontWeight: 700, display: 'block', marginBottom: 7,
  textTransform: 'uppercase', letterSpacing: '0.5px',
}
const botaoBase: React.CSSProperties = {
  minHeight: 52, borderRadius: 12, fontSize: 14, fontWeight: 850,
  cursor: 'pointer', fontFamily: FONT, boxSizing: 'border-box',
}

export default function PagamentoMercadoPago({ previaFicticia, limitePico, onLimitePico }: {
  previaFicticia: boolean
  limitePico: number
  onLimitePico: (valor: number) => void
}) {
  const [mp, setMp] = useState<MpPublico | null>(previaFicticia
    ? { enabled: true, configured: true, tokenMasked: '********1234', payerEmailFallback: 'pizzaria@exemplo.com', lastTestOk: true, lastTestMessage: 'Conexao Mercado Pago validada.' }
    : null)
  const [email, setEmail] = useState(previaFicticia ? 'pizzaria@exemplo.com' : '')
  const [chaveNova, setChaveNova] = useState('')
  const [estado, setEstado] = useState<'' | 'salvando' | 'salvo' | 'erro' | 'testando'>('')
  const [confirmarDesconectar, setConfirmarDesconectar] = useState(false)

  useEffect(() => {
    if (previaFicticia) return
    fetch('/api/admin/integracoes/mercadopago')
      .then(r => (r.ok ? r.json() : null))
      .then((data: MpPublico | null) => {
        if (data) { setMp(data); setEmail(data.payerEmailFallback ?? '') }
      })
      .catch(() => setEstado('erro'))
  }, [previaFicticia])

  const guardar = async (corpo: Record<string, unknown>) => {
    if (previaFicticia) { setEstado('salvo'); return true }
    setEstado('salvando')
    try {
      const res = await fetch('/api/admin/integracoes/mercadopago', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.config) { setMp(data.config); setEstado('salvo'); return true }
    } catch { /* cai no erro abaixo */ }
    setEstado('erro')
    return false
  }

  // Salvar no Mercado Pago: e-mail + chave nova (se colou), já ligando.
  const salvar = async () => {
    const corpo: Record<string, unknown> = { payerEmailFallback: email.trim() }
    if (chaveNova.trim()) { corpo.accessToken = chaveNova.trim(); corpo.enabled = true }
    if (previaFicticia && chaveNova.trim() && mp) {
      setMp({ ...mp, enabled: true, configured: true, tokenMasked: `********${chaveNova.trim().slice(-4)}` })
    }
    const ok = await guardar(corpo)
    if (ok) setChaveNova('')
  }

  // Desligar Pix automático (desligado, o mesmo botão liga de volta).
  const alternar = async () => {
    if (!mp) return
    const enabled = !mp.enabled
    if (previaFicticia) { setMp({ ...mp, enabled }); setEstado('salvo'); return }
    await guardar({ enabled })
  }

  const testar = async () => {
    if (previaFicticia) {
      if (mp) setMp({ ...mp, lastTestOk: true, lastTestMessage: 'Conexao Mercado Pago validada.' })
      setEstado('salvo')
      return
    }
    setEstado('testando')
    try {
      const res = await fetch('/api/admin/integracoes/mercadopago/test', { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (data?.config) setMp(data.config)
      setEstado(res.ok ? 'salvo' : 'erro')
    } catch { setEstado('erro') }
  }

  // Desconectar Mercado Pago: apaga a chave guardada e desliga.
  const desconectar = async () => {
    setConfirmarDesconectar(false)
    if (previaFicticia) {
      if (mp) setMp({ ...mp, enabled: false, configured: false, tokenMasked: null, lastTestOk: undefined, lastTestMessage: undefined })
      setEstado('salvo')
      return
    }
    await guardar({ clearToken: true, enabled: false })
  }

  const ligado = Boolean(mp?.enabled && mp?.configured)
  const ultimos4 = mp?.tokenMasked ? mp.tokenMasked.slice(-4) : null
  const ocupado = estado === 'salvando' || estado === 'testando'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <img src="/cardapio/ilustracoes/pagamento/pix-oficial.png" alt="Pix" width={44} height={44}
          style={{ width: 44, height: 44, flex: '0 0 44px', display: 'block', objectFit: 'contain' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 13, fontWeight: 900, color: TEXT, textTransform: 'uppercase', letterSpacing: '0.8px' }}>Pagamento</span>
          <span style={{ display: 'block', fontSize: 15, fontWeight: 800, color: TEXT }}>Pix automático · Mercado Pago</span>
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: ligado ? '#1e7a3c' : TEXT2 }}>
        {!mp ? 'Carregando…' : ligado ? 'Ligado — confirma sozinho quando o cliente paga'
          : mp.configured ? 'Desligado' : 'Falta a chave de acesso'}
        {ultimos4 && <span style={{ color: TEXT2, fontWeight: 700 }}> · chave ••••{ultimos4}</span>}
      </p>

      <div>
        <label style={labelStyle} htmlFor="mp-email">E-mail de quem paga</label>
        <input id="mp-email" type="email" inputMode="email" autoComplete="off" value={email}
          onChange={e => setEmail(e.target.value)} style={inputStyle} placeholder="pizzaria@exemplo.com" />
      </div>

      <div>
        <label style={labelStyle} htmlFor="mp-chave">Chave de acesso do Mercado Pago</label>
        <input id="mp-chave" type="password" autoComplete="off" value={chaveNova}
          onChange={e => setChaveNova(e.target.value)} style={inputStyle}
          placeholder={mp?.configured ? 'Colar nova chave para trocar' : 'Colar a chave de acesso'} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button type="button" onClick={() => void salvar()} disabled={!mp || ocupado}
          style={{ ...botaoBase, width: '100%', border: 'none', background: 'var(--primary)',
            color: 'var(--primary-foreground)', opacity: mp ? 1 : 0.5 }}>
          {estado === 'salvando' ? 'Salvando…' : 'Salvar no Mercado Pago'}
        </button>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8 }}>
          <button type="button" onClick={() => void alternar()} disabled={!mp || ocupado}
            style={{ ...botaoBase, border: BORDER, background: 'var(--background)', color: TEXT,
              opacity: mp ? 1 : 0.5 }}>
            {mp?.enabled ? 'Desligar Pix automático' : 'Ligar Pix automático'}
          </button>
          <button type="button" onClick={() => void testar()} disabled={!mp?.configured || ocupado}
            style={{ ...botaoBase, border: BORDER, background: 'var(--background)', color: TEXT,
              opacity: mp?.configured ? 1 : 0.5 }}>
            {estado === 'testando' ? 'Testando…' : 'Testar Mercado Pago'}
          </button>
        </div>

        {confirmarDesconectar ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8 }}>
            <button type="button" onClick={() => void desconectar()} disabled={ocupado}
              style={{ ...botaoBase, border: 'none', background: 'var(--danger)', color: '#fff' }}>
              Sim, desconectar
            </button>
            <button type="button" onClick={() => setConfirmarDesconectar(false)}
              style={{ ...botaoBase, border: BORDER, background: 'var(--background)', color: TEXT }}>
              Cancelar
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmarDesconectar(true)}
            disabled={!mp?.configured || ocupado}
            style={{ ...botaoBase, width: '100%', minHeight: 48, border: 'none',
              background: 'var(--danger-soft, rgba(220,38,38,0.10))', color: 'var(--danger)',
              opacity: mp?.configured ? 1 : 0.5 }}>
            Desconectar Mercado Pago
          </button>
        )}

        {mp?.lastTestMessage && (
          <span style={{ fontSize: 12, fontWeight: 700, color: mp.lastTestOk ? '#1e7a3c' : 'var(--danger)' }}>
            {mp.lastTestOk ? '✓ ' : ''}{mp.lastTestMessage.replace('Conexao', 'Conexão')}
          </span>
        )}
        {estado !== '' && estado !== 'testando' && estado !== 'salvando' && (
          <span style={{ fontSize: 12, fontWeight: 700, color: estado === 'salvo' ? '#1e7a3c' : 'var(--danger)' }}>
            {estado === 'salvo' ? 'Salvo ✓' : 'Não salvou, tente de novo'}
          </span>
        )}
      </div>

      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
        <label style={labelStyle} htmlFor="limite-pico">Limite no pico</label>
        <input id="limite-pico" type="number" min={0} inputMode="numeric" value={limitePico}
          onChange={e => onLimitePico(Number(e.target.value))} style={inputStyle} placeholder="0 = sem limite" />
      </div>
    </div>
  )
}
