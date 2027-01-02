import { NextRequest, NextResponse } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { lerPeriodo, PERIODOS } from "@/lib/periodo";
import { lerResumoEntrega } from "@/lib/entregaWhatsapp";

export const dynamic = "force-dynamic";

// Somente leitura e somente totais: sem telefone, nome ou texto.
export async function GET(req: NextRequest) {
  const negado = exigirRole(await autenticarRequisicao(req), ["dev"]);
  if (negado) return negado;
  // "Hoje" também traz a semana: a tela mostra os dias anteriores embaixo.
  const dias = Math.max(7, PERIODOS[lerPeriodo(new URL(req.url ?? "", "http://x").searchParams.get("periodo"), "hoje")].dias);
  try {
    return NextResponse.json(
      { ok: true, dias: await lerResumoEntrega(dias), atualizadoEm: Date.now() },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } },
    );
  } catch {
    return NextResponse.json({ ok: false, error: "Monitor indisponível" }, { status: 503 });
  }
}
