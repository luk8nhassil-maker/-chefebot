import { NextRequest, NextResponse } from "next/server";
import { lerSessaoSalao, SALAO_COOKIE } from "@/lib/salaoAuth";
import { ERRO_ESCRITA_SALAO_PREVIEW, escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";
import { lerTokenEdicaoSalao, reservarEdicaoSalao } from "@/lib/salaoEdicao.server";

import { editarPedidoOficialSalao } from "@/lib/salaoEdicaoOficial.server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!await lerSessaoSalao(req)) return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  if (escritaSalaoBloqueadaNoPreview()) return NextResponse.json({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, { status: 403 });
  const body = await req.json().catch(() => null);
  const token = lerTokenEdicaoSalao(body?.tokenEdicao);
  const { acao, rodadaId, modo } = body ?? {};
  if (!token || typeof rodadaId !== "string" || !rodadaId || rodadaId.length > 150 ||
      (modo !== undefined && modo !== "oficial") ||
      !(modo === "oficial" ? ["abrir", "renovar", "liberar", "confirmar"] : ["abrir", "renovar", "liberar"]).includes(acao)) {
    return NextResponse.json({ ok: false, error: "Edição inválida." }, { status: 400 });
  }
  const { id } = await params;
  const resultado = modo === "oficial"
    ? await editarPedidoOficialSalao({ id, rodadaId, token, acao, itens: body.itens, sessaoTerminal: req.cookies.get(SALAO_COOKIE)?.value ?? "" })
    : await reservarEdicaoSalao(id, rodadaId, token, acao);
  return resultado.ok
    ? NextResponse.json(resultado)
    : NextResponse.json({ ok: false, error: resultado.error, ...("code" in resultado ? { code: resultado.code } : {}) }, { status: resultado.status });
}
