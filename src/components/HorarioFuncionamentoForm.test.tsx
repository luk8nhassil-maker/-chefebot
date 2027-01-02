// @vitest-environment jsdom
import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import HorarioFuncionamentoForm from "./HorarioFuncionamentoForm";

function Tela({ previaFicticia = false }: { previaFicticia?: boolean }) {
  const [salvo, setSalvo] = useState<Record<string, unknown>>({ horaAbertura: 18, horaFechamento: 23 });
  return <HorarioFuncionamentoForm salvo={salvo} previaFicticia={previaFicticia} onSalvo={config => setSalvo(p => ({ ...p, ...config }))} />;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("todos dias marcados; desmarcar fecha; Abre/Fecha vale p/ marcados; salva sozinho", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async (_url: string, init: RequestInit) => Response.json({ ok: true, config: JSON.parse(String(init.body)) }));
  vi.stubGlobal("fetch", fetch);
  render(<Tela />);
  for (const dia of ["SEG","TER","QUA","QUI","SEX","SÁB","DOM"]) expect(screen.getByText(new RegExp(dia))).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Salvar horário/ })).toBeNull();
  const segunda = screen.getByRole("button", { name: /Segunda/ }) as HTMLElement;
  expect(segunda.getAttribute("aria-pressed")).toBe("true");
  expect(segunda.style.flex).toContain("66px");
  expect(segunda.style.minHeight).toBe("80px");
  expect(segunda.style.borderRadius).toBe("16px");
  const abre = screen.getByLabelText(/Abre às/);
  expect(abre.compareDocumentPosition(segunda) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect((abre as HTMLElement).style.minHeight).toBe("64px");
  expect(screen.getByRole("button", { name: /abrir 24 horas/i }).textContent).toBe("Abrir 24 horas");
  expect(screen.getByText("Todos os dias, das 18h às 23h")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Domingo/ })); // desmarca = fechado
  expect(screen.getByText("Segunda a sábado, das 18h às 23h")).toBeTruthy();
  expect(screen.queryByText(/Todos os dias/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Sábado/ })); // desmarca sábado também
  expect(screen.getByText("Segunda a sexta, das 18h às 23h")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Sábado/ })); // marca de volta
  expect(screen.getByRole("button", { name: /Domingo/ }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.change(abre, { target: { value: "17:31" } });
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => { vi.advanceTimersByTime(700); });
  expect(fetch).toHaveBeenCalledTimes(1);
  const semana = JSON.parse(String(fetch.mock.calls[0][1].body)).horariosSemana;
  expect(semana[0]).toBeNull();
  expect(semana[1]).toMatchObject({ horaAbertura: 17, minutoAbertura: 31 });
  expect(semana[6]).toMatchObject({ horaAbertura: 17, minutoAbertura: 31 });
});

it("prévia fictícia não grava nada", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  render(<Tela previaFicticia />);
  fireEvent.click(screen.getByRole("button", { name: /Domingo/ }));
  fireEvent.click(screen.getByRole("button", { name: /abrir 24 horas/i }));
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(fetch).not.toHaveBeenCalled();
});

it("horário inválido não é enviado", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  render(<Tela />);
  fireEvent.change(screen.getByLabelText(/Fecha às/), { target: { value: "10:00" } });
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("Horário inválido");
});

it("sem Dia diferente na tela: sem botão, sem modal, salvar limpa o antigo", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async (_url: string, init: RequestInit) => Response.json({ ok: true, config: JSON.parse(String(init.body)) }));
  vi.stubGlobal("fetch", fetch);
  render(<Tela />);
  expect(screen.queryByRole("button", { name: /Dia diferente/ })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(/Não abre/)).toBeNull();
  fireEvent.change(screen.getByLabelText(/Abre às/), { target: { value: "17:00" } });
  await act(async () => { vi.advanceTimersByTime(700); });
  expect(JSON.parse(String(fetch.mock.calls.at(-1)![1].body)).diasDiferentes).toEqual([]);
});
