// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarioAgendamento, FluxoReceber } from "./AgendamentoPicker";
import type { ConfigAgendamento } from "./tipos";

// Agora fixo: 31/12/2026 15:00 local. Loja 18h–23h; 01/01 feriado.
const AGORA = "2026-12-31T18:00:00.000Z";
// O componente usa o mais novo entre o relógio real e o agoraISO: sem parar o
// relógio, os testes quebram sozinhos depois destas datas.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(AGORA) }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const config: ConfigAgendamento = {
  horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 23 * 60 }),
  diaFechado: (dia) => (dia === "2027-01-01" ? "Dia 01/01 a loja não abre." : null),
};

describe("FluxoReceber (componente isolado)", () => {
  it("mostra as 4 opções; agendamento abre o calendário", () => {
    render(<FluxoReceber config={config} agoraISO={AGORA} onPronto={vi.fn()} />);
    expect(screen.getByText("Como prefere receber?")).toBeTruthy();
    expect(screen.getByText("Entrega (delivery)")).toBeTruthy();
    expect(screen.getByText("Consumo no local")).toBeTruthy();
    expect(screen.getByText("Buscar na loja")).toBeTruthy();

    fireEvent.click(screen.getByText("Agendamento"));
    expect(screen.getByText("Agendar pra quando?")).toBeTruthy();
    // Feriado 01/01 aparece desligado no calendário.
    const feriado = screen.getByText(/01\/01/) as HTMLButtonElement;
    expect(feriado.disabled).toBe(true);
  });

  it("escolheu dia/hora -> só 3 opções (sem agendamento) -> pronto agendado", () => {
    const onPronto = vi.fn();
    render(<FluxoReceber config={config} agoraISO={AGORA} onPronto={onPronto} />);

    fireEvent.click(screen.getByText("Agendamento"));
    // Dia 02/01, hora 19:30.
    fireEvent.click(screen.getByText(/02\/01/));
    fireEvent.click(screen.getByText("19:30"));
    fireEvent.click(screen.getByText(/Agendar para/));

    // De volta ao "receber": 3 opções, agendamento sumiu, selo visível.
    expect(screen.getByText(/Agendado para/)).toBeTruthy();
    expect(screen.queryByText("Agendamento")).toBeNull();
    expect(screen.getByText("Entrega (delivery)")).toBeTruthy();
    expect(screen.getByText("Consumo no local")).toBeTruthy();
    expect(screen.getByText("Buscar na loja")).toBeTruthy();

    fireEvent.click(screen.getByText("Buscar na loja"));
    expect(onPronto).toHaveBeenCalledWith({
      tipoEntrega: "retirada",
      agendadoParaISO: "2027-01-02T22:30:00.000Z", // 19:30 America/Sao_Paulo
    });
  });

  it("tipo direto sem agendar: pronto pra agora", () => {
    const onPronto = vi.fn();
    render(<FluxoReceber config={config} agoraISO={AGORA} onPronto={onPronto} />);
    fireEvent.click(screen.getByText("Entrega (delivery)"));
    expect(onPronto).toHaveBeenCalledWith({
      tipoEntrega: "delivery",
      agendadoParaISO: null,
    });
  });
});

describe("auditoria: picker voltar/pronto/feriado-madrugada/revalidar (itens 4 e 5)", () => {
  it("voltar de receber_agendado reabre o calendário com a escolha; voltar de lá, as 4 opções", () => {
    render(<FluxoReceber config={config} agoraISO={AGORA} onPronto={vi.fn()} />);
    fireEvent.click(screen.getByText("Agendamento"));
    fireEvent.click(screen.getByText(/02\/01/));
    fireEvent.click(screen.getByText("19:30"));
    fireEvent.click(screen.getByText(/Agendar para/));
    expect(screen.queryByText("Agendamento")).toBeNull();

    fireEvent.click(screen.getByText("Voltar e trocar dia/hora"));
    expect(screen.getByText("Agendar pra quando?")).toBeTruthy();
    // Escolha mantida: confirmar de novo sem reclicar na hora.
    expect(screen.getByText(/Agendar para sáb\., 02\/01 às 19:30/)).toBeTruthy();

    fireEvent.click(screen.getByText("Voltar"));
    expect(screen.getByText("Agendamento")).toBeTruthy();
    expect(screen.getByText("Entrega (delivery)")).toBeTruthy();
  });

  it("pronto não é tela em branco: resumo, trocar tipo e voltar pras 3 opções", () => {
    const onPronto = vi.fn();
    render(<FluxoReceber config={config} agoraISO={AGORA} onPronto={onPronto} />);
    fireEvent.click(screen.getByText("Agendamento"));
    fireEvent.click(screen.getByText(/02\/01/));
    fireEvent.click(screen.getByText("19:30"));
    fireEvent.click(screen.getByText(/Agendar para/));
    fireEvent.click(screen.getByText("Buscar na loja"));

    // Resumo visível com rótulo exato e tipo; opções seguem na tela.
    expect(
      screen.getByText("Agendado para sáb., 02/01 às 19:30 · Buscar na loja"),
    ).toBeTruthy();
    expect(screen.queryByText("Agendamento")).toBeNull();

    // Trocar o tipo mantém o agendamento e avisa o pai de novo.
    fireEvent.click(screen.getByText("Entrega (delivery)"));
    expect(onPronto).toHaveBeenLastCalledWith({
      tipoEntrega: "delivery",
      agendadoParaISO: "2027-01-02T22:30:00.000Z",
    });

    // Voltar do pronto agendado devolve só as 3 opções.
    fireEvent.click(screen.getByText("Voltar"));
    expect(screen.getByText(/Agendado para sáb\., 02\/01 às 19:30/)).toBeTruthy();
    expect(screen.queryByText("Agendamento")).toBeNull();
    expect(screen.getByText("Consumo no local")).toBeTruthy();
  });

  it("feriado com madrugada herdada: chip clicável e só horários da madrugada", () => {
    const madrugada: ConfigAgendamento = {
      horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 26 * 60 }),
      diaFechado: (dia) => (dia === "2027-01-02" ? "Dia 02/01 a loja não abre." : null),
    };
    render(<FluxoReceber config={madrugada} agoraISO={AGORA} onPronto={vi.fn()} />);
    fireEvent.click(screen.getByText("Agendamento"));
    const chip = screen.getByText(/02\/01/) as HTMLButtonElement;
    expect(chip.disabled).toBe(false);
    fireEvent.click(chip);
    expect(screen.getByText("00:00")).toBeTruthy();
    expect(screen.getByText("01:30")).toBeTruthy();
    expect(screen.queryByText("19:30")).toBeNull();
  });

  it("confirmar revalida: demorou e a antecedência venceu, não confirma", () => {
    const onConfirmar = vi.fn();
    const { rerender } = render(
      <CalendarioAgendamento
        config={config}
        agoraISO={AGORA}
        onConfirmar={onConfirmar}
        onVoltar={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText(/02\/01/));
    fireEvent.click(screen.getByText("19:30"));

    // Cliente demorou: agora são 19:00 locais de 02/01 (22:00Z) e a
    // antecedência mínima de 60 min barra as 19:30 escolhidas.
    rerender(
      <CalendarioAgendamento
        config={config}
        agoraISO="2027-01-02T22:00:00.000Z"
        onConfirmar={onConfirmar}
        onVoltar={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText(/Agendar para/));
    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("tempinho");
    // Hora limpa: precisa escolher outra.
    expect((screen.getByText("Escolha um horário") as HTMLButtonElement).disabled)
      .toBe(true);
  });
});
