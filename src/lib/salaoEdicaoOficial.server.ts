import { createHash } from "node:crypto";
import { adquirirMutexComandas, comRodadasNormalizadas, liberarMutexComandas, PAGAMENTO_COMANDA_EM_ABERTO, validarItensComanda, type Comanda } from "./comandas";
import { chaveClaimImpressaoAutomatica } from "./impressaoAutomatica";
import { formatItem, type ItemApp } from "./pedidoAppItens";
import { type PedidoComEdicao } from "./pedidoEdicao";
import { construirSnapshotItem, construirSnapshotOficial, type PedidoSnapshotOficial } from "./pedidoSnapshot";
import { adquirirMutexPedidos, CHAVE_MUTEX_PEDIDOS, CHAVE_REVISAO_PEDIDOS, liberarMutexPedidos } from "./pedidosConcorrencia";
import { redis } from "./redis";
import { edicaoOficialSalaoHabilitada } from "./salaoAmbiente";
import { executarMutacaoComContaAbertaSalao } from "./salaoConta.server";
import { SALVAR_EDICAO_OFICIAL_SALAO_LUA } from "./salaoEdicaoOficialAtomica";
import { RESERVA_EDICAO_OFICIAL_SALAO_LUA } from "./salaoLeaseOficialAtomico";

type Pedido = PedidoComEdicao & {
  pagamento?: string; tipoEntrega?: string; total?: number; itensDetalhados?: ItemApp[];
  snapshotOficial?: PedidoSnapshotOficial; salaoEditExpiresAtMs?: number;
  preparoIniciadoEm?: string; preparoConcluidoEm?: string; horarioInicio?: string;
  salaoPagamentoConfirmadoEm?: string; resgateId?: string; recompensaJornadaId?: string; premioRankingId?: string;
};
type Acao = "abrir" | "renovar" | "liberar" | "confirmar";
type Resultado = { ok: true; comanda?: Comanda } | { ok: false; status: number; error: string; code?: string };
type Snapshots = { pedidos: Pedido[]; comandas: Comanda[]; pedidosHash: string; comandasHash: string; agora: number };
const CHAVE_COMANDAS = "salao:comandas";
const CHAVE_MUTEX_COMANDAS = "salao:comandas:mutex";
const conflito: Resultado = { ok: false, status: 409, code: "edicao_conflito", error: "Pedido em preparo, conta fechada ou edição em outro aparelho. Confira a comanda." };
const indisponivel: Resultado = { ok: false, status: 503, error: "Não foi possível confirmar a edição. Tente de novo com as mesmas alterações." };

export function pedidoOficialSalaoEditavel(p: Pedido | undefined): boolean {
  return !!p && p.tipoEntrega === "dine_in" && p.pagamento === PAGAMENTO_COMANDA_EM_ABERTO &&
    p.status === "novo" && !p.isArchived && !p.preparoIniciadoEm && !p.preparoConcluidoEm && !p.horarioInicio &&
    !p.pix && !p.pixConfirmado && !p.salaoPagamentoConfirmadoEm && !p.resgateId && !p.recompensaJornadaId && !p.premioRankingId &&
    !!p.itensDetalhados?.length && !!p.snapshotOficial &&
    p.snapshotOficial.descontoFidelidadeCents === 0 && p.snapshotOficial.taxaEntregaCents === 0;
}

function sha256(value: string) { return createHash("sha256").update(value).digest("hex"); }

// Return only the disposition; both ids and the authenticated terminal are
// included in the Redis key through the derived session identity.
async function lerConfirmacao(chave: string, sessao: string, fingerprint: string): Promise<Resultado | null> {
  const recibo = await redis.get<{ sessao?: string; fingerprint?: string }>(chave);
  return recibo ? recibo.sessao === sessao && recibo.fingerprint === fingerprint ? { ok: true } : conflito : null;
}

function chaveComprovante(pedidoId: string, comandaId: string, rodadaId: string, sessao: string) {
  return `salao:edicao:confirmada:v1:${sha256(JSON.stringify([pedidoId, comandaId, rodadaId, sessao]))}`;
}

// Read-only, atomic Redis snapshot. Preserve raw JSON exactly for CAS while
// parsing with JS (Lua cjson may round numbers or change empty arrays).
const LER_SNAPSHOTS_LUA = `
local pedidos = redis.call("GET", KEYS[1])
local comandas = redis.call("GET", KEYS[2])
if not pedidos or not comandas then return nil end
local agora = redis.call("TIME")
return cjson.encode({pedidos = pedidos, comandas = comandas, pedidosHash = redis.sha1hex(pedidos),
  comandasHash = redis.sha1hex(comandas), agora = tonumber(agora[1]) * 1000 + math.floor(tonumber(agora[2]) / 1000)})
`;

async function lerSnapshots(): Promise<Snapshots | null> {
  type Raw = Omit<Snapshots, "pedidos" | "comandas"> & { pedidos: string; comandas: string };
  const valor = await redis.eval<[], Raw | string | null>(LER_SNAPSHOTS_LUA, ["pedidos", CHAVE_COMANDAS], []);
  const bruto: Raw | null = typeof valor === "string" ? JSON.parse(valor) : valor;
  if (!bruto) return null;
  const pedidos = JSON.parse(bruto.pedidos);
  const comandas = JSON.parse(bruto.comandas);
  if (!Array.isArray(pedidos) || !Array.isArray(comandas)) throw new Error("Snapshots do Salão inválidos");
  return { ...bruto, pedidos, comandas };
}

function vinculo(s: Snapshots | null, id: string, rodadaId: string) {
  const registro = s?.comandas.find((c) => c.id === id);
  const comanda = registro ? comRodadasNormalizadas(registro) : undefined;
  const rodada = comanda?.rodadas?.find((r) => r.id === rodadaId);
  const pedido = rodada?.pedidoId ? s?.pedidos.find((p) => p.id === rodada.pedidoId) : undefined;
  if (!comanda || !rodada || !pedido) return null;
  return { comanda, rodada, pedido };
}

function texto(valor: unknown, max: number): valor is string {
  return typeof valor === "string" && valor.length > 0 && valor.length <= max;
}
function listaIds(valor: unknown, max: number) {
  return Array.isArray(valor) && valor.length <= max && valor.every((v) => texto(v, 150));
}
// Product identity excludes displayed prices and names for stable selections.
// Quantity is part of identity: a changed quantity is repriced.
function identidade(item: unknown): string | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const i = item as Partial<ItemApp>;
  if (!Number.isInteger(i.qty) || i.qty! < 1 || i.qty! > 999) return null;
  const { pizzaSelection: p, simpleSelection: s } = i;
  const opcional = (x: unknown) => x === undefined || texto(x, 150);
  if (p !== undefined && s !== undefined) return null;
  if (p !== undefined) {
    if (!p || i.kind !== "pizza" || !texto(p.sizeId, 150) || !listaIds(p.flavorIds, 3) ||
        !opcional(p.borderId) || (p.borderIds !== undefined && !listaIds(p.borderIds, 2)) ||
        (p.addOnIds !== undefined && !listaIds(p.addOnIds, 50))) return null;
    return JSON.stringify(["pizza", i.qty, p.sizeId, p.flavorIds, p.borderIds ?? (p.borderId ? [p.borderId] : []), p.addOnIds ?? []]);
  }
  if (s !== undefined) {
    if (!s || i.kind !== "simple" || !texto(s.productId, 150) || !opcional(s.sizeId) ||
        !opcional(s.flavorId) || !opcional(s.addOnId) || (s.milk !== undefined && s.milk !== "com" && s.milk !== "sem")) return null;
    return JSON.stringify(["simple", i.qty, s.productId, s.sizeId, s.flavorId, s.milk, s.addOnId]);
  }
  if ((i.kind !== "pizza" && i.kind !== "simple") || !texto(i.name, 250) || (i.detail !== undefined && i.detail !== "" && !texto(i.detail, 1500))) return null;
  return JSON.stringify([i.kind, i.qty, i.name, i.detail ?? ""]);
}

async function prepararItens(pedido: Pedido, itens: unknown[], ids: string[]) {
  const antigos = new Map<string, ItemApp[]>();
  const snapshot = pedido.snapshotOficial!;
  if (snapshot.itens.length !== pedido.itensDetalhados!.length) return null;
  for (const [index, item] of pedido.itensDetalhados!.entries()) {
    const original = snapshot.itens[index];
    if (!original || original.quantidade !== item.qty || original.kind !== item.kind ||
        original.nome !== item.name || (original.detalhe ?? "") !== (item.detail ?? "") ||
        original.precoUnitarioCents !== Math.round(item.price * 100)) return null;
    // Older official order writers kept stable ids in the fiscal/checkout
    // snapshot, but omitted them in itensDetalhados. Rehydrate from the
    // trusted matching snapshot line, never from the incoming selection.
    const selecao = original.selecao;
    const preservado: ItemApp = {
      ...item, price: original.precoUnitarioCents / 100,
      ...(selecao && ("productId" in selecao ? { simpleSelection: selecao } : { pizzaSelection: selecao })),
    };
    const id = identidade(preservado);
    if (!id || ((item.simpleSelection || item.pizzaSelection) && identidade(item) !== id)) return null;
    const lista = antigos.get(id) ?? [];
    lista.push(preservado);
    antigos.set(id, lista);
  }
  const novos: ItemApp[] = [];
  const escolhidos = itens.map((item, indice) => {
    const preservado = antigos.get(ids[indice])?.shift();
    if (!preservado) novos.push(item as ItemApp);
    return preservado;
  });
  const precificados = await validarItensComanda(novos, { permitirVazio: true });
  if (!precificados.ok) return precificados;
  const fila = [...precificados.itens];
  const completos = escolhidos.map((item) => item ?? fila.shift()!);
  const centavos = completos.reduce((total, i) => total + Math.round(i.price * 100) * i.qty, 0);
  if (!Number.isSafeInteger(centavos) || centavos < 0) return null;
  return { ok: true as const, itens: completos, total: centavos / 100 };
}

function keys(id: string, pedidoId: string) {
  return [CHAVE_MUTEX_PEDIDOS, CHAVE_MUTEX_COMANDAS, `salao:conta:lock:v1:${id}`, `salao:conta:v1:${id}`,
    "pedidos", CHAVE_COMANDAS, CHAVE_REVISAO_PEDIDOS, chaveClaimImpressaoAutomatica(pedidoId), `salao:edicao:v1:${id}`];
}

export async function editarPedidoOficialSalao(args: {
  id: string; rodadaId: string; token: string; sessaoTerminal: string; acao: Acao; itens?: unknown;
}): Promise<Resultado> {
  const { id, rodadaId, token, sessaoTerminal, acao, itens } = args;
  if (!edicaoOficialSalaoHabilitada() || !sessaoTerminal || !texto(id, 150)) return { ok: false, status: 404, error: "Edição indisponível." };
  const sessao = sha256(JSON.stringify([sessaoTerminal, token]));
  const badItems: Resultado = { ok: false, status: 400, error: "Confira os produtos da comanda." };
  const alvos = Array.isArray(itens) && itens.length > 0 && itens.length <= 100 ? itens as unknown[] : null;
  const ids = alvos?.map(identidade);
  if (acao === "confirmar" && (!alvos || !ids || ids.some((i) => i === null))) return badItems;
  try {
    // Price outside locks, using the trusted registered order as sole source
    // of original items. Recheck the complete baseline after taking locks.
    const baseline = acao === "confirmar" ? vinculo(await lerSnapshots(), id, rodadaId) : null;
    const fingerprint = acao === "confirmar" ? sha256(JSON.stringify(ids)) : "";
    let produtos: Awaited<ReturnType<typeof prepararItens>> = null;
    const comprovante = baseline ? chaveComprovante(baseline.pedido.id, id, rodadaId, sessao) : null;
    if (acao === "confirmar") {
      if (!baseline || !comprovante) return conflito;
      const confirmado = await lerConfirmacao(comprovante, sessao, fingerprint);
      if (confirmado) return confirmado;
      if (!pedidoOficialSalaoEditavel(baseline.pedido) || baseline.pedido.editStatus !== "editing" ||
          baseline.pedido.editSessionId !== sessao) return conflito;
      produtos = await prepararItens(baseline.pedido, alvos!, ids as string[]);
      if (!produtos?.ok) return produtos ? { ...badItems, error: produtos.error } : badItems;
    }
    // Existing checkout/round workflow also starts with the account mutex.
    // Kitchen takes only individual order → global orders, never the account
    // mutex. Official edition takes account → orders → comandas.
    const protegido = await executarMutacaoComContaAbertaSalao(id, async (contaToken): Promise<Resultado> => {
      const pedidosToken = await adquirirMutexPedidos();
      try {
        const comandasToken = await adquirirMutexComandas();
        try {
          const snapshots = await lerSnapshots();
          const registros = vinculo(snapshots, id, rodadaId);
          if (comprovante) {
            const confirmado = await lerConfirmacao(comprovante, sessao, fingerprint);
            if (confirmado) return confirmado;
          }
          if (!snapshots || !registros || !pedidoOficialSalaoEditavel(registros.pedido)) return conflito;
          const { pedido, comanda, rodada } = registros;
          const registro = keys(id, pedido.id);
          const comuns = [pedidosToken, comandasToken, contaToken, snapshots.pedidosHash];
          if (acao !== "confirmar") {
            const expira = snapshots.agora + 90_000;
            const { editSessionId: _a, editExpiresAt: _b, salaoEditExpiresAtMs: _c, ...resto } = pedido;
            const atualizado: Pedido = acao === "liberar" ? { ...resto, editStatus: "none" } : {
              ...resto, editStatus: "editing", editSessionId: sessao, editExpiresAt: new Date(expira).toISOString(),
              salaoEditExpiresAtMs: expira, editStartedAt: acao === "abrir" ? new Date(snapshots.agora).toISOString() : pedido.editStartedAt,
            };
            const resposta = await redis.eval(RESERVA_EDICAO_OFICIAL_SALAO_LUA, registro, [
              ...comuns, pedido.id, id, rodadaId, acao === "liberar" ? "cancelar" : acao, sessao, String(expira),
              JSON.stringify(snapshots.pedidos.map((p) => p.id === pedido.id ? atualizado : p)),
            ]);
            return resposta === "reservado" || resposta === "ja_reservado" || resposta === "cancelado"
              ? { ok: true, comanda } : conflito;
          }

          if (!produtos?.ok || !baseline || !comprovante || pedido.id !== baseline.pedido.id ||
              (pedido.revision ?? 1) !== (baseline.pedido.revision ?? 1) ||
              JSON.stringify(pedido.itensDetalhados) !== JSON.stringify(baseline.pedido.itensDetalhados) ||
              JSON.stringify(pedido.snapshotOficial) !== JSON.stringify(baseline.pedido.snapshotOficial)) {
            return conflito;
          }
          const { editSessionId: _a, editExpiresAt: _b, salaoEditExpiresAtMs: _c, ...resto } = pedido;
          const horario = new Date(snapshots.agora).toISOString();
          const revisao = pedido.revision ?? 1;
          const resumo = ["Itens alterados pelo Salão"];
          const atualizado: Pedido = {
            ...resto, itensDetalhados: produtos.itens, total: produtos.total, revision: revisao + 1,
            editStatus: "edited", lastEditSessionId: sessao, editedBy: "atendente", editedAt: horario, changesSummary: resumo,
            editHistory: [...(pedido.editHistory ?? []), { tipo: "salvo", horario, revisaoAnterior: revisao, revisaoNova: revisao + 1, resumo }].slice(-30) as Pedido["editHistory"],
            snapshotOficial: construirSnapshotOficial({
              itens: produtos.itens.map((item) => construirSnapshotItem({
                kind: item.kind, nome: item.name, detalhe: item.detail, quantidade: item.qty, precoUnitarioReais: item.price,
                selecao: item.pizzaSelection ?? item.simpleSelection,
              })),
              subtotalReais: produtos.total, descontoReais: 0, taxaReais: 0, tipoEntrega: "dine_in",
              pagamento: PAGAMENTO_COMANDA_EM_ABERTO, criadoEm: pedido.snapshotOficial!.criadoEm,
            }),
          };
          const novoPedido = { ...atualizado, itens: produtos.itens.map(formatItem) };
          const novaComanda: Comanda = {
            ...comanda,
            ...(rodada.numero === 1 ? { itens: produtos.itens } : {}),
            rodadas: comanda.rodadas!.map((r) => r.id === rodadaId
              ? { ...r, itens: produtos.itens, subtotal: produtos.total, atualizadaEm: horario } : r),
          };
          const resposta = await redis.eval(SALVAR_EDICAO_OFICIAL_SALAO_LUA, [...registro, comprovante], [
            ...comuns, snapshots.comandasHash, pedido.id, id, rodadaId, sessao,
            JSON.stringify(snapshots.pedidos.map((p) => p.id === pedido.id ? novoPedido : p)),
            JSON.stringify(snapshots.comandas.map((c) => c.id === id ? novaComanda : c)), fingerprint,
          ]);
          if (resposta === "ja_atualizado") return { ok: true };
          return resposta === "atualizado" ? { ok: true, comanda: novaComanda } : conflito;
        } finally { await liberarMutexComandas(comandasToken); }
      } finally { await liberarMutexPedidos(pedidosToken); }
    });
    if (!protegido.ok && comprovante) {
      const confirmado = await lerConfirmacao(comprovante, sessao, fingerprint);
      if (confirmado) return confirmado;
    }
    return protegido.ok ? protegido.valor : protegido;
  } catch { return indisponivel; }
}
