import { beforeEach, describe, expect, it, vi } from "vitest";

const { lerSalaoMock, fecharContaMock, resumoMock } = vi.hoisted(() => ({
  lerSalaoMock: vi.fn(),
  fecharContaMock: vi.fn(),
  resumoMock: vi.fn(),
}));

vi.mock("@/lib/salaoAuth", () => ({ lerSessaoSalao: lerSalaoMock }));
vi.mock("@/lib/salaoConta.server", () => ({ fecharContaSalao: fecharContaMock, resumoOperacionalComanda: resumoMock }));

import { GET, POST } from "./route";

const PARAMS = { params: Promise.resolve({ id: "comanda_1" }) };
const REQUEST_ID = "terminal_salao_1234567890";

function req(body: Record<string, unknown> = {
  requestId: REQUEST_ID,
  totalEsperadoCentavos: 6600,
  pagamento: "Cartão",
}) {
  return {
    json: async () => body,
    cookies: { get: () => undefined },
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  lerSalaoMock.mockResolvedValue(null);
  fecharContaMock.mockResolvedValue({
    ok: true,
    estado: { comandaId: "comanda_1", status: "fechada" },
    deduplicado: false,
  });
});

describe("POST /api/salao/comandas/[id]/pagamento", () => {
  it("bloqueia sem sessão do Salão", async () => {
    const res = await POST(req(), PARAMS);
    expect(res.status).toBe(401);
    expect(fecharContaMock).not.toHaveBeenCalled();
  });

  it("usa o mesmo fechamento seguro com responsável do terminal", async () => {
    lerSalaoMock.mockResolvedValue({ tipo: "salao" });

    const res = await POST(req(), PARAMS);
    expect(res.status).toBe(200);
    expect(fecharContaMock).toHaveBeenCalledTimes(1);
    expect(fecharContaMock).toHaveBeenCalledWith({
      comandaId: "comanda_1",
      responsavel: "Terminal do salão",
      requestId: REQUEST_ID,
      totalEsperadoCentavos: 6600,
      pagamento: "Cartão",
      troco: undefined,
      valorPix: undefined,
      valorDinheiro: undefined,
    });
  });

  it("não chega ao motor financeiro com requestId inválido", async () => {
    lerSalaoMock.mockResolvedValue({ tipo: "salao" });

    const res = await POST(req({ requestId: "curto", totalEsperadoCentavos: 6600, pagamento: "Cartão" }), PARAMS);
    expect(res.status).toBe(400);
    expect(fecharContaMock).not.toHaveBeenCalled();
  });

  it("propaga rejeição do fechamento central sem transformar em sucesso", async () => {
    lerSalaoMock.mockResolvedValue({ tipo: "salao" });
    fecharContaMock.mockResolvedValue({ ok: false, status: 409, error: "A conta ainda não pode ser fechada." });

    const res = await POST(req(), PARAMS);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, error: "A conta ainda não pode ser fechada." });
  });
});

it("não lê recibo sem sessão, nem permite retomar", async () => {
  expect((await GET(req(), PARAMS)).status).toBe(401);
  expect((await POST(req({ retomar: true }), PARAMS)).status).toBe(401);
  expect(resumoMock).not.toHaveBeenCalled();
  expect(fecharContaMock).not.toHaveBeenCalled();
});

it("não aceita valores do navegador no caminho de retomada", async () => {
  lerSalaoMock.mockResolvedValue({ tipo: "salao" });
  const res = await POST(req({ retomar: true, pagamento: "Inventado", totalEsperadoCentavos: 1 }), PARAMS);
  expect(res.status).toBe(200);
  expect(fecharContaMock).toHaveBeenCalledWith({
    comandaId: "comanda_1", responsavel: "Terminal do salão", retomar: true,
  });
});

it("lê somente o resumo da conta fechada, sem expor o identificador", async () => {
  lerSalaoMock.mockResolvedValue({ tipo: "salao" });
  resumoMock.mockResolvedValue({
    comanda: { id: "comanda_1", numero: 1 }, conta: { status: "fechada", fechamentoRequestId: REQUEST_ID }, totalAtivoCentavos: 6600,
  });
  const res = await GET(req(), PARAMS);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toMatchObject({ ok: true, comanda: { id: "comanda_1", conta: { status: "fechada" } } });
  expect(resumoMock).toHaveBeenCalledWith("comanda_1");
});
