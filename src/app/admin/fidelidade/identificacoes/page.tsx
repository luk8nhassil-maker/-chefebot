'use client'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import PanelShell from '@/components/PanelShell'
import ConfirmDialog from '@/components/ConfirmDialog'
import type { IdentificacaoPainel } from '@/lib/identificacaoPremio'

const RECEITA = 'https://servicos.receita.fazenda.gov.br/Servicos/CPF/ConsultaSituacao/ConsultaPublica.asp'
const API = '/api/admin/fidelidade/identificacoes'
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
const TIPOS = { ranking: 'Prêmio do ranking', estrelas: 'Pizza dos 50 pontos' }
const SITUACOES = { pendente: 'Falta conferir', conferido: 'Dados conferidos', dados_errados: 'Dados errados' }

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, marginBottom: 14 }
const fraco = { color: 'var(--foreground-muted)', fontSize: 13 }
const botao = { minHeight: 44, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'transparent', color: 'var(--foreground)', fontWeight: 700, fontSize: 13, cursor: 'pointer' }

type Acao = 'conferido' | 'dados_errados' | 'desbloquear' | 'liberar_cpf'
const PERGUNTAS: Record<Acao, { titulo: string; descricao: string; confirmar: string; tom: 'perigo' | 'sucesso' | 'neutro' }> = {
  conferido: { titulo: 'Os dados estão certos?', descricao: 'O CPF completo e a data de nascimento serão apagados do sistema.', confirmar: 'Sim, conferi', tom: 'sucesso' },
  dados_errados: { titulo: 'Punir este cliente?', descricao: 'Ele não poderá usar novos prêmios, e o pedido fica marcado com uma observação. Você pode desbloquear depois.', confirmar: 'Punir', tom: 'perigo' },
  desbloquear: { titulo: 'Desbloquear este cliente?', descricao: 'Ele volta a poder usar prêmios.', confirmar: 'Desbloquear', tom: 'neutro' },
  liberar_cpf: { titulo: 'Liberar este CPF para outra conta?', descricao: 'Use quando o cliente trocou de telefone e precisa usar o mesmo CPF.', confirmar: 'Liberar CPF', tom: 'neutro' },
}

function Copiar({ rotulo, valor }: { rotulo: string; valor: string }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <button type="button" style={botao} onClick={() => { navigator.clipboard.writeText(valor).then(() => setCopiado(true), () => setCopiado(false)) }}>
      {copiado ? 'Copiado' : rotulo}
    </button>
  )
}

export default function IdentificacoesPage() {
  const [lista, setLista] = useState<IdentificacaoPainel[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pergunta, setPergunta] = useState<{ id: string; acao: Acao } | null>(null)
  const [salvando, setSalvando] = useState(false)

  const chamar = useCallback(async (init?: RequestInit) => {
    try {
      const r = await fetch(API, { cache: 'no-store', ...init })
      const d = await r.json().catch(() => null)
      if (!r.ok || !d?.ok) throw new Error(d?.error)
      setLista(d.identificacoes); setErro(null)
    } catch (e) {
      setErro(e instanceof Error && e.message ? e.message : 'Não consegui abrir a lista agora. Tente de novo.')
    }
  }, [])
  useEffect(() => { const t = setTimeout(() => void chamar(), 0); return () => clearTimeout(t) }, [chamar])

  async function confirmar() {
    if (!pergunta) return
    setSalvando(true)
    await chamar({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pergunta) })
    setSalvando(false); setPergunta(null)
  }
  const texto = pergunta && PERGUNTAS[pergunta.acao]

  return (
    <PanelShell pedidosCount={0} conversasCount={0} conversasUrgent={false} showGestaoNav>
      <div style={{ padding: '20px 16px 40px', maxWidth: 1100 }}>
        <Link href="/admin/fidelidade" style={{ fontSize: 13, color: 'var(--foreground-secondary)' }}>Voltar para Fidelidade</Link>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: '10px 0 4px' }}>Quem usou prêmio</h1>
        <p style={{ ...fraco, margin: '0 0 16px' }}>Abra o site da Receita, cole o CPF e a data e veja se o nome é o mesmo.</p>
        {erro && <p role="alert" style={{ ...card, color: 'var(--danger-text)', fontSize: 13 }}>{erro}</p>}
        {!lista && !erro && <p style={{ ...card, ...fraco }}>Carregando…</p>}
        {lista?.length === 0 && <p style={{ ...card, ...fraco }}>Ninguém usou prêmio ainda.</p>}
        {lista?.map((i) => (
          <article key={i.id} aria-label={i.nome} style={card}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
              <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0, overflowWrap: 'anywhere' }}>{i.nome}</h2>
              <strong style={{ fontSize: 13, color: i.situacao === 'dados_errados' ? 'var(--danger-text)' : 'var(--foreground)' }}>
                {SITUACOES[i.situacao]}{i.bloqueado ? ' · Bloqueado' : ''}
              </strong>
            </div>
            <p style={{ ...fraco, margin: '4px 0 10px' }}>
              {TIPOS[i.tipo]} · {i.pedidoNumero ? `pedido #${i.pedidoNumero}` : 'pedido não finalizado'} · WhatsApp final {i.final} · {quando(i.confirmadoEm)}
              {i.revisadoEm && ` · conferido por ${i.revisadoPor} em ${quando(i.revisadoEm)}`}
            </p>
            <p style={{ fontSize: 14, margin: '0 0 12px' }}>CPF <strong>{i.cpf}</strong>{i.nascimento && <> · Nascimento <strong>{i.nascimento}</strong></>}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {i.nascimento && <>
                <Copiar rotulo="Copiar CPF" valor={i.cpf} />
                <Copiar rotulo="Copiar nascimento" valor={i.nascimento} />
                <a href={RECEITA} target="_blank" rel="noopener noreferrer" style={{ ...botao, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Abrir site da Receita</a>
              </>}
              {i.situacao !== 'conferido' && <button type="button" style={{ ...botao, border: 'none', background: 'var(--primary)', color: 'var(--primary-foreground)' }} onClick={() => setPergunta({ id: i.id, acao: 'conferido' })}>Dados certos</button>}
              {i.situacao !== 'dados_errados' && <button type="button" style={{ ...botao, color: 'var(--danger-text)', borderColor: 'var(--danger-border)' }} onClick={() => setPergunta({ id: i.id, acao: 'dados_errados' })}>Dados errados</button>}
              {i.bloqueado && <button type="button" style={botao} onClick={() => setPergunta({ id: i.id, acao: 'desbloquear' })}>Desbloquear cliente</button>}
              {i.situacao === 'conferido' && <button type="button" style={botao} onClick={() => setPergunta({ id: i.id, acao: 'liberar_cpf' })}>Cliente trocou de telefone</button>}
            </div>
          </article>
        ))}
      </div>
      <ConfirmDialog aberto={!!texto} titulo={texto?.titulo ?? ''} descricao={texto?.descricao} confirmarLabel={texto?.confirmar ?? ''} tom={texto?.tom}
        ocupado={salvando} onConfirmar={() => void confirmar()} onCancelar={() => setPergunta(null)} />
    </PanelShell>
  )
}
