// Regressões da reauditoria 2 independente 2026-12-31
// (areas/reauditoria2-audio.md, itens F, G, H + menores antigos fáceis).
// F tem dois lados: aqui o ciclo TS emite descarregar ao sair de
// "falhou"; o vigia Python que encerra sem modelo fica em
// services/faster-whisper/test_worker.py (TestReauditoria2F).

import { describe, expect, it } from "vitest";
import { FilaTranscricao } from "./fila";
import { decidirTranscricao, mensagemPedirTexto } from "./decisao";
import {
  efeitosAtendenteRespondeu,
  ehConversaIndividual,
  ehConversaNaoIndividualConhecida,
} from "./atendente";
import { interpretarResultado } from "./resultado";
import { avancarCicloWorker, CICLO_INICIAL } from "./workerCicloVida";
import {
  CacheTranscricao,
  bytesDeBase64,
  hashAudioBase64,
  hashConteudoAudio,
  MAX_BYTES_HASH_AUDIO,
} from "./dedupe";
import { planejarCorteSilencio, PLANO_PADRAO } from "./preprocessamento";
import { avaliarAlertas, resumirMetricas, type RegistroTranscricao } from "./metricas";
import { montarPromptVocabulario } from "./vocabulario";
import {
  CONFIG_AUDIO_PADRAO,
  configAudioSegura,
  LINK_CARDAPIO,
  type ConfigAudio,
} from "./tipos";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const audioOk = { messageId: "m1", duracaoSeg: 12 };

describe("item F (lado TS) — falhou não dorme sem mandar descarregar", () => {
  it("falha de carga até o limite: fila_esvaziou descarrega, depois dorme", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    for (let i = 0; i < 3; i++) {
      t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 1_000 * (i + 1));
    }
    expect(t.ciclo.estado).toBe("falhou");
    expect(t.efeito).toBe("desistir_e_avisar");
    // Antes: dormindo + efeito nenhum (processo vivo sem modelo).
    t = avancarCicloWorker(t.ciclo, { tipo: "fila_esvaziou" }, 4_000);
    expect(t.ciclo.estado).toBe("descarregando");
    expect(t.efeito).toBe("descarregar_modelo");
    t = avancarCicloWorker(t.ciclo, { tipo: "descarregou" }, 4_500);
    expect(t.ciclo.estado).toBe("dormindo");
    expect(t.efeito).toBe("nenhum");
  });

  it("áudio durante o descarregar pós-falha acorda de novo (não some)", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    for (let i = 0; i < 3; i++) {
      t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 1_000 * (i + 1));
    }
    t = avancarCicloWorker(t.ciclo, { tipo: "fila_esvaziou" }, 4_000);
    expect(t.ciclo.estado).toBe("descarregando");
    t = avancarCicloWorker(t.ciclo, { tipo: "audio_chegou" }, 4_100);
    expect(t.ciclo.jobsPendentes).toBe(1);
    t = avancarCicloWorker(t.ciclo, { tipo: "descarregou" }, 4_200);
    expect(t.ciclo.estado).toBe("acordando");
    expect(t.efeito).toBe("acordar_worker");
  });

  it("falha de carga sem job pendente também descarrega antes de dormir", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    // Atendente cancelou enquanto acordava: fila vazia, carga falha.
    t = avancarCicloWorker(t.ciclo, { tipo: "fila_esvaziou" }, 500);
    expect(t.ciclo.jobsPendentes).toBe(0);
    t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 1_000);
    expect(t.ciclo.estado).toBe("descarregando");
    expect(t.efeito).toBe("descarregar_modelo");
    t = avancarCicloWorker(t.ciclo, { tipo: "descarregou" }, 1_500);
    expect(t.ciclo.estado).toBe("dormindo");
  });

  it("fila_esvaziou antigo com restantes não zera o job novo", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    for (let i = 0; i < 3; i++) {
      t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 1_000 * (i + 1));
    }
    // Áudio novo em falhou: tenta de novo.
    t = avancarCicloWorker(t.ciclo, { tipo: "audio_chegou" }, 10_000);
    expect(t.ciclo.estado).toBe("acordando");
    expect(t.ciclo.jobsPendentes).toBe(2);
    // Evento antigo da resolução dos jobs velhos, informando o resto
    // real da fila: o contador acompanha a fila, não zera.
    t = avancarCicloWorker(
      t.ciclo,
      { tipo: "fila_esvaziou", jobsPendentesRestantes: 1 },
      10_100,
    );
    expect(t.ciclo.jobsPendentes).toBe(1);
    expect(t.ciclo.estado).toBe("acordando");
  });
});

describe("item G — remoteJid não-string pausa sem lançar; maiúsculas ok", () => {
  it("123, {}, [] e afins pausam (fail-safe), sem exceção", () => {
    for (const remoteJid of [123, {}, [], true] as unknown[]) {
      const efeitos = efeitosAtendenteRespondeu("audio", {
        remoteJid: remoteJid as string,
      });
      expect(efeitos.pausarRobo).toBe(true);
      expect(ehConversaNaoIndividualConhecida(remoteJid as string)).toBe(false);
      expect(ehConversaIndividual(remoteJid as string)).toBe(false);
    }
  });

  it("grupo/status em maiúsculas é reconhecido e não pausa", () => {
    for (const remoteJid of ["123@G.US", "STATUS@BROADCAST", "123@Newsletter"]) {
      expect(ehConversaNaoIndividualConhecida(remoteJid)).toBe(true);
      expect(efeitosAtendenteRespondeu("audio", { remoteJid }).pausarRobo).toBe(false);
    }
    expect(ehConversaIndividual("5511999999999@S.WHATSAPP.NET")).toBe(true);
  });
});

describe("item H — subir de modelo é só base -> small", () => {
  it("config invertida (leve small, maior base) não 'sobe' p/ o menor", () => {
    const config: ConfigAudio = {
      ...CONFIG_AUDIO_PADRAO,
      modeloLeve: "small",
      modeloMaior: "base",
    };
    const r = interpretarResultado(
      { texto: "quero uma calabresa", confianca: 0.3, modelo: "small" },
      { tentativasFeitas: 1, naoEntendeuSeguidos: 0 },
      config,
    );
    expect(r.acao).toBe("nao_entendeu");
    expect(r.proximoModelo).toBeUndefined();
  });

  it("base incerto continua subindo para small", () => {
    const r = interpretarResultado(
      { texto: "quero uma calabresa", confianca: 0.3, modelo: "base" },
      { tentativasFeitas: 1, naoEntendeuSeguidos: 0 },
    );
    expect(r.acao).toBe("tentar_modelo_maior");
    expect(r.proximoModelo).toBe("small");
  });
});

describe("menores antigos — config inválida volta ao padrão são", () => {
  it("configAudioSegura troca NaN/Infinity/negativo pelo padrão", () => {
    const quebrada = {
      ...CONFIG_AUDIO_PADRAO,
      duracaoMaximaSeg: Number.NaN,
      duracaoMinimaSeg: -1,
      maxTentativasPorAudio: Number.NaN,
      maxFila: Number.POSITIVE_INFINITY,
      confiancaMinima: Number.NaN,
      maxNaoEntendeuSeguidos: 0,
      ociosoParaDormirSeg: Number.NaN,
      prazoCargaWorkerSeg: -60,
      maxTentativasCargaWorker: Number.NaN,
      intervaloMinStatusMs: Number.NaN,
    } as ConfigAudio;
    const segura = configAudioSegura(quebrada);
    expect(segura.duracaoMaximaSeg).toBe(CONFIG_AUDIO_PADRAO.duracaoMaximaSeg);
    expect(segura.maxFila).toBe(CONFIG_AUDIO_PADRAO.maxFila);
    expect(segura.confiancaMinima).toBe(CONFIG_AUDIO_PADRAO.confiancaMinima);
    expect(segura.ociosoParaDormirSeg).toBe(CONFIG_AUDIO_PADRAO.ociosoParaDormirSeg);
    expect(segura.prazoCargaWorkerSeg).toBe(CONFIG_AUDIO_PADRAO.prazoCargaWorkerSeg);
    expect(segura.maxTentativasCargaWorker).toBe(
      CONFIG_AUDIO_PADRAO.maxTentativasCargaWorker,
    );
    // E a decisão/ciclo com a config quebrada se comportam como padrão:
    expect(decidirTranscricao(audioOk, { estado: "livre" }, quebrada).acao).toBe(
      "transcrever",
    );
    expect(
      decidirTranscricao({ duracaoSeg: 9999 }, { estado: "livre" }, quebrada).acao,
    ).toBe("pedir_texto"); // duração máxima padrão barra (NaN não barrava)
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0, quebrada);
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 61_000, quebrada);
    expect(t.efeito).toBe("acordar_worker"); // timeout de carga padrão vale
  });

  it("maxFila NaN/Infinity não é fila infinita", async () => {
    for (const maxFila of [Number.NaN, Number.POSITIVE_INFINITY, 0, -3]) {
      const fila = new FilaTranscricao<string, string>(
        async () => {
          await esperar(20);
          return "ok";
        },
        { maxFila, prazoPorJobMs: 1000 },
      );
      let aceitos = 0;
      for (let i = 0; i < 50; i++) {
        if (fila.enfileirar({ chave: `k${i}`, conversaId: "1", carga: "x" }, 0).entrada.aceito) {
          aceitos++;
        }
      }
      expect(aceitos).toBe(CONFIG_AUDIO_PADRAO.maxFila); // 20, não 50
      fila.cancelarPorConversa("1");
      await esperar(30);
    }
  });

  it("cache com ttl/max NaN expira e tem teto", () => {
    const cache = new CacheTranscricao(Number.NaN, Number.NaN);
    cache.guardar("k", { texto: "oi", confianca: 0.9, modelo: "base" }, 0);
    expect(cache.buscar("k", 1000)?.texto).toBe("oi");
    // TTL padrão 24h: depois disso expira (NaN nunca expirava).
    expect(cache.buscar("k", 25 * 60 * 60 * 1000)).toBeNull();
    expect(cache.buscar("k", Number.NaN)).toBeNull();
  });
});

describe("menores antigos — link, throttle, hash, corte, métricas", () => {
  it("link vazio/só espaços cai no link oficial", () => {
    for (const link of ["", "   "]) {
      const r = interpretarResultado(
        null,
        { tentativasFeitas: 1, naoEntendeuSeguidos: 0, link },
      );
      expect(r.mensagemCliente).toContain(LINK_CARDAPIO);
      expect(r.mensagemCliente?.trimEnd().endsWith("link:")).toBe(false);
      expect(mensagemPedirTexto(link)).toContain(LINK_CARDAPIO);
    }
    expect(mensagemPedirTexto(" exemplo.com/cardapio ")).toContain(
      "exemplo.com/cardapio",
    );
  });

  it("throttle com carimbo no futuro não trava para sempre", () => {
    const agora = 1_000_000;
    const d = decidirTranscricao(audioOk, {
      estado: "cozinha",
      agoraMs: agora,
      ultimoStatusEmMs: agora + 60 * 60 * 1000, // 1h no futuro
      ultimoAvisoPainelEmMs: agora + 60 * 60 * 1000,
    });
    expect(d.acao).toBe("responder_status");
    expect(d.avisarPainel).toBe(true);
  });

  it("data-URI com codecs hasheia igual aos bytes; gigante barra antes", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 10, 20, 30]);
    const base64 = btoa(String.fromCharCode(...bytes));
    expect(hashAudioBase64(`data:audio/ogg;codecs=opus;base64,${base64}`)).toBe(
      hashConteudoAudio(bytes),
    );
    expect(bytesDeBase64(`data:audio/ogg;codecs=opus;base64,${base64}`)).toEqual(bytes);
    const gigante = "A".repeat(Math.ceil(MAX_BYTES_HASH_AUDIO / 3) * 4 + 100);
    expect(() => bytesDeBase64(gigante)).toThrow(RangeError);
  });

  it("corte: sem trechos e sem cortar mantém; Infinity é sem teto", () => {
    const semCortar = planejarCorteSilencio([], 10, {
      ...PLANO_PADRAO,
      cortarSilencio: false,
    });
    expect(semCortar.semFala).toBe(false);
    expect(semCortar.duracaoUtilSeg).toBe(10);
    const semTeto = planejarCorteSilencio([{ inicioSeg: 0, fimSeg: 300 }], 300, {
      ...PLANO_PADRAO,
      maxSegundosProcessados: Number.POSITIVE_INFINITY,
    });
    expect(semTeto.duracaoUtilSeg).toBe(300);
    const cortando = planejarCorteSilencio([], 10);
    expect(cortando.semFala).toBe(true);
  });

  it("alerta de memória sem áudio não dispara; velocidade tem teto", () => {
    expect(
      avaliarAlertas([], "small", {
        tempoMedioMaxMs: 15_000,
        taxaNaoEntendeuMax: 0.3,
        audiosPorDiaMax: 500,
        memoriaMaxMB: 512, // estimativa small (900) passaria disto
      }),
    ).toEqual([]);
    const absurdo: RegistroTranscricao = {
      emMs: 0,
      modelo: "base",
      duracaoAudioSeg: 10,
      duracaoUtilSeg: 1e12,
      tempoMs: 1,
      confianca: 0.9,
      resultado: "entendeu",
      tentativas: 1,
    };
    const r = resumirMetricas([absurdo]);
    expect(Number.isFinite(r.velocidadeMedia)).toBe(true);
    expect(r.velocidadeMedia).toBeLessThanOrEqual(1000);
  });

  it("vocabulário ignora extras malformados sem lançar", () => {
    const prompt = montarPromptVocabulario(
      ["coxinha", 42, null, "  "] as unknown as string[],
    );
    expect(prompt).toContain("coxinha");
    expect(prompt).toContain("calabresa");
  });
});

describe("menores antigos — revalidar que nunca resolve não prende a fila", () => {
  it("prazo durante revalidação eterna libera a vaga p/ o próximo", async () => {
    const chamados: string[] = [];
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        chamados.push(job.carga);
        return job.carga;
      },
      { maxFila: 20, prazoPorJobMs: 15 },
    );
    const travado = fila.enfileirar(
      {
        chave: "a",
        conversaId: "1",
        carga: "a",
        revalidar: () => new Promise<never>(() => {}), // nunca resolve
      },
      0,
    );
    const proximo = fila.enfileirar({ chave: "b", conversaId: "2", carga: "b" }, 0);
    expect(await travado.desfecho).toEqual({ tipo: "prazo_estourado" });
    expect(await proximo.desfecho).toEqual({ tipo: "concluido", resultado: "b" });
    expect(chamados).toEqual(["b"]); // transcritor do travado nunca chamado
  });

  it("cancelamento durante revalidação eterna libera a vaga", async () => {
    const fila = new FilaTranscricao<string, string>(
      async (job) => job.carga,
      { maxFila: 20, prazoPorJobMs: Number.POSITIVE_INFINITY },
    );
    const travado = fila.enfileirar(
      {
        chave: "a",
        conversaId: "1",
        carga: "a",
        revalidar: () => new Promise<never>(() => {}),
      },
      0,
    );
    const proximo = fila.enfileirar({ chave: "b", conversaId: "2", carga: "b" }, 0);
    expect(fila.cancelarPorConversa("1")).toBe(1);
    expect(await travado.desfecho).toEqual({ tipo: "cancelado" });
    expect(await proximo.desfecho).toEqual({ tipo: "concluido", resultado: "b" });
  });

  it("ciclo: pronto sem carimbo ocioso e acordando sem carimbo se curam no tick", () => {
    const pronto = {
      ...CICLO_INICIAL,
      estado: "pronto" as const,
      jobsPendentes: 0,
      ociosoDesdeMs: null,
    };
    let t = avancarCicloWorker(pronto, { tipo: "tick" }, 1_000);
    expect(t.ciclo.ociosoDesdeMs).toBe(1_000);
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 1_000 + 121_000);
    expect(t.ciclo.estado).toBe("descarregando");
    expect(t.efeito).toBe("descarregar_modelo");

    const acordando = {
      ...CICLO_INICIAL,
      estado: "acordando" as const,
      jobsPendentes: 1,
      acordandoDesdeMs: null,
    };
    t = avancarCicloWorker(acordando, { tipo: "tick" }, 2_000);
    expect(t.ciclo.acordandoDesdeMs).toBe(2_000);
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 2_000 + 61_000);
    expect(t.efeito).toBe("acordar_worker"); // timeout de carga (retry)
  });
});
