import { NextRequest, NextResponse } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { lerResumoEntrega } from "@/lib/entregaWhatsapp";

export const dynamic = "force-dynamic";

// Somente leitura e somente totais: sem telefone, nome ou texto.
export async function GET(req: NextRequest) {
  const negado = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (negado) return negado;
  try {
    return NextResponse.json(
      { ok: true, dias: await lerResumoEntrega(), atualizadoEm: Date.now() },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } },
    );
  } catch {
    return NextResponse.json({ ok: false, error: "Monitor indisponível" }, { status: 503 });
  }
}
