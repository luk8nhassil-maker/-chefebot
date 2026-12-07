import { NextRequest, NextResponse } from "next/server";
import { SALAO_COOKIE, criarTokenSalao, lerSessaoSalao } from "@/lib/salaoAuth";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";

const headers = { "Cache-Control": "no-store" };

export async function POST(req: NextRequest) {
  // O foco/intervalo da tela confere a sessão, mas não estende uma sessão
  // indefinidamente sem uma credencial atual de funcionário.
  if (await lerSessaoSalao(req)) return NextResponse.json({ ok: true }, { headers });
  const authConfigurada = process.env.NODE_ENV !== "production" || Boolean(process.env.AUTH_SECRET?.trim());
  if (!authConfigurada || !await lerSessaoAdministrativa(req)) {
    return NextResponse.json({ ok: false, code: "ENTRAR_EQUIPE" }, { status: 401, headers });
  }
  const res = NextResponse.json({ ok: true }, { headers });
  res.cookies.set(SALAO_COOKIE, await criarTokenSalao(), {
    path: "/",
    maxAge: 60 * 60 * 12,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
  });
  return res;
}
