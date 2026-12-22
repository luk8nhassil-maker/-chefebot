import type { NextRequest } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { estadoDoRanking, mudarRanking } from "@/lib/ranking3/interruptor.server";

const headers = { "Cache-Control": "private, no-store" };
const falha = (error: string, status: number) => Response.json({ ok: false, error }, { status, headers });

export async function GET(req: NextRequest) {
  const erro = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (erro) return erro;
  try {
    return Response.json({ ok: true, ...await estadoDoRanking() }, { headers });
  } catch {
    return falha("Não consegui ver se o ranking está ligado. Tente de novo.", 503);
  }
}

// Só muda se o ranking aparece e premia. Pontos, saldos e prêmios já ganhos não são tocados.
export async function POST(req: NextRequest) {
  const erro = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (erro) return erro;
  const corpo = await req.json().catch(() => null);
  if (typeof corpo?.ligado !== "boolean") return falha("Pedido inválido.", 400);
  try {
    return Response.json({ ok: true, ...await mudarRanking(corpo.ligado) }, { headers });
  } catch (err) {
    console.error("[ChefeBot] Não foi possível mudar o ranking:", err instanceof Error ? err.name : "erro");
    return falha("Não consegui salvar. Tente de novo.", 503);
  }
}
