import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resumirRobo, traduzirMotivo } from "./resumoDecisoesRobo";

const dados = (motivos: Record<string, number>, ligado: boolean | null = true) =>
  ({ dias: [{ dia: "2027-01-01", motivos: {} }, { dia: "2027-01-02", motivos }], ligado, geradoEm: 0 });

describe("o que o robô fez com as mensagens", () => {
  it("todo motivo fixo que o robô usa tem nome nesta tela", () => {
    const fonte = ["orquestrador", "servidor"].map((f) => readFileSync(`src/lib/chefbot-pacote/integracao/${f}.ts`, "utf8")).join("\n");
    const motivos = [...fonte.matchAll(/motivo(?::| =) "([a-z_-]+)"/g)].map((m) => m[1]);
    expect(motivos.length).toBeGreaterThan(15);
    for (const m of motivos) expect(traduzirMotivo(m).grupo, m).not.toBe("outros");
  });
  it.each([
    ["urgente-cancelar-pedido", "pessoa"], ["mapa-chamar_atendente", "pessoa"], ["mapa-responder", "respondeu"], ["sequencia-link", "cardapio"],
    ["audio-transcrever", "naoEntendeu"], ["audio-transcrito:emprego", "respondeu"], ["loja-loja-fechada", "fechada"], ["loja-atendente-assumiu", "quieto"],
    ["comprovante-pronto_para_atendente", "comprovante"], ["sessao-bot-legado", "pedido"], ["bot-pausado-legado", "quieto"], ["erro", "erro"], ["novidade", "outros"],
  ])("%s conta como %s", (motivo, grupo) => expect(traduzirMotivo(motivo).grupo).toBe(grupo));
  it("sem mensagem ou com poucas não dá veredito", () => {
    expect(resumirRobo(dados({}))).toMatchObject({ nivel: "neutro", titulo: "Nenhuma mensagem contada ainda" });
    expect(resumirRobo(dados({ emprego: 3 }))).toMatchObject({ nivel: "neutro", titulo: "3 mensagens contadas até agora" });
    expect(resumirRobo(dados({ "atendente-assumiu": 30 }))).toMatchObject({ nivel: "neutro", total: 0 });
  });
  it("conta o que ele resolveu sozinho, sem misturar quem estava com atendente", () => {
    const r = resumirRobo(dados({ "sequencia-link": 60, "endereco-horario": 20, reclamacao: 20, "atendente-assumiu": 500, "loja-loja-fechada": 9 }));
    expect(r).toMatchObject({ nivel: "ok", total: 100, titulo: "O robô cuidou sozinho de 80 de cada 100 mensagens" });
    expect(r.fora.map((f) => f.valor)).toEqual([9, 500]);
    expect(r.porDia).toEqual([{ dia: "2027-01-01", valor: null }, { dia: "2027-01-02", valor: 100 }]);
  });
  it("avisa quando não entende muito, e nunca fica verde desligado", () => {
    expect(resumirRobo(dados({ "sequencia-link": 70, "audio-pedir_texto": 20, erro: 10 }))).toMatchObject({ nivel: "atencao", titulo: "O robô não conseguiu responder 30 de cada 100 mensagens" });
    const off = resumirRobo(dados({ "sequencia-link": 70 }, false));
    expect(off.nivel).toBe("neutro");
    expect(off.acao).toContain("desligado");
  });
});
