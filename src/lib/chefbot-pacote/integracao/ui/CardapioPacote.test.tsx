// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AgendamentoCheckout, TrabalheConoscoCardapio } from "./CardapioPacote";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mockVagas(vagas: unknown[]) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ vagas }) })));
}
const vagaAberta = [{ id: "v1", titulo: "Pizzaiolo", tipo: "pizzaiolo", status: "aberta", criadaEm: "2027-01-01T00:00:00.000Z" }];
const vagaFechada = [{ id: "v1", titulo: "Pizzaiolo", tipo: "pizzaiolo", status: "fechada", criadaEm: "2027-01-01T00:00:00.000Z" }];

describe("TrabalheConoscoCardapio — topo só com vaga, rodapé discreto sem vaga", () => {
  test("sem vaga: topo some, rodapé discreto aparece", async () => {
    mockVagas([]);
    render(<><TrabalheConoscoCardapio lugar="topo" /><TrabalheConoscoCardapio lugar="rodape" /></>);
    const rodape = await screen.findByRole("button", { name: "Quer trabalhar aqui? Deixe seu contato" });
    expect(rodape.getAttribute("data-lugar")).toBe("rodape");
    expect(rodape.textContent).toContain("Quer trabalhar aqui? Deixe seu contato");
    expect(screen.queryByRole("button", { name: /Trabalhe conosco/ })).toBeNull();
  });

  test("com vaga aberta: topo forte maleta + nome + bolinha, rodapé some", async () => {
    mockVagas(vagaAberta);
    const { container } = render(<><TrabalheConoscoCardapio lugar="topo" /><TrabalheConoscoCardapio lugar="rodape" /></>);
    const botao = await screen.findByRole("button", { name: /tem vaga aberta/ });
    await waitFor(() => expect(botao.getAttribute("data-tem-vaga")).toBe("sim"));
    expect(botao.textContent).toContain("Trabalhe conosco");
    expect(botao.textContent).toContain("tem vaga");
    expect(container.querySelector("[data-icone-maleta='sim']")).not.toBeNull();
    expect((botao as HTMLElement).style.background).toContain("255, 176, 32");
    expect(screen.queryByRole("button", { name: /Quer trabalhar aqui/ })).toBeNull();
  });

  test("vaga fechada não acende topo; fica só rodapé", async () => {
    mockVagas(vagaFechada);
    render(<><TrabalheConoscoCardapio lugar="topo" /><TrabalheConoscoCardapio lugar="rodape" /></>);
    await screen.findByRole("button", { name: "Quer trabalhar aqui? Deixe seu contato" });
    expect(screen.queryByRole("button", { name: /Trabalhe conosco/ })).toBeNull();
  });
});

describe("AgendamentoCheckout — reservar pra outro dia", () => {
  test("botão abre modal dia/hora; nada abaixo na tela de receber", () => {
    const onEscolher = vi.fn();
    const onFechar = vi.fn();
    const { rerender } = render(<AgendamentoCheckout onEscolher={onEscolher} resumoAbaixo={false} abertoInicial onFechar={onFechar} />);
    expect(screen.getByRole("dialog", { name: "Agendar para outro dia" })).toBeTruthy();
    expect(screen.getByText("Dia")).toBeTruthy();
    expect(screen.getByText("Hora")).toBeTruthy();
    // Sem horário do cardápio, reserva é o real: noite, a partir das 18h.
    expect(screen.getByText("Noite")).toBeTruthy();
    expect(screen.queryByText("16:00")).toBeNull();
    expect(screen.queryByText("17:45")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fechar agendamento" }));
    expect(onFechar).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<AgendamentoCheckout onEscolher={onEscolher} valor="2027-01-02T22:00:00.000Z" />);
    // Pagamento: só um selo clean de uma linha (Lucas, 2027-01-01).
    // Sem card, sem rótulo em caixa alta, sem data gigante e sem
    // botão âmbar competindo com o pagamento.
    expect(screen.queryByText("Reserva guardada")).toBeNull();
    const selo = screen.getByRole("button", { name: /Reserva guardada para .* Trocar dia e hora/ });
    expect(selo.getAttribute("data-reserva-pagamento")).toBe("sim");
    expect(selo.textContent).toContain("Reserva");
    expect(selo.textContent).toContain("Trocar");
    expect((selo as HTMLElement).style.borderRadius).toBe("999px");
    expect((selo as HTMLElement).style.minHeight).toBe("44px");
    expect((selo as HTMLElement).style.fontSize).toBe("13.5px");
    expect((selo as HTMLElement).style.background).not.toContain("255, 176, 32");
    // Agrupamento: selo é contexto do título e fica 28px longe do
    // grupo "Escolha o pagamento" + cards (grupos longe, dentro junto).
    expect((selo.parentElement as HTMLElement).style.marginBottom).toBe("28px");
    // Hierarquia num olhar: data é o peso do selo (15px/750),
    // "Trocar" é ação separada, menor que a data.
    const data = selo.querySelector("strong") as HTMLElement;
    expect(data.style.fontWeight).toBe("750");
    expect(data.style.fontSize).toBe("15px");
    const acao = selo.querySelector("[data-reserva-acao='sim']") as HTMLElement;
    expect(acao.textContent).toContain("Trocar");
    expect(acao.style.fontSize).toBe("13px");
    // "Pedir pra agora" não fica solto no pagamento: tocar no selo
    // abre o mesmo modal, onde cancelar continua existindo.
    expect(screen.queryByRole("button", { name: /Cancelar agendamento/ })).toBeNull();
    fireEvent.click(selo);
    fireEvent.click(screen.getByRole("button", { name: /Cancelar agendamento/ }));
    expect(onEscolher).toHaveBeenCalledWith(null);
  });

  test("Continuar troca o dentro do mesmo modal, sem fechar", () => {
    const onEscolher = vi.fn();
    const amanha = new Date(Date.now() + 86400000);
    amanha.setUTCHours(22, 0, 0, 0); // 19:00 no fuso da loja
    render(
      <AgendamentoCheckout
        onEscolher={onEscolher}
        resumoAbaixo={false}
        abertoInicial
        valor={amanha.toISOString()}
        aposConfirmar={(iso) => <div>Como prefere receber? {iso}</div>}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(onEscolher).toHaveBeenCalledWith(amanha.toISOString());
    // Mesmo modal aberto, só o conteúdo trocou: calendário saiu, passo novo entrou.
    const dialogo = screen.getByRole("dialog", { name: "Como prefere receber?" });
    expect(dialogo.getAttribute("data-agendamento-passo")).toBe("receber");
    expect(screen.getByText(new RegExp(`Como prefere receber\\? ${amanha.toISOString()}`))).toBeTruthy();
    expect(screen.queryByText("Dia")).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancelar reserva/ })).toBeNull();
  });
});
