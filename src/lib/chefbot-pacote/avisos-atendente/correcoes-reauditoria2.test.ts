// Casos dos furos da REAUDITORIA 2 (2026-12-31), itens 1-4 do "Para
// voltar e passar": negação com "mais" depois do auxiliar, negação
// posposta invertendo as intenções, chamado com saudação sumindo e
// mudar sem substantivo da lista / sinônimo de cancelar sumindo.
// Frases dos furos são as sondas executadas pela reauditoria; controles
// positivos e de menção garantem que a correção não desligou o resto.
import { describe, expect, it } from "vitest";
import {
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. negação com 'mais' depois do auxiliar não dispara", () => {
  it("sondas da reauditoria 2", () => {
    expect(detectarIntencaoUrgente("não vou mais cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("não pretendo mais cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("não ia mais cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("não vou mais mudar o sabor")).toBeNull();
  });

  it("pares da mesma classe (auxiliar + mais + verbo)", () => {
    expect(detectarIntencaoUrgente("não quero mais trocar o sabor")).toBeNull();
    expect(detectarIntencaoUrgente("não precisa mais alterar o pedido")).toBeNull();
    expect(detectarIntencaoUrgente("não queria mais cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("não vai mais cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("não vou mais querer cancelar")).toBeNull();
    // negado um, o outro positivo continua (negação é por intenção)
    expect(tipos("não vou mais cancelar, só mudar o sabor")).toEqual(["mudar-pedido"]);
    expect(tipos("não vou mais mudar, quero cancelar")).toEqual(["cancelar-pedido"]);
  });

  it("positivo com 'mais' continua disparando", () => {
    expect(detectarIntencaoUrgente("vou cancelar o pedido")?.tipo).toBe("cancelar-pedido");
    expect(detectarIntencaoUrgente("quero mais uma pizza, cancela a outra")?.tipo).toBe(
      "cancelar-pedido",
    );
  });
});

describe("2. negação posposta não inverte as intenções", () => {
  it("sondas da reauditoria 2: só o positivo dispara", () => {
    expect(tipos("quero cancelar não, quero mudar o sabor")).toEqual(["mudar-pedido"]);
    expect(tipos("cancela não, muda o sabor")).toEqual(["mudar-pedido"]);
    // controle preposto que já estava certo continua certo
    expect(tipos("não quero cancelar, quero mudar o sabor")).toEqual(["mudar-pedido"]);
  });

  it("posposta nos dois sentidos e sem vírgula", () => {
    expect(tipos("quero mudar não, quero cancelar")).toEqual(["cancelar-pedido"]);
    expect(tipos("muda não, cancela meu pedido")).toEqual(["cancelar-pedido"]);
    expect(tipos("cancela nao muda o sabor")).toEqual(["mudar-pedido"]);
    expect(detectarIntencaoUrgente("quero cancelar não")).toBeNull();
    expect(detectarIntencaoUrgente("não cancela não")).toBeNull();
  });

  it("positivo sem negação continua disparando os dois", () => {
    expect(tipos("quero cancelar, chama o dono")).toEqual([
      "cancelar-pedido",
      "pedir-dono",
    ]);
  });
});

describe("3. chamado com saudação dispara; menção continua fora", () => {
  it("sondas da reauditoria 2", () => {
    for (const frase of [
      "oi atendente",
      "boa noite atendente",
      "atendente boa noite",
      "boa tarde, atendente",
      "olá atendente",
      "ei atendente",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe("pedir-atendente");
    }
    expect(detectarIntencaoUrgente("oi dono")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("gerente, boa noite")?.tipo).toBe("pedir-dono");
  });

  it("pares de saudação/dono/gerente/humano", () => {
    expect(detectarIntencaoUrgente("bom dia, gerente")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("boa noite, dono")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("oi, boa noite, atendente")?.tipo).toBe(
      "pedir-atendente",
    );
    expect(detectarIntencaoUrgente("atendente, oi")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("oi humano")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("oi atendente, tudo bem?")?.tipo).toBe(
      "pedir-atendente",
    );
    expect(detectarIntencaoUrgente("por favor, atendente")?.tipo).toBe(
      "pedir-atendente",
    );
    expect(detectarIntencaoUrgente("preciso de atendimento")?.tipo).toBe(
      "pedir-atendente",
    );
    // chamado seco de antes continua
    expect(detectarIntencaoUrgente("atendente")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("dono")?.tipo).toBe("pedir-dono");
  });

  it("menção em frase continua sem disparar", () => {
    expect(detectarIntencaoUrgente("a atendente foi ótima")).toBeNull();
    expect(detectarIntencaoUrgente("oi, a atendente foi ótima")).toBeNull();
    expect(detectarIntencaoUrgente("boa noite, o dono da casa pediu uma pizza")).toBeNull();
    expect(detectarIntencaoUrgente("o gerente da outra loja é meu primo")).toBeNull();
    expect(detectarIntencaoUrgente("oi, quero uma pizza de calabresa")).toBeNull();
    expect(detectarIntencaoUrgente("boa noite")).toBeNull();
  });
});

describe("4. mudar pra sabor dispara; anular/desfazer/desistir é cancelar", () => {
  it("sondas da reauditoria 2 (mudar)", () => {
    expect(detectarIntencaoUrgente("muda pra calabresa")?.tipo).toBe("mudar-pedido");
    expect(detectarIntencaoUrgente("muda pra calabresa por favor")?.tipo).toBe(
      "mudar-pedido",
    );
    expect(detectarIntencaoUrgente("troca pra frango")?.tipo).toBe("mudar-pedido");
    expect(detectarIntencaoUrgente("altera o ponto da carne")?.tipo).toBe("mudar-pedido");
    // controles que já disparavam continuam
    expect(detectarIntencaoUrgente("troca o endereço")?.tipo).toBe("mudar-pedido");
    expect(detectarIntencaoUrgente("quero trocar o sabor")?.tipo).toBe("mudar-pedido");
    expect(detectarIntencaoUrgente("muda para calabresa")?.tipo).toBe("mudar-pedido");
    expect(detectarIntencaoUrgente("troca a calabresa por frango")?.tipo).toBe(
      "mudar-pedido",
    );
  });

  it("sondas da reauditoria 2 (anular = cancelar, decisão registrada)", () => {
    expect(detectarIntencaoUrgente("anula meu pedido")?.tipo).toBe("cancelar-pedido");
    expect(detectarIntencaoUrgente("quero anular meu pedido")?.tipo).toBe(
      "cancelar-pedido",
    );
    expect(detectarIntencaoUrgente("desfaz meu pedido")?.tipo).toBe("cancelar-pedido");
    expect(detectarIntencaoUrgente("quero desistir do pedido")?.tipo).toBe(
      "cancelar-pedido",
    );
    expect(detectarIntencaoUrgente("desisti do pedido")?.tipo).toBe("cancelar-pedido");
  });

  it("negação dos sinônimos e do mudar-pra também não dispara", () => {
    expect(detectarIntencaoUrgente("não quero anular meu pedido")).toBeNull();
    expect(detectarIntencaoUrgente("não vou mais anular")).toBeNull();
    expect(detectarIntencaoUrgente("não quero desistir do pedido")).toBeNull();
    expect(detectarIntencaoUrgente("não muda pra calabresa")).toBeNull();
    expect(detectarIntencaoUrgente("não quero mudar pra frango")).toBeNull();
    // posposta com sinônimo: só o positivo
    expect(tipos("anula não, muda pra calabresa")).toEqual(["mudar-pedido"]);
  });

  it("tirar item não vira cancelar o pedido inteiro", () => {
    expect(detectarIntencaoUrgente("anula a borda")).toBeNull();
    expect(detectarIntencaoUrgente("desfaz isso aí")).toBeNull();
  });
});
