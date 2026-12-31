// Casos dos furos da REAUDITORIA 3 (2026-12-31), itens 1-2 do "Para
// voltar e passar": negação posposta COM OBJETO invertendo/apagando a
// outra intenção e pedido direto com o verbo "atender" sem aviso.
// Frases dos furos são as sondas executadas pela reauditoria; pares
// dos dois sentidos e controles (pontuação, menção, negação) garantem
// que a correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. negação posposta com objeto não inverte nem apaga", () => {
  it("sondas da reauditoria 3: só o positivo dispara", () => {
    expect(tipos("muda pra calabresa não, cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("troca o endereço não, cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("muda o sabor pra calabresa não, cancela")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("cancela a pizza não, muda o sabor")).toEqual(["mudar-pedido"]);
    expect(tipos("anula meu pedido não, muda o sabor")).toEqual(["mudar-pedido"]);
    expect(tipos("cancela meu pedido não, só muda o sabor")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("troca pra frango não, deixa a calabresa")).toEqual([]);
  });

  it("posposta com objeto sozinha não dispara nada", () => {
    expect(detectarIntencaoUrgente("cancela meu pedido não")).toBeNull();
    expect(detectarIntencaoUrgente("muda pra calabresa não")).toBeNull();
    expect(detectarIntencaoUrgente("quero mudar o sabor não")).toBeNull();
    expect(detectarIntencaoUrgente("quero cancelar meu pedido não")).toBeNull();
  });

  it("pares da mesma classe, nos dois sentidos e sem vírgula", () => {
    expect(tipos("altera o ponto da carne não, cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("desfaz meu pedido não, troca pra frango")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("muda pra calabresa nao cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("cancela a pizza nao muda o sabor")).toEqual(["mudar-pedido"]);
    expect(tipos("cancela meu pedido não, quero mudar o sabor")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("muda pra calabresa não, quero cancelar")).toEqual([
      "cancelar-pedido",
    ]);
    // negação dupla com objeto: o "não" da frente não apaga o positivo
    expect(tipos("não cancela meu pedido não, só muda o sabor")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("não quero cancelar meu pedido não, muda o sabor")).toEqual([
      "mudar-pedido",
    ]);
  });

  it("vírgula antes do 'não' é o contrário: positivo primeiro, negado depois", () => {
    expect(tipos("muda o sabor, não cancela")).toEqual(["mudar-pedido"]);
    expect(tipos("muda pra calabresa, não cancela meu pedido")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("cancela meu pedido, não muda o sabor")).toEqual([
      "cancelar-pedido",
    ]);
    // sem vírgula, "não quero <verbo>" continua negação do verbo seguinte
    expect(tipos("muda pra calabresa não quero cancelar")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("quero mudar o sabor não quero cancelar")).toEqual([
      "mudar-pedido",
    ]);
  });

  it("positivos e posposta colada de antes continuam", () => {
    expect(tipos("muda pra calabresa, cancela a outra")).toEqual([
      "cancelar-pedido",
      "mudar-pedido",
    ]);
    expect(tipos("quero cancelar não, quero mudar o sabor")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("não quero cancelar, quero mudar o sabor")).toEqual([
      "mudar-pedido",
    ]);
    expect(detectarIntencaoUrgente("cancela meu pedido")?.tipo).toBe(
      "cancelar-pedido",
    );
  });
});

describe("2. pedido direto com 'atender' dispara pedir-atendente", () => {
  it("sondas da reauditoria 3", () => {
    for (const frase of [
      "me atende por favor",
      "me atende aí",
      "pode me atender?",
      "quero ser atendido",
      "preciso ser atendido",
      "alguém me atende?",
      "atende por favor",
      "tem alguém pra me atender?",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe("pedir-atendente");
    }
  });

  it("pares da mesma classe", () => {
    for (const frase of [
      "me atende",
      "me atenda por favor",
      "quero ser atendida",
      "preciso que me atenda",
      "alguém pra atender?",
      "atende aí",
      "oi, me atende por favor",
      "ninguém me atende aqui",
      // controles que já disparavam continuam
      "atendimento por favor",
      "oi, tem atendente aí?",
      "quero falar com uma pessoa",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe("pedir-atendente");
    }
  });

  it("menção e pergunta de horário continuam sem disparar", () => {
    expect(detectarIntencaoUrgente("fui bem atendido")).toBeNull();
    expect(detectarIntencaoUrgente("fui atendido rapidinho, obrigado")).toBeNull();
    expect(detectarIntencaoUrgente("o atendimento foi ótimo")).toBeNull();
    expect(detectarIntencaoUrgente("vocês atendem até que horas?")).toBeNull();
    expect(detectarIntencaoUrgente("atende de segunda a sexta?")).toBeNull();
    expect(detectarIntencaoUrgente("qual o horário de atendimento?")).toBeNull();
    expect(detectarIntencaoUrgente("a atendente foi ótima")).toBeNull();
  });

  it("negar o atendimento não chama ninguém", () => {
    expect(detectarIntencaoUrgente("não quero ser atendido")).toBeNull();
    expect(detectarIntencaoUrgente("não quero mais ser atendida")).toBeNull();
    expect(detectarIntencaoUrgente("não precisa me atender")).toBeNull();
    expect(detectarIntencaoUrgente("não quero atendimento")).toBeNull();
  });
});
