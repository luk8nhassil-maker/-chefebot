import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { store, redisMock, authMock, clienteAuthMock, clienteMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  return {
    store,
    redisMock: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (opts?.nx && store.has(key)) return null;
        store.set(key, value);
        return "OK";
      }),
    },
    authMock: vi.fn(),
    clienteAuthMock: vi.fn(),
    clienteMock: vi.fn(),
  };
});

vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/entregadorAuth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/entregadorAuth")>();
  return { ...actual, autenticarEntregador: authMock };
});

vi.mock("@/lib/clienteAuth", () => ({ CLIENTE_COOKIE: "cliente-token", lerSessaoCliente: clienteAuthMock }));
vi.mock("@/lib/clientes", () => ({ buscarClientePorId: clienteMock }));

import { GET, POST } from "./route";
import { gravarDestinoConfirmado } from "@/lib/destinoEntrega.server";
import { emitirAcessoGpsPedido } from "@/lib/acessoGpsPedido.server";

const authA = {
  entregador: { id: "ent-a", nome: "A", telefone: "86999990000", ativo: true },
  sessao: { entregadorId: "ent-a", nome: "A", tipo: "entregador", issuedAt: 1, expiresAt: 2 },
};

function postRequest(body: unknown) {
  return new NextRequest("https://x.test/api/localizacao", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessaoGpsId: "rota-a", ...body as object }),
  });
}

function seedAutorizado(statusFila = "em_rota", entregadorId = "ent-a") {
  store.set("entregador:pedidos:ent-a", [{ pedidoId: "ped-1", status: statusFila }]);
  store.set("pedidos", [{ id: "ped-1", status: "saiu_entrega", tipoEntrega:"delivery", statusToken:"token-pedido-correto", clienteId:"cliente-a", entregador: { id: entregadorId } }]);
  store.set("entregador:rota-gps-ativa:ent-a", { pedidoId:"ped-1", iniciouEm:Date.now()-1000, sessaoId:"rota-a" });
}

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  authMock.mockResolvedValue(authA);
  clienteAuthMock.mockResolvedValue(null);
  clienteMock.mockResolvedValue(null);
});

describe("POST /api/localizacao", () => {
  it("sem sessão retorna 401 e não escreve", async () => {
    authMock.mockResolvedValue(null);
    expect((await POST(postRequest({ pedidoId: "ped-1", lat: -6, lng: -44 }))).status).toBe(401);
    expect(redisMock.set).not.toHaveBeenCalled();
  });

  it("entregadorId do body é ignorado e a sessão assina a localização", async () => {
    seedAutorizado();
    const res = await POST(postRequest({ pedidoId: "ped-1", entregadorId: "ent-b", lat: -6.1, lng: -44.2 }));
    expect(res.status).toBe(200);
    expect(store.get("loc:ped-1")).toMatchObject({ entregadorId: "ent-a", lat: -6.1, lng: -44.2 });
  });

  it("não atualiza pedido alheio e não cria rate/localização", async () => {
    seedAutorizado("em_rota", "ent-b");
    expect((await POST(postRequest({ pedidoId: "ped-1", lat: -6, lng: -44 }))).status).toBe(403);
    expect(redisMock.set).not.toHaveBeenCalled();
  });

  it.each([
    ["string", "-6", -44],
    ["NaN", Number.NaN, -44],
    ["Infinity", Number.POSITIVE_INFINITY, -44],
    ["latitude", 91, -44],
    ["longitude", -6, 181],
  ])("rejeita coordenada inválida: %s", async (_caso, lat, lng) => {
    expect((await POST(postRequest({ pedidoId: "ped-1", lat, lng }))).status).toBe(400);
    expect(redisMock.set).not.toHaveBeenCalled();
  });

  it("GPS impreciso ou atrasado não substitui o último ponto confiável", async () => {
    seedAutorizado();
    const pos = { pedidoId: "ped-1", lat: -6, lng: -44, accuracy: 35, timestamp: Date.now() };
    expect((await POST(postRequest(pos))).status).toBe(200);
    const anterior = store.get("loc:ped-1");
    expect((await POST(postRequest({ ...pos, accuracy: 1000 }))).status).toBe(400);
    expect((await POST(postRequest({ ...pos, timestamp: Date.now() - 11_000 }))).status).toBe(400);
    expect(store.get("loc:ped-1")).toEqual(anterior);
  });
  it("limita frequência sem sobrescrever a localização anterior", async () => {
    seedAutorizado();
    expect((await POST(postRequest({ pedidoId: "ped-1", lat: -6, lng: -44 }))).status).toBe(200);
    const anterior = store.get("loc:ped-1");
    expect((await POST(postRequest({ pedidoId: "ped-1", lat: -7, lng: -45 }))).status).toBe(429);
    expect(store.get("loc:ped-1")).toEqual(anterior);
  });
});

function leitura(headers?: Record<string, string>) {
  return GET(new NextRequest("https://x.test/api/localizacao?pedidoId=ped-1", { headers }));
}
function amostra(timestamp = Date.now(), entregadorId = "ent-a") {
  store.set("loc:ped-1", { entregadorId, pedidoId: "ped-1", lat: -6, lng: -44, timestamp, sessaoGpsId: "rota-a" });
}

describe("GET /api/localizacao", () => {
  it("sem credencial não consulta dados e não revela localização", async () => {
    seedAutorizado(); amostra();
    const res = await leitura();
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(redisMock.get).not.toHaveBeenCalled();
  });

  it("com o token do próprio pedido revela só a amostra recente autorizada", async () => {
    seedAutorizado(); const agora = Date.now(); amostra(agora);
    const res = await leitura({ "x-chefe-pedido": "token-pedido-correto" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ pedidoId: "ped-1", lat: -6, lng: -44, timestamp: agora });
  });

  it("entrega o pino apenas no próprio mapa autorizado e se o endereço não mudou", async () => {
    seedAutorizado(); amostra();
    const p = { ...((store.get("pedidos") as object[])[0]), id:"ped-1", tipoEntrega:"delivery", endereco:"Rua fictícia, 11", status:"saiu_entrega" };
    store.set("pedidos", [p]);
    await gravarDestinoConfirmado(p, { lat:-4.21, lng:-44.45 });
    const h = { "x-chefe-pedido": "token-pedido-correto" };
    expect(await (await leitura(h)).json()).toMatchObject({ destino: { lat:-4.21, lng:-44.45 } });
    expect((await leitura({ "x-chefe-pedido": "outro" })).status).toBe(404);
    store.set("pedidos", [{...p, endereco:"Outra rua fictícia, 22"}]);
    expect(await (await leitura(h)).json()).not.toHaveProperty("destino");
  });

  it("token alheio ou passado como query nunca libera GPS", async () => {
    seedAutorizado(); amostra();
    expect((await leitura({ "x-chefe-pedido": "token-alheio" })).status).toBe(404);
    expect((await GET(new NextRequest("https://x.test/api/localizacao?pedidoId=ped-1&token=token-pedido-correto"))).status).toBe(404);
  });

  it("sessão só lê o pedido pertencente ao cliente verificado", async () => {
    seedAutorizado(); amostra();
    clienteAuthMock.mockResolvedValue({ clienteId: "cliente-verificado" });
    const h = { authorization: "Bearer sessao-valida" };
    clienteMock.mockResolvedValue({ clienteId: "cliente-verificado", telefone: "98999999999" });
    expect((await leitura(h)).status).toBe(404);
    clienteMock.mockResolvedValue({ clienteId: "cliente-a", telefone: "98999999999" });
    expect((await leitura(h)).status).toBe(200);
  });

  it("link de WhatsApp é somente para este pedido e entregador, e expira", async () => {
    const antes = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "qa-isolado-sem-acesso-real";
    try {
      seedAutorizado(); amostra();
      const certo = emitirAcessoGpsPedido("ped-1", "ent-a")!;
      const outra = emitirAcessoGpsPedido("outro", "ent-a")!;
      const reatribuido = emitirAcessoGpsPedido("ped-1", "ent-b")!;
      const expirado = emitirAcessoGpsPedido("ped-1", "ent-a", Date.now() - 7*3600_000)!;
      expect((await leitura({ "x-chefe-rota": certo })).status).toBe(200);
      for (const token of [outra, reatribuido, expirado]) {
        expect((await leitura({ "x-chefe-rota": token })).status).toBe(404);
      }
    } finally {
      if (antes === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = antes;
    }
  });

  it.each(["entregue", "cancelado", "em_preparo"])("encerra visualização em %s", async status => {
    seedAutorizado(); amostra();
    store.set("pedidos", [{ id: "ped-1", status, statusToken:"token-pedido-correto", entregador:{id:"ent-a"} }]);
    expect((await leitura({ "x-chefe-pedido": "token-pedido-correto" })).status).toBe(404);
  });

  it("só avisa falta de leitura recente na rota ativa e com autorização atual", async () => {
    seedAutorizado();
    const h = { "x-chefe-pedido": "token-pedido-correto" };
    const res = await leitura(h);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "SEM_LEITURA_RECENTE", desde: expect.any(Number) });
    expect(await (await leitura({ "x-chefe-pedido": "token-antigo" })).json()).not.toHaveProperty("code");
    store.set("pedidos", [{ id: "ped-1", status: "cancelado", statusToken: "token-pedido-correto", entregador: { id: "ent-a" } }]);
    expect(await (await leitura(h)).json()).not.toHaveProperty("code");
  });
  it("GPS antigo, amostra de outro entregador ou de outra rodada ficam ocultos", async () => {
    seedAutorizado();
    const h = { "x-chefe-pedido": "token-pedido-correto" };
    amostra(Date.now()-90_000); expect((await leitura(h)).status).toBe(404);
    amostra(Date.now(), "ent-b"); expect((await leitura(h)).status).toBe(404);
    amostra();
    store.set("entregador:rota-gps-ativa:ent-a", { pedidoId:"ped-2", iniciouEm:Date.now(), sessaoId:"rota-b" });
    expect((await leitura(h)).status).toBe(404);
    expect((await POST(postRequest({ pedidoId:"ped-1", lat:-6, lng:-44 }))).status).toBe(409);
  });

  it("retomar a mesma entrega exige uma amostra da nova sessão", async () => {
    seedAutorizado(); amostra();
    store.set("entregador:rota-gps-ativa:ent-a", { pedidoId:"ped-1", iniciouEm:Date.now()-1000, sessaoId:"rota-nova" });
    expect((await leitura({ "x-chefe-pedido": "token-pedido-correto" })).status).toBe(404);
    expect((await POST(postRequest({ pedidoId:"ped-1", lat:-6, lng:-44 }))).status).toBe(409);
    expect((await POST(postRequest({ pedidoId:"ped-1", lat:-6, lng:-44, sessaoGpsId:"rota-nova" }))).status).toBe(200);
    expect((await leitura({ "x-chefe-pedido": "token-pedido-correto" })).status).toBe(200);
  });

  it("sem o aceite do motoboy não exibe mapa mesmo com o status do painel em saída", async () => {
    seedAutorizado("pendente"); amostra();
    expect((await leitura({ "x-chefe-pedido": "token-pedido-correto" })).status).toBe(404);
  });
});

describe("GET /api/localizacao — saiu sem motoboy", () => {
  const pedido = { id: "ped-1", status: "saiu_entrega", tipoEntrega: "delivery", statusToken: "token-certo", endereco: "Rua Teste, 10", bairro: "Centro" };
  const abrir = (token = "token-certo") => GET(new NextRequest("https://x.test/api/localizacao?pedidoId=ped-1", { headers: { "x-chefe-pedido": token } }));
  const ponto = { enderecoLat: -4.2105, enderecoLng: -44.452 };

  it("mostra a rota da pizzaria até a casa confirmada, marcada como sem motoboy", async () => {
    store.set("pedidos", [pedido]); store.set("config:pizzaria", ponto);
    await gravarDestinoConfirmado(pedido, { lat: -4.2025, lng: -44.4435 });
    const res = await abrir();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ lat: -4.2105, lng: -44.452, destino: { lat: -4.2025, lng: -44.4435 }, rotaSemMotoboy: true });
    expect((await abrir("token-errado")).status).toBe(404);
  });

  it("sem ponto da pizzaria ou sem casa confirmada não inventa rota", async () => {
    store.set("pedidos", [pedido]); store.set("config:pizzaria", ponto);
    expect((await abrir()).status).toBe(404);
    await gravarDestinoConfirmado(pedido, { lat: -4.2025, lng: -44.4435 });
    store.set("config:pizzaria", {});
    expect((await abrir()).status).toBe(404);
  });
});
