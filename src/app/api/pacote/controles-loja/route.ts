// Controles da loja (pacote ChefBot, área 6): fechar agora, feriados/
// exceções e números bloqueados. Painel autenticado lê/grava; o robô
// lê da mesma chave (pacote:controles-loja) a cada mensagem.

import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { verifyToken } from "@/lib/auth";
import type { ControlesLoja } from "@/lib/chefbot-pacote/loja-fechada";
import {
  gravarControlesLoja,
  lerControlesLoja,
} from "@/lib/chefbot-pacote/integracao/persistencia";

async function autenticado(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value ?? null;
  if (!token) return false;
  const payload = await verifyToken(token);
  return Boolean(payload && ["admin", "atendente", "dev"].includes(payload.role as string));
}

export async function GET(req: NextRequest) {
  if (!(await autenticado(req))) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  return NextResponse.json({ ok: true, controles: await lerControlesLoja(redis as never) });
}

export async function POST(req: NextRequest) {
  if (!(await autenticado(req))) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { controles?: ControlesLoja } | null;
  const controles = body?.controles;
  if (
    !controles ||
    typeof controles.fecharAgora?.ativo !== "boolean" ||
    !Array.isArray(controles.excecoes) ||
    !Array.isArray(controles.bloqueados)
  ) {
    return NextResponse.json({ ok: false, error: "Controles inválidos" }, { status: 400 });
  }
  await gravarControlesLoja(redis as never, controles);
  return NextResponse.json({ ok: true, controles });
}
