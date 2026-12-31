// Monitoramento do comprovante Pix (pacote ChefBot, área 4) — Dev.
// Eventos do dia + resumo (leituras, cache, IA paga, custo estimado).

import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { verifyToken } from "@/lib/auth";
import { resumirMonitoramento } from "@/lib/chefbot-pacote/comprovante";
import { comprovanteRedis } from "@/lib/chefbot-pacote/integracao/persistencia";

export async function GET(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value ?? null;
  const payload = token ? await verifyToken(token) : null;
  if (!payload || !["admin", "dev"].includes(payload.role as string)) {
    return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  }
  const eventos = await comprovanteRedis.lerEventos(redis as never);
  return NextResponse.json({ ok: true, resumo: resumirMonitoramento(eventos, {
      dia: new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }),
      alertaCustoUsdDia: 5,
      alertaCustoUsdPorLeitura: 0.5,
    }), eventos });
}
