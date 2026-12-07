// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CaixaSalaoPage from "./page";

const conta = { id: "teste-1", numero: 1, cliente: "Cliente fictício", totalAtivoCentavos: 5500 };
const endpoint = "/api/salao/caixa/teste-1/fechar";
const key = "chefebot:salao:fechamento:v1:teste-1";

const resposta = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("caixa retoma conta em andamento sem selecionar outro método", async () => {
  let status = "fechando";
  const envio: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/salao/operacao") return resposta({ ok: true, comandas: status === "fechada" ? [] : [{ ...conta, conta: { status } }] });
    if (url === "/api/cardapio") return resposta({ payments: ["Pix"] });
    if (url === endpoint && init?.method === "POST") {
      envio.push(JSON.parse(String(init.body)));
      status = "fechada";
      return resposta({ ok: true, estado: { status } });
    }
    throw new Error("fetch inesperado");
  }));
  render(<CaixaSalaoPage />);
  const user = userEvent.setup();
  const botao = await screen.findByRole("button", { name: "Retomar fechamento" });
  expect(screen.queryByRole("combobox")).toBeNull();
  await user.click(botao);
  expect(await screen.findByText("Pagamento confirmado. A conta foi fechada.")).toBeTruthy();
  expect(envio).toEqual([{ retomar: true }]);
});

it("na recarga confirma recibo apenas por consulta, sem reenviar registro", async () => {
  sessionStorage.setItem(key, "checkout_salao_original_12345");
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/salao/operacao") return resposta({ ok: true, comandas: [] });
    if (url === "/api/cardapio") return resposta({ payments: ["Pix"] });
    if (url === endpoint && !init?.method) return resposta({ ok: true, comanda: { ...conta, conta: { status: "fechada" } } });
    throw new Error("fetch inesperado");
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<CaixaSalaoPage />);
  expect(await screen.findByText("Pagamento confirmado. A conta foi fechada.")).toBeTruthy();
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});
