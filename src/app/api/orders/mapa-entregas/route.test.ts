import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";

const { mget, get, set } = vi.hoisted(() => ({ mget: vi.fn(), get: vi.fn(), set: vi.fn() }));
vi.mock("@/lib/redis", () => ({ redis: { mget, get, set } }));

import { chaveRotaGpsAtiva } from "@/lib/acessoGpsPedido.server";
import { gravarDestinoConfirmado } from "@/lib/destinoEntrega.server";
import { CHAVE_REVISAO_PEDIDOS } from "@/lib/pedidosConcorrencia";
import { GET } from "./route";

const store = new Map<string, unknown>();
const segredo = "segredo-do-mapa-somente-teste";
const pino = { lat: -4.211, lng: -44.45 };
const pedido = { id: "pedido-mapa", cliente: "Nome-sigiloso", telefone: "Telefone-sigiloso",
  endereco: "Endereço-sigiloso", statusToken: "Token-sigiloso", tipoEntrega: "delivery",
  status: "em_preparo", setor: "Cozinha", entregador: { id: "rider-teste" } };

async function requisicao(role?: string, nomeCookie = "auth-token") {
  const cookie = role ? `${nomeCookie}=${await new SignJWT({ name: "Teste", role })
    .setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h")
    .sign(new TextEncoder().encode(segredo))}` : "";
  return new NextRequest("https://teste.local/api/orders/mapa-entregas?entregadorId=ignorado", {
    headers: { cookie },
  });
}

async function seed(estado = pedido.status, p = pedido) {
  const original = { ...p, status: estado };
  await gravarDestinoConfirmado(original, pino);
  store.set("pedidos", [original]);
  store.set(CHAVE_REVISAO_PEDIDOS, 10);
  return original;
}

function ativo(amostra?: object, rota?: object) {
  const hoje = Date.now();
  store.set("entregadores", [{ id: "rider-teste", ativo: true }]);
  store.set(chaveRotaGpsAtiva("rider-teste"), { pedidoId: pedido.id, iniciouEm: hoje - 60_000, sessaoId: "sessao-sigilosa", ...rota });
  store.set("entregador:pedidos:rider-teste", [{ pedidoId: pedido.id, status: "em_rota" }]);
  store.set(`loc:${pedido.id}`, { pedidoId: pedido.id, entregadorId: "rider-teste", lat: -4.212,
    lng: -44.45, sessaoGpsId: "sessao-sigilosa", timestamp: hoje - 1000, ...amostra });
}

beforeEach(() => {
  vi.stubEnv("CHEFE_MAPA_ATENDIMENTO", "1");
  vi.stubEnv("AUTH_SECRET", segredo);
  vi.clearAllMocks();
  store.clear();
  mget.mockImplementation(async (...keys: string[]) => keys.map(k => store.get(k) ?? null));
  get.mockImplementation(async (key: string) => store.get(key) ?? null);
  set.mockImplementation(async (key: string, data: unknown) => store.set(key, data));
});
afterEach(() => vi.unstubAllEnvs());

describe("mapa privado do atendimento", () => {
  it("começa desligado e não aceita cliente, motoboy, visitante nem JWT inválido", async () => {
    vi.stubEnv("CHEFE_MAPA_ATENDIMENTO", "");
    expect((await GET(await requisicao("atendente"))).status).toBe(404);
    vi.stubEnv("CHEFE_MAPA_ATENDIMENTO", "1");
    expect((await GET(await requisicao())).status).toBe(401);
    expect((await GET(await requisicao("cliente"))).status).toBe(401);
    expect((await GET(await requisicao("atendente", "entregador-token"))).status).toBe(401);
    expect((await GET(new NextRequest("https://teste.local", { headers: { cookie: "auth-token=invalido" } }))).status).toBe(401);
    expect(mget).not.toHaveBeenCalled();
  });

  it("só mostra destinos confirmados de delivery pendente sem dados do cliente", async () => {
    const original = await seed();
    const invisiveis = [
      { ...original, id: "nao-confirmado" },
      { ...original, id: "do-salao", tipoEntrega: "dine_in" },
      { ...original, id: "entregue", status: "entregue" },
      { ...original, id: "arquivado", isArchived: true },
      { ...original, id: "cancelando", cancelamentoSolicitado: true },
    ];
    store.set("pedidos", [original, ...invisiveis]);
    ativo();
    const r = await GET(await requisicao("atendente"));
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const json = await r.json();
    expect(json).toEqual({ ok: true, destinos: [{ pedidoId: pedido.id, destino: pino, estado: "pendente" }], semPino: ["nao-confirmado"], limitado: false });
    expect(JSON.stringify(json)).not.toMatch(/sigiloso|rider-teste/);
    expect(mget).toHaveBeenCalledTimes(2);
  });

  it("destaca rota atual e filtra a amostra em função da sessão e da idade", async () => {
    await seed("saiu_entrega");
    ativo();
    const primeiro = await (await GET(await requisicao("admin"))).json();
    expect(primeiro.destinos).toEqual([{ pedidoId: pedido.id, destino: pino, estado: "em_rota",
      localizacao: { lat: -4.212, lng: -44.45, timestamp: expect.any(Number) } }]);
    for (const amostra of [{ timestamp: Date.now() - 31_000 }, { sessaoGpsId: "sessao-antiga" }, { lat: Infinity }]) {
      ativo(amostra);
      const r = await (await GET(await requisicao("admin"))).json();
      expect(r.destinos[0]).toEqual({ pedidoId: pedido.id, destino: pino, estado: "em_rota" });
    }
    ativo({}, { pedidoId: "outro-pedido" });
    const trocado = await (await GET(await requisicao("admin"))).json();
    expect(trocado.destinos[0].estado).toBe("pendente");
    expect(trocado.destinos[0]).not.toHaveProperty("localizacao");
    ativo();
    store.set("entregadores", [{ id: "rider-teste", ativo: false }]);
    const inativo = await (await GET(await requisicao("admin"))).json();
    expect(inativo.destinos[0]).toEqual({ pedidoId: pedido.id, destino: pino, estado: "pendente" });
  });

  it("descarta uma foto de dados que mudou de revisão", async () => {
    await seed("saiu_entrega");
    ativo();
    mget.mockResolvedValueOnce([store.get("pedidos"), 9]);
    const r = await GET(await requisicao("admin"));
    expect(r.status).toBe(409);
    expect(await r.json()).not.toHaveProperty("destinos");
  });

  it("não inclui no mapa um pedido que saiu pelo endereço", async () => {
    await seed("saiu_entrega", { ...pedido, saidaSemPino: true } as typeof pedido);
    const r = await GET(await requisicao("atendente"));
    expect(await r.json()).toMatchObject({ ok:true, destinos:[], semPino:[] });
  });

  it("limita quantidade consultada por atualização", async () => {
    const pedidos = Array.from({ length: 27 }, (_, i) => ({ ...pedido, id: `pedido-${i}` }));
    store.set("pedidos", pedidos);
    for (const p of pedidos) await gravarDestinoConfirmado(p, pino);
    const r = await (await GET(await requisicao("atendente"))).json();
    expect(r.limitado).toBe(true);
    expect(r.destinos).toHaveLength(24);
    expect(get).toHaveBeenCalledTimes(24);
  });
});

