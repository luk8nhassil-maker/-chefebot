import { NextResponse } from "next/server";

// Versão do deploy em produção, para a tela de Pedidos se atualizar
// sozinha quando sair versão nova (sem F5 manual). Sem dado sensível:
// só o identificador do deploy/commit que já está no ar.
export const dynamic = "force-dynamic";

export async function GET() {
  const versao =
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    "";
  return NextResponse.json(
    { versao },
    { headers: { "Cache-Control": "no-store" } },
  );
}
