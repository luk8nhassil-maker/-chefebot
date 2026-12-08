import Image from 'next/image'
import { Banknote, CreditCard, Gift, ReceiptText } from 'lucide-react'
import { arteDoBilhete, pagamentoDoBilhete } from '@/lib/bilhetesApresentacao'

export function IlustracaoBilhete({ nome, tamanho, imediata = false }: { nome: string; tamanho: number; imediata?: boolean }) {
  const arte = arteDoBilhete(nome)
  return <span className="bilhete-produto-arte" aria-hidden="true">
    {arte ? <Image src={arte} alt="" width={tamanho} height={tamanho} loading={imediata ? 'eager' : 'lazy'} unoptimized /> : <ReceiptText size={tamanho / 2} />}
  </span>
}

export function PagamentoBilhete({ texto }: { texto?: string }) {
  const formas = pagamentoDoBilhete(texto)
  if (!formas.length) return null
  const label = 'Pagamento: ' + formas.join(' e ')
  return <span className="bilhete-pagamentos" role="img" aria-label={label} title={label}>
    {formas.map(forma => <span key={forma} data-forma={forma} aria-hidden="true">
      {forma === 'Pix' ? <Image src="/cardapio/ilustracoes/pagamento/pix-marca.svg" alt="" width={18} height={18} loading="eager" unoptimized />
       : forma === 'Dinheiro' ? <Banknote size={18} /> : forma === 'Cartão' ? <CreditCard size={18} /> : <Gift size={18} />}
    </span>)}
  </span>
}
