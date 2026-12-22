import type { ReactNode } from "react"
import Image from "next/image"
import { Banknote, Bike, CreditCard, Gift, Store, Ticket, UtensilsCrossed } from "lucide-react"
import type { PremioDoPedido } from "@/lib/premioDoPedido"
import { SeloPremio } from "./SeloPremio"
import "./resumo-operacional.css"

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
type Metodo = "Pix" | "Dinheiro" | "Cartão" | "Prêmio"
export function metodosPagamentoPedido(pagamento: string): Metodo[] {
  const raw = pagamento.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").toLowerCase()
  const reconhecidos: Metodo[] = []
  if (/\bpix\b/.test(raw)) reconhecidos.push("Pix")
  if (/\bdinheiro\b/.test(raw)) reconhecidos.push("Dinheiro")
  if (/\b(cartao|credito|debito)\b/.test(raw)) reconhecidos.push("Cartão")
  if (/\bpremio\b/.test(raw)) reconhecidos.push("Prêmio")
  return reconhecidos
}
export function MarcasPagamentoPedido({ pagamento, somentePix = false }: { pagamento: string; somentePix?: boolean }) {
  const metodos = metodosPagamentoPedido(pagamento).filter(m => !somentePix || m === "Pix")
  if (!metodos.length) return pagamento && !somentePix ? <span className="po-card__forma">{pagamento}</span> : null
  return <span className="po-card__marcas" role="img" aria-label={metodos.join(" e ")} title={metodos.join(" e ")}>
    {metodos.map((metodo) => {
      const Icone = metodo === "Dinheiro" ? Banknote : metodo === "Cartão" ? CreditCard : Gift
      return metodo === "Pix"
        ? <Image key={metodo} src="/cardapio/ilustracoes/pagamento/pix-marca.svg" width={24} height={24} alt="" unoptimized />
        : <Icone key={metodo} size={24} strokeWidth={1.55} aria-hidden="true" />
    })}
  </span>
}

export function rotuloReservaMotoboy(pedido: {
  status: string; reservaCozinhaEm?: string; entregador?: { nome?: string }
}) {
  if (pedido.status !== "em_preparo" || !pedido.reservaCozinhaEm) return undefined
  const nome = pedido.entregador?.nome?.trim()
  return nome ? `Reservado por ${nome}` : "Reservado pelo entregador"
}

type Props = {
  id: string; numero?: number; cliente: string; entrega: "delivery"|"retirada"|"local"; bairro?: string;
  itens: string[]; quantidade?: number; status: string; tomStatus: string; origem?: string; editando?: boolean; alterado?: boolean;
  cancelamentoSolicitado?: boolean; reservaMotoboy?: string; semPino?: boolean; pagamento: string; total: number; horario: string; troco?: string;
  tempo?: { minutos: number; meta: number; cor: string; rotulo: string };
  premio?: PremioDoPedido | null;
  aberto: boolean; verDetalhes: () => void; acao?: ReactNode;
}
export default function ResumoOperacionalPedido({
  id, numero, cliente, entrega, bairro, itens, quantidade, status, tomStatus, origem, editando, alterado, cancelamentoSolicitado,
  pagamento, total, horario, troco, tempo, aberto, verDetalhes, acao, reservaMotoboy, semPino, premio,
}: Props) {
  const IconeEntrega = entrega === "local" ? UtensilsCrossed : entrega === "retirada" ? Store : Bike
  const modalidade = entrega === "local" ? "Consumo no local" : entrega === "retirada" ? "Retirada" : "Entrega"
  const count = quantidade ?? itens.length
  const descricaoItens = itens.join(" · ")
  const progresso = tempo ? Math.min(1, Math.max(0, tempo.minutos / tempo.meta)) : 0
  return <div className="po-card">
    <div className="po-card__id"><strong>#{numero ?? id}</strong></div>
    <div className="po-card__tempo">
      {tempo ? <span className="po-card__anel" title={tempo.rotulo} aria-label={`${tempo.minutos} minutos: ${tempo.rotulo}`} role="img" style={{ color: tempo.cor }}>
        <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" stroke="var(--surface-secondary)" /><circle cx="24" cy="24" r="20" stroke="currentColor" pathLength="100" strokeDasharray="100" strokeDashoffset={100 * (1 - progresso)} /></svg>
        <strong>{tempo.minutos}<small>min</small></strong>
      </span> : <time>{horario}</time>}
    </div>
    <div className="po-card__identidade">
      <span className="po-card__perfil" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.65"><circle cx="12" cy="7.5" r="3.2" /><path d="M5 18c0-2.25 3.15-4 7-4s7 1.75 7 4c0 1.25-3.15 2-7 2s-7-.75-7-2z" /></svg></span>
      <div><h3>{cliente}</h3><p><IconeEntrega size={17} aria-hidden="true" />{modalidade}{entrega === "delivery" && bairro ? ` · ${bairro}` : ""}</p></div>
    </div>
    <p className="po-card__produtos">
      <strong>{count} {count === 1 ? "item" : "itens"}</strong>
      {descricaoItens && <><span aria-hidden="true">·</span><span title={descricaoItens}>{descricaoItens}</span></>}
    </p>
    <div className="po-card__selos">
      {premio && <SeloPremio premio={premio} />}
      <span style={{ color: tomStatus, background: `color-mix(in srgb, ${tomStatus} 11%, var(--surface))` }}>{status}</span>{origem && <span data-origem={origem}>{origem}</span>}
      {editando ? <strong>Em edição pelo cliente</strong> : alterado && <strong>✎ Alterado pelo cliente</strong>}
      {cancelamentoSolicitado && <strong>Cancelamento solicitado</strong>}
      {semPino && <strong>Pino a confirmar</strong>}
      {reservaMotoboy && <span className="po-card__reserva">{reservaMotoboy}</span>}
    </div>
    <div className="po-card__rodape">
      <div className="po-card__total">
        <small>Total</small><div><strong>{brl.format(total)}</strong><MarcasPagamentoPedido pagamento={pagamento} /></div>
        {troco && <span className="po-card__forma">Troco para {troco}</span>}
      </div>
      <div className="po-card__acoes" onClick={event => event.stopPropagation()}>
        <button type="button" className="po-card__detalhes" aria-expanded={aberto} aria-label={`Ver pedido ${numero ?? id}`} onClick={verDetalhes}><span className="po-card__detalhes-texto">Detalhes</span><Ticket className="po-card__detalhes-icone" size={21} strokeWidth={1.8} aria-hidden="true" /></button>
        {acao}
      </div>
    </div>
  </div>
}
