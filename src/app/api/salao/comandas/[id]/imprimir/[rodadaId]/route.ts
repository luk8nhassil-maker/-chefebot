import { NextRequest, NextResponse } from "next/server"
import { lerSessaoSalao } from "@/lib/salaoAuth"
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa"
import { buscarComanda, comRodadasNormalizadas } from "@/lib/comandas"
import { redis } from "@/lib/redis"

export const dynamic = "force-dynamic"
const resposta = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } })

type PedidoCupom = { id: string; numero?: number; cliente: string; itens: string[]; total: number; status: string; horario: string; tipoEntrega?: string; endereco?: string; pagamento?: string; observacao?: string }

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; rodadaId: string }> }) {
  try {
    if (!await lerSessaoSalao(req) && !await lerSessaoAdministrativa(req)) return resposta({ error: "Entre novamente no Salão." }, 401)
    const { id, rodadaId } = await params
    const comanda = await buscarComanda(id)
    const rodada = comanda && comRodadasNormalizadas(comanda).rodadas?.find(item => item.id === rodadaId)
    if (rodada?.status !== "enviada" || !rodada.pedidoId) return resposta({ error: "Pedido ainda não confirmado." }, 404)
    const pedidos = await redis.get<PedidoCupom[]>("pedidos")
    const pedido = pedidos?.find(item => item?.id === rodada.pedidoId && (item.tipoEntrega === "dine_in" || (!item.tipoEntrega && item.endereco === "Consumo no local")))
    if (!pedido || pedido.status === "cancelado") return resposta({ error: "Pedido indisponível para impressão." }, 404)
    return resposta([{ id: pedido.id, numero: pedido.numero ?? rodada.pedidoNumero, cliente: pedido.cliente, telefone: "", itens: pedido.itens, total: pedido.total, status: pedido.status, horario: pedido.horario, tipoEntrega: "dine_in", endereco: "Consumo no local", pagamento: pedido.pagamento, observacao: pedido.observacao }])
  } catch {
    return resposta({ error: "Não foi possível carregar o pedido para impressão." }, 503)
  }
}
