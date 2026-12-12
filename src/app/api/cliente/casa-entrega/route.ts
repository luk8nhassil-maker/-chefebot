import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { lerSessaoCliente } from "@/lib/clienteAuth";
import { redis } from "@/lib/redis";
import { verificarGpsCheckout } from "@/lib/gpsCheckoutToken.server";
import { origemDiagnosticoDev } from "@/lib/origemDiagnosticoDev";
import { validarCasaEntrega } from "@/app/cardapio/casaEntrega";

export const dynamic = "force-dynamic";

function responder(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function chave(req: NextRequest) {
  const sessao = await lerSessaoCliente(req);
  return sessao?.clienteId
    ? "cliente:casa-entrega:v1:" + createHash("sha256").update(sessao.clienteId).digest("hex")
    : null;
}

export async function GET(req: NextRequest) {
  try {
    const key = await chave(req);
    if (!key) return responder({ error: "sessao_necessaria" }, 401);
    return responder({ casa: validarCasaEntrega(await redis.get(key)) });
  } catch {
    return responder({ error: "indisponivel" }, 503);
  }
}

export async function PUT(req: NextRequest) {
  if (!origemDiagnosticoDev(req)) return responder({ error: "origem_invalida" }, 403);
  try {
    const key = await chave(req);
    if (!key) return responder({ error: "sessao_necessaria" }, 401);
    const body = await req.json().catch(() => null);
    const casa = validarCasaEntrega(body?.casa);
    if (!casa) return responder({ error: "endereco_invalido" }, 400);
    const origem = body?.origem;
    if ((origem !== "gps" && origem !== "mapa") ||
        !verificarGpsCheckout(body?.gpsConfirmacao, casa, casa.bairro, Date.now(), origem)) {
      return responder({ error: "confirme_o_ponto" }, 422);
    }
    await redis.set(key, casa);
    return responder({ casa });
  } catch {
    return responder({ error: "indisponivel" }, 503);
  }
}

export async function DELETE(req: NextRequest) {
  if (!origemDiagnosticoDev(req)) return responder({ error: "origem_invalida" }, 403);
  try {
    const key = await chave(req);
    if (!key) return responder({ error: "sessao_necessaria" }, 401);
    await redis.del(key);
    return responder({ casa: null });
  } catch {
    return responder({ error: "indisponivel" }, 503);
  }
}
