// Casos dos furos da REAUDITORIA 8 (2026-12-31), itens 1-2 do "Para
// voltar e passar": (1) "urgente"/"por favor" ANTES do chamado
// ancorado apagando o chamado central ("urgente atendente",
// "urgente alguem ai", "oi urgente atendente", "urgente me ajuda
// atendente", "por favor alguem ai"); (2) par com "não ligar pra
// <pessoa>" invertendo/apagando ("quero mudar nao ligar pra alguem"
// -> pedir-atendente, "quero cancelar nao ligar pra ninguem" -> []).
// Frases dos furos são as sondas executadas pela reauditoria;
// variantes vizinhas e controles (menção, pergunta comum, ajuda
// genérica com/sem urgente, vírgula antes/depois do "não", e/mas,
// espelho do chamado ancorado, negação sozinha, controles
// "não liga pra ninguém"/"não me ligar"/"não chamar alguém" que já
// passavam) garantem que a correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  decidirFluxo,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. 'urgente'/'por favor' antes do chamado ancorado dispara a pessoa certa", () => {
  it("sondas: chamado seco/com saudação com enfeite-prefixo", () => {
    for (const frase of [
      "urgente atendente",
      "urgente humano",
      "oi urgente atendente",
      "urgente boa noite atendente",
      // variantes vizinhas
      "boa noite urgente atendente",
      "urgente oi atendente",
      "por favor urgente atendente",
      "urgente por favor atendente",
      "urgente, atendente",
      "oi, urgente atendente",
      "urgente atendimento",
      "por favor humano",
      "gente urgente atendente",
      "pessoal por favor atendente",
      // controles sem enfeite / enfeite no fim que já disparavam
      "atendente",
      "oi atendente",
      "atendente urgente",
      "por favor atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    for (const frase of [
      "urgente gerente",
      "urgente dono",
      "urgente responsavel",
      // variantes vizinhas
      "oi urgente gerente",
      "urgente boa noite dono",
      "por favor urgente responsavel",
      "urgente, gerente",
      "gente urgente dono",
      // controles que já disparavam
      "gerente",
      "oi dono",
      "gerente urgente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    expect(decidirFluxo("urgente atendente").acao).toBe("parar-robo-avisar");
  });

  it("sondas: alguém-aí/online e pessoa-online com enfeite-prefixo", () => {
    for (const frase of [
      "urgente alguem ai",
      "urgente tem alguem ai",
      "urgente alguem online",
      "urgente humano online",
      "por favor alguem ai",
      // variantes vizinhas
      "por favor tem alguem ai",
      "oi por favor alguem ai",
      "oi urgente tem alguem ai",
      "urgente tem alguem online",
      "tem urgente alguem ai",
      "tem por favor alguem ai",
      "gente urgente tem alguem ai",
      "pessoal por favor alguem ai",
      "urgente atendente online",
      "urgente tem atendente online",
      // controles que já disparavam
      "tem alguem ai",
      "alguem ai por favor",
      "tem alguem ai urgente",
      "humano online",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    for (const frase of [
      "urgente gerente online",
      "urgente dono online",
      "urgente responsavel online",
      // variantes vizinhas
      "urgente tem gerente online",
      "oi urgente gerente online",
      "por favor gerente online",
      // controles que já disparavam
      "gerente online",
      "tem gerente online urgente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    expect(decidirFluxo("por favor alguem ai").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("sondas: vocativo de ajuda com enfeite-prefixo e espelho do par", () => {
    expect(tipos("urgente me ajuda atendente")).toEqual(["pedir-atendente"]);
    for (const frase of [
      // variantes vizinhas do vocativo de ajuda
      "urgente ajuda atendente",
      "urgente atendente me ajuda",
      "por favor me ajuda atendente",
      "ajuda por favor atendente",
      "oi urgente me ajuda atendente",
      "oi me ajuda atendente",
      "gente me ajuda atendente",
      // espelho: chamado ancorado com enfeite + negado depois
      "urgente atendente nao cancela",
      "oi urgente atendente nao cancela",
      "por favor alguem ai nao cancela",
      "urgente tem alguem ai nao cancela",
      "urgente me ajuda atendente nao cancela",
      // enfeite no termo negado não inverte o positivo
      "quero cancelar nao urgente atendente",
      "quero cancelar nao por favor atendente",
      "quero cancelar nao urgente me passa pra alguem",
    ]) {
      expect(tipos(frase), frase).toEqual(
        frase.startsWith("quero cancelar")
          ? ["cancelar-pedido"]
          : ["pedir-atendente"],
      );
    }
    for (const frase of [
      "urgente me ajuda gerente",
      "urgente ajuda dono",
      "oi urgente me ajuda gerente",
      "urgente gerente online nao cancela",
      "urgente gerente nao cancela",
      "por favor dono nao cancela",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    // vírgula DEPOIS do "não" continua correção, mesmo com enfeite
    expect(tipos("urgente atendente nao, cancela")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("atendente nao, urgente cancela")).toEqual([
      "cancelar-pedido",
    ]);
  });

  it("negativos com/sem urgente continuam sem disparar", () => {
    for (const frase of [
      // menção
      "urgente a atendente foi otima",
      "por favor a atendente foi otima",
      "urgente atendente foi otima",
      "urgente a gerente online atendeu bem",
      "urgente gerente online atendeu bem",
      "urgente o dono online pediu pizza",
      "gente a atendente foi otima",
      "a atendente urgente foi otima",
      // pergunta comum com alguém
      "urgente alguem sabe o preco",
      "por favor alguem sabe o preco",
      "urgente tem alguem vegetariano ai",
      "urgente alguem ai quer pizza",
      "por favor alguem quer sobremesa",
      "urgente tem alguem com troco ai",
      "alguem sabe o preco urgente",
      // ajuda genérica sem pessoa, com e sem enfeite
      "urgente preciso de ajuda",
      "por favor preciso de ajuda",
      "urgente me ajuda",
      "urgente me ajuda gente",
      "por favor me ajuda gente",
      "me ajuda urgente gente",
      "preciso de ajuda urgente",
      "me ajuda",
      "preciso de ajuda",
      // ajudar A pessoa e prefixos não estabelecidos (menores)
      "urgente ajuda a atendente",
      "por favor ajuda a atendente",
      "ajuda a atendente urgente",
      "socorro urgente",
      "urgente socorro",
      "socorro atendente",
      // enfeite/saudação sozinhos
      "urgente",
      "por favor",
      "oi urgente",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });
});

describe("2. par com 'não ligar pra <pessoa>': só o positivo, nunca inverte nem []", () => {
  it("sondas invertidas: mudar/cancelar antes, ligar negado depois", () => {
    expect(tipos("quero mudar nao ligar pra alguem")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("quero cancelar nao ligar pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(decidirFluxo("quero mudar nao ligar pra alguem").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("sondas que apagavam tudo: ninguém negado", () => {
    expect(tipos("quero cancelar nao ligar pra ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so dono nao ligar pra ninguem")).toEqual(["pedir-dono"]);
    expect(decidirFluxo("so dono nao ligar pra ninguem").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("variantes vizinhas nos dois sentidos", () => {
    // pessoa/genérico negado em todas as formas
    expect(tipos("quero cancelar nao ligar pra uma pessoa")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao ligar pra gerente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao ligar pro dono")).toEqual(["mudar-pedido"]);
    expect(tipos("quero cancelar nao ligar para a atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero anular nao ligar pra ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero trocar nao ligar pra alguem")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("cancela meu pedido nao ligar pra alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("muda pra calabresa nao ligar pra atendente")).toEqual([
      "mudar-pedido",
    ]);
    // pessoa positiva antes, ligar negado depois
    expect(tipos("so gerente nao ligar pra alguem")).toEqual(["pedir-dono"]);
    expect(tipos("so atendente nao ligar pra dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("so humano nao ligar pra ninguem")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero dono nao ligar pra atendente")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("quero atendente nao ligar pro gerente")).toEqual([
      "pedir-atendente",
    ]);
    // espelho: chamado ancorado positivo + ligar negado
    expect(tipos("tem alguem ai nao ligar pra ninguem")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("atendente me ajuda nao ligar pra dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("gerente online nao ligar pra alguem")).toEqual([
      "pedir-dono",
    ]);
    // cadeia, vírgula antes do "não", ligação e/mas, "me ligar pra"
    expect(tipos("quero cancelar nao ligar pra alguem nao dono")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar, nao ligar pra alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar e nao ligar pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar mas nao ligar pra ninguem")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("quero cancelar nao me ligar pra alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so dono nao me ligar pra ninguem")).toEqual(["pedir-dono"]);
    // infinitivo seco / pra mim no termo negado também não apaga
    expect(tipos("quero cancelar nao ligar")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero cancelar nao ligar pra mim")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so dono nao ligar pra mim")).toEqual(["pedir-dono"]);
  });

  it("negação sozinha não dispara e controles que já passavam seguem", () => {
    for (const frase of [
      "nao ligar pra alguem",
      "nao ligar pra atendente",
      "nao ligar pra dono",
      "nao ligar pra ninguem",
      "nao ligar pra uma pessoa",
      "nao ligar pra gerente",
      "nao quero ligar pra alguem",
      "nao quero ligar pro dono",
      "nao precisa ligar pra atendente",
      "nao me ligar pra alguem",
      "nao ligar pra mim",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
    // controles da reauditoria 8 que já funcionavam
    expect(tipos("quero cancelar nao liga pra ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao me ligar")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao chamar alguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao chamar ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(detectarIntencaoUrgente("nao liga pra ninguem")).toBeNull();
    expect(detectarIntencaoUrgente("nao me ligar")).toBeNull();
    // positivo com "quero" continua chamando a pessoa certa
    expect(tipos("quero ligar pra atendente")).toEqual(["pedir-atendente"]);
    expect(tipos("quero ligar pro dono")).toEqual(["pedir-dono"]);
  });
});
