import { afterEach, describe, expect, it, vi } from "vitest";

const { fechar, pedir, reabrir, servir } = vi.hoisted(() => ({
  fechar: vi.fn(), pedir: vi.fn(), reabrir: vi.fn(), servir: vi.fn(),
}));

vi.mock("@/lib/salaoAuth", () => ({ lerSessaoSalao: vi.fn(async () => ({ tipo: "salao" })) }));
vi.mock("@/lib/sessaoAdministrativa", () => ({
  lerSessaoAdministrativa: vi.fn(async () => ({ role: "atendente", username: "teste" })),
}));
vi.mock("@/lib/salaoConta.server", () => ({
  fecharContaSalao: fechar, solicitarContaSalao: pedir, reabrirAtendimentoSalao: reabrir, marcarEnvioServidoSalao: servir,
}));

import { POST as abrirConta } from "./comandas/[id]/conta/route";
import { POST as fecharComanda } from "./comandas/[id]/fechar/route";
import { POST as registrarPagamento } from "./comandas/[id]/pagamento/route";
import { POST as fecharCaixa } from "./caixa/[id]/fechar/route";
import { POST as marcarServido } from "./comandas/[id]/envios/[pedidoId]/servir/route";

afterEach(() => vi.unstubAllEnvs());

describe("operação do Salão em preview", () => {
  it.each([abrirConta, fecharComanda, registrarPagamento, fecharCaixa, marcarServido])(
    "nega ação operacional antes de qualquer gravação, mesmo em sessão de teste válida",
    async (acao) => {
      vi.stubEnv("VERCEL_ENV", "preview");
      const req = { json: async () => ({ acao: "solicitar", requestId: "terminal_salao_1234567890" }) } as never;
      const response = await acao(req, { params: Promise.resolve({ id: "comanda-ficticia", pedidoId: "pedido-ficticio" }) });
      expect(response.status).toBe(403);
      for (const port of [fechar, pedir, reabrir, servir]) expect(port).not.toHaveBeenCalled();
    },
  );
});
