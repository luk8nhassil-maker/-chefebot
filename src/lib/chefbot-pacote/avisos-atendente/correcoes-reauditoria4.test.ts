// Casos dos furos da REAUDITORIA 4 (2026-12-31), itens 1-2 do "Para
// voltar e passar": par de infinitivos com "não" no meio apagando/
// invertendo o urgente e pedido central de atendente perdido
// (passa/transfere, atender sem "me", atende aqui/eu/a gente/logo,
// "tem atendente?"). Frases dos furos são as sondas executadas pela
// reauditoria; espelhos, pares da mesma classe e controles (vírgula,
// conjugado posposto, menção, horário, negação) garantem que a
// correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  decidirFluxo,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. par de infinitivos com 'não' dispara o positivo, nunca [] nem o negado", () => {
  it("sondas que davam []: é pra/pra/seco cancelar não mudar", () => {
    expect(tipos("é pra cancelar não mudar")).toEqual(["cancelar-pedido"]);
    expect(tipos("cancelar não mudar")).toEqual(["cancelar-pedido"]);
    expect(tipos("pra cancelar não pra mudar")).toEqual(["cancelar-pedido"]);
    // robô para e avisa, não segue o fluxo normal mandando link
    expect(decidirFluxo("é pra cancelar não mudar").acao).toBe(
      "parar-robo-avisar",
    );
    expect(decidirFluxo("cancelar não mudar").acao).toBe("parar-robo-avisar");
  });

  it("sondas invertidas com 'quero': positivo é o primeiro infinitivo", () => {
    expect(tipos("quero mudar nao cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("quero cancelar nao mudar")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero trocar não cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("quero alterar não cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("quero anular não mudar")).toEqual(["cancelar-pedido"]);
  });

  it("espelhos que hoje disparavam o negado agora disparam o positivo", () => {
    expect(tipos("é pra mudar não cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("só cancelar não mudar")).toEqual(["cancelar-pedido"]);
    expect(tipos("só mudar não cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("pra mudar não pra cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("mudar não cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("trocar não cancelar")).toEqual(["mudar-pedido"]);
  });

  it("pares da mesma classe: objeto entre infinitivo e 'não', segundo com objeto", () => {
    expect(tipos("quero mudar o sabor nao cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("quero cancelar meu pedido nao mudar")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao cancelar meu pedido")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("quero cancelar nao mudar o sabor")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("mudar pra calabresa nao cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("cancelar meu pedido nao mudar o sabor")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero só mudar não cancelar")).toEqual(["mudar-pedido"]);
  });

  it("controles: vírgula depois do 'não' e conjugado continuam posposta", () => {
    // correção "X não, Y": o positivo é o segundo
    expect(tipos("quero mudar não, cancelar")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero cancelar não, quero mudar o sabor")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("muda pra calabresa não, cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    // conjugado sem vírgula idem (reauditorias 2-3, sem regressão)
    expect(tipos("cancela nao muda o sabor")).toEqual(["mudar-pedido"]);
    expect(tipos("muda pra calabresa nao cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    // vírgula antes do "não": positivo primeiro, negado depois
    expect(tipos("quero mudar, não cancelar")).toEqual(["mudar-pedido"]);
    expect(tipos("muda o sabor, não cancela")).toEqual(["mudar-pedido"]);
    // "não quero <verbo>" continua negação do verbo seguinte
    expect(tipos("quero mudar o sabor não quero cancelar")).toEqual([
      "mudar-pedido",
    ]);
    // negação dos dois / posposta sozinha continua sem disparar
    expect(detectarIntencaoUrgente("não quero cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("quero mudar o sabor não")).toBeNull();
    expect(detectarIntencaoUrgente("quero cancelar meu pedido não")).toBeNull();
  });
});

describe("2. pedido central de atendente dispara pedir-atendente", () => {
  it("sondas passa/transfere pra atendente ou humano", () => {
    for (const frase of [
      "me passa pra atendente",
      "me passa para a atendente",
      "passa pra atendente",
      "me passa pra um humano",
      "me transfere pra atendente",
      "transfere pra atendente",
      // pares da mesma classe + controle que já disparava
      "me passe pra atendente",
      "passar pra atendente por favor",
      "me transfere pra um humano",
      "quero que me passe pra atendente",
      "me passa pro dono",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe(
        frase.includes("dono") ? "pedir-dono" : "pedir-atendente",
      );
    }
    expect(decidirFluxo("me passa pra atendente").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("sondas atender sem 'me' e atende aqui/eu/a gente/logo", () => {
    for (const frase of [
      "pode atender?",
      "pode atender por favor",
      "consegue atender?",
      "da pra atender?",
      "atende aqui",
      "atende aqui por favor",
      "atende eu por favor",
      "atende a gente por favor",
      "atende logo por favor",
      // pares da mesma classe + controles que já disparavam
      "pode me atender?",
      "me atende agora",
      "atende agora",
      "atenda aqui por favor",
      "tem como atender?",
      "alguém pode atender?",
      // menores da reauditoria 4, junto
      "atenda-me por favor",
      "atende-me por favor",
      "atende por gentileza",
      "suporte humano",
      "falar com pessoa",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe(
        "pedir-atendente",
      );
    }
  });

  it("sondas 'tem (algum) atendente?' + controles que já disparavam", () => {
    for (const frase of [
      "tem algum atendente?",
      "tem atendente?",
      "tem atendente aí?",
      "cadê a atendente?",
      "chama um atendente por favor",
      "tem atendente disponível?",
      "tem alguma atendente aí?",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe(
        "pedir-atendente",
      );
    }
  });

  it("menção, horário e negação continuam sem disparar", () => {
    expect(detectarIntencaoUrgente("a atendente me atendeu bem")).toBeNull();
    expect(detectarIntencaoUrgente("fui atendido pela atendente")).toBeNull();
    expect(detectarIntencaoUrgente("fui bem atendido")).toBeNull();
    expect(detectarIntencaoUrgente("a atendente foi ótima")).toBeNull();
    expect(detectarIntencaoUrgente("vocês atendem até que horas?")).toBeNull();
    expect(detectarIntencaoUrgente("atende de segunda a sexta?")).toBeNull();
    expect(detectarIntencaoUrgente("qual o horário de atendimento?")).toBeNull();
    expect(detectarIntencaoUrgente("a loja tem atendente bom")).toBeNull();
    expect(detectarIntencaoUrgente("não quero ser atendido")).toBeNull();
    expect(detectarIntencaoUrgente("não precisa me atender")).toBeNull();
    expect(detectarIntencaoUrgente("não precisa atender")).toBeNull();
    expect(detectarIntencaoUrgente("não me passa pra atendente")).toBeNull();
    expect(detectarIntencaoUrgente("não transfere pra atendente")).toBeNull();
  });
});
