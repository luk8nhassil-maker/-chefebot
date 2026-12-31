// Regressões da reauditoria independente 2026-12-31
// (areas/reauditoria-audio.md, itens A–E). A e B são do worker Python
// (services/faster-whisper/test_worker.py, TestReauditoriaAB); aqui
// ficam C, D e E. Estes testes têm que continuar verdes.

import { describe, expect, it } from "vitest";
import { FilaTranscricao } from "./fila";
import { decidirTranscricao, revalidarAntesDeTranscrever } from "./decisao";
import {
  efeitosAtendenteRespondeu,
  ehConversaNaoIndividualConhecida,
} from "./atendente";
import { interpretarResultado } from "./resultado";
import { MEMORIA_ESTIMADA_MB } from "./metricas";
import {
  CONFIG_AUDIO_PADRAO,
  MODELOS_WHISPER_PERMITIDOS,
  ehModeloWhisperPermitido,
  type ConfigAudio,
} from "./tipos";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const audioOk = { messageId: "m1", duracaoSeg: 12 };

describe("item C — remoteJid nulo/vazio/desconhecido pausa (fail-safe)", () => {
  it("null, vazio, espaços, ausente e JID desconhecido pausam", () => {
    for (const remoteJid of [null, "", "   ", undefined, "123@desconhecido"]) {
      const efeitos = efeitosAtendenteRespondeu("audio", { remoteJid });
      expect(efeitos.pausarRobo).toBe(true);
      expect(efeitos.cancelarTranscricaoPendente).toBe(true);
      expect(efeitos.motivo).toBe("atendente_audio");
    }
    // Sem a opção também pausa (comportamento anterior mantido).
    expect(efeitosAtendenteRespondeu("audio").pausarRobo).toBe(true);
  });

  it("só grupo/status/broadcast/newsletter CONHECIDO não pausa", () => {
    for (const remoteJid of [
      "123456@g.us",
      "status@broadcast",
      "123456@broadcast",
      "123456@newsletter",
    ]) {
      expect(ehConversaNaoIndividualConhecida(remoteJid)).toBe(true);
      const efeitos = efeitosAtendenteRespondeu("audio", { remoteJid });
      expect(efeitos.pausarRobo).toBe(false);
      expect(efeitos.motivo).toBe("grupo_status_broadcast");
    }
    for (const remoteJid of [null, "", "5511999999999@s.whatsapp.net", "123@lid"]) {
      expect(ehConversaNaoIndividualConhecida(remoteJid)).toBe(false);
    }
    expect(
      efeitosAtendenteRespondeu("audio", {
        remoteJid: "5511999999999@s.whatsapp.net",
      }).pausarRobo,
    ).toBe(true);
  });
});

describe("item D — reenvio após cancelamento/prazo não some em silêncio", () => {
  it("cancelado rodando: reenvio entra de novo e conclui depois", async () => {
    let rodando = 0;
    let maxRodando = 0;
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        rodando++;
        maxRodando = Math.max(maxRodando, rodando);
        await esperar(30);
        rodando--;
        return job.carga;
      },
      { maxFila: 20, prazoPorJobMs: 1000 },
    );
    const original = fila.enfileirar({ chave: "a", conversaId: "1", carga: "a" }, 0);
    expect(fila.cancelarPorConversa("1")).toBe(1);
    expect(await original.desfecho).toEqual({ tipo: "cancelado" });
    // Cliente reenvia o mesmo áudio enquanto o cancelado ainda roda:
    // entra de novo (não é ignorar_reentrega) e responde quando liberar.
    const reenvio = fila.enfileirar({ chave: "a", conversaId: "1", carga: "a2" }, 0);
    expect(reenvio.entrada.aceito).toBe(true);
    // Terceiro, com o reenvio vivo, volta a ser duplicado ignorável.
    expect(fila.enfileirar({ chave: "a", conversaId: "1", carga: "a3" }, 0).entrada)
      .toEqual({ aceito: false, motivo: "duplicado", acaoReserva: "ignorar_reentrega" });
    expect(await reenvio.desfecho).toEqual({ tipo: "concluido", resultado: "a2" });
    expect(maxRodando).toBe(1); // nunca o mesmo áudio 2x ao mesmo tempo
    expect(fila.tamanho).toBe(0);
  });

  it("prazo estourado: reenvio entra de novo e conclui depois", async () => {
    let rodando = 0;
    let maxRodando = 0;
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        rodando++;
        maxRodando = Math.max(maxRodando, rodando);
        await esperar(job.carga === "lento" ? 50 : 1);
        rodando--;
        return job.carga;
      },
      { maxFila: 20, prazoPorJobMs: 10 },
    );
    const lento = fila.enfileirar({ chave: "l", conversaId: "1", carga: "lento" }, 0);
    expect(await lento.desfecho).toEqual({ tipo: "prazo_estourado" });
    const reenvio = fila.enfileirar({ chave: "l", conversaId: "1", carga: "rapido" }, 0);
    expect(reenvio.entrada.aceito).toBe(true);
    expect(await reenvio.desfecho).toEqual({ tipo: "concluido", resultado: "rapido" });
    expect(maxRodando).toBe(1);
    expect(fila.tamanho).toBe(0);
  });

  it("reenvio de job morto com fila cheia pede texto e avisa (não silêncio)", async () => {
    const fila = new FilaTranscricao<string, string>(
      async () => {
        await esperar(40);
        return "ok";
      },
      { maxFila: 1, prazoPorJobMs: 10 },
    );
    const lento = fila.enfileirar({ chave: "l", conversaId: "1", carga: "lento" }, 0);
    expect(await lento.desfecho).toEqual({ tipo: "prazo_estourado" });
    expect(fila.enfileirar({ chave: "l", conversaId: "1", carga: "l" }, 0).entrada)
      .toEqual({
        aceito: false,
        motivo: "fila_cheia",
        acaoReserva: "pedir_texto_e_avisar_painel",
      });
    await esperar(50); // abandonado termina e libera a chave
    const depois = fila.enfileirar({ chave: "l", conversaId: "1", carga: "l" }, 0);
    expect(depois.entrada.aceito).toBe(true);
    await esperar(50);
  });
});

describe("item E — nao_executado carrega a decisão; modelo = allowlist", () => {
  it("barrado por cache: desfecho traz ação e textoCache da decisão nova", async () => {
    let chamou = 0;
    const fila = new FilaTranscricao<string, string>(
      async () => {
        chamou++;
        return "ok";
      },
      { maxFila: 20, prazoPorJobMs: 1000 },
    );
    const job = fila.enfileirar(
      {
        chave: "a",
        conversaId: "1",
        carga: "a",
        revalidar: () =>
          revalidarAntesDeTranscrever(audioOk, {
            estado: "livre",
            transcricaoEmCache: "quero uma calabresa",
            reentregaMesmoId: false,
          }),
      },
      0,
    );
    expect(await job.desfecho).toEqual({
      tipo: "nao_executado",
      motivo: "mesmo_audio_reenvio",
      decisao: {
        acao: "reusar_cache",
        motivo: "mesmo_audio_reenvio",
        textoCache: "quero uma calabresa",
        contaInsistencia: true,
        avisarPainel: false,
        registrarHistorico: true,
      },
    });
    expect(chamou).toBe(0);
  });

  it("allowlist do tipo é base|small, igual à do worker", () => {
    expect(MODELOS_WHISPER_PERMITIDOS).toEqual(["base", "small"]);
    expect(ehModeloWhisperPermitido("base")).toBe(true);
    expect(ehModeloWhisperPermitido("small")).toBe(true);
    for (const fora of ["tiny", "medium", "large-v3", "", null, undefined, 42]) {
      expect(ehModeloWhisperPermitido(fora)).toBe(false);
    }
    expect(Object.keys(MEMORIA_ESTIMADA_MB).sort()).toEqual(["base", "small"]);
  });

  it("config modeloLeve fora da allowlist não manda transcrever no worker", () => {
    for (const modeloLeve of ["tiny", "medium", "large-v3"]) {
      const config = {
        ...CONFIG_AUDIO_PADRAO,
        modeloLeve,
      } as unknown as ConfigAudio;
      const d = decidirTranscricao(audioOk, { estado: "livre" }, config);
      expect(d.acao).toBe("pedir_texto");
      expect(d.motivo).toBe("modelo_nao_permitido");
      expect(d.modelo).toBeUndefined();
      expect(d.avisarPainel).toBe(true);
    }
    // Dentro da allowlist continua transcrevendo normalmente.
    expect(decidirTranscricao(audioOk, { estado: "livre" }).modelo).toBe("base");
  });

  it("modeloMaior fora da allowlist não é tentado no resultado incerto", () => {
    const config = {
      ...CONFIG_AUDIO_PADRAO,
      modeloMaior: "medium",
    } as unknown as ConfigAudio;
    const r = interpretarResultado(
      { texto: "quero uma calabresa", confianca: 0.3, modelo: "base" },
      { tentativasFeitas: 1, naoEntendeuSeguidos: 0 },
      config,
    );
    expect(r.acao).toBe("nao_entendeu");
    expect(r.proximoModelo).toBeUndefined();
  });
});
