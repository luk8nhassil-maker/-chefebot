import { describe, expect, it } from "vitest";
import { decidirTranscricao } from "./decisao";
import { CONFIG_AUDIO_PADRAO } from "./tipos";

const audioOk = { messageId: "m1", duracaoSeg: 12 };

describe("decidirTranscricao — só gasta quando precisa", () => {
  it("conversa livre transcreve com modelo leve", () => {
    const d = decidirTranscricao(audioOk, { estado: "livre" });
    expect(d.acao).toBe("transcrever");
    expect(d.modelo).toBe(CONFIG_AUDIO_PADRAO.modeloLeve);
    expect(d.contaInsistencia).toBe(true);
  });

  it("atendente assumiu não gasta: registra e avisa painel", () => {
    const d = decidirTranscricao(audioOk, { estado: "atendente_assumiu" });
    expect(d.acao).toBe("registrar_para_atendente");
    expect(d.avisarPainel).toBe(true);
    expect(d.contaInsistencia).toBe(false);
  });

  it("bot pausado global também não gasta", () => {
    expect(decidirTranscricao(audioOk, { estado: "bot_pausado_global" }).acao).toBe(
      "registrar_para_atendente",
    );
  });

  it("cozinha e entrega seguem status, sem transcrever nem link", () => {
    for (const estado of ["cozinha", "entrega"] as const) {
      const d = decidirTranscricao(audioOk, { estado });
      expect(d.acao).toBe("responder_status");
      expect(d.avisarPainel).toBe(true);
      expect(d.contaInsistencia).toBe(false);
    }
  });

  it("loja fechada avisa uma vez e depois fica quieto", () => {
    expect(decidirTranscricao(audioOk, { estado: "loja_fechada" }).acao).toBe("avisar_fechado");
    expect(
      decidirTranscricao(audioOk, { estado: "loja_fechada", jaAvisouFechado: true }).acao,
    ).toBe("quieto_fechado");
  });

  it("bloqueado e grupo: silêncio total, sem registro nem contagem", () => {
    const bloqueado = decidirTranscricao(audioOk, { estado: "bloqueado" });
    expect(bloqueado.acao).toBe("ignorar_silencioso");
    expect(bloqueado.registrarHistorico).toBe(false);
    expect(bloqueado.contaInsistencia).toBe(false);
    expect(decidirTranscricao({ ...audioOk, ehGrupo: true }, { estado: "livre" }).acao).toBe(
      "ignorar_silencioso",
    );
  });

  it("mesmo áudio reusa cache, não transcreve de novo", () => {
    const d = decidirTranscricao(audioOk, {
      estado: "livre",
      transcricaoEmCache: "quero uma pizza",
    });
    expect(d.acao).toBe("reusar_cache");
    expect(d.textoCache).toBe("quero uma pizza");
  });

  it("áudio longo demais pede texto; curto demais não gasta", () => {
    expect(decidirTranscricao({ duracaoSeg: 300 }, { estado: "livre" }).acao).toBe("pedir_texto");
    const curto = decidirTranscricao({ duracaoSeg: 0.2 }, { estado: "livre" });
    expect(curto.acao).toBe("curto_demais");
    expect(curto.contaInsistencia).toBe(true);
  });

  it("tentativas esgotadas não repetem o mesmo áudio", () => {
    const d = decidirTranscricao(audioOk, {
      estado: "livre",
      tentativasDesteAudio: CONFIG_AUDIO_PADRAO.maxTentativasPorAudio,
    });
    expect(d.acao).toBe("pedir_texto");
    expect(d.motivo).toBe("tentativas_esgotadas");
  });

  it("duração desconhecida transcreve (worker corta no limite)", () => {
    const d = decidirTranscricao({ duracaoSeg: null }, { estado: "livre" });
    expect(d.acao).toBe("transcrever");
    expect(d.motivo).toBe("duracao_desconhecida");
  });

  it("atendente ganha de cozinha/fechado; bloqueado ganha de tudo", () => {
    // Estado é único na entrada; a ordem importa quando a integração
    // resolver estados combinados — bloqueado/grupo vêm primeiro no código.
    expect(
      decidirTranscricao({ ...audioOk, ehGrupo: true }, { estado: "atendente_assumiu" }).acao,
    ).toBe("ignorar_silencioso");
  });
});
