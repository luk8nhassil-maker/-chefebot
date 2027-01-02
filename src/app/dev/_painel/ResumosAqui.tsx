'use client'
import { useEffect, useState } from 'react'
import { dataHora, Itens, texto } from '@/components/TelaSimples'
import type { Leitura } from '@/lib/resumoVisaoGeral'

/** Pedidos: as duas partes que precisam funcionar, sem os números técnicos. */
export function PedidosAqui({ saude }: { saude: Leitura<{ redis: string; orders: string }> }) {
  if (!saude) return <p style={texto}>{saude === null ? 'Não deu para conferir agora. Toque em Atualizar daqui a pouco.' : 'Conferindo…'}</p>
  const linha = (nome: string, ok: boolean, bom: string, ruim: string) => ({ nome, nivel: ok ? 'ok' as const : 'problema' as const, texto: ok ? bom : ruim })
  return <Itens itens={[
    linha('Memória do sistema', saude.redis === 'ok', 'Funcionando. É onde os pedidos ficam guardados', 'Não está respondendo direito. É onde os pedidos ficam guardados'),
    linha('Lista de pedidos', saude.orders === 'ok', 'O sistema consegue ler', 'O sistema não está conseguindo ler'),
  ]} />
}

type Bloqueio = { blocked: boolean; valorCentavos: number | null; updatedAt: string | null; updatedBy: string | null }

/** Plano: só a situação. Travar e destravar ficam na tela própria, longe de toque sem querer. */
export function PlanoAqui() {
  const [b, setB] = useState<Leitura<Bloqueio>>(undefined)
  useEffect(() => {
    let vivo = true
    fetch('/api/dev/assinatura-bloqueio', { cache: 'no-store', credentials: 'same-origin' })
      .then(async r => r.ok ? (await r.json()).bloqueioManual as Bloqueio ?? null : null)
      .catch(() => null)
      .then(v => { if (vivo) setB(v) })
    return () => { vivo = false }
  }, [])
  if (!b) return <p role="status" style={texto}>{b === null ? 'Não deu para ler agora.' : 'Lendo…'}</p>
  return <>
    <p style={texto}>{b.blocked
      ? `A tela do atendente está travada${b.valorCentavos ? `, cobrando ${(b.valorCentavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : ''}. Quando o dinheiro cair na sua conta, abra a tela do bloqueio e destrave.`
      : 'O atendente usa o sistema normalmente.'}</p>
    {b.updatedAt && <p style={{ ...texto, marginTop: 6 }}>Última mudança em {dataHora(Date.parse(b.updatedAt))}{b.updatedBy ? `, por ${b.updatedBy}` : ''}.</p>}
  </>
}
