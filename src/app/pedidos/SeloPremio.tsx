import { Gift, Trophy } from "lucide-react"
import { ROTULO_PREMIO, type PremioDoPedido } from "@/lib/premioDoPedido"
import "./resumo-operacional.css"

export function SeloPremio({ premio }: { premio: PremioDoPedido }) {
  const Icone = premio === "ranking" ? Trophy : Gift
  return <span className="po-selo-premio"><Icone size={13} strokeWidth={2.2} aria-hidden="true" />{ROTULO_PREMIO[premio]}</span>
}
