import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  buscar: vi.fn(), sessao: vi.fn(), admin: vi.fn(), get: vi.fn(),
  adquirirEdicao: vi.fn(), liberarEdicao: vi.fn(), adquirirPedidos: vi.fn(),
  liberarPedidos: vi.fn(), persistir: vi.fn(),
}));
vi.mock("@/lib/comandas", () => ({ buscarComanda: m.buscar, comRodadasNormalizadas: (c: unknown) => c }));
vi.mock("@/lib/salaoAuth", () => ({ lerSessaoSalao: m.sessao }));
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: m.admin }));
vi.mock("@/lib/redis", () => ({ redis: { get: m.get } }));
vi.mock("@/lib/pedidoEdicao", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/pedidoEdicao")>(),
  adquirirMutexEdicao: m.adquirirEdicao, liberarMutexEdicao: m.liberarEdicao,
}));
vi.mock("@/lib/pedidosConcorrencia", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/pedidosConcorrencia")>(),
  adquirirMutexPedidos: m.adquirirPedidos, liberarMutexPedidos: m.liberarPedidos,
}));
vi.mock("@/lib/salaoCozinhaFence.server", () => ({ persistirStatusCozinhaSalao: m.persistir }));

import { POST } from "./route";

const origem = "https://chefedapizza.com.br";
const url = origem + "/api/salao/comandas/c1/rodadas/r1/cozinha";
const ctx = { params: Promise.resolve({ id: "c1", rodadaId: "r1" }) };
const post = (origin = origem) => new NextRequest(url, { method: "POST", headers: { origin } });
const pedido = { id: "p1", status: "novo", tipoEntrega: "dine_in", pagamento: "Comanda em aberto", revision: 4 };

beforeEach(() => {
  vi.resetAllMocks();
  m.sessao.mockResolvedValue({ tipo: "salao" });
  m.buscar.mockResolvedValue({ status: "enviada", rodadas: [{ id: "r1", status: "enviada", pedidoId: "p1" }] });
  m.get.mockResolvedValue([pedido, { ...pedido, id: "outro" }]);
  m.adquirirEdicao.mockResolvedValue("edicao");
  m.adquirirPedidos.mockResolvedValue("global");
  m.persistir.mockResolvedValue({ ok: true, podeImprimir: false });
});
afterEach(() => vi.unstubAllEnvs());

describe("confirmação de ida à cozinha", () => {
  it("move só a rodada vinculada e não aciona WhatsApp nem impressão automática do Atendimento", async () => {
    const r = await POST(post(), ctx);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, status: "em_preparo", deduplicado: false });
    expect(m.adquirirEdicao).toHaveBeenCalledExactlyOnceWith("p1");
    expect(m.persistir).toHaveBeenCalledExactlyOnceWith({
      pedidos: [expect.objectContaining({ ...pedido, status: "em_preparo", statusAtualizadoEm: expect.any(String),
        preparoIniciadoEm: expect.any(String), horarioInicio: expect.any(String) }), { ...pedido, id: "outro" }],
      pedidoId: "p1", statusAnterior: "novo", revisaoAnterior: 4, tokenGlobal: "global",
      tokenEdicao: "edicao", solicitarImpressao: false,
    });
    expect(m.liberarPedidos).toHaveBeenCalledExactlyOnceWith("global");
    expect(m.liberarEdicao).toHaveBeenCalledExactlyOnceWith("p1", "edicao");
  });

  it.each(["em_preparo", "saiu_entrega", "entregue"])("não volta a etapa nem repete a escrita se já está %s", async status => {
    m.get.mockResolvedValue([{ ...pedido, status, pagamento: "Cartão" }]);
    expect(await (await POST(post(), ctx)).json()).toEqual({ ok: true, status, deduplicado: true });
    expect(m.persistir).not.toHaveBeenCalled();
  });

  it("nega outro local, sessão ausente, preview e rodada não vinculada sem tocar pedidos", async () => {
    expect((await POST(post("https://outro.invalid"), ctx)).status).toBe(403);
    m.sessao.mockResolvedValueOnce(null);
    expect((await POST(post(), ctx)).status).toBe(401);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await POST(post(), ctx)).status).toBe(403);
    vi.unstubAllEnvs();
    m.buscar.mockResolvedValueOnce({ rodadas: [{ id: "r2", status: "enviada", pedidoId: "p1" }] });
    expect((await POST(post(), ctx)).status).toBe(404);
    expect(m.adquirirEdicao).not.toHaveBeenCalled();
    expect(m.persistir).not.toHaveBeenCalled();
  });

  it("permite equipe autenticada mesmo sem cookie separado do Salão", async () => {
    m.sessao.mockResolvedValue(null);
    m.admin.mockResolvedValue({ role: "atendente" });
    expect((await POST(post(), ctx)).status).toBe(200);
  });

  it("protege contra edição ativa, cancelado, pedido de outro canal e fence perdido", async () => {
    m.get.mockResolvedValueOnce([{ ...pedido, editStatus: "editing", editExpiresAt: new Date(Date.now() + 30000).toISOString() }])
      .mockResolvedValueOnce([{ ...pedido, status: "cancelado" }])
      .mockResolvedValueOnce([{ ...pedido, tipoEntrega: "delivery" }]);
    expect((await POST(post(), ctx)).status).toBe(409);
    expect((await POST(post(), ctx)).status).toBe(409);
    expect((await POST(post(), ctx)).status).toBe(404);
    expect(m.persistir).not.toHaveBeenCalled();
    m.persistir.mockResolvedValueOnce({ ok: false });
    expect((await POST(post(), ctx)).status).toBe(409);
    expect(m.liberarPedidos).toHaveBeenCalledTimes(4);
    expect(m.liberarEdicao).toHaveBeenCalledTimes(4);
  });
});
