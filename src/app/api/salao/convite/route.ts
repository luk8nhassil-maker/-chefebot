import { NextRequest, NextResponse } from "next/server";
import { SALAO_COOKIE, criarTokenSalao } from "@/lib/salaoAuth";
import { consumirConviteSalao, SESSAO_CONVITE_SALAO_SEGUNDOS } from "@/lib/salaoConvite";
import { escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";

const responder = (status: number, ok = false) => NextResponse.json({ ok }, {
  status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
});

export async function POST(req: NextRequest) {
  // Exige o POST JSON da própria página. Abrir/pré-visualizar o link não o consome.
  const origemPermitida = process.env.VERCEL_ENV === "production" ? "https://chefedapizza.com.br" : req.nextUrl.origin;
  if (escritaSalaoBloqueadaNoPreview() || req.headers.get("origin") !== origemPermitida ||
      !req.headers.get("content-type")?.startsWith("application/json")) return responder(403);
  const body = await req.json().catch(() => null);
  try {
    const vinculo = await consumirConviteSalao(body?.convite);
    if (!vinculo) return responder(401);
    const res = responder(200, true);
    res.cookies.set(SALAO_COOKIE, await criarTokenSalao(vinculo), {
      path: "/", maxAge: SESSAO_CONVITE_SALAO_SEGUNDOS, sameSite: "lax", secure: process.env.NODE_ENV === "production", httpOnly: true,
    });
    return res;
  } catch { return responder(503); }
}
