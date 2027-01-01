import { NextRequest, NextResponse } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { aprovarVersaoEvolution, lerSinalWhatsapp } from "@/lib/sinalWhatsapp";

export const dynamic = "force-dynamic";

// Sinal do WhatsApp para a equipe. Só totais: sem telefone, nome ou texto.
export async function GET(req: NextRequest) {
  const usuario = await autenticarRequisicao(req);
  const negado = exigirRole(usuario, ["admin", "atendente", "dev"]);
  if (negado) return negado;
  try {
    return NextResponse.json(
      { ok: true, sinal: await lerSinalWhatsapp(), podeResolver: usuario!.role !== "atendente" },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } },
    );
  } catch {
    return NextResponse.json({ ok: false, error: "Sinal indisponível" }, { status: 503 });
  }
}

/** Aprova a versão nova da Evolution: ela passa a ser a certa. */
export async function POST(req: NextRequest) {
  const negado = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (negado) return negado;
  const corpo = (await req.json().catch(() => null)) as { versao?: unknown } | null;
  if (typeof corpo?.versao !== "string") {
    return NextResponse.json({ ok: false, error: "Versão inválida" }, { status: 400 });
  }
  try {
    const ok = await aprovarVersaoEvolution(corpo.versao);
    return NextResponse.json(ok ? { ok } : { ok, error: "A versão mudou de novo" }, { status: ok ? 200 : 409 });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível salvar" }, { status: 503 });
  }
}
