// Casos dos furos da REAUDITORIA 7 (2026-12-31), itens 1-3 do "Para
// voltar e passar": (1) par com "não" + pessoa genérica negada
// ("me passa pra alguém/uma pessoa", "falar com alguém", "chama
// ninguém") invertendo/apagando e a negação sozinha disparando o
// negado; (2) par com "não" + "me atende/liga/chama" negado
// invertendo/apagando, e o espelho chamado ancorado positivo +
// cancelar negado ("atendente me ajuda nao cancela", "tem alguem ai
// nao cancela") apagando tudo; (3) "urgente" no fim derrubando o
// chamado central ancorado ("tem alguem ai urgente", "atendente
// online urgente"). Frases dos furos são as sondas executadas pela
// reauditoria; variantes vizinhas e controles (vírgula antes/depois
// do "não", e/mas, pessoa nomeada, menção, pergunta comum com
// alguém, ajuda genérica, com e sem "urgente") garantem que a
// correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  decidirFluxo,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. par com 'não' + alguém/pessoa/ninguém negado: positivo fica, negação sozinha não dispara", () => {
  it("sondas invertidas: cancelar/mudar antes, genérico negado depois", () => {
    expect(tipos("quero cancelar nao me passa pra alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao me passa pra uma pessoa")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao falar com alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so cancelar nao falar com alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao me passa pra alguem")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("quero cancelar nao chama alguem")).toEqual([
      "cancelar-pedido",
    ]);
    // troca o dono pedido pelo negado, não mais
    expect(tipos("so dono nao me passa pra alguem")).toEqual(["pedir-dono"]);
    expect(
      decidirFluxo("quero cancelar nao me passa pra alguem").acao,
    ).toBe("parar-robo-avisar");
  });

  it("sondas que apagavam tudo: ninguém negado", () => {
    expect(tipos("quero cancelar nao me passa pra ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao chama ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao chama ninguem")).toEqual(["mudar-pedido"]);
    expect(
      decidirFluxo("quero cancelar nao me passa pra ninguem").acao,
    ).toBe("parar-robo-avisar");
  });

  it("negação sozinha não dispara o que ela nega", () => {
    for (const frase of [
      "nao falar com alguem",
      "nao quero falar com alguem",
      "nao me passa pra uma pessoa",
      // variantes vizinhas da negação sozinha
      "nao me passa pra alguem",
      "nao me passa pra ninguem",
      "nao chama ninguem",
      "nao chama alguem",
      "nao chama uma pessoa",
      "nao falar com uma pessoa",
      "nao quero uma pessoa",
      "nao quero alguem",
      "nao transfere pra alguem",
      "nao passa pra alguem",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });

  it("variantes vizinhas nos dois sentidos e controles que já passavam", () => {
    // conjugado/"só" + pessoa, genérico negado
    expect(tipos("cancela meu pedido nao me passa pra alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("muda pra calabresa nao chama alguem")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("so gerente nao falar com alguem")).toEqual(["pedir-dono"]);
    expect(tipos("so atendente nao me passa pra ninguem")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero cancelar nao quero falar com alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao transfere pra uma pessoa")).toEqual([
      "cancelar-pedido",
    ]);
    // cadeia de negações resolve até sobrar só o positivo
    expect(tipos("quero cancelar nao me passa pra alguem nao dono")).toEqual([
      "cancelar-pedido",
    ]);
    // genérico positivo sozinho continua chamando
    expect(tipos("me passa pra alguem")).toEqual(["pedir-atendente"]);
    expect(tipos("me passa pra uma pessoa")).toEqual(["pedir-atendente"]);
    expect(tipos("falar com alguem")).toEqual(["pedir-atendente"]);
    expect(tipos("falar com uma pessoa")).toEqual(["pedir-atendente"]);
    expect(tipos("chama alguem")).toEqual(["pedir-atendente"]);
    expect(tipos("quero falar com alguem")).toEqual(["pedir-atendente"]);
    // controles com pessoa nomeada que já passavam
    expect(tipos("quero cancelar nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao falar com o dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("so cancelar nao chama o gerente")).toEqual([
      "cancelar-pedido",
    ]);
    // vírgula antes do "não" e ligação e/mas: positivo primeiro
    expect(tipos("quero cancelar, nao me passa pra alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar e nao me passa pra alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar mas nao falar com alguem")).toEqual([
      "cancelar-pedido",
    ]);
    // vírgula DEPOIS do "não": correção posposta, vale o que vem depois
    expect(tipos("quero cancelar nao, me passa pra alguem")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("so dono nao, me passa pra alguem")).toEqual([
      "pedir-atendente",
    ]);
  });
});

describe("2. par com 'não' + 'me atende/liga/chama' negado e espelho do chamado ancorado", () => {
  it("sondas invertidas: cancelar/mudar antes, 'me atende' negado depois", () => {
    expect(tipos("quero cancelar nao me atende")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so cancelar nao me atende")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero mudar nao me atende")).toEqual(["mudar-pedido"]);
    expect(tipos("cancela meu pedido nao me atende")).toEqual([
      "cancelar-pedido",
    ]);
    expect(decidirFluxo("quero cancelar nao me atende").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("sondas que apagavam tudo: pessoa antes, direto negado depois", () => {
    expect(tipos("so dono nao me atende")).toEqual(["pedir-dono"]);
    expect(tipos("so atendente nao me atende")).toEqual(["pedir-atendente"]);
    expect(tipos("quero cancelar nao atende")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero cancelar nao me liga")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero cancelar nao me chama")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so cancelar nao me chama")).toEqual(["cancelar-pedido"]);
    expect(decidirFluxo("so dono nao me atende").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("variantes vizinhas do direto negado e negação sozinha", () => {
    expect(tipos("quero mudar nao me liga")).toEqual(["mudar-pedido"]);
    expect(tipos("quero mudar nao atende")).toEqual(["mudar-pedido"]);
    expect(tipos("muda pra calabresa nao me atende")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("so gerente nao me liga")).toEqual(["pedir-dono"]);
    expect(tipos("so atendente nao me chama")).toEqual(["pedir-atendente"]);
    expect(tipos("quero cancelar nao me atende nao dono")).toEqual([
      "cancelar-pedido",
    ]);
    // direto negado sozinho não chama; positivo sozinho chama
    expect(detectarIntencaoUrgente("nao me atende")).toBeNull();
    expect(detectarIntencaoUrgente("nao atende")).toBeNull();
    expect(detectarIntencaoUrgente("nao me liga")).toBeNull();
    expect(detectarIntencaoUrgente("nao me chama")).toBeNull();
    expect(tipos("me atende")).toEqual(["pedir-atendente"]);
    expect(tipos("atende ai")).toEqual(["pedir-atendente"]);
    // controles que já funcionavam
    expect(tipos("me atende nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("quero falar com alguem nao cancelar")).toEqual([
      "pedir-atendente",
    ]);
    // vírgula DEPOIS do "não": correção posposta
    expect(tipos("quero cancelar nao, me atende")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("so dono nao, me atende")).toEqual(["pedir-atendente"]);
  });

  it("espelho: chamado ancorado positivo + negado depois dispara o positivo", () => {
    expect(tipos("atendente me ajuda nao cancela meu pedido")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("me ajuda atendente nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("tem alguem ai nao cancela")).toEqual(["pedir-atendente"]);
    expect(
      decidirFluxo("atendente me ajuda nao cancela meu pedido").acao,
    ).toBe("parar-robo-avisar");
    // variantes vizinhas: dono/gerente, ajuda com objeto/urgente,
    // online, alguém aí urgente, transferência negada depois
    expect(tipos("gerente me ajuda nao cancela")).toEqual(["pedir-dono"]);
    expect(tipos("ajuda gerente nao cancela")).toEqual(["pedir-dono"]);
    expect(tipos("alguem ai me ajuda nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("alguem ai me ajuda urgente nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("atendente me ajuda com meu pedido nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("tem gerente online nao cancela")).toEqual(["pedir-dono"]);
    expect(tipos("gerente online urgente nao cancela")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("atendente online nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("tem alguem ai urgente nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("atendente me ajuda nao me passa pro dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("tem alguem ai nao me passa pro dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("so alguem nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("so uma pessoa nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("oi atendente me ajuda nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("oi, tem alguem ai nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    // vírgula DEPOIS do "não": correção, vale o que vem depois
    expect(tipos("atendente me ajuda nao, cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("tem alguem ai nao, cancela")).toEqual(["cancelar-pedido"]);
    expect(tipos("me atende nao, cancela")).toEqual(["cancelar-pedido"]);
    // menção e ajuda genérica continuam sem disparar
    expect(detectarIntencaoUrgente("a atendente me ajuda sempre")).toBeNull();
    expect(detectarIntencaoUrgente("me ajuda")).toBeNull();
    expect(detectarIntencaoUrgente("preciso de ajuda")).toBeNull();
    expect(detectarIntencaoUrgente("alguem pode me ajudar")).toBeNull();
    expect(
      detectarIntencaoUrgente("a atendente nao cancela pedidos"),
    ).toBeNull();
    expect(detectarIntencaoUrgente("o dono nao cancela")).toBeNull();
    expect(
      detectarIntencaoUrgente("uma pessoa nao cancela pedidos"),
    ).toBeNull();
  });
});

describe("3. 'urgente' no chamado central ancorado dispara a pessoa certa", () => {
  it("alguém aí/ajuda/online com urgente chama a atendente", () => {
    for (const frase of [
      "tem alguem ai urgente",
      "alguem ai me ajuda urgente",
      "atendente online urgente",
      "humano online urgente",
      "oi tem alguem ai urgente",
      "alguem ai por favor urgente",
      "alguem ai agora urgente",
      // variantes vizinhas
      "alguem online urgente",
      "tem alguem ai agora urgente",
      "tem alguem online urgente",
      "alguem urgente",
      "atendente urgente",
      "oi atendente urgente",
      "humano urgente",
      "tem atendente online urgente",
      "atendente urgente me ajuda",
      // controles sem urgente que já disparavam
      "tem alguem ai",
      "atendente online",
      "tem atendente ai urgente",
      "atendente ai urgente",
      "me atende urgente",
      "preciso de atendente urgente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    expect(decidirFluxo("tem alguem ai urgente").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("pessoa do dono online/urgente chama o dono", () => {
    for (const frase of [
      "gerente online urgente",
      "responsavel online urgente",
      "tem gerente online urgente",
      "tem responsavel online urgente",
      // variantes vizinhas
      "dono online urgente",
      "gerente urgente",
      "oi gerente urgente",
      "tem gerente ai urgente",
      // controles sem urgente / já disparavam
      "tem gerente online",
      "dono ai urgente",
      "chama o gerente urgente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
  });

  it("negativos com e sem urgente continuam sem disparar", () => {
    for (const frase of [
      // menção
      "a atendente online foi otima",
      "a gerente online atendeu bem",
      "o dono esta online",
      "a atendente esta online",
      "o dono esta online urgente",
      // pergunta comum com alguém
      "tem alguem vegetariano ai urgente",
      "tem alguem vegetariano ai",
      "alguem sabe o preco urgente",
      "alguem sabe o preco",
      "tem alguem com troco ai",
      "tem alguem com troco ai urgente",
      "alguem ai quer sobremesa urgente",
      // ajuda genérica sem pessoa
      "preciso de ajuda urgente",
      "me ajuda urgente",
      "ajuda urgente",
      "pessoal me ajuda urgente",
      "ajuda a atendente urgente",
      "atendente ajuda os clientes urgente",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });
});
