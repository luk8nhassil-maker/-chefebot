// /api/dev/assinatura-bloqueio — chave mestre do bloqueio manual do plano.
// Somente role 'dev' (mesmo padrão de /api/dev/pix; ROUTE_ROLES também
// restringe /api/dev a dev). GET lê o estado; POST bloqueia/desbloqueia.

import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { emPreviewVercel } from "@/lib/previewSafety";
import {
  bloquearManualmenteAssinatura,
  desbloquearManualmenteAssinatura,
  lerBloqueioManualAssinatura,
  validarBloqueioManual,
} from "@/lib/bloqueioManualAssinatura.server";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

async function usuarioDev(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value ?? null;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload || payload.role !== "dev") return null;
  return payload;
}

function respostaEstado(estado: Awaited<ReturnType<typeof lerBloqueioManualAssinatura>>) {
  return NextResponse.json(
    { ok: true, preview: emPreviewVercel(), bloqueioManual: estado },
    { headers: HEADERS },
  );
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const user = await usuarioDev(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401, headers: HEADERS });
  return respostaEstado(await lerBloqueioManualAssinatura());
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const user = await usuarioDev(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401, headers: HEADERS });

  const body = await req.json().catch(() => null);
  const action = body?.action;

  try {
    if (action === "desbloquear") {
      return respostaEstado(await desbloquearManualmenteAssinatura({ updatedBy: user.username }));
    }
    if (action === "bloquear") {
      const validacao = validarBloqueioManual({
        valorCentavos: body?.valorCentavos,
        pixLinkOuCodigo: body?.pixLinkOuCodigo,
      });
      if (!validacao.ok) {
        return NextResponse.json(
          { ok: false, error: validacao.error, valorCodigoCentavos: validacao.valorCodigoCentavos ?? null },
          { status: 400, headers: HEADERS },
        );
      }
      return respostaEstado(
        await bloquearManualmenteAssinatura({
          valorCentavos: validacao.valorCentavos,
          pixLinkOuCodigo: validacao.pixLinkOuCodigo,
          updatedBy: user.username,
        }),
      );
    }
    return NextResponse.json({ ok: false, error: "acao_invalida" }, { status: 400, headers: HEADERS });
  } catch {
    return NextResponse.json({ ok: false, error: "bloqueio_indisponivel" }, { status: 503, headers: HEADERS });
  }
}
