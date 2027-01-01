import { beforeEach, describe, expect, test, vi } from "vitest";

const { kv, hashes, zset, redisMock } = vi.hoisted(() => {
  const kv = new Map<string, unknown>();
  const hashes = new Map<string, Record<string, number>>();
  const zset = new Map<string, number>();
  const zs = (k: string) => `${k}|`;
  const redisMock = {
    get: vi.fn(async (k: string) => kv.get(k) ?? null),
    set: vi.fn(async (k: string, v: unknown, o?: { nx?: boolean }) => {
      if (o?.nx && kv.has(k)) return null;
      kv.set(k, v);
      return "OK";
    }),
    hincrby: vi.fn(async (k: string, f: string, n: number) => {
      const h = hashes.get(k) ?? {};
      h[f] = (h[f] ?? 0) + n;
      hashes.set(k, h);
      return h[f];
    }),
    hgetall: vi.fn(async (k: string) => hashes.get(k) ?? null),
    expire: vi.fn(async () => 1),
    zadd: vi.fn(async (k: string, v: { score: number; member: string }) => { zset.set(zs(k) + v.member, v.score); return 1; }),
    zrem: vi.fn(async (k: string, m: string) => (zset.delete(zs(k) + m) ? 1 : 0)),
    zremrangebyscore: vi.fn(async () => 0),
    zrange: vi.fn(async (k: string, min: number) => [...zset].filter(([m, s]) => m.startsWith(zs(k)) && s >= min).map(([m]) => m.slice(zs(k).length))),
  };
  return { kv, hashes, zset, redisMock };
});
vi.mock("./redis", () => ({ redis: redisMock }));

import {
  lerEntregaDesde,
  lerResumoEntrega,
  registrarAparelhoDoCliente,
  registrarAtualizacaoDeEntrega,
  registrarEnvioParaEntrega,
} from "./entregaWhatsapp";

const AGORA = Date.parse("2027-01-01T22:00:00Z");
const MIN = 60_000;
const entregue = (id: string, status = "DELIVERY_ACK") => ({ keyId: id, fromMe: true, status });

beforeEach(() => { kv.clear(); hashes.clear(); zset.clear(); });

describe("monitor de entrega do WhatsApp", () => {
  test("separa Android e iPhone e aponta o que não chegou", async () => {
    await registrarAparelhoDoCliente("5585999990001", "android");
    await registrarAparelhoDoCliente("5585999990002", "ios");
    await registrarEnvioParaEntrega("5585999990001", "3EB0A", AGORA - 20 * MIN);
    await registrarEnvioParaEntrega("5585999990002", "3EB0B", AGORA - 20 * MIN);
    await registrarEnvioParaEntrega("5585999990001", "3EB0C", AGORA - MIN);
    await registrarAtualizacaoDeEntrega(entregue("3EB0B"));

    const [hoje] = await lerResumoEntrega(1, AGORA);
    expect(hoje.porAparelho.android).toEqual({ enviadas: 2, entregues: 0, aguardando: 1, naoChegaram: 1 });
    expect(hoje.porAparelho.iphone).toEqual({ enviadas: 1, entregues: 1, aguardando: 0, naoChegaram: 0 });
  });

  test("reconhece o mesmo cliente com e sem nono dígito e com e sem 55", async () => {
    await registrarAparelhoDoCliente("558599990001", "android");
    await registrarEnvioParaEntrega("85999990001", "3EB0A", AGORA);
    expect((await lerResumoEntrega(1, AGORA))[0].porAparelho.android.enviadas).toBe(1);
  });

  test("entrega + leitura contam uma vez só", async () => {
    await registrarEnvioParaEntrega("5585999990001", "3EB0A", AGORA);
    await registrarAtualizacaoDeEntrega(entregue("3EB0A"));
    await registrarAtualizacaoDeEntrega(entregue("3EB0A", "READ"));
    expect((await lerResumoEntrega(1, AGORA))[0].porAparelho.desconhecido.entregues).toBe(1);
  });

  test("aviso de entrega que chega antes do registro do envio também conta", async () => {
    await registrarAtualizacaoDeEntrega(entregue("3EB0A"));
    await registrarEnvioParaEntrega("5585999990001", "3EB0A", AGORA);
    expect((await lerResumoEntrega(1, AGORA))[0].porAparelho.desconhecido).toMatchObject({ enviadas: 1, entregues: 1 });
  });

  test("um tique (SERVER_ACK), mensagem recebida e mensagem do celular da loja não contam", async () => {
    await registrarAtualizacaoDeEntrega(entregue("3EB0A", "SERVER_ACK"));
    await registrarAtualizacaoDeEntrega({ ...entregue("3EB0A"), fromMe: false });
    await registrarAtualizacaoDeEntrega(entregue("A5FFFF"));
    expect(kv.size).toBe(0);
  });

  test("falha só no Android acende a atenção, mesmo com iPhone ok", async () => {
    await registrarAparelhoDoCliente("5585999990001", "android");
    await registrarAparelhoDoCliente("5585999990002", "ios");
    for (let i = 0; i < 40; i++) {
      await registrarEnvioParaEntrega("5585999990002", `3EB0I${i}`, AGORA - 20 * MIN);
      await registrarAtualizacaoDeEntrega(entregue(`3EB0I${i}`));
    }
    expect((await lerResumoEntrega(1, AGORA))[0].situacao).toBe("ok");
    for (let i = 0; i < 5; i++) await registrarEnvioParaEntrega("5585999990001", `3EB0D${i}`, AGORA - 20 * MIN);
    expect((await lerResumoEntrega(1, AGORA))[0].situacao).toBe("atencao");
  });

  test("Redis fora do ar nunca quebra envio nem webhook", async () => {
    redisMock.get.mockRejectedValueOnce(new Error("x"));
    redisMock.set.mockRejectedValueOnce(new Error("x"));
    await expect(registrarEnvioParaEntrega("5585999990001", "3EB0A")).resolves.toBeUndefined();
    await expect(registrarAtualizacaoDeEntrega(entregue("3EB0A"))).resolves.toBeUndefined();
  });

  test("entrega recente: só conta desde o horário pedido e ignora quem ainda está a caminho", async () => {
    await registrarAparelhoDoCliente("5599911112222", "android");
    for (const [id, min] of [["3EB0A", 90], ["3EB0B", 40], ["3EB0C", 30], ["3EB0D", 2], ["3EB0E", 1]] as const) {
      await registrarEnvioParaEntrega("5599911112222", id, AGORA - min * MIN);
    }
    await registrarAtualizacaoDeEntrega([entregue("3EB0B"), entregue("3EB0E")]);
    expect((await lerEntregaDesde(AGORA - 60 * MIN, AGORA)).android).toEqual({ chegaram: 2, total: 3 });
  });
});
