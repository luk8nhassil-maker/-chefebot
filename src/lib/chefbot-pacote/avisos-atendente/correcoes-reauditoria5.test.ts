// Casos dos furos da REAUDITORIA 5 (2026-12-31), itens 1-2 do "Para
// voltar e passar": (1) par com "não" envolvendo atendente/dono sem
// vírgula invertendo/apagando o urgente — regra: o termo depois do
// "não" é o negado e sai, o positivo antes fica, em qualquer ordem
// cancelar/mudar/atendente/dono/humano, com e sem vírgula; (2) chamado
// central "tem alguém aí?/alguém online" e vocativo "atendente me
// ajuda/ajuda atendente" perdidos. Frases dos furos são as sondas
// executadas pela reauditoria; variantes vizinhas novas e controles
// (vírgula depois do "não", conjugado posposto, "não quero", menção,
// pergunta comum com "tem alguem", ajuda genérica) garantem que a
// correção não desligou nem inverteu o resto.
import { describe, expect, it } from "vitest";
import {
  decidirFluxo,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const tipos = (frase: string) =>
  detectarIntencoesUrgentes(frase).map((i) => i.tipo);

describe("1. par com 'não' + atendente/dono dispara o positivo, nunca [] nem o negado", () => {
  it("sondas invertidas: cancelar/mudar antes, pessoa negada depois", () => {
    expect(tipos("quero cancelar nao atendente")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero mudar nao atendente")).toEqual(["mudar-pedido"]);
    expect(tipos("quero cancelar nao dono")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero cancelar nao gerente")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero mudar nao dono")).toEqual(["mudar-pedido"]);
    expect(tipos("cancela meu pedido nao chama atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("cancela nao chama o dono")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero so cancelar nao atendente")).toEqual([
      "cancelar-pedido",
    ]);
    // robô para e avisa, não segue o fluxo normal mandando link
    expect(decidirFluxo("quero cancelar nao atendente").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("sondas que apagavam tudo: só pessoa/cancelar antes do 'não'", () => {
    expect(tipos("so atendente, nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("so atendente nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("atendente so nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("so humano nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("so dono nao cancela")).toEqual(["pedir-dono"]);
    expect(tipos("so cancelar nao atendente")).toEqual(["cancelar-pedido"]);
    expect(decidirFluxo("so atendente, nao cancela").acao).toBe(
      "parar-robo-avisar",
    );
    expect(decidirFluxo("so cancelar nao atendente").acao).toBe(
      "parar-robo-avisar",
    );
  });

  it("variantes vizinhas: qualquer ordem, pessoa x pessoa, verbo x pessoa", () => {
    // pessoa positiva, verbo/pessoa negados
    expect(tipos("quero atendente nao cancelar")).toEqual(["pedir-atendente"]);
    expect(tipos("quero dono nao cancelar")).toEqual(["pedir-dono"]);
    expect(tipos("quero so atendente nao cancelar")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("humano nao cancelar")).toEqual(["pedir-atendente"]);
    expect(tipos("dono nao mudar")).toEqual(["pedir-dono"]);
    expect(tipos("so gerente nao muda o sabor")).toEqual(["pedir-dono"]);
    expect(tipos("preciso de atendente nao cancelar")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("chama atendente nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("falar com o dono nao cancelar")).toEqual(["pedir-dono"]);
    expect(tipos("é pra atendente nao cancelar")).toEqual(["pedir-atendente"]);
    expect(tipos("oi atendente nao cancela")).toEqual(["pedir-atendente"]);
    // pessoa x pessoa: só a primeira
    expect(tipos("quero atendente nao dono")).toEqual(["pedir-atendente"]);
    expect(tipos("quero dono nao atendente")).toEqual(["pedir-dono"]);
    expect(tipos("quero humano nao gerente")).toEqual(["pedir-atendente"]);
    expect(tipos("quero gerente nao humano")).toEqual(["pedir-dono"]);
    expect(tipos("atendente nao dono")).toEqual(["pedir-atendente"]);
    expect(tipos("dono nao atendente")).toEqual(["pedir-dono"]);
    // verbo positivo (infinitivo ou conjugado), pessoa negada
    expect(tipos("muda pra calabresa nao chama atendente")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("troca pra frango nao dono")).toEqual(["mudar-pedido"]);
    expect(tipos("muda o sabor nao humano")).toEqual(["mudar-pedido"]);
    expect(tipos("preciso cancelar nao atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("cancelar, nao gerente")).toEqual(["cancelar-pedido"]);
    expect(tipos("mudar o sabor, nao humano")).toEqual(["mudar-pedido"]);
    // infinitivo antes, conjugado negado depois (e "só" + conjugado)
    expect(tipos("quero cancelar nao muda o sabor")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero mudar nao cancela meu pedido")).toEqual([
      "mudar-pedido",
    ]);
    expect(tipos("so cancela nao muda o sabor")).toEqual(["cancelar-pedido"]);
    expect(tipos("so muda nao cancela")).toEqual(["mudar-pedido"]);
    // ligação e/mas antes do "não"
    expect(tipos("quero cancelar e nao dono")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero mudar mas nao atendente")).toEqual(["mudar-pedido"]);
    expect(tipos("quero atendente e nao cancelar")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("quero dono mas nao mudar")).toEqual(["pedir-dono"]);
    // sinônimos de cancelar e pessoa responsável/atendimento no par
    expect(tipos("quero anular nao atendente")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero desistir nao dono")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero cancelar nao responsavel")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("so atendimento nao cancela")).toEqual(["pedir-atendente"]);
    expect(tipos("cade o dono nao cancela")).toEqual(["pedir-dono"]);
  });

  it("controles que já estavam certos não quebram", () => {
    // vírgula antes do "não": positivo primeiro, negado depois
    expect(tipos("quero cancelar, nao atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero atendente, nao cancelar")).toEqual([
      "pedir-atendente",
    ]);
    // "não quero <outro>" no par continua negação do outro
    expect(tipos("quero cancelar nao quero atendente")).toEqual([
      "cancelar-pedido",
    ]);
    expect(tipos("quero atendente nao quero cancelar")).toEqual([
      "pedir-atendente",
    ]);
    // par de infinitivos da reauditoria 4 preservado
    expect(tipos("é pra cancelar não mudar")).toEqual(["cancelar-pedido"]);
    expect(tipos("quero mudar nao cancelar")).toEqual(["mudar-pedido"]);
    // vírgula DEPOIS do "não" e conjugado x conjugado: correção posposta
    expect(tipos("quero mudar não, cancelar")).toEqual(["cancelar-pedido"]);
    expect(tipos("cancelar nao, atendente")).toEqual(["pedir-atendente"]);
    expect(tipos("atendente nao, cancela")).toEqual(["cancelar-pedido"]);
    expect(tipos("cancela nao muda o sabor")).toEqual(["mudar-pedido"]);
    expect(tipos("muda pra calabresa nao cancela meu pedido")).toEqual([
      "cancelar-pedido",
    ]);
    // menção com "não" não vira chamado; negação solta não dispara
    expect(detectarIntencaoUrgente("a atendente nao cancela pedidos")).toBeNull();
    expect(detectarIntencaoUrgente("o dono nao cancela")).toBeNull();
    expect(detectarIntencaoUrgente("nao quero dono")).toBeNull();
    expect(detectarIntencaoUrgente("nao quero atendente")).toBeNull();
    expect(tipos("nao quero dono, quero atendente")).toEqual([
      "pedir-atendente",
    ]);
    expect(tipos("nao quero atendente, quero dono")).toEqual(["pedir-dono"]);
  });
});

describe("2. chamado central 'alguém aí?' e vocativo com ajuda disparam", () => {
  it("sondas alguém aí/online, com saudação e por favor", () => {
    for (const frase of [
      "tem alguem ai?",
      "alguem ai?",
      "oi tem alguem?",
      "oi alguem ai",
      "boa noite tem alguem ai",
      "tem alguem ai por favor",
      "alguem ai por favor",
      "alguem ai pra atender",
      "tem alguem online",
      "alguem online",
      // variantes vizinhas + controles que já disparavam
      "tem alguem?",
      "alguem",
      "oi alguem",
      "tem alguem disponivel?",
      "alguem ai gente",
      "boa tarde, tem alguem ai?",
      "oi boa noite tem alguem ai",
      "e ai tem alguem ai",
      "cade alguem",
      "chama alguem",
      "tem alguem pra atender?",
      "quero falar com alguem",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe(
        "pedir-atendente",
      );
    }
    expect(decidirFluxo("tem alguem ai?").acao).toBe("parar-robo-avisar");
  });

  it("sondas vocativo atendente + ajuda, nos dois sentidos", () => {
    for (const frase of [
      "atendente me ajuda",
      "atendente me ajuda por favor",
      "ajuda atendente",
      "me ajuda atendente",
      "atendente ajuda aqui",
      // variantes vizinhas: humano/dono/gerente, com objeto, saudação
      "humano me ajuda",
      "ajuda humano",
      "atendente me ajuda com meu pedido",
      "oi atendente me ajuda",
      "atendente preciso de ajuda",
      "ajuda aqui atendente",
    ]) {
      expect(detectarIntencaoUrgente(frase)?.tipo, frase).toBe(
        "pedir-atendente",
      );
    }
    expect(detectarIntencaoUrgente("dono me ajuda")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("ajuda gerente")?.tipo).toBe("pedir-dono");
    expect(decidirFluxo("atendente me ajuda").acao).toBe("parar-robo-avisar");
  });

  it("pergunta comum, menção e ajuda genérica continuam sem disparar", () => {
    // "tem alguem" dentro de pergunta comum não é chamado
    expect(detectarIntencaoUrgente("tem alguem alergico ai?")).toBeNull();
    expect(detectarIntencaoUrgente("alguem sabe o preco?")).toBeNull();
    expect(detectarIntencaoUrgente("tem alguem com troco?")).toBeNull();
    expect(detectarIntencaoUrgente("oi tem alguem com fome?")).toBeNull();
    expect(detectarIntencaoUrgente("nao tem alguem ai")).toBeNull();
    // ajuda genérica sem pessoa continua menor, sem aviso
    expect(detectarIntencaoUrgente("me ajuda")).toBeNull();
    expect(detectarIntencaoUrgente("preciso de ajuda")).toBeNull();
    expect(detectarIntencaoUrgente("alguem pode me ajudar")).toBeNull();
    // menção continua fora
    expect(detectarIntencaoUrgente("a atendente foi otima")).toBeNull();
    expect(detectarIntencaoUrgente("fui bem atendido")).toBeNull();
    expect(detectarIntencaoUrgente("a atendente me ajuda sempre")).toBeNull();
    expect(detectarIntencaoUrgente("atendente ajuda os clientes")).toBeNull();
    expect(detectarIntencaoUrgente("ajuda a atendente")).toBeNull();
    expect(detectarIntencaoUrgente("atendente me ajudou")).toBeNull();
  });
});
