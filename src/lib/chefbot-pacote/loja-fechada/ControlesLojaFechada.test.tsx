// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ControlesLojaFechada } from "./ControlesLojaFechada";
import type { ControlesLoja } from "./lojaFechada";

afterEach(cleanup);

const vazio: ControlesLoja = { fecharAgora: { ativo: false }, excecoes: [], bloqueados: [] };
const agora = () => Date.parse("2026-12-24T20:00:00-03:00");

describe("ControlesLojaFechada", () => {
  it("fechar agora e reabrir chamam onChange com desde", () => {
    const onChange = vi.fn();
    render(<ControlesLojaFechada valor={vazio} onChange={onChange} agora={agora} />);
    fireEvent.click(screen.getByRole("button", { name: "Fechar agora" }));
    expect(onChange).toHaveBeenCalledWith({
      ...vazio, fecharAgora: { ativo: true, desde: agora() },
    });

    cleanup();
    const onChange2 = vi.fn();
    render(<ControlesLojaFechada
      valor={{ ...vazio, fecharAgora: { ativo: true, desde: agora() } }}
      onChange={onChange2} agora={agora}
    />);
    expect(screen.getByText(/Loja FECHADA agora/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reabrir loja" }));
    expect(onChange2).toHaveBeenCalledWith({ ...vazio, fecharAgora: { ativo: false } });
  });

  it("adiciona e remove feriado", () => {
    const onChange = vi.fn();
    render(<ControlesLojaFechada valor={vazio} onChange={onChange} agora={agora} />);
    fireEvent.change(screen.getByLabelText("Data do feriado"), { target: { value: "2026-12-25" } });
    fireEvent.change(screen.getByLabelText("Nome do feriado (opcional)"), { target: { value: "Natal" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar dia fechado" }));
    expect(onChange).toHaveBeenCalledWith({
      ...vazio,
      excecoes: [{ data: "2026-12-25", tipo: "feriado", motivoPublico: "Natal" }],
    });

    cleanup();
    const onChange2 = vi.fn();
    render(<ControlesLojaFechada
      valor={{ ...vazio, excecoes: [{ data: "2026-12-25", tipo: "feriado", motivoPublico: "Natal" }] }}
      onChange={onChange2} agora={agora}
    />);
    expect(screen.getByText(/25\/12\/2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover 25/12/2026" }));
    expect(onChange2).toHaveBeenCalledWith(vazio);
  });

  it("bloqueia número com DDD, recusa número curto e desbloqueia", () => {
    const onChange = vi.fn();
    render(<ControlesLojaFechada valor={vazio} onChange={onChange} agora={agora} />);
    fireEvent.change(screen.getByLabelText("Número para bloquear"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Bloquear número" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/com DDD/);

    fireEvent.change(screen.getByLabelText("Número para bloquear"), { target: { value: "11 99999-9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Bloquear número" }));
    expect(onChange).toHaveBeenCalledWith({
      ...vazio,
      bloqueados: [{ telefone: "5511999999999", bloqueadoEm: agora() }],
    });

    cleanup();
    const onChange2 = vi.fn();
    render(<ControlesLojaFechada
      valor={{ ...vazio, bloqueados: [{ telefone: "5511999999999", bloqueadoEm: agora() }] }}
      onChange={onChange2} agora={agora}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Desbloquear 5511999999999" }));
    expect(onChange2).toHaveBeenCalledWith(vazio);
  });

  it("bloqueia DDD 55 digitado sem código do país", () => {
    const onChange = vi.fn();
    render(<ControlesLojaFechada valor={vazio} onChange={onChange} agora={agora} />);
    fireEvent.change(screen.getByLabelText("Número para bloquear"), { target: { value: "55 99999-9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Bloquear número" }));
    expect(onChange).toHaveBeenCalledWith({
      ...vazio,
      bloqueados: [{ telefone: "5555999999999", bloqueadoEm: agora() }],
    });
  });
});
