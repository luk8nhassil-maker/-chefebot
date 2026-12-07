import { NextRequest, NextResponse } from "next/server";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { fecharContaSalao, resumoOperacionalComanda } from "@/lib/salaoConta.server";
import { sanitizeClientRequestId } from "@/survival/clientRequestId";

import { ERRO_ESCRITA_SALAO_PREVIEW, escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await lerSessaoAdministrativa(req);
  if (!sessao || !["admin", "atendente", "dev"].includes(sessao.role)) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }

  if (escritaSalaoBloqueadaNoPreview()) {
    return NextResponse.json({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, { status: 403 });
  }

  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  const retomar = (body as { retomar?: unknown }).retomar === true;
  const requestId = sanitizeClientRequestId((body as { requestId?: unknown }).requestId);
  if (!retomar && !requestId) return NextResponse.json({ ok: false, error: "Identificador de fechamento é obrigatório." }, { status: 400 });

  try {
    const resultado = await fecharContaSalao({
      comandaId: id,
      responsavel: sessao.nome || sessao.username || "Caixa",
      ...(retomar ? { retomar: true as const } : {
        requestId: requestId ?? undefined,
        totalEsperadoCentavos: (body as { totalEsperadoCentavos?: unknown }).totalEsperadoCentavos,
        pagamento: (body as { pagamento?: unknown }).pagamento,
        troco: (body as { troco?: unknown }).troco,
        valorPix: (body as { valorPix?: unknown }).valorPix,
        valorDinheiro: (body as { valorDinheiro?: unknown }).valorDinheiro,
      }),
    });
    if (!resultado.ok) {
      const code = "code" in resultado && typeof resultado.code === "string" ? resultado.code : undefined;
      return NextResponse.json({ ok: false, error: resultado.error, ...(code ? { code } : {}) }, { status: resultado.status });
    }
    return NextResponse.json({ ok: true, estado: resultado.estado, deduplicado: resultado.deduplicado });
  } catch (error) {
    console.error("[Salão] Falha ao fechar conta:", error instanceof Error ? error.message : "erro desconhecido");
    return NextResponse.json({ ok: false, error: "Não foi possível fechar a conta agora." }, { status: 503 });
  }
}

/** Leitura autenticada de uma conta específica, inclusive após sair da fila. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await lerSessaoAdministrativa(req);
  if (!sessao || !["admin", "atendente", "dev"].includes(sessao.role)) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }


  const { id } = await params;
  const headers = { "Cache-Control": "no-store" };
  try {
    const resumo = await resumoOperacionalComanda(id);
    if (!resumo) return NextResponse.json({ ok: false, error: "Comanda não encontrada." }, { status: 404, headers });
    return NextResponse.json({
      ok: true,
      comanda: {
        id: resumo.comanda.id,
        numero: resumo.comanda.numero,
        ...(resumo.conta.status === "fechada" ? {} : {
          cliente: resumo.comanda.cliente,
          mesa: resumo.comanda.mesa,
          complemento: resumo.comanda.complemento,
        }),
        conta: { status: resumo.conta.status },
        totalAtivoCentavos: resumo.totalAtivoCentavos,
      },
    }, { headers });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível conferir esta conta agora." }, { status: 503, headers });
  }
}
