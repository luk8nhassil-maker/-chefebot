// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import ControleWhatsAppPedidos from "./ControleWhatsAppPedidos";

const resposta = (ok: boolean, dados: unknown) => ({ ok, json: async () => dados });
function configurar(...resultados: Array<ReturnType<typeof resposta> | Error>) {
  const fetchSimulado = vi.fn();
  for (const resultado of resultados) {
    if (resultado instanceof Error) fetchSimulado.mockRejectedValueOnce(resultado);
    else fetchSimulado.mockResolvedValueOnce(resultado);
  }
  vi.stubGlobal("fetch", fetchSimulado);
  return fetchSimulado;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("controle da automação no atendimento", () => {
  test("não presume robô novo ativo durante a leitura nem infere conexão do WhatsApp", async () => {
    const fetchSimulado = configurar(resposta(true, { roboNovo: true }));
    render(<ControleWhatsAppPedidos />);
    expect(screen.getByText("Consultando robô novo…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar robô antigo" })).not.toBeInTheDocument();
    expect(await screen.findByText("Robô novo ativo")).toBeInTheDocument();
    expect(screen.getByText("Conexão do WhatsApp não verificada.")).toBeInTheDocument();
    expect(screen.queryByText("WhatsApp conectado")).not.toBeInTheDocument();
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    expect(fetchSimulado.mock.calls[0][1]).toMatchObject({ cache: "no-store", credentials: "same-origin" });
  });

  test("leitura inválida exige atualizar antes de oferecer ação", async () => {
    const fetchSimulado = configurar(resposta(true, { roboNovo: "false" }), resposta(true, { roboNovo: false }));
    render(<ControleWhatsAppPedidos />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não consegui consultar");
    expect(screen.queryByRole("button", { name: "Ativar robô novo" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar estado" }));
    expect(await screen.findByRole("button", { name: "Ativar robô novo" })).toBeInTheDocument();
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
    expect(fetchSimulado.mock.calls.every(([, opcoes]) => !opcoes.method)).toBe(true);
  });

  test("só envia após confirmação; Voltar nunca chama a mutação", async () => {
    const fetchSimulado = configurar(resposta(true, { roboNovo: true }), resposta(true, { ok: true, roboNovo: false }));
    render(<ControleWhatsAppPedidos />);
    fireEvent.click(await screen.findByRole("button", { name: "Usar robô antigo" }));
    let dialogo = screen.getByRole("dialog");
    expect(within(dialogo).getByText(/robô antigo volta a atender/)).toBeInTheDocument();
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Voltar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Usar robô antigo" }));
    dialogo = screen.getByRole("dialog");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Sim, usar o antigo" }));
    expect(await screen.findByText("Robô novo pausado. O robô antigo voltou.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ativar robô novo" })).toBeInTheDocument();
    expect(fetchSimulado).toHaveBeenLastCalledWith("/api/bot-status", expect.objectContaining({
      method: "POST", body: JSON.stringify({ roboNovo: false, source: "painel_toggle" }),
    }));
  });

  test.each([
    new Error("simulação de perda de rede"),
    resposta(false, { ok: true, roboNovo: true }),
    resposta(true, { ok: false, roboNovo: true }),
    resposta(true, { ok: true, roboNovo: false }),
  ])("resposta de gravação ambígua não apresenta sucesso nem reenvia", async escrita => {
    const fetchSimulado = configurar(resposta(true, { roboNovo: false }), escrita);
    render(<ControleWhatsAppPedidos />);
    fireEvent.click(await screen.findByRole("button", { name: "Ativar robô novo" }));
    expect(within(screen.getByRole("dialog")).getByText(/continuam manuais/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sim, ativar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não consegui confirmar");
    expect(screen.getByText("Estado do robô novo desconhecido")).toBeInTheDocument();
    expect(screen.queryByText("Robô novo ativado.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ativar robô novo" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Atualizar estado" })).toBeInTheDocument();
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
  });

  test("confirmação fica ocupada enquanto espera; clique repetido não envia novamente", async () => {
    let finalizar!: (r: ReturnType<typeof resposta>) => void;
    const fetchSimulado = configurar(resposta(true, { roboNovo: false }));
    fetchSimulado.mockReturnValueOnce(new Promise(resolve => { finalizar = resolve; }));
    render(<ControleWhatsAppPedidos />);
    fireEvent.click(await screen.findByRole("button", { name: "Ativar robô novo" }));
    const confirmar = screen.getByRole("button", { name: "Sim, ativar" });
    fireEvent.click(confirmar);
    expect(screen.getByRole("button", { name: "Confirmando…" })).toBeDisabled();
    fireEvent.click(confirmar);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);
    finalizar(resposta(true, { ok: true, roboNovo: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Robô novo ativado.")).toBeInTheDocument();
  });
});
