// Avisos agrupados da atendente (pacote ChefBot, área 5) — painel.
// GET: estado + linhas agrupadas + total do botão + urgente.
// POST: decisão (mudar/cancelar/estorno) sempre via aplicarDecisao,
// resolver aviso quieto, confirmar estorno devolvido.

import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { verifyToken } from "@/lib/auth";
import {
  agruparAvisos,
  aplicarDecisao,
  confirmarEstornoDevolvido,
  resolverAviso,
  temUrgente,
  totalBotaoAvisos,
  type Aviso,
  type DecisaoAtendente,
} from "@/lib/chefbot-pacote/avisos-atendente";
import { lerAvisos, mutarAvisos } from "@/lib/chefbot-pacote/integracao/persistencia";

async function autenticado(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value ?? null;
  if (!token) return false;
  const payload = await verifyToken(token);
  return Boolean(payload && ["admin", "atendente", "dev"].includes(payload.role as string));
}

function resposta(estado: Awaited<ReturnType<typeof lerAvisos>>) {
  return NextResponse.json({
    ok: true,
    estado,
    linhas: agruparAvisos(estado),
    totalBotao: totalBotaoAvisos(estado),
    temUrgente: temUrgente(estado),
  });
}

export async function GET(req: NextRequest) {
  if (!(await autenticado(req))) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  return resposta(await lerAvisos(redis as never));
}

export async function POST(req: NextRequest) {
  if (!(await autenticado(req))) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as
    | { acao: "decisao"; aviso: Aviso; decisao: DecisaoAtendente; pedido?: { pedidoId: string; telefone: string; pixPago: boolean; valorPix?: number } }
    | { acao: "resolver"; avisoId: string }
    | { acao: "estorno-devolvido"; avisoId: string }
    | null;
  if (!body) return NextResponse.json({ ok: false }, { status: 400 });

  let resultadoOk = true;
  const estado = await mutarAvisos(redis as never, (atual) => {
    if (body.acao === "decisao") {
      const resultado = aplicarDecisao(atual, body.aviso, body.decisao, body.pedido);
      resultadoOk = resultado.ok;
      return resultado.estado;
    }
    if (body.acao === "resolver") return resolverAviso(atual, body.avisoId);
    const resultado = confirmarEstornoDevolvido(atual, body.avisoId);
    resultadoOk = resultado.resolvido;
    return resultado.estado;
  });
  if (!resultadoOk) return NextResponse.json({ ok: false }, { status: 409 });
  return resposta(estado);
}
