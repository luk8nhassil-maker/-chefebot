// Casos dos furos da REAUDITORIA 9 (2026-12-31), itens 1-3 do "Para
// voltar e passar": (1) "só <pessoa> não precisa/vai/sem
// ligar/chamar/falar…" apagando tudo ([]); (2) par com "não
// manda/traz/coloca/pede/telefonar <pessoa>" invertendo/apagando o
// positivo; (3) "agora" ANTES do chamado ancorado apagando o chamado
// ("agora atendente"). Frases dos furos são as sondas executadas pela
// reauditoria; variantes vizinhas e controles (positivos que já
// passavam, menção, pergunta comum, ajuda genérica, negação sozinha,
// vírgula antes/depois do "não", e/mas, espelhos) garantem que a
// correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  decidirFluxo,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. 'só <pessoa> não precisa/vai/sem ligar/chamar/falar…': só a pessoa positiva", () => {
  it("sondas que apagavam tudo ([])", () => {
    for (const frase of [
      "so gerente nao precisa ligar pra ninguem",
      "so gerente nao precisa chamar ninguem",
      "so responsavel nao precisa ligar pra alguem",
      "so gerente sem chamar ninguem",
      // vírgula/"mas" antes do "não" também apagavam
      "so gerente, nao precisa ligar pra ninguem",
      "so gerente mas nao precisa ligar pra ninguem",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    for (const frase of [
      "so atendente nao precisa ligar pra ninguem",
      "so atendente nao vai ligar pro gerente",
      "so atendente sem falar com ninguem",
      "so humano nao vai falar com ninguem",
      "so humano nao precisa falar com ninguem",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    expect(tipos("so dono nao precisa falar com ninguem")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("so dono sem ligar pra alguem")).toEqual(["pedir-dono"]);
    expect(
      decidirFluxo("so gerente nao precisa ligar pra ninguem").acao,
    ).toBe("parar-robo-avisar");
  });

  it("variantes vizinhas de auxiliar/'sem' e controles que já passavam", () => {
    for (const frase of [
      "somente gerente nao precisa ligar pra ninguem",
      "so gerente nao precisa mais ligar pra ninguem",
      "so gerente nao quer ligar pra ninguem",
      "so gerente nao pretende chamar ninguem",
      "so gerente nao e pra ligar pra ninguem",
      "so gerente sem precisar ligar pra ninguem",
      "so gerente, sem ligar pra alguem",
      "so gerente mas sem chamar ninguem",
      "so dono nao vai telefonar pra atendente",
      "so gerente nao precisa mandar atendente",
      // controles da reauditoria 9 que já funcionavam
      "so gerente nao ligar pra ninguem",
      "quero gerente nao precisa ligar pra ninguem",
      "chama o gerente nao precisa ligar pra ninguem",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    for (const frase of [
      "apenas atendente sem falar com ninguem",
      "so atendente nao precisa telefonar pra ninguem",
      "tem alguem ai nao precisa ligar pra ninguem",
      "atendente me ajuda nao precisa ligar pra ninguem",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    expect(tipos("so cancelar nao precisa ligar pra ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    // espelho: negado antes, "só <pessoa>" depois
    expect(tipos("nao precisa ligar pra ninguem so gerente")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("sem falar com alguem so atendente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("nao cancela so atendente")).toEqual(["pedir-atendente"]);
  });

  it("negação sozinha com auxiliar/'sem' não dispara", () => {
    for (const frase of [
      "nao precisa ligar pra ninguem",
      "nao vai ligar pro gerente",
      "nao precisa falar com ninguem",
      "sem ligar pra alguem",
      "sem chamar ninguem",
      "sem falar com ninguem",
      "nao vai chamar a atendente",
      "nao precisa chamar atendente",
      "sem falar com atendente",
      "sem chamar o dono",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });
});

describe("2. par com 'não manda/traz/coloca/pede/telefonar <pessoa>': só o positivo", () => {
  it("sondas invertidas: disparava o negado, apagava o positivo", () => {
    for (const frase of [
      "quero cancelar nao manda atendente",
      "quero cancelar nao traz um humano aqui",
      "quero cancelar nao coloca um humano",
      "quero cancelar nao pede atendente",
      "quero cancelar nao telefonar pra atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["cancelar-pedido"]);
    }
    for (const frase of [
      "quero mudar nao manda a atendente",
      "quero mudar nao pede o dono",
      "quero mudar nao telefonar pro dono",
    ]) {
      expect(tipos(frase), frase).toEqual(["mudar-pedido"]);
    }
    expect(decidirFluxo("quero cancelar nao manda atendente").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("sondas que apagavam tudo ([])", () => {
    expect(tipos("cancela meu pedido nao manda gerente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so cancelar nao traz atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("muda o sabor nao coloca o dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("so dono nao telefonar pra atendente")).toEqual([
      "pedir-dono",
    ]);
  });

  it("variantes vizinhas nos dois sentidos", () => {
    for (const frase of [
      "quero cancelar nao mande a atendente",
      "quero cancelar nao coloque o dono",
      "quero cancelar nao telefona pra atendente",
      "quero cancelar sem manda atendente",
      "quero cancelar, nao manda atendente",
      "quero cancelar nao manda atendente nao dono",
    ]) {
      expect(tipos(frase), frase).toEqual(["cancelar-pedido"]);
    }
    for (const frase of [
      "quero mudar nao traga um humano",
      "quero mudar nao peca a atendente",
      "quero mudar mas nao traz o dono",
    ]) {
      expect(tipos(frase), frase).toEqual(["mudar-pedido"]);
    }
    // pessoa positiva antes / espelho com o verbo de pedido positivo
    expect(tipos("so atendente nao manda gerente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("manda atendente ai nao traz gerente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("telefonar pra atendente nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("pede o dono nao cancela")).toEqual(["pedir-dono"]);
    // negado antes, positivo depois (controle da reauditoria 9)
    expect(tipos("nao manda atendente quero cancelar")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("nao telefonar pra atendente quero mudar")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("nao manda atendente so dono")).toEqual(["pedir-dono"]);
    // positivos estabelecidos continuam chamando a pessoa certa
    expect(tipos("manda atendente ai")).toEqual(["pedir-atendente"]);
    expect(tipos("quero que mande a atendente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero telefonar pra atendente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero telefonar pro dono")).toEqual(["pedir-dono"]);
  });

  it("negação sozinha não dispara e positivo solto não estabelecido segue fora", () => {
    for (const frase of [
      "nao manda atendente",
      "nao manda atendente ai",
      "nao traz um humano ai",
      "nao coloca um humano",
      "nao pede o dono ai",
      "nao telefonar pra atendente",
      "nao manda gerente ai",
      // menores registrados: positivo solto sem marca não vira chamado
      "traz o dono",
      "coloca um humano",
      "pede a atendente",
      "telefonar pra atendente",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });
});

describe("3. 'agora' antes do chamado ancorado dispara a pessoa certa", () => {
  it("sondas que apagavam o chamado central ([])", () => {
    for (const frase of [
      "agora atendente",
      "agora alguem ai",
      "agora tem alguem ai",
      "agora humano online",
      "agora me ajuda atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    expect(tipos("agora gerente")).toEqual(["pedir-dono"]);
    expect(decidirFluxo("agora atendente").acao).toBe("parar-robo-avisar");
  });

  it("variantes vizinhas, espelho do par e controles de sufixo", () => {
    for (const frase of [
      "oi agora atendente",
      "agora por favor atendente",
      "urgente agora alguem ai",
      "agora boa noite atendente",
      "gente agora tem alguem ai",
      "agora atendente online",
      "agora atendente me ajuda",
      // espelho: chamado com "agora" + negado depois
      "agora atendente nao cancela",
      "agora alguem ai nao cancela",
      // enfeite no termo negado não inverte o positivo
      "quero cancelar nao agora atendente",
      // controles: "agora" no fim já disparava
      "atendente agora",
      "alguem ai agora",
      "me ajuda agora atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(
        frase.startsWith("quero cancelar")
          ? ["cancelar-pedido"]
          : ["pedir-atendente"],
      );
    }
    for (const frase of [
      "agora urgente gerente",
      "agora gerente online",
      "agora tem gerente online",
      "agora ajuda gerente",
      "agora me ajuda gerente",
      "agora gerente online nao cancela",
      "gerente agora",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
  });

  it("negativos com 'agora' prefixo continuam sem disparar", () => {
    for (const frase of [
      // menção
      "agora a atendente foi otima",
      "agora o dono online pediu pizza",
      "agora atendente chegou",
      "agora gerente online atendeu bem",
      // pergunta comum / ajuda genérica
      "agora preciso de ajuda",
      "agora alguem sabe o preco",
      "agora tem alguem com troco ai",
      "agora me ajuda",
      "agora me ajuda gente",
      "agora ajuda a atendente",
      // negação sozinha e enfeite sozinho
      "agora nao quero atendente",
      "agora nao cancela meu pedido",
      "agora",
      "oi agora",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });
});
