'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { IlustracaoBilhete, PagamentoBilhete } from './BilheteIconesCliente'
import { moedaBilhete } from '@/lib/bilhetesApresentacao'
import { faltaPagamento, statusVisualPedido, TEXTO_SITUACAO_PAGAMENTO, type PedidoClienteResumo } from '@/lib/clientePedidos'

export function pedidoComRotaAoVivo(p: PedidoClienteResumo) {
  return p.rotaAoVivo === true && p.tipoEntrega === 'delivery' && p.status === 'saiu_entrega' && !p.isArchived
}

export function statusAcompanhamentoBilhete(p: PedidoClienteResumo) {
  if (pedidoComRotaAoVivo(p)) return 'Saiu para entrega'
  if (faltaPagamento(p)) return TEXTO_SITUACAO_PAGAMENTO[p.situacaoPagamento!]
  // Saiu sem motoboy acionado/sem pino (Lucas, 2027-01-01): a caminho
  // e o mapa abre com a rota até a casa — nunca "Aguardando
  // entregador" para sempre.
  if (p.mapaAguardandoLocalizacao) return 'A caminho'
  if (!p.isArchived && p.tipoEntrega === 'delivery' && p.status === 'saiu_entrega') {
    return p.rotaIniciada ? 'Aguardando localização da entrega' : 'Aguardando entregador'
  }
  return statusVisualPedido(p.status, p.tipoEntrega).label
}

export function PontoAoVivoBilhete() {
  return <i className="bilhete-live-dot" aria-hidden="true" />
}

export default function BilheteAcompanhamentoCliente({ pedido, fechar }: { pedido: PedidoClienteResumo; fechar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const anterior = document.activeElement
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    return () => {
      if (dialog.open && typeof dialog.close === 'function') dialog.close()
      if (anterior instanceof HTMLElement && anterior.isConnected) anterior.focus({ preventScroll: true })
    }
  }, [])
  const aoVivo = pedidoComRotaAoVivo(pedido)
  const mapaAguardando = !pedido.isArchived && pedido.status === 'saiu_entrega' && pedido.tipoEntrega === 'delivery' && !aoVivo && pedido.mapaAguardandoLocalizacao === true
  const aguardandoRota = !pedido.isArchived && pedido.status === 'saiu_entrega' && pedido.tipoEntrega === 'delivery' && !aoVivo && !mapaAguardando
  const status = statusAcompanhamentoBilhete(pedido)
  const faixa = !pedido.isArchived && (pedido.status === 'novo' || pedido.status === 'em_preparo' || aguardandoRota)
  const numero = pedido.numero ?? pedido.id
  return <dialog ref={ref} className="bilhete-aberto" aria-labelledby="bilhete-aberto-titulo" onCancel={e => { e.preventDefault(); fechar() }}
    onClick={e => { if (e.target === e.currentTarget) fechar() }}>
    <article className="bilhete-aberto-papel">
      <div className="bilhete-aberto-superior">
      <header className="bilhete-aberto-topo">
        <div>
          <p>Pedido #{numero}{pedido.data ? ' · ' + pedido.data : ''}{pedido.horario ? ' · ' + pedido.horario : ''}</p>
          <h2 id="bilhete-aberto-titulo">Bilhete do pedido</h2>
          {!faixa && <span className="bilhete-aberto-selo" role="status" data-estado={pedido.status}>{aoVivo ? 'Saiu para entrega' : status}</span>}
        </div>
        <button type="button" onClick={fechar} aria-label="Fechar bilhete"><X size={24} aria-hidden="true" /></button>
      </header>
      <ul className="bilhete-aberto-itens" aria-label="Itens do pedido">
        {pedido.itensOficiais?.length ? pedido.itensOficiais.map((item, i) => (
          <li key={i} className="bilhete-aberto-produto">
            <IlustracaoBilhete nome={item.nome} tamanho={34} imediata />
            <div><strong><span aria-label={`${item.quantidade} unidades`}>{item.quantidade}×</span> {item.nome}</strong>{item.detalhe && <small>{item.detalhe}</small>}</div>
            <span>{moedaBilhete.format(item.totalCents / 100)}</span>
          </li>
        )) : (pedido.itens ?? []).map((item, i) => (
          <li className="bilhete-aberto-produto" key={i}><IlustracaoBilhete nome={item} tamanho={34} imediata /><span>{item}</span></li>
        ))}
      </ul>
      {pedido.pagamento && <p className="bilhete-aberto-pagamento">{pedido.pagamento}{pedido.situacaoPagamento && <strong data-situacao={pedido.situacaoPagamento}>{TEXTO_SITUACAO_PAGAMENTO[pedido.situacaoPagamento]}</strong>}</p>}
      </div>
      <footer className="bilhete-aberto-rodape" aria-label="Total e acompanhamento">
        <div className="bilhete-aberto-total"><span>Total</span><span className="bilhete-aberto-valor"><strong>{moedaBilhete.format(pedido.total)}</strong><PagamentoBilhete texto={pedido.pagamento} /></span></div>
        {faixa && <span className="bilhete-aberto-etapa" role="status" data-estado={pedido.status}>{status}</span>}
        {aoVivo && <Link className="bilhete-aberto-acompanhar" prefetch={false} href={`/rastrear/${encodeURIComponent(pedido.id)}?mapa=1&origem=bilhetes`}><PontoAoVivoBilhete />Acompanhar em tempo real</Link>}
        {mapaAguardando && <Link className="bilhete-aberto-acompanhar" prefetch={false} href={`/rastrear/${encodeURIComponent(pedido.id)}`}>Acompanhar no mapa</Link>}
      </footer>
    </article>
  </dialog>
}
