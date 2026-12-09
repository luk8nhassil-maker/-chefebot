// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EstoqueInternoBebidas } from "./EstoqueInternoBebidas";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("consulta só ao abrir e registra zero sem confundir com um item nunca contado", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ ok: true, quantidades: {} }))
    .mockResolvedValueOnce(Response.json({ ok: true, id: "zero", quantidade: 0 }));
  vi.stubGlobal("fetch", fetch);
  const { container } = render(<EstoqueInternoBebidas itens={[
    { id: "zero", nome: "Guaraná Zero 600 ml" }, { id: "original", nome: "Guaraná Original 600 ml" }
  ]} />);
  expect(fetch).not.toHaveBeenCalled();
  const painel = container.querySelector("details")!;
  painel.open = true;
  fireEvent(painel, new Event("toggle"));
  await screen.findByLabelText("Unidades de Guaraná Zero 600 ml");
  const row = screen.getByText("Guaraná Zero 600 ml").closest("li")!;
  fireEvent.change(within(row).getByRole("spinbutton"), { target: { value: "0" } });
  fireEvent.submit(row.querySelector("form")!);
  await waitFor(() => expect(within(row).getByText("Sem estoque · 0 unidades")).toBeInTheDocument());
  expect(screen.getByText("Ainda não contado")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ id: "zero", quantidade: 0 }) });
});
