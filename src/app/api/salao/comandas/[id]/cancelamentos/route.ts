import { NextRequest, NextResponse } from "next/server"
import { validateCredentials } from "@/lib/auth"
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa"
import { lerSessaoSalao } from "@/lib/salaoAuth"
import { buscarComanda, comRodadasNormalizadas } from "@/lib/comandas"
import { redis } from "@/lib/redis"
import { escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente"

export const dynamic = "force-dynamic"
const responder = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } })
const chave = (id: string) => "salao:cancelamentos-operacionais:v1:" + id
const idValido = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(id)
const adminVerificado = async (req: NextRequest) => {
  const sessao = await lerSessaoAdministrativa(req)
  return sessao?.role === "admin" && sessao.username &&
    ((process.env.NODE_ENV !== "production" && process.env.VERCEL_ENV !== "production") || process.env.AUTH_SECRET?.trim()) ? sessao : null
}

// Limita tentativas por administrador; nunca grava a senha no Redis.
const LIMITE = `
local total = redis.call("INCR", KEYS[1])
if total == 1 then redis.call("EXPIRE", KEYS[1], 300) end
return total
`
type Registro = { rodadaId: string; pedidoId: string; registradoEm: string; por: string }

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await adminVerificado(req)
    if (!admin && !await lerSessaoSalao(req) && !await lerSessaoAdministrativa(req)) return responder({ ok: false }, 401)
    const { id } = await params
    if (!idValido(id)) return responder({ ok: false }, 400)
    const comanda = await buscarComanda(id)
    if (!comanda) return responder({ ok: false }, 404)
    const registros = await redis.hgetall<Record<string, Registro>>(chave(id))
    const confirmadas = new Set(comRodadasNormalizadas(comanda).rodadas?.filter(r => r.status === "enviada").map(r => r.id))
    return responder({ ok: true, podeRegistrar: Boolean(admin), canceladas: Object.keys(registros ?? {}).filter(id => confirmadas.has(id)) })
  } catch { return responder({ ok: false, error: "Não consegui conferir o histórico agora." }, 503) }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (escritaSalaoBloqueadaNoPreview()) return responder({ ok: false, error: "Ação indisponível no piloto." }, 403)
  const origem = process.env.VERCEL_ENV === "production" ? "https://chefedapizza.com.br" : req.nextUrl.origin
  if (req.headers.get("origin") !== origem || req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return responder({ ok: false, error: "Abra pelo Salão para continuar." }, 403)
  }
  const admin = await adminVerificado(req)
  if (!admin) return responder({ ok: false, error: "Entre com a conta de administrador." }, 403)

  const { id } = await params
  const body = await req.json().catch(() => null)
  const rodadaId = body?.rodadaId
  const senha = body?.senha
  if (!idValido(id) || !idValido(rodadaId) || typeof senha !== "string" || !senha.trim() || senha.length > 200) {
    return responder({ ok: false, error: "Confira o pedido e informe a senha." }, 400)
  }
  try {
    const limiteChave = "salao:cancelamento:tentativas:v1:" + admin.username
    const tentativas = await redis.eval(LIMITE, [limiteChave], [])
    if (typeof tentativas !== "number" || !Number.isSafeInteger(tentativas) || tentativas < 1) throw new Error("Limite indisponível")
    if (tentativas > 5) return responder({ ok: false, error: "Muitas tentativas. Aguarde 5 minutos." }, 429)
    if (validateCredentials(admin.username, senha)?.role !== "admin") return responder({ ok: false, error: "Senha incorreta." }, 401)
    await redis.del(limiteChave).catch(() => null)

    const comanda = await buscarComanda(id)
    const rodada = comanda && comRodadasNormalizadas(comanda).rodadas?.find(r => r.id === rodadaId)
    if (!comanda || rodada?.status !== "enviada" || !rodada.pedidoId) return responder({ ok: false, error: "Pedido concluído não encontrado." }, 404)
    if (comanda.status !== "fechada") {
      const pedidos = await redis.get<{ id: string; status: string }[]>("pedidos")
      if (!pedidos?.some(p => p?.id === rodada.pedidoId && p.status === "entregue")) {
        return responder({ ok: false, error: "O pedido ainda não foi concluído." }, 409)
      }
    }

    // Registro idempotente e separado: não reabre conta, não altera venda,
    // não remove itens e não chama nenhuma integração de devolução.
    const registro: Registro = { rodadaId, pedidoId: rodada.pedidoId, registradoEm: new Date().toISOString(), por: admin.username }
    const gravado = await redis.hsetnx(chave(id), rodadaId, registro)
    if (gravado !== 0 && gravado !== 1) throw new Error("Registro não confirmado")
    return responder({ ok: true, jaRegistrado: gravado === 0 })
  } catch { return responder({ ok: false, error: "Não consegui confirmar o registro. Tente novamente." }, 503) }
}
