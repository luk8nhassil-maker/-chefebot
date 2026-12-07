import { beforeEach, expect, it, vi } from "vitest";

const { sessao, fechar, resumo } = vi.hoisted(() => ({ sessao: vi.fn(), fechar: vi.fn(), resumo: vi.fn() }));
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: sessao }));
vi.mock("@/lib/salaoConta.server", () => ({ fecharContaSalao: fechar, resumoOperacionalComanda: resumo }));
import { GET, POST } from "./route";

const params = { params: Promise.resolve({ id: "teste-1" }) };
const req = { json: async () => ({ retomar: true, pagamento: "não usar" }) } as never;

beforeEach(() => { vi.resetAllMocks(); });

it("caixa bloqueia sessão sem acesso antes de ler ou retomar", async () => {
  sessao.mockResolvedValue({ role: "entregador" });
  expect((await GET(req, params)).status).toBe(401);
  expect((await POST(req, params)).status).toBe(401);
  expect(fechar).not.toHaveBeenCalled();
  expect(resumo).not.toHaveBeenCalled();
});

it("caixa autorizado retoma sem usar os novos valores", async () => {
  sessao.mockResolvedValue({ role: "atendente", nome: "Operador teste" });
  fechar.mockResolvedValue({ ok: true, estado: { status: "fechada" } });
  expect((await POST(req, params)).status).toBe(200);
  expect(fechar).toHaveBeenCalledWith({ comandaId: "teste-1", responsavel: "Operador teste", retomar: true });
});

it("recibo fechado não divulga cliente, mesa, pagamento ou chave ao consultar", async () => {
  sessao.mockResolvedValue({ role: "atendente" });
  resumo.mockResolvedValue({
    comanda: { id: "teste-1", numero: 5, cliente: "Cliente teste", mesa: "8" },
    conta: { status: "fechada", pagamento: "Pix", fechamentoRequestId: "checkout_salao_original_12345" }, totalAtivoCentavos: 5500,
  });
  const res = await GET(req, params);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, comanda: { id: "teste-1", numero: 5, conta: { status: "fechada" }, totalAtivoCentavos: 5500 } });
});
