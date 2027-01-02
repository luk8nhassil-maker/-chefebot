// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarioAgendamento, FluxoReceber } from "./AgendamentoPicker";
import type { ConfigAgendamento } from "./tipos";

afterEach(cleanup);

// Agora fixo: 31/12/2026 15:00 local. Loja 18h–23h; 01/01 feriado.
const AGORA = "2026-12-31T18:00:00.000Z";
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
    const feriado = screen.getByText(/01\/01/).closest("button") as HTMLButtonElement;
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
    const chip = screen.getByText(/02\/01/).closest("button") as HTMLButtonElement;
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

describe("modal UX sênior (minimalista, Lucas 2027-01-01)", () => {
  it("nada aparece do nada: dia, hora, resumo e confirmar desde a abertura, só acendem", () => {
    const onConfirmar = vi.fn();
    render(
      <CalendarioAgendamento minimalista config={config} agoraISO="2027-01-01T18:00:00.000Z" onConfirmar={onConfirmar} onVoltar={vi.fn()} />,
    );
    // Abertura: primeiro dia aberto já escolhido, horas já na tela,
    // resumo no lugar pedindo a hora, confirmar apagado com nome fixo.
    // Título curto (Lucas, 2027-01-01): só "Agendar" + subtítulo leve.
    expect(screen.getByRole("heading", { name: "Agendar" })).toBeTruthy();
    expect(screen.getByText("Escolha dia e hora")).toBeTruthy();
    expect(screen.queryByText("Agendar pra outro dia")).toBeNull();
    expect(screen.getByText("Dia")).toBeTruthy();
    expect(screen.getByText("Hora")).toBeTruthy();
    // Período único da noite (Lucas, 2027-01-01): selo "Noite" e
    // horários só a partir das 18h — nada de tarde.
    expect(screen.getByText("Noite")).toBeTruthy();
    expect(screen.getByText("18:00")).toBeTruthy();
    expect(screen.queryByText("17:45")).toBeNull();
    expect(screen.getByText("19:30")).toBeTruthy();
    expect(screen.getByText(/escolha a hora/)).toBeTruthy();
    expect((screen.getByText("Continuar") as HTMLButtonElement).disabled).toBe(true);

    // Mês visível ao lado de "Dia" e curtinho em cada cartão.
    expect(screen.getByText(/janeiro de 2027/i)).toBeTruthy();
    // Referência do Lucas: sábado em coral suave (faixa e número grande);
    // escolhido (primeiro aberto) com faixa mais forte e borda de destaque.
    const sabado = screen.getByRole("button", { name: /sáb\., 02\/01/ });
    expect(sabado.textContent).toContain("2");
    expect(sabado.textContent).toContain("jan");
    expect(sabado.getAttribute("aria-pressed")).toBe("true");
    expect((sabado.firstChild as HTMLElement).style.background).toBe("rgb(244, 179, 164)");
    // Contorno fino universal do selecionado: 1px, igual às outras telas.
    expect((sabado as HTMLElement).style.borderTopWidth).toBe("1px");
    // Peso só no escolhido: sábado marcado forte; domingo leve.
    expect((sabado.children[1] as HTMLElement).style.fontWeight).toBe("700");
    const domingo = screen.getByRole("button", { name: /dom\., 03\/01/ });
    expect((domingo.children[0] as HTMLElement).style.fontWeight).toBe("500");
    expect((domingo.children[1] as HTMLElement).style.fontWeight).toBe("450");
    expect((domingo.children[2] as HTMLElement).style.fontWeight).toBe("500");
    expect((domingo as HTMLElement).style.borderTopWidth).toBe("1px");
    expect((domingo as HTMLElement).style.boxShadow).toBe("none");
    // Hora não escolhida também leve.
    expect((screen.getByText("19:30") as HTMLElement).style.fontWeight).toBe("500");
    // Horas com respiro: grade espaçada, não tudo junto.
    expect((screen.getByRole("group", { name: "Hora" }) as HTMLElement).style.gap).toBe("12px");
    // Espaçamento por grupo: grupos longe, dentro junto; título
    // respira (26) e reserva colada no Confirmar (10).
    expect((screen.getByText("Escolha dia e hora") as HTMLElement).style.marginBottom).toBe("26px");
    expect((screen.getByText("Dia").parentElement as HTMLElement).style.marginBottom).toBe("8px");
    expect((screen.getByText("Hora").parentElement as HTMLElement).style.marginTop).toBe("22px");
    expect((screen.getByText("Hora").parentElement as HTMLElement).style.marginBottom).toBe("8px");
    expect((screen.getByRole("group", { name: "Hora" }) as HTMLElement).style.marginBottom).toBe("24px");
    // Dias roláveis pro lado: arrastar com o mouse anda a fileira e o
    // clique do fim do arrasto não troca o dia sem querer.
    const fileira = screen.getByRole("group", { name: "Dia" }) as HTMLElement;
    expect(fileira.style.overflowX).toBe("auto");
    expect(fileira.style.cursor).toBe("grab");
    fileira.setPointerCapture = vi.fn();
    fireEvent.pointerDown(fileira, { pointerType: "mouse", button: 0, clientX: 200, pointerId: 1 });
    fireEvent.pointerMove(fileira, { pointerType: "mouse", clientX: 110, pointerId: 1 });
    expect(fileira.scrollLeft).toBe(90);
    fireEvent.pointerUp(fileira, { pointerType: "mouse", clientX: 110, pointerId: 1 });
    fireEvent.click(screen.getByRole("button", { name: /dom\., 03\/01/ }));
    expect(sabado.getAttribute("aria-pressed")).toBe("true");

    // Trocou o dia: títulos e botão não mudam de nome nem de lugar.
    fireEvent.click(sabado);
    expect(screen.getByText("Dia")).toBeTruthy();
    expect(screen.getByText("Hora")).toBeTruthy();
    expect((screen.getByText("Continuar") as HTMLButtonElement).disabled).toBe(true);

    // Tocou a hora: resumo acende no mesmo lugar e confirmar acende.
    // Escolhida forte (700), resto leve (500).
    fireEvent.click(screen.getByText("19:30"));
    expect((screen.getByText("19:30") as HTMLElement).style.fontWeight).toBe("700");
    expect((screen.getByText("18:00") as HTMLElement).style.fontWeight).toBe("500");
    // Card da reserva: data grande e forte, resto pequeno e leve.
    expect((screen.getByText("Sua reserva") as HTMLElement).style.fontSize).toBe("10.5px");
    const dataReserva = screen.getByText(/sáb\., 02\/01 às 19:30/) as HTMLElement;
    expect(dataReserva.style.fontSize).toBe("23px");
    expect(dataReserva.style.fontWeight).toBe("700");
    expect((dataReserva.parentElement?.parentElement as HTMLElement).style.marginBottom).toBe("10px");
    const confirmar = screen.getByText("Continuar") as HTMLButtonElement;
    expect(confirmar.disabled).toBe(false);
    fireEvent.click(confirmar);
    expect(onConfirmar).toHaveBeenCalledWith("2027-01-02T22:30:00.000Z");
  });

  it("todos os meses na fileira: próximo mês inteiro e mês do topo troca rolando", () => {
    render(
      <CalendarioAgendamento minimalista config={config} agoraISO="2027-01-01T18:00:00.000Z" onConfirmar={vi.fn()} onVoltar={vi.fn()} />,
    );
    // Horizonte padrão cobre o mês seguinte inteiro (28/02 existe) e a
    // virada de mês tem divisória com o nome do mês.
    expect(screen.getByRole("button", { name: /28\/02/ })).toBeTruthy();
    // Divisória da virada em verde-água leve; selo nasce "mês atual".
    expect((screen.getByText("fevereiro") as HTMLElement).style.background).toBe("rgb(223, 243, 238)");
    expect(screen.getByText("mês atual")).toBeTruthy();
    expect(screen.queryByText("próximo mês")).toBeNull();
    const fileira = screen.getByRole("group", { name: "Dia" }) as HTMLElement;
    const botoes = [...fileira.querySelectorAll<HTMLElement>("button[data-dia]")];
    expect(botoes.length).toBeGreaterThan(60);
    botoes.forEach((b, i) => {
      Object.defineProperty(b, "offsetLeft", { value: i * 74, configurable: true });
      Object.defineProperty(b, "offsetWidth", { value: 66, configurable: true });
    });
    const fev1 = botoes.findIndex((b) => b.dataset.dia?.endsWith("-02-01"));
    fileira.scrollLeft = fev1 * 74;
    fireEvent.scroll(fileira);
    expect(screen.getByText(/fevereiro de 2027/i)).toBeTruthy();
    // Saiu do mês atual: selo vira "próximo mês" no tom leve.
    const selo = screen.getByText("próximo mês") as HTMLElement;
    expect(selo.style.background).toBe("rgb(223, 243, 238)");
    expect(screen.queryByText("mês atual")).toBeNull();
  });

  it("trocar reserva: dia/hora voltam escolhidos, confirmar aceso", () => {
    render(
      <CalendarioAgendamento minimalista config={config} agoraISO="2027-01-01T18:00:00.000Z" inicialISO="2027-01-02T22:30:00.000Z" onConfirmar={vi.fn()} onVoltar={vi.fn()} />,
    );
    expect(screen.getByText("Sua reserva")).toBeTruthy();
    expect((screen.getByText("Continuar") as HTMLButtonElement).disabled).toBe(false);
  });
});
