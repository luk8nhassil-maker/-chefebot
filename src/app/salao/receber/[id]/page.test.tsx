// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { replaceMock, router } = vi.hoisted(() => {
  const replaceMock = vi.fn(); return { replaceMock, router: { replace: replaceMock } };
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "comanda_1" }),
  useRouter: () => router,
}));

import ReceberContaSalaoPage from "./page";

function jsonRes(status: number, body: unknown) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body } as Response);
}

let fechamentoBody: Record<string, unknown> | null = null;

async function mockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = (init?.method || "GET").toUpperCase();

  if (url === "/api/salao/comandas/comanda_1/pagamento" && method === "GET") {
    return jsonRes(200, {
      ok: true,
      comanda: {
        id: "comanda_1",
        numero: 1,
        cliente: "TESTE SALÃO",
        conta: { status: "conta_solicitada" },
        totalAtivoCentavos: 6600,
      },
    });
  }

  if (url === "/api/cardapio" && method === "GET") {
    return jsonRes(200, { payments: ["Pix", "Dinheiro", "Cartão"] });
  }

  if (url === "/api/salao/comandas/comanda_1/pagamento" && method === "POST") {
    fechamentoBody = init?.body ? JSON.parse(String(init.body)) : null;
    return jsonRes(200, { ok: true, estado: { status: "fechada" }, deduplicado: false });
  }

  return jsonRes(404, { ok: false });
}

beforeEach(() => {
  sessionStorage.clear();
  fechamentoBody = null;
  replaceMock.mockReset();
  vi.stubGlobal("fetch", vi.fn(mockFetch));
  vi.stubGlobal("crypto", { randomUUID: () => "terminal_salao_1234567890" });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Salão — receber pagamento no terminal", () => {
  it("mostra somente as formas oficiais, confirma no mesmo celular e fecha a mesa", async () => {
    const user = userEvent.setup();
    render(<ReceberContaSalaoPage />);

    expect(await screen.findByText("TESTE SALÃO")).toBeTruthy();
    expect(screen.getAllByText(/R\$\s*66,00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("radio", { name: "Pix" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Dinheiro" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Cartão" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Vale inventado" })).toBeNull();

    await user.click(screen.getByRole("radio", { name: "Cartão" }));
    await user.click(screen.getByRole("button", { name: /Receber.*66,00.*fechar comanda/i }));

    await waitFor(() => expect(screen.getByText("Pagamento confirmado")).toBeTruthy());
    expect(fechamentoBody).toMatchObject({
      requestId: "terminal_salao_1234567890",
      totalEsperadoCentavos: 6600,
      pagamento: "Cartão",
    });
  });

  it("não oferece fechamento quando a conta ainda não foi solicitada", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || "GET").toUpperCase();
      if (url === "/api/salao/comandas/comanda_1/pagamento" && method === "GET") {
        return jsonRes(200, {
          ok: true,
          comanda: { id: "comanda_1", numero: 1, cliente: "TESTE SALÃO", conta: { status: "aberta" }, totalAtivoCentavos: 6600 },
        });
      }
      if (url === "/api/cardapio" && method === "GET") return jsonRes(200, { payments: ["Cartão"] });
      return jsonRes(404, { ok: false });
    }));

    render(<ReceberContaSalaoPage />);
    expect(await screen.findByText("Peça a conta antes de receber o pagamento.")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Cartão" })).toBeDisabled();
  });
});
it("depois de recarregar, retoma o pagamento do servidor sem permitir escolher outro", async () => {
  let status = "fechando";
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      fechamentoBody = JSON.parse(String(init.body));
      status = "fechada";
      return jsonRes(200, { ok: true, estado: { status } });
    }
    return jsonRes(200, { ok: true, comanda: {
      id: "comanda_1", numero: 1, cliente: "TESTE SALÃO", conta: { status }, totalAtivoCentavos: 6600,
    } });
  });
  vi.stubGlobal("fetch", fetchMock);

  const user = userEvent.setup();
  const previa = render(<ReceberContaSalaoPage />);
  expect(await screen.findByRole("button", { name: "Retomar fechamento" })).toBeEnabled();
  previa.unmount();
  const retomada = render(<ReceberContaSalaoPage />);
  const botao = await screen.findByRole("button", { name: "Retomar fechamento" });
  expect(screen.queryByRole("radio")).toBeNull();
  await user.click(botao);
  expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
  expect(fechamentoBody).toEqual({ retomar: true });

  retomada.unmount();
  render(<ReceberContaSalaoPage />);
  expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
  expect(fetchMock.mock.calls.filter(([, args]) => args?.method === "POST")).toHaveLength(1);
});

it("não assume 200 incompleto e reaproveita o identificador após recarregar", async () => {
  const idGenerator = vi.fn()
    .mockReturnValueOnce("terminal_salao_original_1234")
    .mockReturnValue("terminal_salao_outro_id_1234");
  vi.stubGlobal("crypto", { randomUUID: idGenerator });
  const bodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      bodies.push(JSON.parse(String(init.body)));
      return jsonRes(200, bodies.length === 1 ? {} : { ok: true, estado: { status: "fechada" } });
    }
    return mockFetch(input, init);
  }));
  const user = userEvent.setup();
  const primeiro = render(<ReceberContaSalaoPage />);
  await user.click(await screen.findByRole("radio", { name: "Cartão" }));
  await user.click(screen.getByRole("button", { name: /Receber.*fechar comanda/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível confirmar o fechamento");
  expect(screen.queryByText("Pagamento confirmado")).toBeNull();
  primeiro.unmount();

  render(<ReceberContaSalaoPage />);
  await user.click(await screen.findByRole("radio", { name: "Cartão" }));
  await user.click(screen.getByRole("button", { name: /Receber.*fechar comanda/i }));
  expect(await screen.findByText("Pagamento confirmado")).toBeTruthy();
  expect(bodies).toHaveLength(2);
  expect(bodies[1].requestId).toBe(bodies[0].requestId);
  expect(idGenerator).toHaveBeenCalledTimes(1);
  expect(sessionStorage.length).toBe(0);
});
