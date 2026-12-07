import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { lerDestinoConfirmado, type PedidoDestinoFonte } from "@/lib/destinoEntrega.server";
import { chaveRotaGpsAtiva } from "@/lib/acessoGpsPedido.server";
import { CHAVE_REVISAO_PEDIDOS, adquirirMutexPedidos, liberarMutexPedidos } from "@/lib/pedidosConcorrencia";
import { autenticarEntregador, pedidoIdValido } from "@/lib/entregadorAuth";
import type { PedidoEntregador } from "@/types/entregador";
import { processarEfeitosPedidoEntregue } from "@/lib/fidelidadeEfeitos";
import type { ItemApp } from "@/lib/pedidoAppItens";
import type { ItemElegibilidadeJornada } from "@/lib/jornadaChef";
import type { PedidoSnapshotOficial } from "@/lib/pedidoSnapshot";

type PedidoMain = PedidoDestinoFonte & {
  id: string;
  status: string;
  telefone?: string;
  total?: number;
  taxaEntrega?: number;
  clienteId?: string;
  entregador?: { id: string; nome: string; telefone: string };
  origem?: string;
  tipoEntrega?: string;
  itensDetalhados?: ItemApp[];
  snapshotOficial?: PedidoSnapshotOficial;
  itensJornada?: ItemElegibilidadeJornada[];
  recompensaJornadaId?: string;
  premioRankingId?: string;
  premioRankingEntregueEm?: string;
};

const ACAO_PATTERN = /^(iniciar|entregar)$/;

const CONCLUIR_ENTREGA_LUA = `redis.call("SET", KEYS[1], ARGV[1]); redis.call("INCR", KEYS[3]); redis.call("SET", KEYS[2], ARGV[2], "EX", 86400); return 1`;

type ResultadoConcluirEntrega =
  | { tipo: "nao_encontrado" }
  | { tipo: "nao_autorizado" }
  | { tipo: "ja_entregue"; pedidoFila: PedidoEntregador }
  | { tipo: "transicao_invalida" }
  | { tipo: "ok"; pedidoMain: PedidoMain; pedidoFila: PedidoEntregador };

// Protegido pelo lock GLOBAL de "pedidos" (ver src/lib/pedidosConcorrencia.ts):
// releitura fresca de "pedidos" (e da fila do entregador) DENTRO do lock,
// nunca sobre o snapshot lido no início do POST (que só serve para o
// gate de autorização/404 anterior a esta seção crítica — tolerável ficar
// levemente desatualizado, já que esta função revalida tudo do zero). A
// escrita de "pedidos" + fila do entregador continua atômica na MESMA
// operação Lua já existente — nunca passa para ela um array obtido antes
// de adquirir o lock.
async function concluirEntregaAtomico(
  pedidoId: string,
  entregadorId: string,
  filaKey: string
): Promise<ResultadoConcluirEntrega> {
  const globalToken = await adquirirMutexPedidos();
  try {
    const [filaFresca, principaisFrescos] = await Promise.all([
      redis.get<PedidoEntregador[]>(filaKey),
      redis.get<PedidoMain[]>("pedidos"),
    ]);
    const fila = filaFresca ?? [];
    const principais = principaisFrescos ?? [];
    const indexFila = fila.findIndex((pedido) => pedido.pedidoId === pedidoId);
    const indexMain = principais.findIndex((pedido) => pedido.id === pedidoId);
    const pedidoMain = indexMain >= 0 ? principais[indexMain] : null;

    if (pedidoMain?.entregador?.id && pedidoMain.entregador.id !== entregadorId) {
      return { tipo: "nao_autorizado" };
    }
    if (indexMain === -1 || indexFila === -1) {
      return { tipo: "nao_encontrado" };
    }
    if (pedidoMain?.entregador?.id !== entregadorId) {
      return { tipo: "nao_autorizado" };
    }

    const pedidoFila = fila[indexFila];
    if (pedidoFila.status === "entregue" && pedidoMain.status === "entregue") {
      return { tipo: "ja_entregue", pedidoFila };
    }
    if (pedidoFila.status !== "em_rota" || pedidoMain.status !== "saiu_entrega") {
      return { tipo: "transicao_invalida" };
    }

    const filaAtualizada = [...fila];
    filaAtualizada[indexFila] = { ...pedidoFila, status: "entregue" };
    const principaisAtualizados = [...principais];
    principaisAtualizados[indexMain] = { ...pedidoMain, status: "entregue", ...(pedidoMain.premioRankingId ? { premioRankingEntregueEm: new Date().toISOString() } : {}) };

    // As duas representações do pedido mudam no mesmo comando Redis: nunca
    // fica fila entregue com pedido principal ainda em rota (ou vice-versa).
    await redis.eval(
      CONCLUIR_ENTREGA_LUA,
      ["pedidos", filaKey, CHAVE_REVISAO_PEDIDOS],
      [JSON.stringify(principaisAtualizados), JSON.stringify(filaAtualizada)]
    );

    return { tipo: "ok", pedidoMain: principaisAtualizados[indexMain], pedidoFila: filaAtualizada[indexFila] };
  } finally {
    await liberarMutexPedidos(globalToken);
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await autenticarEntregador(req);
    if (!auth) {
      return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    }

    // A query string é deliberadamente ignorada. A única identidade aceita
    // vem do entregador-token validado acima.
    const [pedidos, principais] = await Promise.all([
      redis.get<PedidoEntregador[]>(`entregador:pedidos:${auth.entregador.id}`),
      redis.get<PedidoMain[]>("pedidos"),
    ]);
    const atribuidosAtualmente = new Set(
      (principais ?? [])
        .filter((pedido) => pedido.entregador?.id === auth.entregador.id)
        .map((pedido) => pedido.id)
    );
    const autorizados = (pedidos ?? []).filter((pedido) =>
      atribuidosAtualmente.has(pedido.pedidoId)
    );
    return NextResponse.json(autorizados);
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível carregar os pedidos" }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await autenticarEntregador(req);
    if (!auth) {
      return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const pedidoId = body?.pedidoId;
    const acao = body?.acao;
    if (!pedidoIdValido(pedidoId) || typeof acao !== "string" || !ACAO_PATTERN.test(acao)) {
      return NextResponse.json({ ok: false, error: "Ação inválida" }, { status: 400 });
    }

    const filaKey = `entregador:pedidos:${auth.entregador.id}`;
    const [pedidos, todosPedidos] = await Promise.all([
      redis.get<PedidoEntregador[]>(filaKey),
      redis.get<PedidoMain[]>("pedidos"),
    ]);
    const fila = pedidos ?? [];
    const principais = todosPedidos ?? [];
    const indexFila = fila.findIndex((pedido) => pedido.pedidoId === pedidoId);
    const indexMain = principais.findIndex((pedido) => pedido.id === pedidoId);
    const pedidoMain = indexMain >= 0 ? principais[indexMain] : null;

    if (pedidoMain?.entregador?.id && pedidoMain.entregador.id !== auth.entregador.id) {
      return NextResponse.json({ ok: false, error: "Pedido não autorizado" }, { status: 403 });
    }
    if (indexMain === -1 || indexFila === -1) {
      return NextResponse.json({ ok: false, error: "Pedido não encontrado" }, { status: 404 });
    }
    if (pedidoMain?.entregador?.id !== auth.entregador.id) {
      return NextResponse.json({ ok: false, error: "Pedido não autorizado" }, { status: 403 });
    }

    const pedidoFila = fila[indexFila];
    if (acao === "iniciar") {
      if (!["pendente", "em_rota"].includes(pedidoFila.status) || pedidoMain.status !== "saiu_entrega" ||
          (pedidoMain.tipoEntrega && pedidoMain.tipoEntrega !== "delivery")) {
        return NextResponse.json({ ok: false, error: "Transição inválida" }, { status: 409 });
      }
      let iniciada = pedidoFila;
      if (pedidoFila.status === "pendente") {
        const atualizados = [...fila];
        iniciada = { ...pedidoFila, status: "em_rota" };
        atualizados[indexFila] = iniciada;
        await redis.set(filaKey, atualizados, { ex: 86400 });
      }
      // Cada toque em Iniciar/Retomar escolhe uma única entrega de GPS.
      // A amostra anterior fica inválida até chegar a primeira nova posição.
      const sessaoGpsId = randomUUID();
      await redis.set(chaveRotaGpsAtiva(auth.entregador.id), { pedidoId, iniciouEm: Date.now(), sessaoId: sessaoGpsId }, { ex: 21600 });
      // Pino opcional somente no início/retomada, não um GET para cada ping.
      const destino = await lerDestinoConfirmado(pedidoMain).catch(() => null);
      return NextResponse.json({ ok: true, pedido: iniciada, sessaoGpsId, ...(destino ? { destino } : {}) }, { headers: { "Cache-Control": "no-store" } });
    }

    // acao === "entregar": toda a validação de estado e a escrita
    // pedidos+fila acontecem DENTRO do lock global, sobre dados frescos —
    // as variáveis `pedidoFila`/`pedidoMain` lidas acima só serviram para o
    // gate de autorização/404 anterior, nunca para decidir esta transição.
    const resultado = await concluirEntregaAtomico(pedidoId, auth.entregador.id, filaKey);
    if (resultado.tipo === "nao_encontrado") {
      return NextResponse.json({ ok: false, error: "Pedido não encontrado" }, { status: 404 });
    }
    if (resultado.tipo === "nao_autorizado") {
      return NextResponse.json({ ok: false, error: "Pedido não autorizado" }, { status: 403 });
    }
    if (resultado.tipo === "transicao_invalida") {
      return NextResponse.json({ ok: false, error: "Transição inválida" }, { status: 409 });
    }
    if (resultado.tipo === "ja_entregue") {
      return NextResponse.json({ ok: true, pedido: resultado.pedidoFila });
    }

    const pedidoMainAtualizado = resultado.pedidoMain;
    try {
      await processarEfeitosPedidoEntregue({ ...pedidoMainAtualizado, status: "entregue" });
    } catch (error) {
      console.error("[ChefeBot] Efeitos de fidelidade pendentes após entrega (retry necessário):", error);
    }

    return NextResponse.json({ ok: true, pedido: resultado.pedidoFila });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível atualizar o pedido" }, { status: 503 });
  }
}
