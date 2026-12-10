import ImprimirPedido from "./ImprimirPedido"

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ImprimirPedido params={params} />
}
