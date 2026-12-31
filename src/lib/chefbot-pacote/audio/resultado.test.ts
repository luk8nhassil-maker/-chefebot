import { describe, expect, it } from "vitest";
import { interpretarResultado } from "./resultado";
import { detectarTipoMensagemAtendente, efeitosAtendenteRespondeu } from "./atendente";

describe("interpretarResultado — certeza/dúvida igual texto, sem fingir", () => {
  it("entendeu: trata como texto e classifica pelo gancho áreas 1/2", () => {
    const r = interpretarResultado(
      { texto: "desisti, pode cancelar", confianca: 0.9, modelo: "base" },
      { tentativasFeitas: 1, naoEntendeuSeguidos: 0, classificar: () => "certeza" },
    );
    expect(r.acao).toBe("tratar_como_texto");
    expect(r.classificacao).toBe("certeza");
    expect(r.encerraConversa).toBe(false);
  });

  it("incerto no modelo leve tenta o maior uma vez", () => {
    const r = interpretarResultado(
      { texto: "quero uma calabresa", confianca: 0.3, modelo: "base" },
      { tentativasFeitas: 1, naoEntendeuSeguidos: 0 },
    );
    expect(r.acao).toBe("tentar_modelo_maior");
    expect(r.proximoModelo).toBe("small");
    expect(r.contaInsistencia).toBe(false);
  });

  it("incerto sem tentativa sobrando vira não-entendeu com link", () => {
    const r = interpretarResultado(
      { texto: "quero uma calabresa", confianca: 0.3, modelo: "small" },
      { tentativasFeitas: 2, naoEntendeuSeguidos: 0 },
    );
    expect(r.acao).toBe("nao_entendeu");
    expect(r.mensagemCliente).toContain("chefedapizza.com.br/cardapio");
    expect(r.contaInsistencia).toBe(true);
    expect(r.encerraConversa).toBe(false);
  });

  it("vazio/erro não encerra nem finge; conta insistência", () => {
    for (const bruta of [null, { texto: "  ", confianca: 0, modelo: "base" as const }]) {
      const r = interpretarResultado(bruta, { tentativasFeitas: 1, naoEntendeuSeguidos: 0 });
      expect(r.acao).toBe("nao_entendeu");
      expect(r.mensagemCliente).toContain("Não consegui ouvir");
      expect(r.encerraConversa).toBe(false);
    }
  });

  it("insistiu sem entender: chama atendente COM link (corrige falha atual)", () => {
    const r = interpretarResultado(null, { tentativasFeitas: 2, naoEntendeuSeguidos: 1 });
    expect(r.acao).toBe("chamar_atendente_com_link");
    expect(r.mensagemCliente).toContain("atendente");
    expect(r.mensagemCliente).toContain("chefedapizza.com.br/cardapio");
  });
});

describe("atendente respondeu — qualquer tipo pausa e cancela", () => {
  it("detecta áudio da atendente no payload (furo atual)", () => {
    expect(detectarTipoMensagemAtendente({ audioMessage: { seconds: 5 } })).toBe("audio");
    expect(detectarTipoMensagemAtendente({ pttMessage: {} })).toBe("audio");
    expect(detectarTipoMensagemAtendente({ conversation: "oi" })).toBe("texto");
    expect(detectarTipoMensagemAtendente({ stickerMessage: {} })).toBe("figurinha");
    expect(detectarTipoMensagemAtendente({ imageMessage: {} })).toBe("foto");
    expect(detectarTipoMensagemAtendente(null)).toBe("protocolo");
  });

  it("áudio/foto/figurinha/texto pausam, zeram e cancelam transcrição", () => {
    for (const tipo of ["audio", "foto", "figurinha", "texto", "video"] as const) {
      const e = efeitosAtendenteRespondeu(tipo);
      expect(e.pausarRobo).toBe(true);
      expect(e.zerarContagem).toBe(true);
      expect(e.cancelarTranscricaoPendente).toBe(true);
      expect(e.cancelarResgate).toBe(true);
    }
  });

  it("eco do robô/painel e reação sozinha não pausam", () => {
    expect(efeitosAtendenteRespondeu("texto", { ehEcoDoRoboOuPainel: true }).pausarRobo).toBe(false);
    expect(efeitosAtendenteRespondeu("reacao").pausarRobo).toBe(false);
  });
});
