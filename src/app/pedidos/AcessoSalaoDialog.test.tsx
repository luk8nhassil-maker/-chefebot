// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AcessoSalaoDialog from "./AcessoSalaoDialog";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("salva e envia em cliques distintos", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ ok: true, whatsappAtendimento: "" }))
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: true, linkEnviado: true }));
  vi.stubGlobal("fetch", fetchMock);
  render(<AcessoSalaoDialog onFechar={() => {}} />);
  const input = await screen.findByLabelText("WhatsApp com DDD");
  expect(screen.getByRole("button", { name: "Salvar número" })).toBeDisabled();
  fireEvent.change(input, { target: { value: "99900000000" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar número" }));
  expect(await screen.findByText("Número salvo. Nenhuma mensagem foi enviada.")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ acao: "salvar", whatsappAtendimento: "99900000000" });
  fireEvent.click(screen.getByRole("button", { name: "Enviar link" }));
  expect(await screen.findByText("Link enviado pelo WhatsApp.")).toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ acao: "enviar", whatsappAtendimento: "99900000000" });
});

it("não apresenta o número nem as ações para usuário sem permissão", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false }, { status: 401 })));
  render(<AcessoSalaoDialog onFechar={() => {}} />);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Entre com a conta da equipe"));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Enviar link" })).not.toBeInTheDocument();
});

it("permite reenvio quando o provedor não confirma e preserva o número salvo", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ ok: true, whatsappAtendimento: "99900000000" }))
    .mockResolvedValueOnce(Response.json({ ok: true, linkEnviado: false })));
  render(<AcessoSalaoDialog onFechar={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Enviar link" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("O número continua salvo");
  expect(screen.getByLabelText("WhatsApp com DDD")).toHaveValue("(99) 90000-0000");
  expect(screen.getByRole("button", { name: "Enviar link" })).toBeEnabled();
});
