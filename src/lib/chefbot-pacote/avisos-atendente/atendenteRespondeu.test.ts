import { describe, expect, it } from "vitest";
import {
  aplicarAtendenteRespondeu,
  ehRespostaDaAtendente,
  type FormatoRespostaAtendente,
} from "./atendenteRespondeu";
import { ESTADO_VAZIO, adicionarAviso, totalBotaoAvisos } from "./avisos";

const FORMATOS: FormatoRespostaAtendente[] = ["texto", "audio", "foto", "figurinha"];

describe("qualquer resposta da atendente pausa o robô", () => {
  it("texto/áudio/foto/figurinha, celular ou painel: tudo pausa, zera e cancela pendências", () => {
    for (const formato of FORMATOS) {
      for (const canal of ["celular", "painel"] as const) {
        let estado = adicionarAviso(ESTADO_VAZIO, {
          id: "1",
          telefone: "5511",
          tipo: "reclamacao",
          criadoEm: 1000,
        });
        const { estado: novo, efeitos } = aplicarAtendenteRespondeu(estado, {
          tipo: "atendente-respondeu",
          telefone: "5511",
          canal,
          formato,
          em: 2000,
        });
        expect(efeitos.pausarRobo).toBe(true);
        expect(efeitos.pausarLink).toBe(true);
        expect(efeitos.zerarContagem).toBe(true);
        expect(efeitos.cancelarPendencias).toEqual(["transcricao", "resgate", "sequencia-link"]);
        expect(efeitos.gastarTranscricao).toBe(false);
        expect(totalBotaoAvisos(novo)).toBe(0); // some botão e painel
        estado = novo;
      }
    }
  });

  it("só limpa os avisos daquele cliente", () => {
    let estado = adicionarAviso(ESTADO_VAZIO, { id: "1", telefone: "5511", tipo: "foto", criadoEm: 1 });
    estado = adicionarAviso(estado, { id: "2", telefone: "5522", tipo: "foto", criadoEm: 2 });
    const { estado: novo, efeitos } = aplicarAtendenteRespondeu(estado, {
      tipo: "atendente-respondeu",
      telefone: "5511",
      canal: "celular",
      formato: "audio", // furo atual: áudio dela pelo celular não pausava
      em: 3,
    });
    expect(efeitos.avisosRemovidos).toBe(1);
    expect(novo.avisos.map((a) => a.telefone)).toEqual(["5522"]);
  });

  it("mensagem do robô ou do cliente não conta como resposta da atendente", () => {
    expect(ehRespostaDaAtendente({ de: "atendente-celular", formato: "audio" })).toBe(true);
    expect(ehRespostaDaAtendente({ de: "atendente-painel", formato: "figurinha" })).toBe(true);
    expect(ehRespostaDaAtendente({ de: "robo", formato: "texto" })).toBe(false);
    expect(ehRespostaDaAtendente({ de: "cliente", formato: "texto" })).toBe(false);
    expect(ehRespostaDaAtendente({ de: "desconhecida", formato: "texto" })).toBe(false);
  });
});
