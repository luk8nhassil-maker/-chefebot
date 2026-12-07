import Image from "next/image"
import "./carregamentoChefe.css"

export default function CarregamentoChefe({ mensagem = "Carregando…" }: { mensagem?: string }) {
  return <div className="chefe-carregando" role="status">
    <div className="chefe-carregando__selo" aria-hidden="true">
      <Image src="/logo-carregamento.webp" width={56} height={56} alt="" loading="eager" unoptimized />
    </div>
    <span>{mensagem}</span>
  </div>
}
