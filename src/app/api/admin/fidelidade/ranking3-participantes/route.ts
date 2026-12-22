import type { NextRequest } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { lerParticipantesPorTemporada } from "@/lib/ranking3/participantes.server";

const headers = { "Cache-Control": "private, no-store" };

// Só leitura: quantas pessoas disputaram cada temporada. Nenhum cliente é identificado.
export async function GET(req: NextRequest) {
  const erro = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (erro) return erro;
  try {
    return Response.json({ ok: true, temporadas: await lerParticipantesPorTemporada() }, { headers });
  } catch (err) {
    console.error("[ChefeBot] Participantes do ranking indisponíveis:", err instanceof Error ? err.name : "erro");
    return Response.json({ ok: false, error: "Não consegui ler o ranking agora. Tente de novo." }, { status: 503, headers });
  }
}
