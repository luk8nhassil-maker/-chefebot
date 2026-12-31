import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { AvisosAtendente, AvisosNoCard } from "./AvisosAtendente";
import { agruparAvisos, temUrgente, totalBotaoAvisos, type EstadoAvisos } from "./avisos";

// Props obrigatórias (reauditoria furo 4): total/urgente + saídas.
const SAIDAS = { onDecisao: () => {}, onEstornoDevolvido: () => {}, onResolver: () => {} };
const painel = (estado: EstadoAvisos) => ({
  linhas: agruparAvisos(estado),
  totalBotao: totalBotaoAvisos(estado),
  temUrgenteBotao: temUrgente(estado),
  ...SAIDAS,
});

const T0 = new Date("2026-12-30T19:42:00").getTime();

const ESTADO: EstadoAvisos = {
  avisos: [
    { id: "1", telefone: "5511", nome: "Ana", tipo: "video", criadoEm: T0 },
    { id: "2", telefone: "5511", tipo: "localizacao-entrega", criadoEm: T0, mapaUrl: "https://www.google.com/maps?q=-5,-42" },
    { id: "3", telefone: "5522", nome: "Beto", tipo: "foto", criadoEm: T0 },
  ],
};

describe("componente AvisosAtendente", () => {
  it("botão Avisos N com N = clientes esperando", () => {
    const html = renderToString(<AvisosAtendente {...painel(ESTADO)} />);
    expect(html).toContain("Avisos 2");
  });

  it("ninguém esperando: botão e painel somem", () => {
    expect(renderToString(<AvisosAtendente linhas={[]} totalBotao={0} temUrgenteBotao={false} {...SAIDAS} />)).toBe("");
  });

  it("aberto: uma linha por cliente, ícones, hora, urgente destacado, botão Mapa, sem área de conversa", () => {
    const html = renderToString(
      <AvisosAtendente {...painel(ESTADO)} abertoInicial />,
    );
    expect(html).toContain("Ana");
    expect(html).toContain("Beto");
    expect(html).toContain("19:42");
    expect(html).toContain("URGENTE");
    expect(html).toContain("Vídeo");
    expect(html).toContain("Localização da entrega");
    expect(html).toContain("Mapa");
    expect(html).toContain("https://www.google.com/maps?q=-5,-42");
    // sem área de conversa: nenhum campo pra digitar
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<input");
  });
});

describe("componente AvisosNoCard", () => {
  it("mudar pedido: motivo escrito + botões de decisão da atendente", () => {
    const html = renderToString(
      <AvisosNoCard
        {...SAIDAS}
        avisos={[
          {
            id: "1",
            telefone: "5511",
            tipo: "mudar-pedido",
            criadoEm: T0,
            pedidoId: "p1",
            motivo: 'Cliente quer mudar o pedido: "troca o sabor"',
          },
        ]}
        onDecisao={() => {}}
      />,
    );
    expect(html).toContain("troca o sabor");
    expect(html).toContain("Aceitar mudança");
    expect(html).toContain("Não dá mais");
    expect(html).toContain("Cancelar pedido");
  });

  it("estorno pendente: botão de já devolvi; sem avisos, nada aparece", () => {
    const html = renderToString(
      <AvisosNoCard
        {...SAIDAS}
        avisos={[
          {
            id: "1",
            telefone: "5511",
            tipo: "estorno-pendente",
            criadoEm: T0,
            pedidoId: "p1",
            motivo: "Estorno pendente: devolver R$ 59,90 do Pix",
          },
        ]}
        onEstornoDevolvido={() => {}}
      />,
    );
    expect(html).toContain("Estorno pendente");
    expect(html).toContain("Já devolvi o Pix");
    expect(renderToString(<AvisosNoCard avisos={[]} {...SAIDAS} />)).toBe("");
  });
});

describe("correções da auditoria no componente", () => {
  it("urgente só no card: botão aparece contando, mesmo sem linha no agrupado", () => {
    const html = renderToString(
      <AvisosAtendente linhas={[]} totalBotao={1} temUrgenteBotao abertoInicial {...SAIDAS} />,
    );
    expect(html).toContain("Avisos 1");
    expect(html).toContain("Urgente esperando no card do pedido");
    expect(html).toContain("#dc2626"); // vermelho aceso
  });

  it("linha mostra TODOS os motivos urgentes, detalhe e data de outro dia", () => {
    const ontem = new Date("2020-01-02T19:42:00").getTime();
    const html = renderToString(
      <AvisosAtendente
        linhas={agruparAvisos({
          avisos: [
            { id: "1", telefone: "5511", nome: "Ana", tipo: "cancelar-pedido", criadoEm: ontem, motivo: "Quer cancelar" },
            { id: "2", telefone: "5511", tipo: "pedir-dono", criadoEm: ontem + 1000, motivo: "Quer o dono" },
            { id: "3", telefone: "5511", tipo: "arquivo", criadoEm: ontem + 2000, detalhe: "curriculo.pdf" },
          ],
        })}
        totalBotao={1}
        temUrgenteBotao
        {...SAIDAS}
        abertoInicial
      />,
    );
    expect(html).toContain("Quer cancelar");
    expect(html).toContain("Quer o dono");
    expect(html).toContain("curriculo.pdf");
    expect(html).toContain("02/01 19:42");
  });

  it("card: dono/atendente/reclamação/comprovante têm Resolvido; estorno não", () => {
    for (const tipo of ["pedir-dono", "pedir-atendente", "reclamacao", "comprovante-conferencia"] as const) {
      const html = renderToString(
        <AvisosNoCard
          {...SAIDAS}
          avisos={[{ id: "1", telefone: "5511", tipo, criadoEm: T0, pedidoId: "p1", motivo: "motivo x", detalhe: "detalhe y" }]}
          onResolver={() => {}}
          onEstornoDevolvido={() => {}}
        />,
      );
      expect(html, tipo).toContain("Resolvido");
      expect(html, tipo).toContain("motivo x");
      expect(html, tipo).toContain("detalhe y"); // motivo não esconde detalhe
    }
    const estorno = renderToString(
      <AvisosNoCard
        {...SAIDAS}
        avisos={[{ id: "1", telefone: "5511", tipo: "estorno-pendente", criadoEm: T0, pedidoId: "p1" }]}
        onResolver={() => {}}
        onEstornoDevolvido={() => {}}
      />,
    );
    expect(estorno).toContain("Já devolvi o Pix");
    expect(estorno).not.toContain("Resolvido");
  });

  it("card: cancelar tem 'Não dá mais' além de cancelar", () => {
    const html = renderToString(
      <AvisosNoCard
        {...SAIDAS}
        avisos={[{ id: "1", telefone: "5511", tipo: "cancelar-pedido", criadoEm: T0, pedidoId: "p1" }]}
        onDecisao={() => {}}
      />,
    );
    expect(html).toContain("Cancelar pedido");
    expect(html).toContain("Não dá mais");
  });
});
