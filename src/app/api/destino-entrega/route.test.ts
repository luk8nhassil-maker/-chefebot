import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => {
  const dados = new Map<string, unknown>();
  return {
    dados,
    redis: { get: vi.fn(async (k: string) => dados.get(k) ?? null), set: vi.fn(async (k: string, v: unknown) => { dados.set(k, v); return "OK"; }) },
    cliente: vi.fn(), sessao: vi.fn(), lock: vi.fn(async () => "lock-teste"), release: vi.fn(),
  };
});

vi.mock("@/lib/redis", () => ({ redis: mocks.redis }));
vi.mock("@/lib/clienteAuth", () => ({ CLIENTE_COOKIE: "cliente-token", lerSessaoCliente: mocks.sessao }));
vi.mock("@/lib/clientes", () => ({ buscarClientePorId: mocks.cliente }));
vi.mock("@/lib/pedidosConcorrencia", () => ({ adquirirMutexPedidos: mocks.lock, liberarMutexPedidos: mocks.release }));
import { GET, POST } from "./route";
import { lerDestinoConfirmado } from "@/lib/destinoEntrega.server";

const pedido = { id: "ped-teste", status: "novo", tipoEntrega: "delivery", endereco: "Rua fictícia, 7", bairro: "Centro", revision: 1, clienteId: "cliente-certo", statusToken: "token-pedido-certo" };
const body = { lat: -4.211, lng: -44.450, precisao: 10, confirmado: true };
const headers = { host: "x.test", origin: "https://x.test", "content-type": "application/json", "x-chefe-pedido": "token-pedido-certo" };
const req = (data: unknown = body, custom: Record<string, string> = {}) => new NextRequest("https://x.test/api/destino-entrega?pedidoId=ped-teste", { method: "POST", headers: { ...headers, ...custom }, body: JSON.stringify(data) });
const ler = (h: Record<string,string> = headers) => GET(new NextRequest("https://x.test/api/destino-entrega?pedidoId=ped-teste", { headers: h }));

beforeEach(() => {
  mocks.dados.clear(); vi.clearAllMocks();
  mocks.sessao.mockResolvedValue(null);
  mocks.cliente.mockResolvedValue(null);
  mocks.dados.set("pedidos", [pedido]);
});

describe("pino opcional, separado da venda e da telemetria", () => {
  it("não lê dados sem credencial; o link de rastreio não pode alterar o destino", async () => {
    expect((await ler({})).status).toBe(404);
    expect(mocks.redis.get).not.toHaveBeenCalled();
    expect((await POST(req(body, { "x-chefe-pedido": "alheio", "x-chefe-rota": "somente-leitura" }))).status).toBe(404);
    expect(mocks.redis.set).not.toHaveBeenCalled();
  });
  it("exige confirmação explícita, recorte mapeado e origem do site", async () => {
    for (const item of [{ ...body, confirmado: false }, { ...body, lat: 0 }, { ...body, precisao: 100 }]) {
      expect((await POST(req(item))).status).toBe(422);
    }
    expect((await POST(req(body, { origin: "https://outro.test" }))).status).toBe(404);
    expect(mocks.redis.set).not.toHaveBeenCalled();
  });
  it("não aceita pino de outro bairro nem altera taxa do pedido", async () => {
    expect((await POST(req({ ...body, lat:-4.22 }))).status).toBe(422);
    expect(mocks.redis.set).not.toHaveBeenCalled();
  });
  it("salva somente no próprio pedido e permite consultar sem devolver coordenadas", async () => {
    const r = await POST(req());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, confirmado: true });
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.redis.set).toHaveBeenCalledTimes(1);
    expect(mocks.redis.set).toHaveBeenCalledWith("destino-gps:pedido:ped-teste", expect.objectContaining({ lat: body.lat, lng: body.lng }), { ex: 21600 });
    expect(mocks.dados.get("pedidos")).toEqual([pedido]);
    expect(await (await ler()).json()).toEqual({ ok: true, confirmado: true });
  });
  it("aceita mapa marcado sem precisão de GPS e ainda valida bairro e autorização", async () => {
    const manual = { lat: body.lat, lng: body.lng, origem: "mapa", confirmado: true };
    expect((await POST(req({ ...manual, lat: -4.22 }))).status).toBe(422);
    expect((await POST(req(manual, { "x-chefe-pedido": "outro" }))).status).toBe(404);
    expect((await POST(req({ ...manual, precisao: 10 }))).status).toBe(422);
    expect(mocks.redis.set).not.toHaveBeenCalled();
    expect((await POST(req(manual))).status).toBe(200);
    expect(await lerDestinoConfirmado({ ...pedido, status: "saiu_entrega" })).toEqual({ lat: body.lat, lng: body.lng });
    expect(mocks.dados.get("pedidos")).toEqual([pedido]);
  });
  it("sessão de cliente diferente não salva o ponto", async () => {
    mocks.sessao.mockResolvedValue({ clienteId: "outro" });
    mocks.cliente.mockResolvedValue({ clienteId: "outro", telefone: "98999999999" });
    expect((await POST(req(body, { "x-chefe-pedido": "", authorization: "Bearer sessao" }))).status).toBe(404);
    expect(mocks.redis.set).not.toHaveBeenCalled();
  });
  it("cancelamento, edição e endereço diferente deixam o pino anterior inutilizável", async () => {
    await POST(req());
    expect(await lerDestinoConfirmado({ ...pedido, status: "saiu_entrega" })).toEqual({ lat: body.lat, lng: body.lng });
    for (const p of [{ ...pedido, status: "cancelado" }, { ...pedido, status: "entregue" }, { ...pedido, revision: 2 }, { ...pedido, endereco: "Outro endereço" }]) {
      expect(await lerDestinoConfirmado(p)).toBeNull();
    }
    mocks.dados.set("pedidos", [{ ...pedido, status: "saiu_entrega" }]);
    expect((await POST(req())).status).toBe(404);
  });
});
