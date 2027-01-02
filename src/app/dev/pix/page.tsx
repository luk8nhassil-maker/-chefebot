'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Atualizar, Barras, Bloco, dataHora, Detalhes, Faixa, FiltroPeriodo, lista, muted, Numeros, Painel, SemDados, TelaSimples, texto } from '@/components/TelaSimples'
import type { PainelPixDashboard } from '@/lib/pixDashboardMetricas'
import { avisoDesde, type Periodo } from '@/lib/periodo'
import { diaLocalizacaoCheckout as diaDaLoja } from '@/lib/localizacaoCheckoutMetricas'
import { resumirPix } from '@/lib/resumoPixDev'
import { useLeitura } from '../_painel/useLeitura'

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

// Somente leitura: nenhuma ação financeira existe nesta tela.
export default function DevPixPage() {
  const router = useRouter()
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const { dados, erro, carregando, trocando, atualizar } = useLeitura<PainelPixDashboard>(`/api/dev/pix?periodo=${periodo}`)

  useEffect(() => {
    if (getUserRole() !== 'dev') router.push('/login')
  }, [router])

  const r = dados && resumirPix(dados)
  const desde = dados?.primeiroPixEm ? avisoDesde(periodo, diaDaLoja(new Date(dados.primeiroPixEm))) : null

  return <TelaSimples nome="Pix" pergunta="Os clientes estão pagando? Quem confirma o pagamento?">
    <FiltroPeriodo atual={periodo} aoEscolher={setPeriodo} />
    <div aria-busy={trocando} style={{ opacity: trocando ? 0.5 : 1 }}>
    {!r && <SemDados erro={erro} />}
    {r && <Faixa rotulo="Resumo do Pix" nivel={erro ? 'atencao' : 'neutro'} titulo={erro ? 'Não consegui atualizar' : r.titulo} acao={erro ?? r.frase}>
      <div style={{ padding: '8px 16px', background: 'var(--surface)' }}><Numeros linhas={r.situacao} /></div>
    </Faixa>}
    {periodo === 'ano' && desde && !trocando && <p style={{ ...texto, marginBottom: 12 }}>{desde}</p>}
    <Atualizar em={dados ? new Date(dados.geradoEm).getTime() : null} carregando={carregando} aoClicar={atualizar} />

    {r && <>
      {r.origem.length > 0 && <Painel nome="Quem confirmou o pagamento">
        <Numeros linhas={r.origem} />
      </Painel>}

      {r.tempo && <Painel nome="Quanto tempo leva">
        <p style={texto}>Metade dos pagamentos foi confirmada em até <strong style={forte}>{r.tempo.metade}</strong>. Quase todos (95 de cada 100) em até <strong style={forte}>{r.tempo.quaseTodos}</strong>.</p>
        <p style={{ ...texto, fontSize: 13, margin: '6px 0 0' }}>Conta desde que o código Pix apareceu, então inclui o tempo do cliente pagar.</p>
      </Painel>}

      <Detalhes>
        <Bloco nome="O que esta tela mostra">
          <p style={texto}>Só o Pix do Mercado Pago, nos pedidos que ainda estão na lista da loja. É um histórico: ela não avisa se o Pix parar agora. Aqui nada mexe com dinheiro.</p>
        </Bloco>
        {r.tempo && <Bloco nome="Pagamentos por tempo de espera"><Barras linhas={r.tempo.faixas} /></Bloco>}
        <Bloco nome="Conferência automática, até hoje">
          <p style={{ ...texto, marginBottom: 6 }}>Se o aviso do Mercado Pago não chega, o sistema vai perguntar. Último pagamento achado assim: <strong style={forte}>{r.ultimaPelaConferencia ? dataHora(r.ultimaPelaConferencia) : 'nenhum registrado'}</strong>.</p>
          <Numeros linhas={r.conferencias} />
        </Bloco>
        <Bloco nome="Tropeços até hoje"><Numeros linhas={r.tropecos} /></Bloco>
        {r.ultimos30Dias.length > 0 && <Bloco nome="Conferência nos últimos 30 dias">
          <ul style={lista}>
            {r.ultimos30Dias.map(s => <li key={s.nome} style={{ padding: '6px 0', fontSize: 14, lineHeight: 1.45 }}>
              <strong>{s.nome}</strong>
              <span style={{ display: 'block', color: muted }}>{s.mes.toLocaleString('pt-BR')} em 30 dias, {s.dia.toLocaleString('pt-BR')} nas últimas 24 horas</span>
            </li>)}
          </ul>
        </Bloco>}
      </Detalhes>
    </>}
    </div>
  </TelaSimples>
}
