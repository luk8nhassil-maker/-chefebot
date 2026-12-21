'use client'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import PanelShell from '@/components/PanelShell'
import type { AuditoriaCliente, OrigemAuditoria } from '@/lib/ranking3/auditoriaCliente'

const TIPOS: Record<string, string> = {
  confirmado: 'Ganhou', estornado: 'Retirado', resgatado: 'Usou', ajuste: 'Ajuste', previsto: 'Previsto', cancelado: 'Cancelado',
}
const CANAIS: Record<string, string> = { app: 'Site', painel: 'Painel (equipe)', whatsapp: 'WhatsApp', salao: 'Salão', desconhecido: 'Não informado' }
const ORIGENS: Record<OrigemAuditoria, string> = {
  compra: 'Compra própria', indicacao: 'Indicação (1ª compra)', apoio: 'Indicação (nova compra)', bonus: 'Bônus',
  presente: 'Presente dos 50 pontos', ajuste: 'Ajuste manual', desconhecida: 'Não identificada',
}
const VALE = { ambos: 'Ranking e 50 pontos', ranking: 'Só ranking', cinquenta: 'Só 50 pontos' }
const ESTADOS: Record<string, string> = {
  disponivel: 'Ainda não usou', associado: 'Em um pedido', em_preparo: 'Em preparo', saiu_entrega: 'Saiu para entrega', entregue: 'Entregue',
}
const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
const reais = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const sinal = (tipo: string, pontos: number) => ['estornado', 'resgatado'].includes(tipo) ? `-${pontos}` : ['previsto', 'cancelado'].includes(tipo) ? '0' : pontos > 0 ? `+${pontos}` : String(pontos)

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, marginBottom: 16 }
const titulo = { fontSize: 14, fontWeight: 800, margin: '0 0 12px' }
const celula = { padding: '8px 10px', textAlign: 'left' as const, borderBottom: '1px solid var(--border)', fontSize: 13, whiteSpace: 'nowrap' as const }
const fraco = { color: 'var(--foreground-muted)', fontSize: 13 }

function Conta({ conta }: { conta: AuditoriaCliente }) {
  const conferir = conta.alertas.filter((a) => a.nivel === 'conferir').length
  const numeros = [
    ['Pedidos entregues', String(conta.resumo.pedidosEntregues)],
    ['Total em compras', reais(conta.resumo.totalComprasCents)],
    ['Pontos de compras', String(conta.resumo.pontosDeCompras)],
    ['Pontos de indicação', String(conta.resumo.pontosDeIndicacao)],
    ['Pontos de bônus', String(conta.resumo.pontosDeBonus)],
    ['Saldo para os 50 pontos', String(conta.resumo.saldoCinquenta)],
    ['Prêmios do ranking', String(conta.resumo.premios)],
    ['Presentes dos 50 pontos', String(conta.presentes.filter((p) => !p.devolvido).length)],
  ]
  return (
    <article aria-label={`Conta final ${conta.final}`}>
      <section style={card}>
        <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>{conta.nome ?? 'Cliente sem nome'} · final {conta.final}</h2>
        <p style={{ ...fraco, margin: '4px 0 14px' }}>{conta.cadastradoEm ? `Cadastro em ${data(conta.cadastradoEm)}` : 'Sem cadastro no site'}</p>
        <div className="aud-numeros">
          {numeros.map(([rotulo, valor]) => (
            <div key={rotulo}><div style={{ ...fraco, fontSize: 12 }}>{rotulo}</div><div style={{ fontSize: 22, fontWeight: 800 }}>{valor}</div></div>
          ))}
        </div>
      </section>

      <section style={card}>
        <h3 style={titulo}>{conferir ? `${conferir} ${conferir === 1 ? 'divergência' : 'divergências'} para conferir` : 'Nenhuma divergência entre pontos, pedidos e prêmios'}</h3>
        {conta.alertas.length === 0
          ? <p style={{ ...fraco, margin: 0 }}>Nada fora do comum nos registros deste cliente.</p>
          : <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{conta.alertas.map((a, i) => (
              <li key={i} style={{ padding: '8px 0', borderTop: i ? '1px solid var(--border)' : 'none', fontSize: 13 }}>
                <strong style={{ color: a.nivel === 'conferir' ? 'var(--danger)' : 'var(--foreground)' }}>{a.nivel === 'conferir' ? 'Conferir' : 'Atenção'}:</strong> {a.texto}
                {a.pedidoId && <span style={fraco}> Pedido {a.pedidoId}.</span>}
              </li>
            ))}</ul>}
      </section>

      <section style={card}>
        <h3 style={titulo}>Prêmios do ranking</h3>
        {conta.premios.length === 0 ? <p style={{ ...fraco, margin: 0 }}>Nenhum prêmio.</p> : (
          <div className="aud-rolagem"><table><thead><tr>{['Ganhou em', 'Nível', 'Pizza até', 'Situação', 'Pedido'].map((t) => <th key={t} style={celula}>{t}</th>)}</tr></thead>
            <tbody>{conta.premios.map((p) => <tr key={p.id}>
              <td style={celula}>{dataHora(p.concedidoEm)}</td><td style={celula}>{p.nivel}</td><td style={celula}>{reais(p.tetoCents)}</td><td style={celula}>{ESTADOS[p.estado] ?? p.estado}</td><td style={celula}>{p.pedidoId ?? '-'}</td>
            </tr>)}</tbody></table></div>
        )}
      </section>

      <section style={card}>
        <h3 style={titulo}>Presentes dos 50 pontos</h3>
        {conta.presentes.length === 0 ? <p style={{ ...fraco, margin: 0 }}>Nenhum presente usado.</p> : (
          <div className="aud-rolagem"><table><thead><tr>{['Usou em', 'Pontos', 'Situação', 'Pedido'].map((t) => <th key={t} style={celula}>{t}</th>)}</tr></thead>
            <tbody>{conta.presentes.map((p) => <tr key={p.id}>
              <td style={celula}>{dataHora(p.quando)}</td><td style={celula}>{p.pontos}</td><td style={celula}>{p.devolvido ? 'Cancelado, pontos devolvidos' : 'Usado'}</td><td style={celula}>{p.pedidoId ?? '-'}</td>
            </tr>)}</tbody></table></div>
        )}
      </section>

      {conta.ciclos.map((c) => (
        <section key={c.id} style={card}>
          <h3 style={titulo}>Ciclo de {data(c.inicio)} a {data(c.fim)}{c.fechado ? '' : ' (em andamento)'}</h3>
          <p style={{ fontSize: 13, margin: '0 0 10px' }}>
            {c.posicao ? `Fechou em ${c.posicao}º no Nível ${c.nivel}, com ${c.pontosOficiais} pontos.` : c.fechado ? 'Não entrou na classificação deste ciclo.' : 'A classificação sai no fechamento.'}
            {' '}Pelo extrato: {c.pontosRecalculados} pontos ({[
              `${c.pontosCompras} de compras`, `${c.pontosIndicacao} de indicação`, `${c.pontosBonus} de bônus`,
              ...(c.pontosOutros ? [`${c.pontosOutros} de outros lançamentos`] : []),
            ].join(', ')}).
            {c.campeaoNivel && <strong> Campeão do Nível {c.campeaoNivel}.</strong>}
          </p>
          {c.classificacao.length > 0 && (
            <div className="aud-rolagem"><table><thead><tr>{['Posição', 'Cliente', 'Pontos'].map((t) => <th key={t} style={celula}>{t}</th>)}</tr></thead>
              <tbody>{c.classificacao.map((e) => <tr key={e.posicao} style={{ fontWeight: e.eleMesmo ? 800 : 400 }}>
                <td style={celula}>{e.posicao}º</td><td style={celula}>final {e.final}{e.eleMesmo ? ' (este cliente)' : ''}</td><td style={celula}>{e.pontos}</td>
              </tr>)}</tbody></table></div>
          )}
        </section>
      ))}

      <section style={card}>
        <h3 style={titulo}>Extrato de pontos</h3>
        {conta.movimentos.length === 0 ? <p style={{ ...fraco, margin: 0 }}>Nenhum movimento.</p> : (
          <div className="aud-rolagem"><table><thead><tr>{['Quando', 'Movimento', 'Pontos', 'De onde veio', 'Vale para', 'Valor da compra', 'Pedido feito por', 'Pedido', 'Motivo'].map((t) => <th key={t} style={celula}>{t}</th>)}</tr></thead>
            <tbody>{conta.movimentos.map((m) => <tr key={m.id}>
              <td style={celula}>{dataHora(m.quando)}</td><td style={celula}>{TIPOS[m.tipo] ?? m.tipo}</td><td style={{ ...celula, fontWeight: 800 }}>{sinal(m.tipo, m.pontos)}</td>
              <td style={celula}>{ORIGENS[m.origem]}{m.indicadoFinal && `, final ${m.indicadoFinal}`}</td><td style={celula}>{m.valePara ? VALE[m.valePara] : '-'}</td>
              <td style={celula}>{m.valorCents === null ? '-' : reais(m.valorCents)}</td><td style={celula}>{m.canal ? CANAIS[m.canal] ?? m.canal : '-'}</td><td style={celula}>{m.pedidoId ?? '-'}</td><td style={celula}>{m.motivo}</td>
            </tr>)}</tbody></table></div>
        )}
      </section>
    </article>
  )
}

export default function AuditoriaPontosPage() {
  const [telefone, setTelefone] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [contas, setContas] = useState<AuditoriaCliente[] | null>(null)

  async function buscar(evento: FormEvent) {
    evento.preventDefault()
    setCarregando(true); setErro(null); setContas(null)
    try {
      const resposta = await fetch('/api/admin/fidelidade/auditoria/cliente', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telefone }),
      })
      const dados = await resposta.json().catch(() => null)
      if (!resposta.ok || !dados?.ok) throw new Error(dados?.error ?? 'Não consegui buscar. Tente de novo.')
      setContas(dados.contas)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui buscar. Tente de novo.')
    } finally {
      setCarregando(false)
    }
  }

  return (
    <PanelShell pedidosCount={0} conversasCount={0} conversasUrgent={false} showGestaoNav>
      <style>{`
        .aud-numeros { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
        .aud-rolagem { overflow-x: auto; }
        .aud-rolagem table { width: 100%; border-collapse: collapse; }
        @media (min-width: 768px) { .aud-numeros { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
      `}</style>
      <div style={{ padding: '20px 16px 40px', maxWidth: 1100 }}>
        <Link href="/admin/fidelidade" style={{ fontSize: 13, color: 'var(--foreground-secondary)' }}>Voltar para Fidelidade</Link>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: '10px 0 4px' }}>Auditoria de pontos</h1>
        <p style={{ ...fraco, margin: '0 0 16px' }}>Veja de onde vieram os pontos e os prêmios de um cliente. Esta tela só consulta, não altera nada.</p>
        <form onSubmit={buscar} style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end' }}>
          <label style={{ flex: '1 1 220px', fontSize: 13, fontWeight: 700 }}>
            Telefone com DDD
            <input type="tel" inputMode="tel" autoComplete="off" required value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(99) 99999-9999"
              style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6, padding: '11px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--background)', color: 'var(--foreground)', fontSize: 16 }} />
          </label>
          <button type="submit" disabled={carregando} style={{ padding: '12px 20px', borderRadius: 8, border: 'none', background: 'var(--primary)', color: 'var(--primary-foreground)', fontWeight: 800, fontSize: 14, cursor: carregando ? 'wait' : 'pointer' }}>
            {carregando ? 'Buscando…' : 'Investigar'}
          </button>
        </form>
        <div aria-live="polite">
          {erro && <p role="alert" style={{ ...card, color: 'var(--danger)', fontSize: 13 }}>{erro}</p>}
          {contas?.length === 0 && <p style={{ ...card, ...fraco }}>Nenhum ponto, pedido ou prêmio encontrado para este telefone.</p>}
          {contas && contas.length > 1 && <p style={{ ...card, fontSize: 13 }}><strong>Atenção:</strong> este telefone aparece em {contas.length} contas separadas, por ter sido gravado de formas diferentes.</p>}
        </div>
        {contas?.map((conta, i) => <Conta key={i} conta={conta} />)}
      </div>
    </PanelShell>
  )
}
