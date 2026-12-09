'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import type { PedidoEntregador } from '@/types/entregador'
import css from './RotaPedidoEntregador.module.css'

const dinheiro = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const horaLocal = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' })

function hora(valor: string | undefined) {
  if (!valor) return null
  if (/^\d{2}:\d{2}(?::\d{2})?$/.test(valor)) return valor.slice(0, 5)
  const data = new Date(valor)
  return Number.isFinite(data.getTime()) ? horaLocal.format(data) : null
}

function whatsapp(telefone: string) {
  const numero = telefone.replace(/\D/g, '')
  if (/^[1-9]\d{9,10}$/.test(numero)) return 'https://wa.me/55' + numero
  if (/^55[1-9]\d{9,10}$/.test(numero)) return 'https://wa.me/' + numero
  return null
}

function Icone({ tipo }: { tipo: 'voltar' | 'bilhete' | 'whatsapp' | 'fechar' }) {
  const paths = {
    voltar: 'm15 5-7 7 7 7',
    bilhete: 'M6 3h12a1 1 0 0 1 1 1v17l-3.5-2-3.5 2-3.5-2L5 21V4a1 1 0 0 1 1-1Zm3 5h6m-6 4h6m-6 4h3',
    whatsapp: 'M20.8 11.7a8.7 8.7 0 0 1-13 7.6l-4.4 1.2 1.2-4.3a8.7 8.7 0 1 1 16.2-4.5ZM9 8c-.6-.1-1 .4-1 1.3.1 2 2.5 4.6 4.7 5.5 1.4.6 2.6.3 3-.7l.2-.5-2.3-1.1-.8 1a7 7 0 0 1-3-2.8l.6-.8L9.5 8Z',
    fechar: 'm6 6 12 12M6 18 18 6',
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[tipo]} /></svg>
}

export function AtalhosPedidoEntregador({ pedido, abrir }: { pedido: PedidoEntregador; abrir: () => void }) {
  const link = whatsapp(pedido.clienteTelefone || '')
  return <div className={css.atalhos}>
    <button className={css.acao} type="button" aria-label="Ver bilhete do pedido" aria-haspopup="dialog" onClick={abrir}><Icone tipo="bilhete" /></button>
    {link && <a className={css.wa} href={link} target="_blank" rel="noopener noreferrer" aria-label="Abrir WhatsApp do cliente"><Icone tipo="whatsapp" /></a>}
  </div>
}

function Modal({ children, className, fechar, label }: { children: ReactNode; className: string; fechar: () => void; label: string }) {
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
  return <dialog ref={ref} className={className} aria-label={label} onCancel={event => { event.preventDefault(); fechar() }}>{children}</dialog>
}

export function BilhetePedidoEntregador({ pedido, fechar }: { pedido: PedidoEntregador; fechar: () => void }) {
  const pedidoEm = hora(pedido.horarioPedido)
  const saida = hora(pedido.horarioSaida)
  return <Modal className={css.bilhete} fechar={fechar} label="Bilhete do pedido">
    <header><h2>{pedido.numeroPedido ? 'Pedido #' + pedido.numeroPedido : 'Bilhete do pedido'}</h2><button className={css.acao} type="button" aria-label="Fechar bilhete" onClick={fechar}><Icone tipo="fechar" /></button></header>
    <div className={css.detalhes}>
      <dl>
        <div><dt>Cliente</dt><dd>{pedido.clienteNome}</dd></div>
        {pedido.clienteTelefone && <div><dt>Telefone</dt><dd>{pedido.clienteTelefone}</dd></div>}
        {pedidoEm && <div><dt>Horário do pedido</dt><dd>{pedidoEm}</dd></div>}
        {saida && <div><dt>Horário da saída</dt><dd>{saida}</dd></div>}
        <div className={css.linhaToda}><dt>Endereço</dt><dd>{pedido.endereco}</dd></div>
        {pedido.referenciaEntrega && <div className={css.linhaToda}><dt>Ponto de referência</dt><dd>{pedido.referenciaEntrega}</dd></div>}
      </dl>
      <h3>Itens do pedido</h3>
      <ul>{pedido.itens.map((item, i) => <li key={i}>{item}</li>)}</ul>
      <div className={css.total}><span>Total</span><strong>{dinheiro.format(pedido.total)}</strong></div>
    </div>
  </Modal>
}

export type ProgressoRotaEntregador = { perto: boolean; km: number | null }

export function TelaRotaEntregador({ pedido, children, progresso, erro, ocupado, confirmando = false, estadoGps, retomarGps, voltar, abrirBilhete, confirmar, previa }: {
  pedido: PedidoEntregador
  children: ReactNode
  progresso: ProgressoRotaEntregador
  erro: string
  ocupado: boolean
  confirmando?: boolean
  estadoGps: string
  retomarGps?: () => void
  voltar: () => void
  abrirBilhete: () => void
  confirmar: () => void
  previa?: ReactNode
}) {
  const estimativa = progresso.km !== null ? Math.max(1, Math.ceil(progresso.km * 3)) : null
  const iniciais = pedido.clienteNome.trim().split(/\s+/).slice(0, 2).map(parte => parte.charAt(0)).join('').toLocaleUpperCase('pt-BR')
  const rua = pedido.ruaEntrega || pedido.endereco
  return <Modal className={css.tela} fechar={voltar} label="Rota do pedido">
    <div className={css.mapa}>{children}</div>
    <button className={css.voltar} type="button" aria-label="Voltar aos pedidos" onClick={voltar}><Icone tipo="voltar" /></button>
    <div className={css.base}>
      {previa ? <div className={css.previa}>{previa}</div> : <>
      {erro && <p className={css.alerta} role="status">{erro}</p>}
      <div className={css.gpsStatus}><p role="status">{estadoGps}</p>{retomarGps && <button type="button" onClick={retomarGps} disabled={ocupado}>Retomar GPS</button>}</div>
      <div className={css.hud}>
        {estimativa !== null && <div className={css.tempo} aria-label={estimativa + ' minutos estimados'}><strong>{estimativa} min</strong><small>estimativa</small></div>}
        <div className={css.endereco}>
          {pedido.bairroEntrega && <strong>{pedido.bairroEntrega}</strong>}
          <span>{rua}</span>
        </div>
      </div>
      <section className={css.cliente} aria-label="Cliente da entrega">
        <span className={css.avatar} aria-hidden="true">{iniciais}</span>
        <div className={css.identidade}><strong>{pedido.clienteNome}</strong>{pedido.clienteTelefone && <span>{pedido.clienteTelefone}</span>}</div>
        <AtalhosPedidoEntregador pedido={pedido} abrir={abrirBilhete} />
      </section>
      {progresso.perto && <button type="button" className={css.concluir} disabled={ocupado} aria-busy={confirmando} onClick={confirmar}>{confirmando ? 'Confirmando…' : 'Confirmar entrega'}</button>}
      </>}
    </div>
  </Modal>
}
