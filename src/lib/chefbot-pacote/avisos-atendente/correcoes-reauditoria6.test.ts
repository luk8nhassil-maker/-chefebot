// Casos dos furos da REAUDITORIA 6 (2026-12-31), itens 1-2 do "Para
// voltar e passar": (1) par com "não" + "(me) passa/transfere pra
// <pessoa>" negado sem vírgula invertendo/apagando o urgente — o
// negado sai, o positivo fica, nunca [], nos dois sentidos; (2)
// variantes centrais do chamado perdidas: pessoa + "online",
// vocativo "pessoal/gente" em volta de "tem alguem ai" ("pessoal"
// normaliza pra "pesoal"), "alguem ai hoje" e vocativo de ajuda com
// "urgente". Frases dos furos são as sondas executadas pela
// reauditoria; variantes vizinhas e controles (vírgula antes/depois
// do "não", e/mas, menção, pergunta comum com alguém, ajuda
// genérica) garantem que a correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  decidirFluxo,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. par com 'não' + '(me) passa/transfere' negado: positivo fica, nunca [] nem o negado", () => {
  it("sondas invertidas: cancelar/mudar antes, transferência negada depois", () => {
    expect(tipos("quero cancelar nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao me transfere pro dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("so cancelar nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao transfere pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("cancela meu pedido nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao me passa pra atendente")).toEqual([
      "mudar-pedido",
    ]);
    // robô para e avisa, não segue o fluxo normal mandando link
    expect(
      decidirFluxo("quero cancelar nao me passa pra atendente").acao,
    ).toBe("parar-robo-avisar");
  });

  it("sonda que apagava tudo e espelhos pessoa x transferência negada", () => {
    expect(tipos("so atendente nao me passa pro dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("so dono nao me passa pra atendente")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("so humano nao me transfere pro gerente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("so gerente nao me passa pra atendente")).toEqual([
      "pedir-dono",
    ]);
    expect(decidirFluxo("so atendente nao me passa pro dono").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("variantes vizinhas nos dois sentidos: transferência positiva fica", () => {
    // transferência positiva, verbo/pessoa/transferência negados
    expect(tipos("me passa pra atendente nao cancelar")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("me passa pro dono nao cancelar")).toEqual(["pedir-dono"]);
    expect(tipos("me transfere pro dono nao mudar")).toEqual(["pedir-dono"]);
    expect(tipos("me passa pra atendente nao me transfere pro dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("me transfere pro dono nao me passa pra atendente")).toEqual([
      "pedir-dono",
    ]);
    // pessoa positiva com marca de pedido, transferência negada
    expect(tipos("quero atendente nao me transfere pro dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero dono nao me passa pra atendente")).toEqual([
      "pedir-dono",
    ]);
    expect(tipos("chama o gerente nao me passa pra atendente")).toEqual([
      "pedir-dono",
    ]);
    // verbo positivo (conjugado, "só" + conjugado, sinônimo), transferência negada
    expect(tipos("muda pra calabresa nao me passa pra atendente")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("troca pra frango nao me transfere pro dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("so cancela nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so muda nao me transfere pro dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("quero anular nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    // formas da transferência negada: passar/passe/transfira, para a/um/o
    expect(tipos("quero cancelar nao me passar pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao me passe pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao me transfira pro dono")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("quero cancelar nao me passa para a atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao me passa pra um humano")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar nao me passa para o dono")).toEqual([
      "cancelar-pedido",
    ]);
    // cadeia de negações resolve até sobrar só o positivo
    expect(tipos("quero cancelar nao me passa pra atendente nao dono")).toEqual(
      ["cancelar-pedido"],
    );
    expect(tipos("so atendente nao me passa pro dono nao cancela")).toEqual([
      "pedir-atendente",
    ]);
    expect(
      tipos("cancela meu pedido nao me passa pra atendente nao dono"),
    ).toEqual(["cancelar-pedido"]);
    expect(tipos("quero atendente nao cancelar nao dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero dono nao mudar nao atendente")).toEqual([
      "pedir-dono",
    ]);
  });

  it("controles de vírgula e e/mas que já estavam certos não quebram", () => {
    // vírgula antes do "não" e ligação e/mas: positivo primeiro
    expect(tipos("quero cancelar, nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar e nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero cancelar mas nao me passa pra atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so atendente, nao me passa pro dono")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero mudar e nao me transfere pro dono")).toEqual([
      "mudar-pedido",
    ]);
    // vírgula DEPOIS do "não": correção posposta, vale o que vem depois
    expect(tipos("quero cancelar nao, me passa pra atendente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("atendente nao, me passa pro dono")).toEqual(["pedir-dono"]);
    expect(tipos("dono nao, atendente")).toEqual(["pedir-atendente"]);
    // transferência negada sozinha não chama; positiva sozinha chama
    expect(detectarIntencaoUrgente("nao me passa pra atendente")).toBeNull();
    expect(detectarIntencaoUrgente("nao me transfere pro dono")).toBeNull();
    expect(detectarIntencaoUrgente("nao passa pra atendente")).toBeNull();
    expect(tipos("me passa pra atendente")).toEqual(["pedir-atendente"]);
    expect(tipos("me transfere pro dono")).toEqual(["pedir-dono"]);
  });
});

describe("2. chamado central nas variantes: pessoa online, vocativo, hoje, ajuda urgente", () => {
  it("pessoa + online dispara a pessoa certa", () => {
    for (const frase of [
      "tem atendente online",
      "atendente online",
      "humano online",
      "tem humano online",
      // variantes vizinhas
      "humana online",
      "tem algum atendente online",
      "tem uma atendente online",
      "atendente online ai",
      "atendente online hoje",
      "oi atendente online",
      "oi pessoal tem atendente online",
      "tem atendente ai online",
      "algum atendente online",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    for (const frase of [
      "tem gerente online",
      "gerente online",
      "dono online",
      // variantes vizinhas
      "tem dono online",
      "responsavel online",
      "tem responsavel online",
      "gerente online hoje",
      "boa noite gente tem gerente online",
      "tem gerente ai hoje",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-dono"]);
    }
    expect(decidirFluxo("tem atendente online").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("vocativo pessoal/gente em volta de 'tem alguem ai' e 'hoje' disparam", () => {
    for (const frase of [
      "oi pessoal tem alguem ai",
      "gente tem alguem ai",
      "alguem ai pessoal",
      "pessoal alguem ai",
      "pessoal tem alguem ai",
      "boa noite pessoal tem alguem ai",
      "oi gente tem alguem ai",
      "gente alguem ai",
      "tem alguem ai hoje",
      "alguem ai hoje",
      // variantes vizinhas + controles que já disparavam
      "oi pessoal, tem alguem ai?",
      "gente tem alguem ai hoje",
      "tem alguem ai gente",
      "alguem ai gente",
      "tem alguem online hoje",
      "tem alguem ai",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
  });

  it("vocativo de ajuda com urgente/rapidinho dispara a pessoa certa", () => {
    for (const frase of [
      "atendente me ajuda urgente",
      "atendente ajuda urgente",
      "ajuda urgente atendente",
      "atendente me ajuda agora urgente",
      "atendente me ajuda rapidinho",
      // variantes vizinhas
      "oi atendente me ajuda urgente",
      "me ajuda urgente atendente",
      "preciso de ajuda urgente atendente",
      "humano me ajuda urgente",
    ]) {
      expect(tipos(frase), frase).toEqual(["pedir-atendente"]);
    }
    expect(tipos("gerente me ajuda urgente")).toEqual(["pedir-dono"]);
    expect(tipos("ajuda urgente dono")).toEqual(["pedir-dono"]);
    expect(decidirFluxo("atendente me ajuda urgente").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("menção, pergunta comum com alguém e ajuda genérica continuam sem disparar", () => {
    // menção com online / ajuda em frase
    expect(
      detectarIntencaoUrgente("a atendente online atendeu bem ontem"),
    ).toBeNull();
    expect(detectarIntencaoUrgente("a atendente esta online")).toBeNull();
    expect(
      detectarIntencaoUrgente("a gerente online atendeu bem ontem"),
    ).toBeNull();
    expect(detectarIntencaoUrgente("a gerente foi otima")).toBeNull();
    expect(detectarIntencaoUrgente("o responsavel chegou")).toBeNull();
    expect(detectarIntencaoUrgente("a atendente me ajuda sempre")).toBeNull();
    expect(
      detectarIntencaoUrgente("atendente ajuda os clientes urgente"),
    ).toBeNull();
    expect(detectarIntencaoUrgente("ajuda a atendente urgente")).toBeNull();
    // pergunta comum com alguém, mesmo com vocativo/hoje
    expect(detectarIntencaoUrgente("tem alguem vegetariano ai")).toBeNull();
    expect(
      detectarIntencaoUrgente("gente tem alguem vegetariano ai"),
    ).toBeNull();
    expect(detectarIntencaoUrgente("pessoal alguem quer sobremesa")).toBeNull();
    expect(detectarIntencaoUrgente("alguem quer sobremesa")).toBeNull();
    expect(detectarIntencaoUrgente("alguem ai sabe o horario")).toBeNull();
    expect(
      detectarIntencaoUrgente("tem alguem ai hoje sabe o horario"),
    ).toBeNull();
    // ajuda genérica sem pessoa nomeada
    expect(detectarIntencaoUrgente("ajuda ai")).toBeNull();
    expect(detectarIntencaoUrgente("preciso de ajuda urgente")).toBeNull();
    expect(detectarIntencaoUrgente("ajuda urgente")).toBeNull();
    expect(detectarIntencaoUrgente("socorro gente")).toBeNull();
    expect(detectarIntencaoUrgente("pessoal me ajuda urgente")).toBeNull();
  });
});
