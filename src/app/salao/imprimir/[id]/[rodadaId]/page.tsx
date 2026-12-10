import ImprimirPedido from "@/app/pedidos/[id]/imprimir/ImprimirPedido"

export default async function Page({ params }: { params: Promise<{ id: string; rodadaId: string }> }) {
  const { id, rodadaId } = await params
  return <ImprimirPedido endpointSalao={`/api/salao/comandas/${encodeURIComponent(id)}/imprimir/${encodeURIComponent(rodadaId)}`} />
}
