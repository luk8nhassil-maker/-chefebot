'use client'
import { Atualizar, Barras, Bloco, dataHora, Detalhes, Faixa, muted, SemDados, TelaSimples, texto } from '@/components/TelaSimples'
import { resumirMemoria, type DadosMemoria } from '@/lib/resumoMemoria'
import { useLeitura } from '../_painel/useLeitura'

// Sem atualização automática de propósito: cada leitura também usa a memória.
export default function MemoriaPage() {
  const { dados, erro, carregando, atualizar } = useLeitura<DadosMemoria>('/api/dev/redis-status')
  const r = dados && resumirMemoria(dados)

  return <TelaSimples nome="Memória do sistema" pergunta="O lugar onde ficam os pedidos, o cardápio e as conversas está funcionando?">
    {!r && <SemDados erro={erro} />}
    {r && <Faixa rotulo="Situação da memória" nivel={erro ? 'atencao' : r.nivel} titulo={erro ? 'Não consegui atualizar' : r.titulo} acao={erro ?? r.acao} itens={r.itens} />}
    <Atualizar em={dados?.geradoEm ?? null} carregando={carregando} aoClicar={atualizar} />

    {r && <Detalhes>
      <Bloco nome="Para que a memória foi usada hoje">
        {r.assuntos.length ? <Barras linhas={r.assuntos} /> : <p style={texto}>Sem contagem para mostrar agora.</p>}
        <p style={{ ...texto, fontSize: 13, marginTop: 6 }}>Nesta conta, o dia vira às 21h.</p>
      </Bloco>
      {r.uso && <Bloco nome="Uso neste mês">
        <p style={texto}>Contamos pelo menos <strong style={{ color: 'var(--foreground)' }}>{r.uso.mes}</strong> idas à memória. A referência cadastrada é {r.uso.referencia} por mês, então já foram {r.uso.de100} de cada 100.</p>
        <p style={{ ...texto, marginTop: 6 }}>Esta conta é só uma amostra: o uso de verdade é maior. O número oficial, que vale para a cobrança, está no site da Upstash, a empresa que guarda a memória.</p>
      </Bloco>}
      <Bloco nome="Última falha">
        <p style={texto}>{r.ultimaFalha ? `${dataHora(r.ultimaFalha.em)}: ${r.ultimaFalha.motivo}.` : 'Nenhuma na conferência de agora.'}</p>
      </Bloco>
      <p style={{ margin: 0, padding: '0 0 14px', color: muted, fontSize: 12, lineHeight: 1.5, overflowWrap: 'anywhere' }}>Para o suporte: {r.suporte}</p>
    </Detalhes>}
  </TelaSimples>
}
