'use client'
import { useState } from 'react'
import { Abre } from '@/components/TelaAqui'
import { Atualizar, Barras, Bloco, botao, Detalhes, Faixa, FiltroPeriodo, Itens, Numeros, Painel, SemDados, TelaSimples, texto } from '@/components/TelaSimples'
import { avisoDesde, diaCurto, juntarPorMes, mesCurto, PERIODOS, type Periodo } from '@/lib/periodo'
import { resumirRobo, type DadosRobo } from '@/lib/resumoDecisoesRobo'
import type { DadosMcp } from '@/mcp/lib/mcpReader'
import { useLeitura } from '../_painel/useLeitura'

// Somente leitura: nada aqui muda o robô nem fala com cliente.
export default function RoboPage() {
  const [periodo, setPeriodo] = useState<Periodo>('semana')
  const { dados, erro, carregando, trocando, atualizar } = useLeitura<DadosRobo>(`/api/dev/robo?periodo=${periodo}`)
  const r = dados && resumirRobo(dados)
  const desde = r && dados ? avisoDesde(periodo, r.primeiro, dados.geradoEm) : null
  const barras = !r ? [] : periodo === 'ano'
    ? juntarPorMes(r.porDia).map(m => ({ nome: mesCurto(m.mes), valor: m.valor }))
    : r.porDia.map((d, i) => ({ nome: i === r.porDia.length - 1 ? 'Hoje' : diaCurto(d.dia), valor: d.valor }))
  const temNumero = !!r && (r.total > 0 || r.fora.length > 0)

  return <TelaSimples nome="IA do robô" pergunta="O que o robô fez com as mensagens dos clientes?">
    <FiltroPeriodo atual={periodo} aoEscolher={setPeriodo} />
    <div aria-busy={trocando} style={{ opacity: trocando ? 0.5 : 1 }}>
    {!r && <SemDados erro={erro} />}
    {r && <Faixa rotulo="Resumo do robô" nivel={erro ? 'atencao' : r.nivel} titulo={erro ? 'Não consegui atualizar' : r.titulo} acao={erro ?? r.acao}>
      {r.total > 0 && <div style={{ padding: '8px 16px', background: 'var(--surface)' }}><Numeros linhas={r.grupos} /></div>}
    </Faixa>}
    {desde && !trocando && <p style={{ ...texto, marginBottom: 12 }}>{desde}</p>}
    <Atualizar em={dados?.geradoEm ?? null} carregando={carregando} aoClicar={atualizar} />

    {r && temNumero && <>
      {r.assuntos.length > 0 && <Painel nome="O que mais aconteceu">
        <Numeros linhas={r.assuntos.map(a => ({ ...a, texto: '' }))} />
      </Painel>}
      {barras.length > 1 && <Painel nome={periodo === 'ano' ? 'Mensagens por mês' : 'Mensagens por dia'}><Barras linhas={barras} /></Painel>}
    </>}

    {r && <Detalhes>
      <Bloco nome="Como esta conta é feita">
        <p style={texto}>A cada mensagem, o robô anota só o que decidiu fazer. Não guarda o telefone, o nome nem o que a pessoa escreveu. {r.primeiro ? `A primeira mensagem contada ${PERIODOS[periodo].texto} é de ${diaCurto(r.primeiro)}.` : 'O que aconteceu antes de esta tela existir não aparece.'}</p>
        <p style={{ ...texto, marginTop: 6 }}>Mandar o link do cardápio é o caminho normal do pedido. Não quer dizer que ele entendeu tudo o que a pessoa escreveu.</p>
      </Bloco>
      {r.fora.length > 0 && <Bloco nome="Mensagens fora da conta"><Numeros linhas={r.fora} /></Bloco>}
      <Bloco nome="Estudo antigo das conversas (MCP)">
        <Abre linha={<span style={{ ...texto, display: 'block', padding: '8px 0' }}>Ver se está ligado</span>}><EstudoAntigo /></Abre>
      </Bloco>
    </Detalhes>}
    </div>
  </TelaSimples>
}

/** O observador antigo só enxerga o robô antigo. Desligado, não é problema. */
function EstudoAntigo() {
  const { dados, erro } = useLeitura<DadosMcp>('/api/dev/mcp')
  if (!dados) return <p role="status" style={texto}>{erro ?? 'Lendo…'}</p>
  const sumiu = dados.capacidade.status === 'indisponivel'
  const ligado = !!dados.cronMeta || dados.filaCount > 0 || dados.obsCount > 0
  return <>
    {sumiu
      ? <p style={texto}>Não deu para ler agora.</p>
      : ligado
        ? <Itens itens={[
            { nome: 'Conversas estudadas', nivel: 'neutro', texto: dados.obsCount.toLocaleString('pt-BR') },
            { nome: 'Esperando para estudar', nivel: 'neutro', texto: dados.filaCount.toLocaleString('pt-BR') },
            { nome: 'Erros no estudo', nivel: dados.errosCount ? 'atencao' : 'ok', texto: dados.errosCount.toLocaleString('pt-BR') },
          ]} />
        : <p style={texto}>Desligado, e pode ficar assim. Ele só estudava as conversas do robô antigo. Nunca respondeu cliente. Os números do robô de hoje são os desta tela.</p>}
    <a href="/dev/mcp/tecnico" style={{ ...botao, display: 'inline-flex', alignItems: 'center', marginTop: 12, textDecoration: 'none' }}>Abrir a tela do suporte</a>
  </>
}
