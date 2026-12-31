// Casos dos furos da REAUDITORIA 10 (2026-12-31), itens 1-2 do "Para
// voltar e passar": (1) "só <pessoa>" ainda apagava/invertia com
// artigo ("só o gerente…"), "nem", auxiliar "tem que",
// "precisa/vai/quer passar/transferir pra <pessoa>" e ajuda negada;
// (2) par com "não mandem/tragam/coloquem/peçam/telefone/telefonem
// <pessoa>" e cadeia "não manda chamar/ligar/falar", "não pede pra
// chamar/ligar" invertia/apagava o positivo. Frases dos furos são as
// sondas executadas pela reauditoria; cruzamentos vizinhos (artigo +
// nem + tem que + passar + ajuda + plural + cadeia combinados) e
// controles (positivos preservados, menção, negação sozinha sem
// pedido central, "agora" antes do chamado da reauditoria 9)
// garantem que a correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  decidirFluxo,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. 'só <pessoa>' com artigo/'nem'/'tem que'/passar/ajuda negada: só a pessoa positiva", () => {
  it("artigo entre 'só' e a pessoa apagava tudo ([])", () => {
    for (const frase of [
      "so o gerente nao precisa ligar pra ninguem",
      "so o dono sem falar com ninguem",
      "apenas o dono nao precisa falar com ninguem",
      "so o gerente nao manda atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    for (const frase of [
      "so a atendente nao precisa chamar ninguem",
      "somente a atendente nao vai ligar pro gerente",
      "so a atendente nao manda gerente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    expect(
      decidirFluxo("so o gerente nao precisa ligar pra ninguem").acao,
    ).toBe("parar-robo-avisar");
  });

  it("'nem' no termo negado apagava tudo ([])", () => {
    expect(tipos("so gerente nao precisa nem ligar pra ninguem")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("so gerente nao precisa nem mandar atendente")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("so atendente sem nem chamar ninguem")).toEqual([
      "pedir-atendente",
    ]);
    // controles com verbo positivo que já funcionavam
    expect(tipos("quero cancelar nao precisa nem ligar pra ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so cancelar nao precisa nem mandar atendente")).toEqual([
      "cancelar-pedido",
    ]);
  });

  it("auxiliar 'tem que' apagava/invertia", () => {
    expect(tipos("so gerente nao tem que ligar pra ninguem")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("so atendente nao tem que falar com ninguem")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero cancelar nao tem que ligar pra ninguem")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao tem que chamar o dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(
      decidirFluxo("quero cancelar nao tem que ligar pra ninguem").acao,
    ).toBe("parar-robo-avisar");
  });

  it("passar/transferir com auxiliar invertia/apagava", () => {
    for (const frase of [
      "so gerente nao vai passar pra atendente",
      "so dono nao quer passar pra atendente",
      "so gerente nao precisa passar pra atendente",
      "so gerente nao precisa transferir pra atendente",
      "so gerente nao precisa me passar pra atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    for (const frase of [
      "so atendente nao quer passar pro gerente",
      "so atendente nao vai transferir pro dono",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    // controles que já passavam
    expect(tipos("quero cancelar nao precisa passar pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so cancelar nao precisa passar pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so dono sem transferir pra ninguem")).toEqual([
      "pedir-dono",
    ]);
  });

  it("ajuda negada apagava o 'só <pessoa>' ([])", () => {
    expect(tipos("so gerente nao precisa de ajuda")).toEqual(["pedir-dono"]);
    expect(tipos("so gerente sem ajuda")).toEqual(["pedir-dono"]);
    expect(tipos("so atendente nao quero ajuda")).toEqual([
      "pedir-atendente",
    ]);
    // controles que já passavam
    expect(tipos("quero gerente nao precisa de ajuda")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("so cancelar nao precisa de ajuda")).toEqual([
      "cancelar-pedido",
    ]);
  });

  it("cruzamentos vizinhos dos slots e espelho negado-antes", () => {
    for (const frase of [
      "so o gerente nao precisa nem passar pra atendente",
      "somente um gerente sem nem ajuda",
      "so o dono nao pode nem transferir pra atendente",
      "so gerente nao nem precisa ligar pra ninguem",
      "so gerente nao precisa ligar nem pra ninguem",
      "so gerente nao manda nem atendente",
      "so gerente sem a ajuda de ninguem",
      "so gerente nao quer essa ajuda",
      "so gerente nao tem que ajudar ninguem",
      "so gerente nao vai me passar pra atendente",
      "agora so o gerente nao precisa de ajuda",
      "so o gerente agora nao mandem atendente",
      "quero so o gerente nao precisa ligar pra ninguem",
      "so o gerente, nao precisa nem de ajuda",
      "so gerente mas nao precisa de ajuda",
      // espelho: negado antes, "só <artigo> <pessoa>" depois
      "nao precisa de ajuda so gerente",
      "sem ajuda so o dono",
      "nao precisa nem passar pra atendente so gerente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    for (const frase of [
      "so a atendente nao tem que mandar chamar gerente",
      "apenas uma atendente nao quer a ajuda do gerente",
      "so a atendente nao e pra passar pro gerente",
      "so uma pessoa nao precisa de ajuda",
      "so a pessoa nao mandem gerente",
      "tem alguem ai nao mandem gerente",
      "tem alguem ai nao tem que ligar pra ninguem",
      "atendente me ajuda nao vai passar pro dono",
      "nao tem que ligar pra ninguem so a atendente",
      "sem nem chamar ninguem so a atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    expect(tipos("so o gerente me ajuda nao precisa de ajuda")).toEqual([
      "pedir-dono",
    ]);
  });

  it("menção continua fora e negação sozinha não cria aviso", () => {
    for (const frase of [
      "o gerente nao precisa ligar pra ninguem",
      "a atendente nao manda gerente",
      "o dono nao tem que chamar ninguem",
      "a atendente nao precisa de ajuda",
      "o gerente nao vai passar pra atendente",
      "nao vai passar pra atendente",
      "nao precisa passar pra atendente",
      "nao tem que ligar pra ninguem",
      "nao precisa nem passar pra atendente",
      "nao vai transferir pro dono",
      "sem ajuda",
      "nao precisa de ajuda",
      "nao quero ajuda do dono",
      "sem nem chamar ninguem",
      "preciso de ajuda",
      "me ajuda",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });
});

describe("2. par com 'não mandem/tragam/coloquem/peçam/telefonem' e cadeia negada: só o positivo", () => {
  it("conjugações plurais invertiam (disparava o negado)", () => {
    for (const frase of [
      "quero cancelar nao mandem atendente",
      "quero cancelar nao coloquem um humano",
      "quero cancelar nao telefone pra atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["cancelar-pedido"]);
    }
    for (const frase of [
      "quero mudar nao tragam o dono",
      "quero mudar nao pecam o gerente",
      "quero mudar nao telefonem pro dono",
    ]) {
      expect(tipos(frase), frase).toEqual(["mudar-pedido"]);
    }
    expect(decidirFluxo("quero cancelar nao mandem atendente").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("conjugações plurais apagavam tudo ([])", () => {
    expect(tipos("so cancelar nao mandem atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("cancela meu pedido nao telefone pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so gerente nao mandem atendente")).toEqual(["pedir-dono"]);
  });

  it("cadeia de pedido negada invertia", () => {
    for (const frase of [
      "quero cancelar nao manda chamar atendente",
      "quero cancelar nao manda ligar pra atendente",
      "quero cancelar nao manda falar com atendente",
      "quero cancelar nao pede pra chamar o dono",
      "so cancelar nao manda chamar atendente",
    ]) {
      expect(tipos(frase), frase).toEqual(["cancelar-pedido"]);
    }
    expect(tipos("quero mudar nao pede pra ligar pro dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(
      decidirFluxo("quero cancelar nao manda chamar atendente").acao,
    ).toBe("parar-robo-avisar");
  });

  it("cruzamentos vizinhos: plural/cadeia com auxiliar, 'nem', 'sem', conjugado central", () => {
    for (const frase of [
      "quero cancelar nao falem com atendente",
      "quero cancelar nao liguem pra ninguem",
      "quero cancelar nao me atendam",
      "quero cancelar sem mandar chamar atendente",
      "quero cancelar nao precisa mandar chamar atendente",
      "quero cancelar nao nem manda chamar atendente",
      "quero cancelar nao manda nem chamar atendente",
      "quero cancelar nao pede nem pra chamar o dono",
      "quero cancelar e nao mandem atendente",
      "quero cancelar mas nao manda chamar atendente",
      "cancela meu pedido nao mandem atendente",
      "cancela meu pedido nao tem que chamar o dono",
      "cancela meu pedido nao manda chamar atendente",
      "cancela meu pedido nao vai passar pra atendente",
      "cancela meu pedido nao ajuda",
      "quero cancelar nao mandem atendente nao dono",
    ]) {
      expect(tipos(frase), frase).toEqual(["cancelar-pedido"]);
    }
    for (const frase of [
      "quero mudar nao chamem o dono",
      "quero mudar nao tem que pedir pra chamar o dono",
      "muda o sabor nao tragam o dono",
      "muda o sabor nao tem que cancelar",
      "muda o sabor nao nem cancela",
    ]) {
      expect(tipos(frase), frase).toEqual(["mudar-pedido"]);
    }
    expect(tipos("cancela meu pedido nao tem que mudar o sabor")).toEqual([
      "cancelar-pedido",
    ]);
    // espelho negado-antes e correção com vírgula depois do "não"
    expect(tipos("nao mandem atendente so o gerente")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("nao manda chamar atendente so o gerente")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("so o gerente nao, cancela")).toEqual(["cancelar-pedido"]);
    expect(tipos("so gerente nao, manda chamar atendente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("cancelar nao, mandem atendente ai")).toEqual([
      "pedir-atendente",
    ]);
  });

  it("positivos preservados: plural e cadeia continuam chamando", () => {
    for (const frase of [
      "mandem atendente ai",
      "coloquem um humano ai",
      "pecam a atendente ai",
      "telefonem pra atendente ai",
      "quero que mandem a atendente",
      "manda chamar atendente",
      "mandem chamar atendente",
      "manda chamar atendente nao cancela",
      "liguem pra atendente nao cancela",
      "mandem atendente nao cancela",
      "passem pra atendente nao cancela",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    for (const frase of [
      "tragam o dono ai",
      "pede pra chamar o dono",
      "pecam pra chamar o dono",
      "pede pra chamar o dono nao cancela",
      "chamem o gerente",
      "chame o gerente",
      "falem com o dono",
      "tragam o dono nao cancela",
      "transfiram pro dono nao cancela",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    expect(tipos("cancelem meu pedido")).toEqual(["cancelar-pedido"]);
    expect(tipos("mudem o sabor")).toEqual(["mudar-pedido"]);
  });

  it("negação sozinha (plural/cadeia) não dispara e positivo solto segue fora", () => {
    for (const frase of [
      "nao mandem atendente",
      "nao tragam o dono",
      "nao pecam o gerente",
      "nao telefonem pro dono",
      "nao coloquem um humano",
      "nao telefone pra atendente",
      "nao liguem pra atendente",
      "nao chamem o dono",
      "nao falem com atendente",
      "nao manda chamar atendente",
      "nao pede pra chamar o dono",
      "agora nao mandem atendente",
      // menores registrados: positivo solto sem marca não vira chamado
      "traz o dono",
      "coloca um humano",
      "pede a atendente",
      "telefonar pra atendente",
    ]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });

  it("'agora' antes do chamado ancorado continua disparando (reauditoria 9)", () => {
    expect(tipos("agora atendente")).toEqual(["pedir-atendente"]);
    expect(tipos("agora gerente")).toEqual(["pedir-dono"]);
    expect(tipos("agora gerente nao cancela")).toEqual(["pedir-dono"]);
    expect(detectarIntencaoUrgente("agora a gerente chegou")).toBeNull();
  });
});
