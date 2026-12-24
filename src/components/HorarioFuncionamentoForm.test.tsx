// @vitest-environment jsdom
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import HorarioFuncionamentoForm from "./HorarioFuncionamentoForm";

function Tela() {
  const [salvo, setSalvo] = useState({ horaAbertura: 18, horaFechamento: 23 });
  return <HorarioFuncionamentoForm salvo={salvo} onSalvo={setSalvo} />;
}
const mudar = (campo: string, value: string) => fireEvent.change(screen.getByLabelText(campo), { target: { value } });
const salvar = () => fireEvent.click(screen.getByRole("button", { name: "Salvar horário" }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("só grava no botão, com abertura e fechamento juntos", async () => {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => Response.json({ ok: true, config: JSON.parse(String(init.body)) }));
  vi.stubGlobal("fetch", fetch);
  render(<Tela />);
  mudar("Abre às", "17:31");
  mudar("Fecha às", "21:07");
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByText("das 18h às 23h")).toBeTruthy();
  salvar();
  expect(await screen.findByText("das 17h31 às 21h07")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual({ horaAbertura: 17, minutoAbertura: 31, horaFechamento: 21, minutoFechamento: 7 });
});

it("horário inválido não é enviado, e falha mantém o que está valendo", async () => {
  const fetch = vi.fn(async () => Response.json({ error: "Nao autorizado" }, { status: 401 }));
  vi.stubGlobal("fetch", fetch);
  render(<Tela />);
  mudar("Fecha às", "10:00");
  salvar();
  expect((await screen.findByRole("alert")).textContent).toContain("Horário inválido");
  expect(fetch).not.toHaveBeenCalled();
  mudar("Fecha às", "21:30");
  salvar();
  expect((await screen.findByRole("alert")).textContent).toBe("Nao autorizado");
  expect(screen.getByText("das 18h às 23h")).toBeTruthy();
});
