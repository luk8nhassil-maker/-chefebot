import { NextRequest, NextResponse } from "next/server";
import { lerSessaoSalao } from "@/lib/salaoAuth";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { abrirComanda, comRodadasNormalizadas, listarComandas, totalParcialComanda } from "@/lib/comandas";
import { redis } from "@/lib/redis";
import { hashClientRequestId, sanitizeClientRequestId } from "@/survival/clientRequestId";
import { pedidoOficialSalaoEditavel } from "@/lib/salaoEdicaoOficial.server";
import { ehStatusPedidoSalao } from "@/lib/salaoConta";
import { lerEstadoContaSalao } from "@/lib/salaoConta.server";
import { edicaoOficialSalaoHabilitada, ERRO_ESCRITA_SALAO_PREVIEW, escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";

export const dynamic = "force-dynamic";

type PedidoOperacionalSalao = {
  id?: string;
  status?: unknown;
  statusAtualizadoEm?: unknown;
};

async function mapaPedidosOperacionaisSalao(habilitarEdicao: boolean) {
  const pedidos = await redis.get<(PedidoOperacionalSalao & Parameters<typeof pedidoOficialSalaoEditavel>[0])[]>("pedidos").catch(() => null);
  const mapa = new Map<string, { status: string; statusAtualizadoEm?: string; editavel?: boolean }>();
  if (!Array.isArray(pedidos)) return mapa;
  for (const pedido of pedidos) {
    if (!pedido || typeof pedido.id !== "string" || !ehStatusPedidoSalao(pedido.status)) continue;
    mapa.set(pedido.id, {
      status: pedido.status,
      ...(habilitarEdicao && pedidoOficialSalaoEditavel(pedido) ? { editavel: true } : {}),
      ...(typeof pedido.statusAtualizadoEm === "string" ? { statusAtualizadoEm: pedido.statusAtualizadoEm } : {}),
    });
  }
  return mapa;
}

// Lista de comandas: Salão e painel administrativo leem a MESMA comanda.
// O status da cozinha é anexado a partir do pedido oficial, nunca inferido.
export async function GET(req: NextRequest) {
  const [sessaoSalao, sessaoAdmin] = await Promise.all([lerSessaoSalao(req), lerSessaoAdministrativa(req)]);
  if (!sessaoSalao && !sessaoAdmin) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }

  const status = req.nextUrl.searchParams.get("status");
  try {
    const [todas, pedidosOperacionais] = await Promise.all([listarComandas(), mapaPedidosOperacionaisSalao(Boolean(sessaoSalao && edicaoOficialSalaoHabilitada()))]);
    const filtradas = status ? todas.filter((c) => c.status === status) : todas;
    const comandas = await Promise.all(filtradas.map(async (c) => {
      const normalizada = comRodadasNormalizadas(c);
      const conta = await lerEstadoContaSalao(normalizada.id);
      const rodadas = normalizada.rodadas!.map((rodada) => {
        if (rodada.status !== "enviada" || !rodada.pedidoId) return rodada;
        const pedido = pedidosOperacionais.get(rodada.pedidoId);
        if (!pedido) return rodada;
        return {
          ...rodada,
          pedidoStatus: pedido.status,
          ...(normalizada.status === "enviada" && conta.status === "aberta" && pedido.editavel ? { edicaoOficialDisponivel: true } : {}),
          ...(pedido.statusAtualizadoEm ? { pedidoStatusAtualizadoEm: pedido.statusAtualizadoEm } : {}),
        };
      });
      return {
        ...normalizada,
        rodadas,
        totalParcial: totalParcialComanda(normalizada),
        conta,
      };
    }));
    return NextResponse.json({ ok: true, comandas }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível conferir as comandas agora." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

// Abrir uma comanda é uma ação exclusiva do terminal do Salão.
export async function POST(req: NextRequest) {
  const sessaoSalao = await lerSessaoSalao(req);
  if (!sessaoSalao) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }
  if (escritaSalaoBloqueadaNoPreview()) {
    return NextResponse.json({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, { status: 403 });
  }

  let body: { cliente?: string; mesa?: string; complemento?: string; aberturaRequestId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      [body.cliente, body.mesa, body.complemento].some((x) => x !== undefined && typeof x !== "string")) {
    return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  }
  const aberturaRequestId = sanitizeClientRequestId(body.aberturaRequestId);
  if (body.aberturaRequestId !== undefined && (!aberturaRequestId || body.cliente || body.mesa || body.complemento)) {
    return NextResponse.json({ ok: false, error: "Identificador do rascunho inválido." }, { status: 400 });
  }

  // O rascunho continua recuperável em Comandas, mas não vira pedido
  // operacional até a rota de envio verificar a identificação final.
  try {
    const resultado = await abrirComanda({
      cliente: body.cliente,
      mesa: body.mesa,
      complemento: body.complemento,
      ...(aberturaRequestId ? { aberturaRequestHash: hashClientRequestId(aberturaRequestId) } : {}),
    });
    if (resultado === "mesa_ocupada") {
      return NextResponse.json({ ok: false, error: "Esta mesa já tem uma comanda aberta" }, { status: 409 });
    }
    // A abertura pelo cardápio precisa da rodada inicial imediatamente.
    // Use a mesma normalização da listagem sem escrever de novo no Redis.
    return NextResponse.json({ ok: true, comanda: comRodadasNormalizadas(resultado) });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível abrir o atendimento agora. Tente novamente." }, { status: 503 });
  }
}
