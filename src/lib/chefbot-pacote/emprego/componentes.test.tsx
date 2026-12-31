// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

afterEach(cleanup);

import {
  BotaoTrabalheConosco,
  FormularioTrabalheConosco,
  PainelVagasCandidatos,
} from "./componentes";
import type { Candidatura, Vaga } from "./modelo";

const VAGA: Vaga = {
  id: "v1",
  titulo: "Pizzaiolo — noite",
  tipo: "pizzaiolo",
  status: "aberta",
  criadaEm: "2026-12-31T00:00:00.000Z",
};

const CANDIDATA: Candidatura = {
  id: "c1",
  nome: "Maria Silva",
  telefone: "(86) 99999-8888",
  telefoneNacional: "86999998888",
  experiencia: "2 anos de atendente",
  vagaId: "v1",
  vagaTitulo: "Pizzaiolo — noite",
  status: "novo",
  origem: "cardapio",
  criadaEm: "2026-12-31T01:00:00.000Z",
};

describe("BotaoTrabalheConosco", () => {
  test("botão do cardápio aponta pra âncora do formulário", () => {
    render(<BotaoTrabalheConosco />);
    const link = screen.getByRole("link", { name: "Trabalhe conosco" });
    expect(link.getAttribute("href")).toBe("#trabalhe-conosco");
  });
});

describe("FormularioTrabalheConosco", () => {
  test("vaga aberta clicável + envia nome/telefone/experiência/vaga", async () => {
    const onEnviar = vi.fn();
    const { container } = render(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={onEnviar} />);
    expect(container.querySelector("#trabalhe-conosco")).not.toBeNull();
    expect(screen.getByRole("radio", { name: /Pizzaiolo — noite/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Maria Silva" } });
    fireEvent.change(screen.getByLabelText("Seu telefone (WhatsApp)"), { target: { value: "86999998888" } });
    fireEvent.change(screen.getByLabelText(/Sua experiência/), { target: { value: "2 anos" } });
    fireEvent.click(screen.getByRole("button", { name: "Me candidatar" }));

    await waitFor(() => expect(onEnviar).toHaveBeenCalledTimes(1));
    expect(onEnviar.mock.calls[0][0]).toMatchObject({
      nome: "Maria Silva",
      telefone: "86999998888",
      experiencia: "2 anos",
      vagaId: "v1",
    });
    expect(await screen.findByText(/Recebido!/)).toBeTruthy();
  });

  test("sem vaga aberta: deixa contato e experiência", async () => {
    const onEnviar = vi.fn();
    render(<FormularioTrabalheConosco vagas={[]} onEnviar={onEnviar} />);
    expect(screen.getByText(/não temos vaga aberta/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "João Pedro" } });
    fireEvent.change(screen.getByLabelText("Seu telefone (WhatsApp)"), { target: { value: "86988887777" } });
    fireEvent.click(screen.getByRole("button", { name: "Deixar meu contato" }));
    await waitFor(() => expect(onEnviar).toHaveBeenCalledTimes(1));
    expect(onEnviar.mock.calls[0][0].vagaId).toBeNull();
  });

  test("telefone inválido mostra erro e não envia", async () => {
    const onEnviar = vi.fn();
    render(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={onEnviar} />);
    fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Maria Silva" } });
    fireEvent.change(screen.getByLabelText("Seu telefone (WhatsApp)"), { target: { value: "9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Me candidatar" }));
    expect(await screen.findByText(/com DDD/)).toBeTruthy();
    expect(onEnviar).not.toHaveBeenCalled();
  });

  // auditoria 2026-12-31 item 4: vaga fecha com a tela aberta
  test("vaga fecha com tela aberta: aviso visível e envia como contato (sem erro invisível)", async () => {
    const onEnviar = vi.fn();
    const { rerender } = render(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={onEnviar} />);
    fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Maria Silva" } });
    fireEvent.change(screen.getByLabelText("Seu telefone (WhatsApp)"), { target: { value: "86999998888" } });

    rerender(<FormularioTrabalheConosco vagas={[{ ...VAGA, status: "fechada" }]} onEnviar={onEnviar} />);
    expect(await screen.findByText(/acabou de fechar/)).toBeTruthy();
    expect(screen.getByText(/não temos vaga aberta/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Deixar meu contato" }));
    await waitFor(() => expect(onEnviar).toHaveBeenCalledTimes(1));
    expect(onEnviar.mock.calls[0][0].vagaId).toBeNull();
    expect(await screen.findByText(/Recebido!/)).toBeTruthy();
  });

  test("vaga chega depois (async): pré-seleciona; escolha manual não é trocada", async () => {
    const onEnviar = vi.fn();
    const { rerender } = render(<FormularioTrabalheConosco vagas={[]} onEnviar={onEnviar} />);
    rerender(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={onEnviar} />);
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Pizzaiolo — noite/ }).getAttribute("aria-checked")).toBe("true"),
    );
    // candidato escolhe interesse geral; lista atualiza e não desfaz a escolha
    fireEvent.click(screen.getByRole("radio", { name: /Outra área/ }));
    rerender(
      <FormularioTrabalheConosco
        vagas={[VAGA, { ...VAGA, id: "v2", titulo: "Entregador — noite", tipo: "entregador" }]}
        onEnviar={onEnviar}
      />,
    );
    expect(screen.getByRole("radio", { name: /Outra área/ }).getAttribute("aria-checked")).toBe("true");
  });

  // reauditoria item 6: duplo submit com envio pendente chama onEnviar 1x
  test("duplo submit não envia duas vezes", async () => {
    let liberar!: () => void;
    const onEnviar = vi.fn(() => new Promise<void>((resolve) => { liberar = resolve; }));
    const { container } = render(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={onEnviar} />);
    fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Maria Silva" } });
    fireEvent.change(screen.getByLabelText("Seu telefone (WhatsApp)"), { target: { value: "86988887777" } });
    const form = container.querySelector("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(onEnviar).toHaveBeenCalledTimes(1);
    liberar();
    expect(await screen.findByText(/Recebido!/)).toBeTruthy();
    expect(onEnviar).toHaveBeenCalledTimes(1);
  });

  // reauditoria item 6: vaga fecha e reabre — aviso some, radio volta nela
  test("vaga fecha e reabre com tela aberta: aviso some e escolha volta", async () => {
    const { rerender } = render(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={vi.fn()} />);
    rerender(<FormularioTrabalheConosco vagas={[{ ...VAGA, status: "fechada" }]} onEnviar={vi.fn()} />);
    expect(await screen.findByText(/acabou de fechar/)).toBeTruthy();
    rerender(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Pizzaiolo — noite/ }).getAttribute("aria-checked")).toBe("true"),
    );
    expect(screen.queryByText(/acabou de fechar/)).toBeNull();
  });

  test("placeholder do telefone é um número válido", () => {
    render(<FormularioTrabalheConosco vagas={[VAGA]} onEnviar={vi.fn()} />);
    expect(screen.getByPlaceholderText("Ex.: 86 98888-7777")).toBeTruthy();
  });

  test("vaga fechada não aparece como opção", () => {
    render(
      <FormularioTrabalheConosco
        vagas={[{ ...VAGA, status: "fechada" }]}
        onEnviar={vi.fn()}
      />,
    );
    expect(screen.queryByRole("radio", { name: /Pizzaiolo/ })).toBeNull();
    expect(screen.getByText(/não temos vaga aberta/)).toBeTruthy();
  });
});

describe("PainelVagasCandidatos", () => {
  test("dono abre vaga com título+tipo, fecha vaga e vê candidato p/ contato", async () => {
    const onCriarVaga = vi.fn();
    const onFecharVaga = vi.fn();
    const onMarcarContatado = vi.fn();
    render(
      <PainelVagasCandidatos
        vagas={[VAGA]}
        candidaturas={[CANDIDATA]}
        onCriarVaga={onCriarVaga}
        onFecharVaga={onFecharVaga}
        onReabrirVaga={vi.fn()}
        onMarcarContatado={onMarcarContatado}
      />,
    );

    // candidato aparece pra loja entrar em contato
    expect(screen.getByText("Maria Silva")).toBeTruthy();
    expect(screen.getByText(/2 anos de atendente/)).toBeTruthy();
    const chamar = screen.getByRole("link", { name: "Chamar no WhatsApp" });
    expect(chamar.getAttribute("href")).toBe("https://wa.me/5586999998888");
    fireEvent.click(screen.getByRole("button", { name: "Já chamei" }));
    expect(onMarcarContatado).toHaveBeenCalledWith(CANDIDATA);

    // fechar vaga aberta
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onFecharVaga).toHaveBeenCalledWith(VAGA);

    // abrir nova vaga com tipo
    fireEvent.change(screen.getByLabelText("Nome da vaga"), { target: { value: "Entregador — noite" } });
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "entregador" } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir vaga" }));
    await waitFor(() => expect(onCriarVaga).toHaveBeenCalledTimes(1));
    expect(onCriarVaga.mock.calls[0][0]).toMatchObject({ titulo: "Entregador — noite", tipo: "entregador" });
  });

  // auditoria item 6: painel mostra erro em vez de falhar calado
  test("painel: título longo não chama servidor; falha ao criar/fechar mostra erro", async () => {
    const onCriarVaga = vi.fn().mockRejectedValue(new Error("servidor"));
    const onFecharVaga = vi.fn().mockRejectedValue(new Error("servidor"));
    render(
      <PainelVagasCandidatos
        vagas={[VAGA]}
        candidaturas={[]}
        onCriarVaga={onCriarVaga}
        onFecharVaga={onFecharVaga}
        onReabrirVaga={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Nome da vaga"), { target: { value: "x".repeat(81) } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir vaga" }));
    expect(await screen.findByText(/muito longo/)).toBeTruthy();
    expect(onCriarVaga).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Nome da vaga"), { target: { value: "Entregador — noite" } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir vaga" }));
    expect(await screen.findByText(/Não deu pra abrir a vaga/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(await screen.findByText(/Não deu pra fechar a vaga/)).toBeTruthy();
  });

  // reauditoria item 6: duplo submit no painel não cria vaga duplicada
  test("painel: duplo submit não cria a vaga duas vezes", async () => {
    let liberar!: () => void;
    const onCriarVaga = vi.fn(() => new Promise<void>((resolve) => { liberar = resolve; }));
    const { container } = render(
      <PainelVagasCandidatos
        vagas={[]}
        candidaturas={[]}
        onCriarVaga={onCriarVaga}
        onFecharVaga={vi.fn()}
        onReabrirVaga={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Nome da vaga"), { target: { value: "Entregador — noite" } });
    const form = container.querySelector("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(onCriarVaga).toHaveBeenCalledTimes(1);
    liberar();
    await waitFor(() =>
      expect((screen.getByLabelText("Nome da vaga") as HTMLInputElement).value).toBe(""),
    );
    expect(onCriarVaga).toHaveBeenCalledTimes(1);
  });
});
