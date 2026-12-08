import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { CHAVE_ENTREGAS_PENDENTES, efetivarEntregaPendente } from "@/lib/efetivarEntrega.server";
import { ehProjetoVercelLegado } from "@/lib/vercelProjeto";

export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET?.trim();
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`)
    return NextResponse.json({ ok: false }, { status: 401 });
  if (ehProjetoVercelLegado()) return NextResponse.json({ ok: true, skipped: true });
  try {
    const ids = await redis.zrange<string[]>(CHAVE_ENTREGAS_PENDENTES, "-inf", Date.now(), { byScore: true, offset: 0, count: 15 });
    let pendentes = 0;
    for (const id of ids) {
      await efetivarEntregaPendente(id).catch(() => { pendentes++; });
    }
    return NextResponse.json({ ok: true, pendentes });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
