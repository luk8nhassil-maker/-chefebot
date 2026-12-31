import { describe, expect, it } from "vitest";
import { RESPOSTA_RECLAMACAO, decidirReclamacao, detectarReclamacao } from "./reclamacao";

describe("reclamação / xingamento", () => {
  it("detecta xingamento e reclamação de pedido", () => {
    expect(detectarReclamacao("que porcaria de atendimento")).not.toBeNull();
    expect(detectarReclamacao("a pizza chegou fria, horrível")).not.toBeNull();
    expect(detectarReclamacao("veio errado meu pedido")).not.toBeNull();
    expect(detectarReclamacao("faltou o refrigerante")).not.toBeNull();
    expect(detectarReclamacao("nunca mais peço aqui")).not.toBeNull();
  });

  it("elogio e conversa comum não são reclamação", () => {
    expect(detectarReclamacao("pizza maravilhosa, obrigado!")).toBeNull();
    expect(detectarReclamacao("oi, boa noite")).toBeNull();
    expect(detectarReclamacao("faltou pouco pra eu pedir de novo")).toBeNull();
  });

  it("para o link, aviso urgente, sem discutir nem prometer desconto", () => {
    const d = decidirReclamacao("isso é um absurdo, chegou frio", { pedidoId: "p1" });
    expect(d.acao).toBe("parar-link-avisar-urgente");
    if (d.acao !== "parar-link-avisar-urgente") return;
    expect(d.enviarLink).toBe(false);
    expect(d.discutir).toBe(false);
    expect(d.prometerDesconto).toBe(false);
    expect(d.urgente).toBe(true);
    expect(d.destinoAviso).toBe("card");
    expect(d.expiraEm).toBeNull();
    expect(d.responder).toBe(RESPOSTA_RECLAMACAO);
    const r = RESPOSTA_RECLAMACAO.toLowerCase();
    for (const promessa of ["desconto", "grátis", "gratis", "estorno", "cupom", "brinde"]) {
      expect(r).not.toContain(promessa);
    }
    expect(r).toContain("atendente");
  });

  it("sem pedido, reclamação vai pro agrupado", () => {
    const d = decidirReclamacao("que merda");
    expect(d.acao === "parar-link-avisar-urgente" && d.destinoAviso).toBe("agrupado");
  });
});
