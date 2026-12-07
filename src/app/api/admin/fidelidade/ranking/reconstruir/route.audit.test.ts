import { beforeEach, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const fake = vi.hoisted(() => {
  const sets = new Map<string, Map<string, number>>();
  const zset = (key: string) => {
    let entries = sets.get(key);
    if (!entries) sets.set(key, entries = new Map());
    return entries;
  };
  return {
    sets,
    eventos: vi.fn(),
    extrato: vi.fn(),
    bonus: vi.fn(),
    locks: new Map<string, string>(),
    temporada: vi.fn(),
    redis: {
      smembers: vi.fn(),
      set: vi.fn(async (key: string, value: string) => { fake.locks.set(key, value); return "OK"; }),
      eval: vi.fn(async (_lua: string, keys: string[], args: string[]) => {
        if (keys.length === 1) { fake.locks.delete(keys[0]); return 1; }
        const [member, score, timestamp, token] = args;
        if (fake.locks.get(keys[2]) !== token) return 0;
        if ((zset(keys[0]).get(member) ?? 0) > Number(score)) return -1;
        if (zset(keys[0]).get(member) !== Number(score) || !zset(keys[1]).has(member)) zset(keys[1]).set(member, Number(timestamp));
        zset(keys[0]).set(member, Number(score));
        return 1;
      }),
      zadd: vi.fn(async (key: string, { member, score }: { member: string; score: number }) => { zset(key).set(member, score); return 1; }),
      zscore: vi.fn(async (key: string, member: string) => zset(key).get(member) ?? null),
      zrange: vi.fn(async (key: string) => Array.from(zset(key).keys())),
    },
  };
});

vi.mock("@/lib/auth", () => ({ verifyToken: async (t: string) => t === "audit-local" ? { role: "dev" } : null }));
vi.mock("@/lib/redis", () => ({ redis: fake.redis }));
vi.mock("@/lib/temporadas", () => ({ lerTemporadaAtivaParaRecalculo: fake.temporada }));
vi.mock("@/lib/fidelidade", () => ({ obterExtratoPontos: fake.extrato }));
vi.mock("@/lib/historicoAnalitico", () => ({ consultarEventosPorPeriodo: fake.eventos }));
vi.mock("@/lib/rankingBonusTemporada", () => ({ obterBonusCompeticaoDaTemporada: fake.bonus }));

import { POST } from "./route";
import { REGRA_ESTRELAS_V1 } from "@/lib/estrelas";
import { posicaoClienteRanking } from "@/lib/rankingClientes";
import { projetarScoreRankingComBonus } from "@/lib/rankingScoreTemporada";

const request = (query = "", token = "audit-local") => new NextRequest("http://localhost/api/admin/fidelidade/ranking/reconstruir" + query, {
  method: "POST", headers: { cookie: `auth-token=${token}` },
});
const inicio = "2026-01-02T00:00:00.000Z";
const instante = "2026-01-03T00:00:00.000Z";
const tenant = "default";
const id = "audit-fake-client";

beforeEach(() => {
  vi.clearAllMocks();
  fake.sets.clear();
  fake.locks.clear();
  fake.redis.smembers.mockResolvedValue([]);
  fake.temporada.mockResolvedValue({ temporadaId: "legacy-audit", ativadaEm: inicio, fimEm: "2099-01-15T00:00:00.000Z" });
  fake.eventos.mockResolvedValue([{ clienteId: id, statusAnalitico: "entregue" }]);
  fake.extrato.mockResolvedValue([{ clienteId: id, createdAt: instante, tipo: "confirmado", regraVersao: REGRA_ESTRELAS_V1, pontos: 20 }]);
  fake.bonus.mockResolvedValue(7);
});

async function aplicar(temporada: string) {
  const plano = await POST(request());
  expect(plano.status).toBe(200);
  expect(await plano.json()).toMatchObject({ ok: true, simulacao: true, temporadaId: temporada });
  expect(fake.redis.eval).not.toHaveBeenCalled();
  return POST(request(`?aplicar=1&temporada=${temporada}`));
}
test("não permite recálculo sem acesso ou de uma temporada desatualizada", async () => {
  expect((await POST(request("", "token-invalido"))).status).toBe(401);
  expect((await POST(request("?aplicar=1&temporada=outra"))).status).toBe(409);
  expect(fake.redis.eval).not.toHaveBeenCalled();
});

test("legado recupere bônus perdido de um participante já listado, sem evento de entrega indexado", async () => {
  fake.eventos.mockResolvedValue([]);
  fake.bonus.mockResolvedValue(0);
  await projetarScoreRankingComBonus(tenant, "legacy-audit", id, 20, Date.parse(instante));
  fake.bonus.mockResolvedValue(7);
  expect((await aplicar("legacy-audit")).status).toBe(200);
  expect((await posicaoClienteRanking(tenant, "legacy-audit", id))?.score).toBe(27);
});

test("V3 lê o índice próprio e recupera mérito após resgate sem descontar carteira", async () => {
  const v3 = "r3-2026-01-02-0";
  fake.temporada.mockResolvedValue({ temporadaId: v3, ativadaEm: inicio, fimEm: "2099-01-15T00:00:00.000Z" });
  fake.redis.smembers.mockResolvedValue([id]);
  fake.extrato.mockResolvedValue([
    { clienteId: id, createdAt: instante, tipo: "confirmado", regraVersao: REGRA_ESTRELAS_V1, pontos: 20 },
    { clienteId: id, createdAt: "2026-01-04T00:00:00.000Z", tipo: "resgatado", regraVersao: REGRA_ESTRELAS_V1, pontos: 10 },
  ]);
  fake.bonus.mockResolvedValue(0);
  expect((await aplicar(v3)).status).toBe(200);
  expect(fake.eventos).not.toHaveBeenCalled();
  expect((await posicaoClienteRanking(tenant, v3, id))?.score).toBe(20);
});

test("bloqueia o lote se algum participante existente perder a fonte", async () => {
  await projetarScoreRankingComBonus(tenant, "legacy-audit", id, 20, Date.parse(instante));
  fake.extrato.mockResolvedValue([]);
  fake.bonus.mockResolvedValue(0);
  const resposta = await POST(request("?aplicar=1&temporada=legacy-audit"));
  expect(resposta.status).toBe(409);
  expect(await resposta.json()).toMatchObject({ fontesInsuficientes: 1 });
  expect(fake.redis.eval).not.toHaveBeenCalled();
  expect((await posicaoClienteRanking(tenant, "legacy-audit", id))?.score).toBe(27);
});

test("falha de gravação não é contada como atualização", async () => {
  fake.redis.eval.mockResolvedValueOnce(0);
  const resposta = await POST(request("?aplicar=1&temporada=legacy-audit"));
  expect(resposta.status).toBe(503);
  expect(await resposta.json()).toMatchObject({ clientesProcessados: 0, falhas: 1 });
});

test("um extrato parcial não pode baixar estrelas no recálculo", async () => {
  await projetarScoreRankingComBonus(tenant, "legacy-audit", id, 34, Date.parse(instante));
  const resposta = await POST(request("?aplicar=1&temporada=legacy-audit"));
  expect(resposta.status).toBe(409);
  expect(await resposta.json()).toMatchObject({ reducoesBloqueadas: 1 });
  expect(fake.redis.eval).not.toHaveBeenCalled();
  expect((await posicaoClienteRanking(tenant, "legacy-audit", id))?.score).toBe(41);
});

test("a proteção atômica também vale se o score subir depois da prévia", async () => {
  const chave = "ranking:clientes:default:legacy-audit";
  fake.redis.set.mockImplementationOnce(async (k, v) => {
    fake.locks.set(k, v);
    fake.sets.set(chave, new Map([[id, 41]]));
    return "OK";
  });
  const resposta = await POST(request("?aplicar=1&temporada=legacy-audit"));
  expect(resposta.status).toBe(503);
  expect(await resposta.json()).toMatchObject({ clientesProcessados: 0, falhas: 1 });
  expect((await posicaoClienteRanking(tenant, "legacy-audit", id))?.score).toBe(41);
});
