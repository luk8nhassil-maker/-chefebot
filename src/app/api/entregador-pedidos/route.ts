import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { lerDestinoConfirmado, temPinoConfirmadoNaFila, type PedidoDestinoFonte } from "@/lib/destinoEntrega.server";
import { chaveRotaGpsAtiva, emitirAcessoGpsPedido } from "@/lib/acessoGpsPedido.server";
import { CHAVE_MUTEX_PEDIDOS, CHAVE_REVISAO_PEDIDOS, adquirirMutexPedidos, liberarMutexPedidos } from "@/lib/pedidosConcorrencia";
import { autenticarEntregador, normalizarTelefoneEntregador, pedidoIdValido } from "@/lib/entregadorAuth";
import { enviarTextoWhatsApp } from "@/lib/whatsappMensagem";
import type { PedidoEntregador } from "@/types/entregador";
import { processarEfeitosPedidoEntregue } from "@/lib/fidelidadeEfeitos";
import type { ItemApp } from "@/lib/pedidoAppItens";
import type { ItemElegibilidadeJornada } from "@/lib/jornadaChef";
import type { PedidoSnapshotOficial } from "@/lib/pedidoSnapshot";

type PedidoMain = PedidoDestinoFonte & {
  id: string;
  status: string;
  rua?: string;
  horario?: string;
  numero?: number;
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
  statusAtualizadoEm?: string;
  entregaDesfeitaEm?: string;
};

const ACAO_PATTERN = /^(iniciar|entregar|desfazer)$/;

const GRAVAR_ENTREGA_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
redis.call("SET", KEYS[2], ARGV[2])
redis.call("SET", KEYS[3], ARGV[3], "EX", 86400)
redis.call("INCR", KEYS[4])
return 1
`;

async function gravarEntrega(token: string, filaKey: string, pedidos: PedidoMain[], fila: PedidoEntregador[]) {
  const gravou = await redis.eval(GRAVAR_ENTREGA_LUA,
    [CHAVE_MUTEX_PEDIDOS, "pedidos", filaKey, CHAVE_REVISAO_PEDIDOS],
    [token, JSON.stringify(pedidos), JSON.stringify(fila)]);
  if (gravou !== 1) throw new Error("A entrega não pôde ser salva");
}

type ResultadoConcluirEntrega =
  | { tipo: "nao_encontrado" }
  | { tipo: "nao_autorizado" }
  | { tipo: "ja_entregue"; pedidoFila: PedidoEntregador }
  | { tipo: "transicao_invalida" }
  | { tipo: "desfazer_bloqueado" }
  | { tipo: "desfeita"; pedidoFila: PedidoEntregador }
  | { tipo: "ok"; pedidoMain: PedidoMain; pedidoFila: PedidoEntregador };

async function concluirEntregaAtomico(
  pedidoId: string,
  entregadorId: string,
  filaKey: string,
  acao: "entregar" | "desfazer",
  sessaoGpsId: unknown,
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
    const agora = new Date().toISOString();
    if (pedidoMain.isArchived || (pedidoMain.tipoEntrega && pedidoMain.tipoEntrega !== "delivery"))
      return { tipo: "transicao_invalida" };

    if (acao === "desfazer") {
      // A fila nem sempre foi encerrada junto com o pedido no sistema antigo.
      // Atribuição canônica e estado principal prevalecem, e o uso é salvo no pedido.
      if (pedidoMain.status !== "entregue" || pedidoMain.entregaDesfeitaEm)
        return { tipo: "desfazer_bloqueado" };
      const reaberto: PedidoEntregador = {
        ...pedidoFila, status: "pendente", podeDesfazerEntrega: false,
        // Se a rota já foi iniciada, não mande o link outra vez.
        avisarAoIniciarRota: pedidoFila.status === "pendente" && pedidoFila.avisarAoIniciarRota === true,
      };
      const filaAtualizada = fila.map((p, i) => i === indexFila ? reaberto : p);
      const principaisAtualizados = principais.map((p, i) => i === indexMain
        ? { ...p, status: "saiu_entrega", statusAtualizadoEm: agora, entregaDesfeitaEm: agora } : p);
      await gravarEntrega(globalToken, filaKey, principaisAtualizados, filaAtualizada);
      return { tipo: "desfeita", pedidoFila: reaberto };
    }

    if (pedidoMain.status === "entregue")
      return { tipo: "ja_entregue", pedidoFila: { ...pedidoFila, status: "entregue", podeDesfazerEntrega: !pedidoMain.entregaDesfeitaEm } };
    if (pedidoFila.status !== "em_rota" || pedidoMain.status !== "saiu_entrega")
      return { tipo: "transicao_invalida" };

    // Depois de desfazer, uma confirmação atrasada da sessão antiga não
    // pode encerrar de novo. Vale apenas a sessão de GPS iniciada depois.
    if (pedidoMain.entregaDesfeitaEm || typeof sessaoGpsId === "string") {
      const ativa = await redis.get<{ pedidoId: string; sessaoId: string }>(chaveRotaGpsAtiva(entregadorId));
      if (typeof sessaoGpsId !== "string" || ativa?.pedidoId !== pedidoId || ativa.sessaoId !== sessaoGpsId)
        return { tipo: "transicao_invalida" };
    }
    const filaAtualizada = fila.map((p, i) => i === indexFila ? { ...p, status: "entregue" as const, podeDesfazerEntrega: !pedidoMain.entregaDesfeitaEm } : p);
    const principaisAtualizados = principais.map((p, i) => i === indexMain
      ? { ...p, status: "entregue", statusAtualizadoEm: agora,
          ...(p.premioRankingId && !p.premioRankingEntregueEm ? { premioRankingEntregueEm: agora } : {}) } : p);
    await gravarEntrega(globalToken, filaKey, principaisAtualizados, filaAtualizada);

    return { tipo: "ok", pedidoMain: principaisAtualizados[indexMain], pedidoFila: filaAtualizada[indexFila] };
  } finally {
    await liberarMutexPedidos(globalToken);
  }
}

// A primeira transição reivindica o aviso junto com a rota. Retomar, toque
// duplo ou resposta perdida não reservam outro aviso. Não seguramos o lock
// nas chamadas externas e não repetimos um envio de resultado incerto.
const INICIAR_ENTREGA_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
if ARGV[2] ~= "" then redis.call("SET", KEYS[2], ARGV[2], "EX", 86400) end
redis.call("SET", KEYS[3], ARGV[3], "EX", 21600)
return 1
`;

async function iniciarEntregaAtomico(pedidoId: string, entregadorId: string, filaKey: string) {
  const token = await adquirirMutexPedidos();
  try {
    const [filaBruta, principaisBrutos] = await Promise.all([
      redis.get<PedidoEntregador[]>(filaKey),
      redis.get<PedidoMain[]>("pedidos"),
    ]);
    const fila = filaBruta ?? [];
    const principais = principaisBrutos ?? [];
    const pedidoMain = principais.find(p => p.id === pedidoId);
    if (pedidoMain?.entregador?.id && pedidoMain.entregador.id !== entregadorId)
      return { tipo: "nao_autorizado" } as const;
    const index = fila.findIndex(p => p.pedidoId === pedidoId);
    if (!pedidoMain || index < 0) return { tipo: "nao_encontrado" } as const;
    if (pedidoMain.entregador?.id !== entregadorId) return { tipo: "nao_autorizado" } as const;
    const atual = fila[index];
    if (!["pendente", "em_rota"].includes(atual.status) || pedidoMain.status !== "saiu_entrega" ||
        (pedidoMain.tipoEntrega && pedidoMain.tipoEntrega !== "delivery"))
      return { tipo: "transicao_invalida" } as const;

    const primeira = atual.status === "pendente";
    if (primeira && fila.some(p => p.status === "em_rota" && p.pedidoId !== pedidoId &&
        principais.some(m => m.id === p.pedidoId && m.status === "saiu_entrega" && m.entregador?.id === entregadorId)))
      return { tipo: "outra_em_rota" } as const;

    const pedidoFila: PedidoEntregador = { ...atual, status: "em_rota" };
    const sessaoGpsId = randomUUID();
    const filaAtualizada = primeira ? fila.map((p, pos) => pos === index ? pedidoFila : p) : null;
    const gravou = await redis.eval(
      INICIAR_ENTREGA_LUA, [CHAVE_MUTEX_PEDIDOS, filaKey, chaveRotaGpsAtiva(entregadorId)],
      [token, filaAtualizada ? JSON.stringify(filaAtualizada) : "",
        JSON.stringify({ pedidoId, iniciouEm: Date.now(), sessaoId: sessaoGpsId })],
    );
    if (gravou !== 1) throw new Error("Não consegui salvar a rota");
    return { tipo: "ok", pedidoMain, pedidoFila, sessaoGpsId, avisar: primeira && atual.avisarAoIniciarRota === true } as const;
  } finally {
    await liberarMutexPedidos(token);
  }
}

async function avisarClienteDaRota(pedido: PedidoMain, entregadorId: string) {
  const digitos = String(pedido.telefone ?? "").replace(/\D/g, "");
  if (digitos.length < 10) return "Rota iniciada. O pedido não tem WhatsApp válido para receber o rastreio.";
  const telefone = normalizarTelefoneEntregador(digitos);
  const acesso = emitirAcessoGpsPedido(pedido.id, entregadorId);
  if (!acesso) return "Rota iniciada. Não foi possível gerar o link do cliente.";
  const link = `https://chefedapizza.com.br/rastrear/${encodeURIComponent(pedido.id)}#rota=${encodeURIComponent(acesso)}`;
  try {
    const envio = await enviarTextoWhatsApp(
      telefone, `Seu pedido está a caminho! 🛵\nAcompanhe: ${link}`,
      { idempotencyKey: `rastreio-inicio:${pedido.id}:${entregadorId}` },
    );
    if (envio.ok) return undefined;
    console.warn("[ChefeBot] WhatsApp do rastreio não confirmado na saída.", { pedidoId: pedido.id, motivo: envio.motivo });
  } catch {
    console.warn("[ChefeBot] Falha ao enviar rastreio na saída.", { pedidoId: pedido.id });
  }
  return "Rota iniciada. O envio do link ao cliente ainda não foi confirmado.";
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
    const statusAtribuidos = new Map((principais ?? [])
      .filter(p => p.entregador?.id === auth.entregador.id && ["saiu_entrega", "entregue"].includes(p.status))
      .map(p => [p.id, p]));
    const resultados = await Promise.all((pedidos ?? []).map(async p => {
      const principal = statusAtribuidos.get(p.pedidoId);
      if (!principal) return { pedido: null, rotaSemPino: false };
      if (!await temPinoConfirmadoNaFila(principal)) {
        return { pedido: null, rotaSemPino: !principal.isArchived && principal.status === "saiu_entrega" && p.status === "em_rota" };
      }
      // Confirmação pelo painel também libera a próxima rota no celular.
      const atualizado = {
        ...p,
        ruaEntrega: principal.rua ? [principal.rua, principal.enderecoNumero].filter(Boolean).join(", ") : undefined,
        bairroEntrega: principal.bairro,
        referenciaEntrega: principal.referencia,
        horarioPedido: principal.horario,
        numeroPedido: principal.numero,
      };
      const pedido = principal.status === "entregue"
        ? { ...atualizado, status: "entregue" as const, podeDesfazerEntrega: !principal.entregaDesfeitaEm }
        : atualizado;
      return { pedido, rotaSemPino: false };
    }));
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    if (resultados.some(r => r.rotaSemPino)) headers.set("X-Chefe-Rota-Sem-Pino", "1");
    return NextResponse.json(resultados.flatMap(r => r.pedido ? [r.pedido] : []), { headers });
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
    if (acao === "iniciar") {
      const resultado = await iniciarEntregaAtomico(pedidoId, auth.entregador.id, filaKey);
      if (resultado.tipo === "nao_encontrado")
        return NextResponse.json({ ok: false, error: "Pedido não encontrado" }, { status: 404 });
      if (resultado.tipo === "nao_autorizado")
        return NextResponse.json({ ok: false, error: "Pedido não autorizado" }, { status: 403 });
      if (resultado.tipo === "outra_em_rota")
        return NextResponse.json({ ok: false, error: "Confirme a entrega atual antes de iniciar outra." }, { status: 409 });
      if (resultado.tipo === "transicao_invalida")
        return NextResponse.json({ ok: false, error: "Transição inválida" }, { status: 409 });

      const [destino, aviso] = await Promise.all([
        lerDestinoConfirmado(resultado.pedidoMain).catch(() => null),
        resultado.avisar ? avisarClienteDaRota(resultado.pedidoMain, auth.entregador.id) : undefined,
      ]);
      return NextResponse.json({
        ok: true, pedido: resultado.pedidoFila, sessaoGpsId: resultado.sessaoGpsId,
        ...(destino ? { destino } : {}), ...(aviso ? { aviso } : {}),
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const resultado = await concluirEntregaAtomico(pedidoId, auth.entregador.id, filaKey, acao as "entregar" | "desfazer", body?.sessaoGpsId);
    if (resultado.tipo === "nao_encontrado") {
      return NextResponse.json({ ok: false, error: "Pedido não encontrado" }, { status: 404 });
    }
    if (resultado.tipo === "nao_autorizado") {
      return NextResponse.json({ ok: false, error: "Pedido não autorizado" }, { status: 403 });
    }
    if (resultado.tipo === "transicao_invalida") {
      return NextResponse.json({ ok: false, error: "Transição inválida" }, { status: 409 });
    }
    if (resultado.tipo === "desfazer_bloqueado")
      return NextResponse.json({ ok: false, error: "Só é possível desfazer uma vez por pedido." }, { status: 409 });
    if (resultado.tipo === "desfeita")
      return NextResponse.json({ ok: true, pedido: resultado.pedidoFila }, { headers: { "Cache-Control": "no-store" } });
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
