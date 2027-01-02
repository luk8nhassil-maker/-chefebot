'use client'
import { useState } from 'react'
import { border, botao, lista, muted, texto, titulo } from '@/components/TelaSimples'
import type { Ensino, FraseTreino } from '@/lib/treinoRobo'
import { useLeitura } from './useLeitura'

const OPCOES: Array<{ ensino: Ensino; nome: string; faz: string }> = [
  { ensino: 'horario', nome: 'Endereço ou horário', faz: 'manda o endereço e o horário da loja' },
  { ensino: 'entrega', nome: 'Tempo de entrega', faz: 'diz o tempo de entrega' },
  { ensino: 'demora', nome: 'Saber do pedido que já fez', faz: 'diz como está o pedido. Se não achar o pedido, chama o atendente' },
  { ensino: 'atendente', nome: 'Falar com o atendente', faz: 'chama o atendente e para de responder' },
  { ensino: 'desistencia', nome: 'Desistiu de pedir', faz: 'se despede com educação. Se já houver pedido, chama o atendente' },
  { ensino: 'cardapio', nome: 'Pedir pizza', faz: 'continua mandando o cardápio' },
]
const opcao = (e: Ensino) => OPCOES.find(o => o.ensino === e)!
const MOSTRAR = 10
const vezes = (n: number) => n === 0 ? 'Não apareceu nos últimos 14 dias' : `Apareceu ${n.toLocaleString('pt-BR')} ${n === 1 ? 'vez' : 'vezes'}`

export default function EnsinarRobo() {
  const { dados, erro, atualizar } = useLeitura<{ frases: FraseTreino[] }>('/api/dev/treino')
  const [mudancas, setMudancas] = useState<Record<string, Ensino | null>>({})
  const [aberta, setAberta] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [todas, setTodas] = useState(false)

  async function salvar(frase: string, ensino: Ensino | null) {
    if (salvando) return
    setSalvando(true); setMensagem(null)
    try {
      const r = await fetch('/api/dev/treino', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frase, ensino }) })
      const v = await r.json().catch(() => null)
      if (!r.ok || v?.ok !== true) throw new Error(r.status === 409 && typeof v?.error === 'string' ? v.error : '')
      setMudancas(m => ({ ...m, [frase]: ensino })); setAberta(null)
      setMensagem(ensino ? `Pronto! Com "${frase}", o robô agora ${opcao(ensino).faz}.` : `"${frase}" voltou para a lista de ensinar.`)
    } catch (e) { setMensagem((e instanceof Error && !(e instanceof TypeError) && e.message) || 'Não consegui confirmar que salvou. Confira e tente de novo.') }
    setSalvando(false)
  }

  if (!dados) return erro
    ? <p role="status" style={{ ...texto, paddingBottom: 14 }}>Não consegui ler as frases. {erro} <button type="button" onClick={atualizar} style={{ ...botao, marginLeft: 8, cursor: 'pointer' }}>Tentar de novo</button></p>
    : <p role="status" style={{ ...texto, paddingBottom: 14 }}>Lendo…</p>

  const frases = dados.frases.map(f => f.frase in mudancas ? { ...f, ensino: mudancas[f.frase] } : f)
  const novas = frases.filter(f => !f.ensino)
  const ensinadas = frases.filter(f => f.ensino)

  const escolhas = (f: FraseTreino) => <div role="group" aria-label={`O que a pessoa queria com ${f.frase}`} style={{ marginTop: 10 }}>
    <p style={{ ...texto, marginBottom: 8 }}>O que a pessoa queria?</p>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {OPCOES.map(o => <button key={o.ensino} type="button" disabled={salvando} aria-pressed={f.ensino === o.ensino} onClick={() => { void salvar(f.frase, o.ensino) }}
        style={{ ...botao, cursor: 'pointer', ...(f.ensino === o.ensino ? { border: '2px solid var(--primary)' } : {}) }}>{o.nome}</button>)}
      <button type="button" disabled={salvando} onClick={() => setAberta(null)} style={{ ...botao, border: 'none', background: 'none', color: muted, cursor: 'pointer' }}>Voltar</button>
    </div>
  </div>

  const linha = (f: FraseTreino, n: number) => <li key={f.frase} style={{ padding: '12px 0', borderTop: n ? border : 'none', fontSize: 15, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <span style={{ minWidth: 0 }}>
        <strong style={{ display: 'block' }}>{f.frase}</strong>
        {f.ensino && <span style={{ display: 'block', fontSize: 14 }}>O robô {opcao(f.ensino).faz}</span>}
        <span style={{ color: muted, fontSize: 14 }}>{vezes(f.vezes)}</span>
      </span>
      {aberta !== f.frase && <button type="button" aria-label={`${f.ensino ? 'Mudar' : 'Ensinar'} ${f.frase}`} onClick={() => { setMensagem(null); setAberta(f.frase) }} style={{ ...botao, flexShrink: 0, cursor: 'pointer' }}>{f.ensino ? 'Mudar' : 'Ensinar'}</button>}
    </div>
    {aberta === f.frase && <>
      {escolhas(f)}
      {f.ensino && <button type="button" disabled={salvando} onClick={() => { void salvar(f.frase, null) }} style={{ ...botao, marginTop: 8, cursor: 'pointer' }}>Apagar o que ensinei</button>}
    </>}
  </li>

  return <div>
    <p style={{ ...texto, marginBottom: 10 }}>Quando o robô não reconhece uma mensagem, ele manda o cardápio e a frase aparece aqui. Você diz o que a pessoa queria e ele acerta na próxima. Telefone e números nunca são guardados. Frase com nome ou endereço é descartada quando ele percebe.</p>
    {mensagem && <p role="status" style={{ ...texto, fontWeight: 700, color: 'var(--foreground)', marginBottom: 10 }}>{mensagem}</p>}
    <h4 style={titulo}>Para ensinar{novas.length ? ` (${novas.length.toLocaleString('pt-BR')})` : ''}</h4>
    {novas.length
      ? <ul style={lista}>{(todas ? novas : novas.slice(0, MOSTRAR)).map(linha)}</ul>
      : <p style={{ ...texto, marginBottom: 10 }}>Nenhuma frase por enquanto. Elas aparecem sozinhas quando um cliente escrever algo que o robô não conhece.</p>}
    {!todas && novas.length > MOSTRAR && <button type="button" onClick={() => setTodas(true)} style={{ ...botao, cursor: 'pointer', marginBottom: 10 }}>Ver todas</button>}
    {ensinadas.length > 0 && <>
      <h4 style={{ ...titulo, marginTop: 14 }}>O que você já ensinou ({ensinadas.length.toLocaleString('pt-BR')})</h4>
      <ul style={lista}>{ensinadas.map(linha)}</ul>
    </>}
    <p style={{ ...texto, margin: '10px 0' }}>Cancelamento, reclamação e pagamento não entram aqui: seguem as regras próprias e a equipe.</p>
  </div>
}
