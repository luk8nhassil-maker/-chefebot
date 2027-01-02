import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { aceitaConfirmarDestino, chaveDestinoConfirmado, lerDestinoConfirmado, marcaEndereco, type PedidoDestinoFonte } from "@/lib/destinoEntrega.server";
import { chaveRotaGpsAtiva, type RotaGpsAtiva } from "@/lib/acessoGpsPedido.server";
import { CHAVE_MUTEX_PEDIDOS, CHAVE_REVISAO_PEDIDOS, adquirirMutexPedidos, liberarMutexPedidos } from "@/lib/pedidosConcorrencia";
import { autenticarEntregador, pedidoIdValido, renovarSessaoEntregador } from "@/lib/entregadorAuth";
import { avisarClienteDaRota, avisarClienteSaidaSemPino } from "@/lib/avisoInicioRota.server";
import { adquirirMutexEdicao, chaveMutexEdicaoPedido, liberarMutexEdicao } from "@/lib/pedidoEdicao";
import { pixPendenteParaAceite } from "@/lib/pedidoAcaoAtendente";
import type { EntregadorCadastro, PedidoEntregador } from "@/types/entregador";
import { CHAVE_ENTREGAS_PENDENTES, JANELA_DESFAZER_MS, efetivarEntregaPendente } from "@/lib/efetivarEntrega.server";
import type { ItemApp } from "@/lib/pedidoAppItens";
import type { ItemElegibilidadeJornada } from "@/lib/jornadaChef";
import type { PedidoSnapshotOficial } from "@/lib/pedidoSnapshot";

type PedidoMain = PedidoDestinoFonte & {
  id: string;
  status: string;
  rua?: string;
  cliente?: string;
  itens?: string[];
  pagamento?: string;
  pixConfirmado?: boolean;
  pix?: { status?: string } | null;
  cancelamentoSolicitado?: boolean;
  reservaCozinhaEm?: string;
  saidaSemPino?: true;
  preparoIniciadoEm?: string;
  preparoConcluidoEm?: string;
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
  entregueEm?: string;
  entregaDesfeitaEm?: string;
  entregaEfetivarDepoisDe?: number;
};

type LinhaEntrega = PedidoEntregador & { cicloEntregaId?: string };

function versaoConclusao(linha: LinhaEntrega, pedido: PedidoMain) {
  // A sessão GPS tem TTL próprio; a conclusão pertence à saída, não ao GPS.
  return createHash("sha256").update(JSON.stringify([pedido.id, pedido.entregador?.id,
    linha.cicloEntregaId ?? pedido.statusAtualizadoEm ?? linha.horarioSaida,
    pedido.entregaDesfeitaEm, marcaEndereco(pedido)])).digest("hex");
}

const ACAO_PATTERN = /^(iniciar|entregar|desfazer|reservar|sair_sem_pino)$/;

const privado = { "Cache-Control": "private, no-store" };
function cozinhaDisponivel(id: string) {
  return process.env.CHEFE_COZINHA_RESERVA === "1" &&
    (process.env.CHEFE_COZINHA_RESERVA_ENTREGADORES ?? "").split(",").some(v => v.trim() === id);
}

function podeReservar(p: PedidoMain) {
  return p.status === "em_preparo" && aceitaConfirmarDestino(p) &&
    !p.cancelamentoSolicitado && !pixPendenteParaAceite({ ...p, status: "novo" }) &&
    typeof p.numero === "number" && Number.isSafeInteger(p.numero) && p.numero > 0;
}

function resumoCozinha(p: PedidoMain) {
  return { pedidoId: p.id, numeroPedido: p.numero! };
}

function detalheCozinha(p: PedidoMain) {
  return { ...resumoCozinha(p), clienteNome: p.cliente ?? "", endereco: p.endereco ?? "",
    ruaEntrega: p.rua ? [p.rua, p.enderecoNumero].filter(Boolean).join(", ") : undefined,
    bairroEntrega: p.bairro, referenciaEntrega: p.referencia, horarioPedido: p.horario,
    itens: Array.isArray(p.itens) ? p.itens.filter(i => typeof i === "string") : [],
    taxaEntrega: p.taxaEntrega,
  };
}

const RESERVAR_COZINHA_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] or redis.call("GET", KEYS[2]) ~= ARGV[2] then return 0 end
if ARGV[5] ~= "sem_pino" and redis.call("EXISTS", KEYS[6]) == 0 then return 0 end
redis.call("SET", KEYS[3], ARGV[3])
redis.call("SET", KEYS[4], ARGV[4], "EX", 86400)
redis.call("INCR", KEYS[5])
return 1
`;

async function reservarDaCozinha(pedidoId: string, entregador: EntregadorCadastro, filaKey: string) {
  const edicao = await adquirirMutexEdicao(pedidoId);
  if (!edicao) return null;
  try {
    const global = await adquirirMutexPedidos();
    try {
      const [principais, existente] = await Promise.all([
        redis.get<PedidoMain[]>("pedidos"), redis.get<PedidoEntregador[]>(filaKey),
      ]);
      const principal = principais?.find(p => p.id === pedidoId);
      if (!principais || !principal || !podeReservar(principal)) return null;
      const destino = await lerDestinoConfirmado(principal);
      if (!destino) return null;
      const fila = existente ?? [];
      if (principal.entregador?.id) {
        const meu = fila.find(p => p.pedidoId === pedidoId && p.reservaCozinha);
        return principal.entregador.id === entregador.id && meu ? { ...meu, destino } : null;
      }
      const pedido: PedidoEntregador = {
        ...detalheCozinha(principal), clienteTelefone: principal.telefone ?? "", total: principal.total ?? 0,
        entregadorId: entregador.id, entregadorNome: entregador.nome, entregadorTelefone: entregador.telefone,
        status: "pendente", horarioSaida: "", avisoInicioRotaOutbox: undefined,
        avisarAoIniciarRota: true, reservaCozinha: true,
      };
      const principaisAtualizados = principais.map(p => p.id === pedidoId
        ? { ...p, entregador, reservaCozinhaEm: new Date().toISOString() } : p);
      const gravou = await redis.eval(RESERVAR_COZINHA_LUA,
        [CHAVE_MUTEX_PEDIDOS, chaveMutexEdicaoPedido(pedidoId), "pedidos", filaKey, CHAVE_REVISAO_PEDIDOS,
          chaveDestinoConfirmado(pedidoId)],
        [global, edicao, JSON.stringify(principaisAtualizados), JSON.stringify([...fila.filter(p => p.pedidoId !== pedidoId), pedido])]);
      return gravou === 1 ? { ...pedido, destino } : null;
    } finally { await liberarMutexPedidos(global); }
  } finally { await liberarMutexEdicao(pedidoId, edicao); }
}

async function sairDaCozinhaSemPino(pedidoId: string, entregador: EntregadorCadastro, filaKey: string) {
  const edicao = await adquirirMutexEdicao(pedidoId);
  if (!edicao) return null;
  try {
    const global = await adquirirMutexPedidos();
    try {
      const [lista, existente] = await Promise.all([
        redis.get<PedidoMain[]>("pedidos"), redis.get<PedidoEntregador[]>(filaKey),
      ]);
      const atual = lista?.find(p => p.id === pedidoId);
      if (!lista || !atual || atual.isArchived || atual.cancelamentoSolicitado) return null;
      const fila = existente ?? [];
      // Repetição explícita do clique não muda status, sessão ou destinatário.
      if (atual.entregador?.id === entregador.id && atual.saidaSemPino && atual.status === "saiu_entrega") {
        return fila.find(p => p.pedidoId === pedidoId && p.status === "em_rota" && p.saidaSemPinoId) ?? null;
      }
      // A confirmação do pino usa o mesmo mutex global; se acabou de ser
      // gravada, atualize o bilhete e deixe o fluxo com mapa prevalecer.
      if (atual.entregador?.id || !podeReservar(atual) || await lerDestinoConfirmado(atual)) return null;
      const hoje = new Date();
      const iso = hoje.toISOString();
      const linha: PedidoEntregador = {
        ...detalheCozinha(atual), clienteTelefone: atual.telefone ?? "", total: atual.total ?? 0,
        entregadorId: entregador.id, entregadorNome: entregador.nome, entregadorTelefone: entregador.telefone,
        status: "em_rota", horarioSaida: hoje.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }),
        saidaSemPinoId: randomUUID(), avisarAoIniciarRota: true, avisoInicioRotaOutbox: true,
      };
      const principais = lista.map(p => p.id === pedidoId
        ? { ...p, entregador, status: "saiu_entrega", statusAtualizadoEm: iso, saidaSemPino: true,
            preparoIniciadoEm: p.preparoIniciadoEm || p.statusAtualizadoEm || iso, preparoConcluidoEm: iso } : p);
      const gravou = await redis.eval(RESERVAR_COZINHA_LUA,
        [CHAVE_MUTEX_PEDIDOS, chaveMutexEdicaoPedido(pedidoId), "pedidos", filaKey, CHAVE_REVISAO_PEDIDOS,
          chaveDestinoConfirmado(pedidoId)],
        [global, edicao, JSON.stringify(principais), JSON.stringify([...fila.filter(p => p.pedidoId !== pedidoId), linha]), "sem_pino"]);
      return gravou === 1 ? linha : null;
    } finally { await liberarMutexPedidos(global); }
  } finally { await liberarMutexEdicao(pedidoId, edicao); }
}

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
  saidaSemPinoId: unknown,
  versao: unknown,
): Promise<ResultadoConcluirEntrega> {
  const globalToken = await adquirirMutexPedidos();
  try {
    const [filaFresca, principaisFrescos] = await Promise.all([
      redis.get<LinhaEntrega[]>(filaKey),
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
      const reaberto: LinhaEntrega = {
        ...pedidoFila, cicloEntregaId: undefined, status: pedidoFila.saidaSemPinoId ? "em_rota" : "pendente", entregueEm: undefined, podeDesfazerEntrega: false,
        ...(pedidoFila.saidaSemPinoId ? { saidaSemPinoId: randomUUID() } : {}),
        // Se a rota já foi iniciada, não mande o link outra vez.
        avisarAoIniciarRota: pedidoFila.status === "pendente" && pedidoFila.avisarAoIniciarRota === true,
      };
      const filaAtualizada = fila.map((p, i) => i === indexFila ? reaberto : p);
      const principaisAtualizados = principais.map((p, i) => i === indexMain
        ? { ...p, status: "saiu_entrega", statusAtualizadoEm: agora, entregueEm: undefined, entregaDesfeitaEm: agora, entregaEfetivarDepoisDe: undefined } : p);
      await gravarEntrega(globalToken, filaKey, principaisAtualizados, filaAtualizada, pedidoId, entregadorId);
      return { tipo: "desfeita", pedidoFila: reaberto };
    }

    if (pedidoMain.status === "entregue")
      return { tipo: "ja_entregue", pedidoFila: { ...pedidoFila, status: "entregue", podeDesfazerEntrega: podeDesfazer(pedidoMain) } };
    if (pedidoFila.status !== "em_rota" || pedidoMain.status !== "saiu_entrega")
      return { tipo: "transicao_invalida" };

    // Depois de desfazer, uma confirmação atrasada da sessão antiga não
    // pode encerrar de novo. Vale apenas a sessão de GPS iniciada depois.
    if (pedidoFila.saidaSemPinoId) {
      if (saidaSemPinoId !== pedidoFila.saidaSemPinoId || typeof sessaoGpsId === "string") return { tipo: "transicao_invalida" };
    } else if (typeof versao === "string") {
      if (versao !== versaoConclusao(pedidoFila, pedidoMain)) return { tipo: "transicao_invalida" };
    } else if (pedidoMain.entregaDesfeitaEm || typeof sessaoGpsId === "string") {
      const ativa = await redis.get<RotaGpsAtiva>(chaveRotaGpsAtiva(entregadorId));
      if (typeof sessaoGpsId !== "string" || ativa?.pedidoId !== pedidoId || ativa.sessaoId !== sessaoGpsId)
        return { tipo: "transicao_invalida" };
    }
    const prazo = Date.now() + (pedidoMain.entregaDesfeitaEm ? 0 : JANELA_DESFAZER_MS);
    const filaAtualizada = fila.map((p, i) => i === indexFila ? { ...p, status: "entregue" as const, entregueEm: agora, podeDesfazerEntrega: !pedidoMain.entregaDesfeitaEm } : p);
    const principaisAtualizados = principais.map((p, i) => i === indexMain
      ? { ...p, status: "entregue", statusAtualizadoEm: agora, entregueEm: agora, entregaEfetivarDepoisDe: prazo } : p);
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
if #KEYS > 4 and redis.call("GET", KEYS[7]) ~= ARGV[5] then return 0 end
if ARGV[2] ~= "" then redis.call("SET", KEYS[2], ARGV[2], "EX", 86400) end
if #KEYS > 4 and ARGV[4] ~= "" then
  redis.call("SET", KEYS[5], ARGV[4])
  redis.call("INCR", KEYS[6])
end
redis.call("SET", KEYS[3], ARGV[3], "EX", 21600)
return 1
`;

async function iniciarEntregaAtomico(pedidoId: string, entregadorId: string, filaKey: string) {
  const edicao = await adquirirMutexEdicao(pedidoId);
  if (!edicao) return { tipo: "transicao_invalida" } as const;
  try {
    return await iniciarEntregaComEdicao(pedidoId, entregadorId, filaKey, edicao);
  } finally { await liberarMutexEdicao(pedidoId, edicao); }
}

function destinoDaRota(rota: RotaGpsAtiva | null, pedido: PedidoMain) {
  const ponto = rota?.destinoConfirmado;
  if (pedido.status !== "saiu_entrega" || rota?.pedidoId !== pedido.id || !ponto ||
      ponto.vinculo !== marcaEndereco(pedido) || !Number.isFinite(ponto.lat) || !Number.isFinite(ponto.lng)) return null;
  return { lat: ponto.lat, lng: ponto.lng };
}

async function iniciarEntregaComEdicao(pedidoId: string, entregadorId: string, filaKey: string, edicao: string) {
  const token = await adquirirMutexPedidos();
  try {
    const [filaBruta, principaisBrutos] = await Promise.all([
      redis.get<LinhaEntrega[]>(filaKey),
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
    if (atual.saidaSemPinoId) return { tipo: "transicao_invalida" } as const;
    const saiDaCozinha = atual.reservaCozinha === true && atual.status === "pendente" && podeReservar(pedidoMain);
    if (pedidoMain.isArchived || !["pendente", "em_rota"].includes(atual.status) ||
        (pedidoMain.status !== "saiu_entrega" && !saiDaCozinha) ||
        (pedidoMain.tipoEntrega && pedidoMain.tipoEntrega !== "delivery"))
      return { tipo: "transicao_invalida" } as const;

    const destino = await lerDestinoConfirmado(pedidoMain);
    const rotaAtual = await redis.get<RotaGpsAtiva>(chaveRotaGpsAtiva(entregadorId));
    if (!destino) {
      // Retomar uma saída já confirmada não inicia outra rota nem manda outro aviso.
      if (atual.status === "em_rota" && rotaAtual?.pedidoId === pedidoId && rotaAtual.sessaoId) {
        const salvo = destinoDaRota(rotaAtual, pedidoMain);
        const pedidoFila: PedidoEntregador = salvo ? { ...atual, destino: salvo }
          : { ...atual, destino: undefined, pinoRotaIndisponivel: true };
        return { tipo: "ok", pedidoMain, pedidoFila, sessaoGpsId: rotaAtual.sessaoId, destino: salvo, avisar: false } as const;
      }
      return { tipo: "sem_destino" } as const;
    }

    const primeira = atual.status === "pendente";
    for (const candidata of fila) {
      if (candidata.status !== "em_rota" || candidata.pedidoId === pedidoId || candidata.saidaSemPinoId) continue;
      const principal = principais.find(m => m.id === candidata.pedidoId &&
        m.status === "saiu_entrega" && !m.isArchived && m.entregador?.id === entregadorId);
      if (!principal) continue;
      if (rotaAtual?.pedidoId === candidata.pedidoId || await lerDestinoConfirmado(principal)) return { tipo: "outra_em_rota" } as const;
      // Sem rota válida para navegar: mantém o bilhete em rota pelo endereço,
      // sem prender uma nova saída com GPS.
    }

    const agora = new Date();
    const iso = agora.toISOString();
    const principaisAtualizados = saiDaCozinha ? principais.map(p => p.id === pedidoId
      ? { ...p, status: "saiu_entrega", statusAtualizadoEm: iso, reservaCozinhaEm: undefined,
          preparoIniciadoEm: p.preparoIniciadoEm || p.statusAtualizadoEm || iso, preparoConcluidoEm: iso } : p) : null;
    const pedidoFila: LinhaEntrega = {
      ...atual, status: "em_rota",
      ...(primeira ? { cicloEntregaId: randomUUID() } : {}),
      ...(saiDaCozinha ? { horarioSaida: agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) } : {}),
      ...(primeira && atual.avisarAoIniciarRota === true ? { avisoInicioRotaOutbox: true as const } : {}),
    };
    const sessaoGpsId = randomUUID();
    const filaAtualizada = primeira ? fila.map((p, pos) => pos === index ? pedidoFila : p) : null;
    const gravou = await redis.eval(
      INICIAR_ENTREGA_LUA, [CHAVE_MUTEX_PEDIDOS, filaKey, chaveRotaGpsAtiva(entregadorId), chaveDestinoConfirmado(pedidoId), "pedidos", CHAVE_REVISAO_PEDIDOS, chaveMutexEdicaoPedido(pedidoId)],
      [token, filaAtualizada ? JSON.stringify(filaAtualizada) : "",
        JSON.stringify({
           pedidoId, iniciouEm: Date.now(), sessaoId: sessaoGpsId,
           destinoConfirmado: { ...destino, vinculo: marcaEndereco(pedidoMain) },
         }), principaisAtualizados ? JSON.stringify(principaisAtualizados) : "", edicao],
    );
    if (gravou === -1) return { tipo: "sem_destino" } as const;
    if (gravou !== 1) throw new Error("Não consegui salvar a rota");
    return { tipo: "ok", pedidoMain: principaisAtualizados?.find(p => p.id === pedidoId) ?? pedidoMain, pedidoFila, sessaoGpsId, destino, avisar: pedidoFila.avisoInicioRotaOutbox === true && pedidoFila.avisarAoIniciarRota === true } as const;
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

    // Identidade vem exclusivamente da sessão; query só seleciona a visualização.
    const habilitada = cozinhaDisponivel(auth.entregador.id);
    if (req.nextUrl.searchParams.get("cozinha") === "1") {
      if (!habilitada) return NextResponse.json({ ok: false, error: "Indisponível" }, { status: 404, headers: privado });
      const id = req.nextUrl.searchParams.get("pedidoId");
      const principais = (await redis.get<PedidoMain[]>("pedidos")) ?? [];
      const disponiveis = principais.filter(p => !p.entregador?.id && podeReservar(p));
      if (id !== null) {
        const pedido = pedidoIdValido(id) ? disponiveis.find(p => p.id === id) : undefined;
        if (!pedido)
          return NextResponse.json({ ok: false, error: "Bilhete indisponível" }, { status: 404, headers: privado });
        const detalhe = detalheCozinha(pedido);
        if (await lerDestinoConfirmado(pedido)) return NextResponse.json({ ok: true, bilhete: detalhe }, { headers: privado });
        // Mesma conferência do bilhete, sem telefone, dados de GPS ou cobrança.
        // O acesso continua restrito à sessão autorizada e ao pedido elegível clicado.
        const { pedidoId, numeroPedido, clienteNome, endereco, referenciaEntrega, horarioPedido, itens } = detalhe;
        return NextResponse.json({ ok: true, bilhete: { pedidoId, numeroPedido, clienteNome, endereco, referenciaEntrega, horarioPedido, itens, pinoConfirmado: false } }, { headers: privado });
      }
      const bilhetes = await Promise.all(disponiveis.map(async p => {
        const resumo = resumoCozinha(p);
        // A lista só retorna os números; a conferência é carregada por bilhete clicado.
        return await lerDestinoConfirmado(p) ? resumo : { ...resumo, pinoConfirmado: false };
      }));
      return NextResponse.json({ ok: true, bilhetes }, { headers: privado });
    }
    const [pedidos, principais, rotaAtual] = await Promise.all([
      redis.get<LinhaEntrega[]>(`entregador:pedidos:${auth.entregador.id}`),
      redis.get<PedidoMain[]>("pedidos"),
      redis.get<RotaGpsAtiva>(chaveRotaGpsAtiva(auth.entregador.id)),
    ]);
    // A tela já consulta a fila enquanto está aberta. Após a janela,
    // efetive em segundo plano lógico sem depender de outra ação do motoboy.
    const vencidas = (principais ?? []).filter(p => p.entregador?.id === auth.entregador.id &&
      p.entregaEfetivarDepoisDe !== undefined && p.entregaEfetivarDepoisDe <= Date.now());
    for (const p of vencidas.slice(0, 3)) {
      await efetivarEntregaPendente(p.id).catch(() => undefined);
    }
    const statusAtribuidos = new Map((principais ?? [])
      .filter(p => !p.isArchived && p.entregador?.id === auth.entregador.id && (["saiu_entrega", "entregue"].includes(p.status) || p.status === "em_preparo" && Boolean(p.reservaCozinhaEm)))
      .map(p => [p.id, p]));
    const resultados = await Promise.all((pedidos ?? []).map(async p => {
      const principal = statusAtribuidos.get(p.pedidoId);
      if (!principal) return { pedido: null, rotaSemPino: false };
      if (principal.status === "em_preparo" && !p.reservaCozinha) return { pedido: null, rotaSemPino: false };
      const destino = principal.status !== "entregue" && !p.saidaSemPinoId
        ? await lerDestinoConfirmado(principal) ?? (p.status === "em_rota" ? destinoDaRota(rotaAtual, principal) : null)
        : null;
      const pinoIndisponivel = principal.status !== "entregue" && !destino && !p.saidaSemPinoId;
      const { cicloEntregaId: _ciclo, ...linha } = p;
      // Confirmação pelo painel também libera a próxima rota no celular.
      const atualizado = {
        ...linha,
        endereco: principal.endereco ?? p.endereco,
        ruaEntrega: principal.rua ? [principal.rua, principal.enderecoNumero].filter(Boolean).join(", ") : undefined,
        bairroEntrega: principal.bairro,
        referenciaEntrega: principal.referencia,
        horarioPedido: principal.horario,
        numeroPedido: principal.numero,
        taxaEntrega: principal.taxaEntrega,
        ...(pinoIndisponivel ? { destino: undefined, pinoRotaIndisponivel: true as const,
          ...(p.status === "em_rota" && rotaAtual?.pedidoId === p.pedidoId && rotaAtual.sessaoId ? { rotaGpsAtivaSemPino: true as const } : {}) }
          : destino && (p.reservaCozinha || p.status === "em_rota") ? { destino } : {}),
        ...(principal.status === "saiu_entrega" && p.status === "em_rota" && !p.saidaSemPinoId
          ? { versaoConclusao: versaoConclusao(p, principal) } : {}),
      };
      const pedido = principal.status === "entregue"
        ? { ...atualizado, status: "entregue" as const, entregueEm: principal.entregueEm ?? principal.statusAtualizadoEm, podeDesfazerEntrega: podeDesfazer(principal) }
        : atualizado;
      return { pedido, rotaSemPino: pinoIndisponivel };
    }));
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    if (habilitada) headers.set("X-Chefe-Cozinha-Reserva", "1");
    if (resultados.some(r => r.rotaSemPino)) headers.set("X-Chefe-Rota-Sem-Pino", "1");
    const res = NextResponse.json(resultados.flatMap(r => r.pedido ? [r.pedido] : []), { headers });
    await renovarSessaoEntregador(res, auth);
    return res;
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
    if (acao === "reservar") {
      if (!cozinhaDisponivel(auth.entregador.id))
        return NextResponse.json({ ok: false, error: "Indisponível" }, { status: 404, headers: privado });
      const pedido = await reservarDaCozinha(pedidoId, auth.entregador, filaKey);
      return pedido ? NextResponse.json({ ok: true, pedido }, { headers: privado })
        : NextResponse.json({ ok: false, error: "Este bilhete já não está disponível. Atualize a seleção." }, { status: 409, headers: privado });
    }
    if (acao === "sair_sem_pino") {
      if (!cozinhaDisponivel(auth.entregador.id)) return NextResponse.json({ ok: false, error: "Indisponível" }, { status: 404, headers: privado });
      const pedido = await sairDaCozinhaSemPino(pedidoId, auth.entregador, filaKey);
      if (!pedido) return NextResponse.json({ ok: false, error: "Esse pedido mudou. Atualize a lista antes de sair." }, { status: 409, headers: privado });
      const aviso = await avisarClienteSaidaSemPino({ pedidoId, entregadorId: auth.entregador.id });
      return NextResponse.json({ ok: true, pedido, ...(aviso ? { aviso } : {}) }, { headers: privado });
    }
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
      const linha: LinhaEntrega = resultado.pedidoFila;
      const { cicloEntregaId: _ciclo, ...pedido } = linha;
      return NextResponse.json({
        ok: true, pedido: { ...pedido, versaoConclusao: versaoConclusao(linha, resultado.pedidoMain) }, sessaoGpsId: resultado.sessaoGpsId,
        destino: resultado.destino, ...(aviso ? { aviso } : {}),
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const resultado = await concluirEntregaAtomico(pedidoId, auth.entregador.id, filaKey, acao as "entregar" | "desfazer", body?.sessaoGpsId, body?.saidaSemPinoId, body?.versaoConclusao);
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
