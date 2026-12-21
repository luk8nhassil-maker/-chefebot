// Projeção rebuildable do ranking de clientes por temporada.
// Regra operacional: saldo de Estrelas V1 dentro da temporada ativa.
// Desempate: quem atingiu o score atual primeiro; depois, ID estável.

import { redis } from "./redis";
import { PREFIXO_REVERSAO_RESGATE, REGRA_ESTRELAS_V1 } from "./estrelas";
import type { MovimentoPontos } from "./fidelidade";
import { scoreCompetitivo } from "./ranking3/domain";

const TAMANHO_MAXIMO = 50;

// Sorted set: `ranking:clientes:{tenantId}:{temporadaId}`
// score = saldo acumulado na temporada; member = clienteId
function chaveRanking(tenantId: string, temporadaId: string): string {
  return `ranking:clientes:${tenantId}:${temporadaId}`;
}

function chaveOrdem(tenantId: string, temporadaId: string): string {
  return `ranking:clientes:ordem:${tenantId}:${temporadaId}`;
}

export type EntradaRanking = {
  clienteId: string;
  score: number;
  posicao: number;
};

type RedisComZset = typeof redis & {
  zadd: (key: string, opts: { score: number; member: string }) => Promise<number>;
  zrange: (key: string, start: number | string, stop: number | string, opts?: { rev?: boolean }) => Promise<string[]>;
  zscore: (key: string, member: string) => Promise<number | null>;
  zrevrank: (key: string, member: string) => Promise<number | null>;
};

const zredis = redis as RedisComZset;

type CandidatoOrden = { clienteId: string; score: number; primeiroAtingidoEm: number | null };

async function ordenarMembros(tenantId: string, temporadaId: string, membros: string[]): Promise<CandidatoOrden[]> {
  const rankingKey = chaveRanking(tenantId, temporadaId);
  const ordemKey = chaveOrdem(tenantId, temporadaId);
  const candidatos = await Promise.all(membros.map(async (clienteId) => ({
    clienteId,
    score: (await zredis.zscore(rankingKey, clienteId)) ?? 0,
    primeiroAtingidoEm: await zredis.zscore(ordemKey, clienteId),
  })));
  return candidatos.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.primeiroAtingidoEm !== null && b.primeiroAtingidoEm !== null && a.primeiroAtingidoEm !== b.primeiroAtingidoEm) {
      return a.primeiroAtingidoEm - b.primeiroAtingidoEm;
    }
    if (a.primeiroAtingidoEm !== null) return -1;
    if (b.primeiroAtingidoEm !== null) return 1;
    return a.clienteId.localeCompare(b.clienteId);
  });
}

export async function listarMembrosProjecaoRanking(tenantId: string, temporadaId: string): Promise<string[]> {
  return zredis.zrange(chaveRanking(tenantId, temporadaId), 0, -1);
}

export async function obterScoreProjecaoRanking(tenantId: string, temporadaId: string, clienteId: string): Promise<number | null> {
  return zredis.zscore(chaveRanking(tenantId, temporadaId), clienteId);
}

const ATUALIZAR_SCORE_COM_LOCK = `
if redis.call("GET", KEYS[3]) ~= ARGV[4] then return 0 end
local anterior = redis.call("ZSCORE", KEYS[1], ARGV[1])
local ordem = redis.call("ZSCORE", KEYS[2], ARGV[1])
if anterior and tonumber(anterior) > tonumber(ARGV[2]) then return -1 end
redis.call("ZADD", KEYS[1], ARGV[2], ARGV[1])
if not anterior or tonumber(anterior) ~= tonumber(ARGV[2]) or not ordem then
  redis.call("ZADD", KEYS[2], ARGV[3], ARGV[1])
end
return 1
`;

export async function atualizarScoreRanking(
  tenantId: string,
  temporadaId: string,
  clienteId: string,
  score: number,
  primeiroAtingidoEm: number = Date.now(),
  lock?: { chave: string; token: string },
): Promise<void> {
  if (!tenantId || !temporadaId || !clienteId) return;
  const s = Number.isFinite(score) && score >= 0 ? Math.round(score) : 0;
  const rankingKey = chaveRanking(tenantId, temporadaId);
  if (lock) {
    const escrito = await redis.eval(ATUALIZAR_SCORE_COM_LOCK, [rankingKey, chaveOrdem(tenantId, temporadaId), lock.chave], [
      clienteId, String(s), String(Number.isFinite(primeiroAtingidoEm) ? primeiroAtingidoEm : Date.now()), lock.token,
    ]);
    if (escrito === -1) throw new Error("ranking_recalculo_reducao_bloqueada");
    if (escrito !== 1) throw new Error("ranking_recalculo_lock_perdido");
    return;
  }
  const anterior = await zredis.zscore(rankingKey, clienteId);
  await zredis.zadd(rankingKey, { score: s, member: clienteId });
  // Reconstruções repetidas preservam a ordem original do desempate.
  if (anterior === null || anterior !== s) {
    const ordem = Number.isFinite(primeiroAtingidoEm) ? primeiroAtingidoEm : Date.now();
    await zredis.zadd(chaveOrdem(tenantId, temporadaId), { score: ordem, member: clienteId });
  }
}

export async function obterTopRanking(
  tenantId: string,
  temporadaId: string,
  limite = 10,
): Promise<EntradaRanking[]> {
  if (!tenantId || !temporadaId) return [];
  const n = Math.min(Math.max(1, Math.round(limite)), TAMANHO_MAXIMO);
  const membros = (await zredis.zrange(chaveRanking(tenantId, temporadaId), 0, -1, { rev: true })) as string[];
  const ordenados = await ordenarMembros(tenantId, temporadaId, membros);
  return ordenados.slice(0, n).map((e, index) => ({ clienteId: e.clienteId, score: e.score, posicao: index + 1 }));
}

/**
 * Ranking completo da temporada, sem corte de tamanho. Necessário para
 * recalcular a posição de um cliente dentro de um subconjunto (ex.: só quem
 * participa da campanha) sem herdar a posição do ranking geral — um
 * participante fora do Top 50 geral ainda precisa da sua posição real entre
 * participantes.
 */
export async function obterRankingCompleto(
  tenantId: string,
  temporadaId: string,
): Promise<EntradaRanking[]> {
  if (!tenantId || !temporadaId) return [];
  const membros = (await zredis.zrange(chaveRanking(tenantId, temporadaId), 0, -1, { rev: true })) as string[];
  const ordenados = await ordenarMembros(tenantId, temporadaId, membros);
  return ordenados.map((e, index) => ({ clienteId: e.clienteId, score: e.score, posicao: index + 1 }));
}

export async function posicaoClienteRanking(
  tenantId: string,
  temporadaId: string,
  clienteId: string,
): Promise<{ posicao: number; score: number } | null> {
  if (!tenantId || !temporadaId || !clienteId) return null;
  const membros = (await zredis.zrange(chaveRanking(tenantId, temporadaId), 0, -1, { rev: true })) as string[];
  const ordenados = await ordenarMembros(tenantId, temporadaId, membros);
  const index = ordenados.findIndex((e) => e.clienteId === clienteId);
  if (index < 0) return null;
  return { posicao: index + 1, score: ordenados[index].score };
}

/**
 * Reindexa 1..N um ranking já ordenado, mantendo só quem passa no filtro.
 * Pura e agnóstica de privacidade — quem decide "quem entra" é o chamador
 * (ex.: só clientes com consentimento ativo do ranking). Usada para nunca
 * reaproveitar a posição do ranking geral num subconjunto (participantes da
 * campanha, resultado de encerramento de temporada etc.).
 */
export function reindexarPorFiltro(
  entradas: EntradaRanking[],
  incluir: (clienteId: string) => boolean,
): EntradaRanking[] {
  return entradas.filter((e) => incluir(e.clienteId)).map((e, index) => ({ ...e, posicao: index + 1 }));
}

/** Calcula o score da temporada sem depender do estado do ranking. */
export function calcularScoreDaTemporada(
  movimentos: MovimentoPontos[],
  inicioMs: number,
  fimMs: number,
  competicaoV3 = false,
): { score: number; primeiroAtingidoEm: number | null } {
  if (competicaoV3) {
    const resultado = scoreCompetitivo(movimentos, [], { id: "projecao", indice: 0, inicio: new Date(inicioMs).toISOString(), fim: new Date(fimMs).toISOString() });
    return { score: resultado.score, primeiroAtingidoEm: resultado.atingidoEm };
  }
  const elegiveis = movimentos
    // Usar o presente (ou devolvê-lo num cancelamento) não muda a posição no ranking.
    .filter((m) => m.regraVersao === REGRA_ESTRELAS_V1 && m.tipo !== "resgatado" && !m.eventoId?.startsWith(PREFIXO_REVERSAO_RESGATE))
    .map((m) => ({ movimento: m, ms: new Date(m.createdAt).getTime() }))
    .filter(({ ms }) => Number.isFinite(ms) && ms >= inicioMs && ms <= fimMs)
    .sort((a, b) => a.ms - b.ms);
  let score = 0;
  let primeiroAtingidoEm: number | null = null;
  for (const { movimento, ms } of elegiveis) {
    if (movimento.tipo === "confirmado" || movimento.tipo === "ajuste") score += movimento.pontos;
    if (movimento.tipo === "estornado") score -= movimento.pontos;
    score = Math.max(0, Math.round(score));
    if (score > 0 && primeiroAtingidoEm === null) primeiroAtingidoEm = ms;
  }
  return { score, primeiroAtingidoEm };
}
