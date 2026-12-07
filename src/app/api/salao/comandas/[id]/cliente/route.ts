import { NextRequest, NextResponse } from "next/server";
import { comRodadasNormalizadas } from "@/lib/comandas";
import { lerSessaoSalao } from "@/lib/salaoAuth";
import { atualizarClienteSalao } from "@/lib/salaoCliente.server";
import { ERRO_ESCRITA_SALAO_PREVIEW, escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";

import { executarMutacaoComEdicaoSalao, lerTokenEdicaoSalao } from "@/lib/salaoEdicao.server";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sessaoSalao = await lerSessaoSalao(req);
  if (!sessaoSalao) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }
  if (escritaSalaoBloqueadaNoPreview()) {
    return NextResponse.json({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, { status: 403 });
  }

  let body: { cliente?: unknown; mesa?: unknown; observacao?: unknown; tokenEdicao?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  const cliente = typeof body.cliente === "string" ? body.cliente.trim() : "";
  if (!cliente) {
    return NextResponse.json({ ok: false, error: "Informe o nome do cliente" }, { status: 400 });
  }

  if (cliente.length > 80 || (body.mesa !== undefined && (typeof body.mesa !== "string" || body.mesa.trim().length > 20)) ||
      (body.observacao !== undefined && (typeof body.observacao !== "string" || body.observacao.trim().length > 240))) {
    return NextResponse.json({ ok: false, error: "Confira o nome, a mesa e a observação." }, { status: 400 });
  }
  const dados = {
    ...(typeof body.mesa === "string" ? { mesa: body.mesa } : {}),
    ...(typeof body.observacao === "string" ? { observacao: body.observacao } : {}),
  };
  const { id } = await params;
  const guardada = await executarMutacaoComEdicaoSalao(id, { token: lerTokenEdicaoSalao(body.tokenEdicao), inicial: true }, () => atualizarClienteSalao(id, cliente, dados));
  if (!guardada.ok) return NextResponse.json({ ok: false, error: guardada.error }, { status: guardada.status });
  const resultado = guardada.valor;
  if (!resultado.ok) {
    if (resultado.motivo === "nao_encontrada") {
      return NextResponse.json({ ok: false, error: "Comanda não encontrada" }, { status: 404 });
    }
    if (resultado.motivo === "comanda_fechada") {
      return NextResponse.json({ ok: false, error: "Esta comanda já está fechada" }, { status: 409 });
    }
    if (resultado.motivo === "mesa_ocupada") {
      return NextResponse.json({ ok: false, code: "mesa_ocupada", error: "Esta mesa já possui uma comanda aberta." }, { status: 409 });
    }
    if (resultado.motivo === "pedido_ja_enviado") {
      return NextResponse.json({ ok: false, error: "O pedido já foi enviado. Não é possível mudar a mesa ou a observação." }, { status: 409 });
    }
    if (resultado.motivo === "mutex_indisponivel") {
      return NextResponse.json({ ok: false, error: "Atendimento ocupado. Tente novamente." }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Informe o nome do cliente" }, { status: 400 });
  }

  return NextResponse.json({ ok: true, comanda: comRodadasNormalizadas(resultado.comanda) });
}
