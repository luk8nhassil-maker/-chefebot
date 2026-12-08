import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { chaveDestinoConfirmado, lerDestinoConfirmado, temPinoConfirmadoNaFila, type PedidoDestinoFonte } from "@/lib/destinoEntrega.server";
import { chaveRotaGpsAtiva } from "@/lib/acessoGpsPedido.server";
import { CHAVE_MUTEX_PEDIDOS, CHAVE_REVISAO_PEDIDOS, adquirirMutexPedidos, liberarMutexPedidos } from "@/lib/pedidosConcorrencia";
import { autenticarEntregador, pedidoIdValido } from "@/lib/entregadorAuth";
import { avisarClienteDaRota } from "@/lib/avisoInicioRota.server";
import type { PedidoEntregador } from "@/types/entregador";
import { CHAVE_ENTREGAS_PENDENTES, JANELA_DESFAZER_MS, efetivarEntregaPendente } from "@/lib/efetivarEntrega.server";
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
  entregaEfetivarDepoisDe?: number;
};

const ACAO_PATTERN = /^(iniciar|entregar|desfazer)$/;

const GRAVAR_ENTREGA_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
redis.call("SET", KEYS[2], ARGV[2])
redis.call("SET", KEYS[3], ARGV[3], "EX", 86400)
redis.call("INCR", KEYS[4])
if ARGV[5] == "" then redis.call("ZREM", KEYS[5], ARGV[4])
else redis.call("ZADD", KEYS[5], ARGV[5], ARGV[4]) end
local rota = redis.call("GET", KEYS[6])
if rota and cjson.decode(rota)["pedidoId"] == ARGV[4] then redis.call("DEL", KEYS[6]) end
return 1
`;

async function gravarEntrega(token: string, filaKey: string, pedidos: PedidoMain[], fila: PedidoEntregador[], pedidoId: string, entregadorId: string, prazo?: number) {
  const gravou = await redis.eval(GRAVAR_ENTREGA_LUA,
    [CHAVE_MUTEX_PEDIDOS, "pedidos", filaKey, CHAVE_REVISAO_PEDIDOS, CHAVE_ENTREGAS_PENDENTES, chaveRotaGpsAtiva(entregadorId)],
    [token, JSON.stringify(pedidos), JSON.stringify(fila), pedidoId, prazo === undefined ? "" : String(prazo)]);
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
      if (pedidoMain.status !== "entregue" || !podeDesfazer(pedidoMain))
        return { tipo: "desfazer_bloqueado" };
      const reaberto: PedidoEntregador = {
        ...pedidoFila, status: "pendente", podeDesfazerEntrega: false,
        // Se a rota já foi iniciada, não mande o link outra vez.
        avisarAoIniciarRota: pedidoFila.status === "pendente" && pedidoFila.avisarAoIniciarRota === true,
      };
      const filaAtualizada = fila.map((p, i) => i === indexFila ? reaberto : p);
      const principaisAtualizados = principais.map((p, i) => i === indexMain
        ? { ...p, status: "saiu_entrega", statusAtualizadoEm: agora, entregaDesfeitaEm: agora, entregaEfetivarDepoisDe: undefined } : p);
      await gravarEntrega(globalToken, filaKey, principaisAtualizados, filaAtualizada, pedidoId, entregadorId);
      return { tipo: "desfeita", pedidoFila: reaberto };
    }

    if (pedidoMain.status === "entregue")
      return { tipo: "ja_entregue", pedidoFila: { ...pedidoFila, status: "entregue", podeDesfazerEntrega: podeDesfazer(pedidoMain) } };
    if (pedidoFila.status !== "em_rota" || pedidoMain.status !== "saiu_entrega")
      return { tipo: "transicao_invalida" };

    // Depois de desfazer, uma confirmação atrasada da sessão antiga não
    // pode encerrar de novo. Vale apenas a sessão de GPS iniciada depois.
    if (pedidoMain.entregaDesfeitaEm || typeof sessaoGpsId === "string") {
      const ativa = await redis.get<{ pedidoId: string; sessaoId: string }>(chaveRotaGpsAtiva(entregadorId));
      if (typeof sessaoGpsId !== "string" || ativa?.pedidoId !== pedidoId || ativa.sessaoId !== sessaoGpsId)
        return { tipo: "transicao_invalida" };
    }
    const prazo = Date.now() + (pedidoMain.entregaDesfeitaEm ? 0 : JANELA_DESFAZER_MS);
    const filaAtualizada = fila.map((p, i) => i === indexFila ? { ...p, status: "entregue" as const, podeDesfazerEntrega: !pedidoMain.entregaDesfeitaEm } : p);
    const principaisAtualizados = principais.map((p, i) => i === indexMain
      ? { ...p, status: "entregue", statusAtualizadoEm: agora, entregaEfetivarDepoisDe: prazo } : p);
    await gravarEntrega(globalToken, filaKey, principaisAtualizados, filaAtualizada, pedidoId, entregadorId, prazo);

    return { tipo: "ok", pedidoMain: principaisAtualizados[indexMain], pedidoFila: filaAtualizada[indexFila] };
  } finally {
    await liberarMutexPedidos(globalToken);
  }
}

// A primeira transição abre a rota; retomadas autorizadas podem recuperar
// o aviso durável do mesmo pedido sem criar um segundo envio.
const INICIAR_ENTREGA_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
if redis.call("EXISTS", KEYS[4]) == 0 then return -1 end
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
    if (pedidoMain.isArchived || !["pendente", "em_rota"].includes(atual.status) || pedidoMain.status !== "saiu_entrega" ||
        (pedidoMain.tipoEntrega && pedidoMain.tipoEntrega !== "delivery"))
      return { tipo: "transicao_invalida" } as const;

    const destino = await lerDestinoConfirmado(pedidoMain);
    if (!destino) return { tipo: "sem_destino" } as const;

    const primeira = atual.status === "pendente";
    const orfas = new Set<string>();
    for (const candidata of fila) {
      if (candidata.status !== "em_rota" || candidata.pedidoId === pedidoId) continue;
      const principal = principais.find(m => m.id === candidata.pedidoId &&
        m.status === "saiu_entrega" && !m.isArchived && m.entregador?.id === entregadorId);
      if (!principal) continue;
      if (await lerDestinoConfirmado(principal)) return { tipo: "outra_em_rota" } as const;
      // A entrega continua atribuída, mas não trava outras rotas enquanto
      // aguarda o cliente confirmar novamente o ponto do mesmo endereço.
      orfas.add(candidata.pedidoId);
    }

    const pedidoFila: PedidoEntregador = {
      ...atual, status: "em_rota",
      ...(primeira && atual.avisarAoIniciarRota === true ? { avisoInicioRotaOutbox: true as const } : {}),
    };
    const sessaoGpsId = randomUUID();
    const filaAtualizada = primeira || orfas.size ? fila.map((p, pos) => pos === index ? pedidoFila
      : orfas.has(p.pedidoId) ? { ...p, status: "pendente" as const } : p) : null;
    const gravou = await redis.eval(
      INICIAR_ENTREGA_LUA, [CHAVE_MUTEX_PEDIDOS, filaKey, chaveRotaGpsAtiva(entregadorId), chaveDestinoConfirmado(pedidoId)],
      [token, filaAtualizada ? JSON.stringify(filaAtualizada) : "",
        JSON.stringify({ pedidoId, iniciouEm: Date.now(), sessaoId: sessaoGpsId })],
    );
    if (gravou === -1) return { tipo: "sem_destino" } as const;
    if (gravou !== 1) throw new Error("Não consegui salvar a rota");
    return { tipo: "ok", pedidoMain, pedidoFila, sessaoGpsId, destino, avisar: pedidoFila.avisoInicioRotaOutbox === true && pedidoFila.avisarAoIniciarRota === true } as const;
  } finally {
    await liberarMutexPedidos(token);
  }
}

function podeDesfazer(pedido: PedidoMain) {
  return !pedido.entregaDesfeitaEm && (pedido.entregaEfetivarDepoisDe ?? 0) > Date.now();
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
    // A tela já consulta a fila enquanto está aberta. Após a janela,
    // efetive em segundo plano lógico sem depender de outra ação do motoboy.
    const vencidas = (principais ?? []).filter(p => p.entregador?.id === auth.entregador.id &&
      p.entregaEfetivarDepoisDe !== undefined && p.entregaEfetivarDepoisDe <= Date.now());
    for (const p of vencidas.slice(0, 3)) {
      await efetivarEntregaPendente(p.id).catch(() => undefined);
    }
    const statusAtribuidos = new Map((principais ?? [])
      .filter(p => !p.isArchived && p.entregador?.id === auth.entregador.id && ["saiu_entrega", "entregue"].includes(p.status))
      .map(p => [p.id, p]));
    const resultados = await Promise.all((pedidos ?? []).map(async p => {
      const principal = statusAtribuidos.get(p.pedidoId);
      if (!principal) return { pedido: null, rotaSemPino: false };
      if (principal.status !== "entregue" && !await temPinoConfirmadoNaFila(principal)) {
        return { pedido: null, rotaSemPino: !principal.isArchived && principal.status === "saiu_entrega" };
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
        ? { ...atualizado, status: "entregue" as const, podeDesfazerEntrega: podeDesfazer(principal) }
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

      if (resultado.tipo === "sem_destino")
        return NextResponse.json({ ok: false, code: "PINO_EXPIRADO", error: "O ponto de entrega precisa ser confirmado novamente pelo cliente." }, { status: 409 });
      const aviso = resultado.avisar ? await avisarClienteDaRota({ pedidoId: resultado.pedidoMain.id, entregadorId: auth.entregador.id, sessaoGpsId: resultado.sessaoGpsId }) : undefined;
      return NextResponse.json({
        ok: true, pedido: resultado.pedidoFila, sessaoGpsId: resultado.sessaoGpsId,
        destino: resultado.destino, ...(aviso ? { aviso } : {}),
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
      return NextResponse.json({ ok: false, error: "Só é possível desfazer uma vez, no primeiro minuto após confirmar pelo celular. Para corrigir depois, fale com o atendimento." }, { status: 409 });
    if (resultado.tipo === "desfeita")
      return NextResponse.json({ ok: true, pedido: resultado.pedidoFila }, { headers: { "Cache-Control": "no-store" } });
    if (resultado.tipo === "ja_entregue") {
      return NextResponse.json({ ok: true, pedido: resultado.pedidoFila });
    }

    if ((resultado.pedidoMain.entregaEfetivarDepoisDe ?? Infinity) <= Date.now()) {
      await efetivarEntregaPendente(resultado.pedidoMain.id).catch(() => undefined);
    }

    return NextResponse.json({ ok: true, pedido: resultado.pedidoFila });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível atualizar o pedido" }, { status: 503 });
  }
}
