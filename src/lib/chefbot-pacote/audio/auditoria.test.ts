// Regressões da auditoria independente 2026-12-31 (auditoria-audio.md).
// Cada describe é um furo provado na auditoria; estes testes têm que
// continuar verdes para a reauditoria passar (itens 1–8).

import { describe, expect, it } from "vitest";
import { FilaTranscricao } from "./fila";
import {
  CacheTranscricao,
  chavesCacheAudio,
  hashAudioBase64,
  hashConteudoAudio,
} from "./dedupe";
import {
  decidirTranscricao,
  resolverEstadoAudio,
  revalidarAntesDeTranscrever,
} from "./decisao";
import { avancarCicloWorker, CICLO_INICIAL } from "./workerCicloVida";
import { interpretarResultado } from "./resultado";
import {
  detectarTipoMensagemAtendente,
  efeitosAtendenteRespondeu,
  ehConversaIndividual,
} from "./atendente";
import { planejarCorteSilencio } from "./preprocessamento";
import { custoMemoriaCarregada, resumirMetricas, type RegistroTranscricao } from "./metricas";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const audioOk = { messageId: "m1", duracaoSeg: 12 };

describe("item 1 — prazo não quebra um-por-vez nem o dedupe", () => {
  it("maxRodando=1 mesmo com prazo; próxima só depois que o abandonado termina", async () => {
    let rodando = 0;
    let maxRodando = 0;
    let estourou: string[] = [];
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        rodando++;
        maxRodando = Math.max(maxRodando, rodando);
        await esperar(job.carga === "lento" ? 60 : 1);
        rodando--;
        return job.carga;
      },
      {
        maxFila: 20,
        prazoPorJobMs: 15,
        aoEstourarPrazo: (job) => estourou.push(job.carga),
      },
    );
    const lento = fila.enfileirar({ chave: "l", conversaId: "1", carga: "lento" }, 0);
    const rapido = fila.enfileirar({ chave: "r", conversaId: "2", carga: "rapido" }, 0);
    expect(await lento.desfecho).toEqual({ tipo: "prazo_estourado" });
    expect(estourou).toEqual(["lento"]); // gancho p/ matar o worker
    // Reauditoria item D: após o prazo, o original morreu sem responder,
    // então o reenvio da mesma chave ENTRA DE NOVO atrás do abandonado
    // (nunca o mesmo áudio 2x ao mesmo tempo, nunca em silêncio).
    const reenvio = fila.enfileirar({ chave: "l", conversaId: "1", carga: "rapido" }, 0);
    expect(reenvio.entrada.aceito).toBe(true);
    expect(await rapido.desfecho).toEqual({ tipo: "concluido", resultado: "rapido" });
    expect(await reenvio.desfecho).toEqual({ tipo: "concluido", resultado: "rapido" });
    expect(maxRodando).toBe(1);
    // Depois que o original terminou, a chave libera.
    const deNovo = fila.enfileirar({ chave: "l", conversaId: "1", carga: "rapido" }, 0);
    expect(deNovo.entrada.aceito).toBe(true);
    expect(await deNovo.desfecho).toEqual({ tipo: "concluido", resultado: "rapido" });
  });

  it("prazo zero/NaN estoura sem chamar o transcritor (sem gasto)", async () => {
    for (const prazoPorJobMs of [0, Number.NaN]) {
      let chamou = 0;
      const fila = new FilaTranscricao<string, string>(
        async () => {
          chamou++;
          return "ok";
        },
        { maxFila: 20, prazoPorJobMs },
      );
      const job = fila.enfileirar({ chave: "a", conversaId: "1", carga: "a" }, 0);
      expect(await job.desfecho).toEqual({ tipo: "prazo_estourado" });
      expect(chamou).toBe(0);
    }
  });
});

describe("item 2 — ciclo de vida não trava com job pendente", () => {
  it("áudio durante descarregando acorda de novo ao terminar de descarregar", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    t = avancarCicloWorker(t.ciclo, { tipo: "modelo_carregado" }, 5_000);
    t = avancarCicloWorker(t.ciclo, { tipo: "job_iniciado" }, 5_100);
    t = avancarCicloWorker(t.ciclo, { tipo: "job_terminou" }, 8_000);
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 8_000 + 121_000);
    expect(t.ciclo.estado).toBe("descarregando");
    // Cliente manda áudio bem no meio do descarregar:
    t = avancarCicloWorker(t.ciclo, { tipo: "audio_chegou" }, 130_000);
    expect(t.ciclo.jobsPendentes).toBe(1);
    t = avancarCicloWorker(t.ciclo, { tipo: "descarregou" }, 131_000);
    expect(t.ciclo.estado).toBe("acordando");
    expect(t.efeito).toBe("acordar_worker");
    // E o ciclo completa normalmente depois.
    t = avancarCicloWorker(t.ciclo, { tipo: "modelo_carregado" }, 136_000);
    expect(t.ciclo.estado).toBe("pronto");
  });

  it("dormindo com job pendente acorda no tick (auto-cura)", () => {
    const travado = { ...CICLO_INICIAL, jobsPendentes: 1 };
    const t = avancarCicloWorker(travado, { tipo: "tick" }, 1_000);
    expect(t.ciclo.estado).toBe("acordando");
    expect(t.efeito).toBe("acordar_worker");
  });

  it("falha de carga: retry limitado, depois desistir_e_avisar e saída limpa", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 1_000);
    expect(t.ciclo.estado).toBe("acordando");
    expect(t.efeito).toBe("acordar_worker");
    t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 2_000);
    expect(t.efeito).toBe("acordar_worker");
    t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 3_000);
    expect(t.ciclo.estado).toBe("falhou");
    expect(t.efeito).toBe("desistir_e_avisar");
    // Integração resolve os jobs sem Whisper e esvazia. Reauditoria 2
    // item F: NÃO dorme direto sem efeito (processo pode estar vivo sem
    // modelo) — descarrega/encerra primeiro, dorme no "descarregou".
    t = avancarCicloWorker(t.ciclo, { tipo: "fila_esvaziou" }, 4_000);
    expect(t.ciclo.estado).toBe("descarregando");
    expect(t.efeito).toBe("descarregar_modelo");
    expect(t.ciclo.jobsPendentes).toBe(0);
    t = avancarCicloWorker(t.ciclo, { tipo: "descarregou" }, 4_500);
    expect(t.ciclo.estado).toBe("dormindo");
    expect(t.efeito).toBe("nenhum");
  });

  it("timeout de carga no tick sai do acordando (não fica para sempre)", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 61_000); // prazo 60s
    expect(t.ciclo.estado).toBe("acordando"); // retry 1
    expect(t.efeito).toBe("acordar_worker");
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 61_000 + 61_000);
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 61_000 + 122_000);
    expect(t.ciclo.estado).toBe("falhou");
    expect(t.efeito).toBe("desistir_e_avisar");
  });

  it("áudio novo em falhou tenta acordar de novo", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    for (let i = 0; i < 3; i++) {
      t = avancarCicloWorker(t.ciclo, { tipo: "falha_carga" }, 1_000 * (i + 1));
    }
    expect(t.ciclo.estado).toBe("falhou");
    t = avancarCicloWorker(t.ciclo, { tipo: "audio_chegou" }, 10_000);
    expect(t.ciclo.estado).toBe("acordando");
    expect(t.efeito).toBe("acordar_worker");
    expect(t.ciclo.falhasCargaSeguidas).toBe(0);
  });
});

describe("item 4 — dedupe por conversa, reentrega ≠ reenvio, hash único", () => {
  it("mesmo arquivo de OUTRA conversa entra e recebe desfecho", async () => {
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        await esperar(10);
        return `ok:${job.conversaId}`;
      },
      { maxFila: 20, prazoPorJobMs: 1000 },
    );
    const a = fila.enfileirar({ chave: "audio:hash:sim", conversaId: "cliente1", carga: "sim" }, 0);
    const b = fila.enfileirar({ chave: "audio:hash:sim", conversaId: "cliente2", carga: "sim" }, 0);
    expect(a.entrada.aceito).toBe(true);
    expect(b.entrada.aceito).toBe(true);
    expect(await a.desfecho).toEqual({ tipo: "concluido", resultado: "ok:cliente1" });
    expect(await b.desfecho).toEqual({ tipo: "concluido", resultado: "ok:cliente2" });
  });

  it("reentrega (mesmo id) não conta insistência; reenvio (id novo) conta", () => {
    const reentrega = decidirTranscricao(audioOk, {
      estado: "livre",
      transcricaoEmCache: "quero pizza",
      reentregaMesmoId: true,
    });
    expect(reentrega.acao).toBe("reusar_cache");
    expect(reentrega.contaInsistencia).toBe(false);
    const reenvio = decidirTranscricao(audioOk, {
      estado: "livre",
      transcricaoEmCache: "quero pizza",
      reentregaMesmoId: false,
    });
    expect(reenvio.contaInsistencia).toBe(true);
  });

  it("hash: base64 com/sem quebra de linha = hash dos bytes decodificados", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 10, 20, 30]);
    const base64 = btoa(String.fromCharCode(...bytes));
    const comQuebra = `${base64.slice(0, 4)}\n${base64.slice(4)}  `;
    expect(hashAudioBase64(base64)).toBe(hashConteudoAudio(bytes));
    expect(hashAudioBase64(comQuebra)).toBe(hashConteudoAudio(bytes));
  });

  it("busca dupla id+hash por conversa diz qual chave bateu", () => {
    const cache = new CacheTranscricao(60_000);
    const chaves = chavesCacheAudio("cliente1", "m1", "h1");
    cache.guardarNasChaves(chaves, { texto: "oi", confianca: 0.9, modelo: "base" }, 0);
    // Reentrega: bate o id.
    expect(cache.buscarNasChaves(chavesCacheAudio("cliente1", "m1", null), 1)?.chaveQueBateu)
      .toContain(":id:m1");
    // Reenvio com id novo: bate o hash.
    expect(cache.buscarNasChaves(chavesCacheAudio("cliente1", "m2", "h1"), 1)?.chaveQueBateu)
      .toContain(":hash:h1");
    // Outro cliente, mesmo arquivo: não reusa (escopo por conversa).
    expect(cache.buscarNasChaves(chavesCacheAudio("cliente2", "m1", "h1"), 1)).toBeNull();
  });
});

describe("item 5 — revalidação na execução, prioridade, throttle", () => {
  it("estado mudou na espera: job não executa, transcritor nem é chamado", async () => {
    let estadoAtual: "livre" | "atendente_assumiu" = "livre";
    const chamados: string[] = [];
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        chamados.push(job.carga);
        await esperar(15);
        return job.carga;
      },
      { maxFila: 20, prazoPorJobMs: 1000 },
    );
    const primeiro = fila.enfileirar({ chave: "a", conversaId: "1", carga: "a" }, 0);
    const segundo = fila.enfileirar(
      {
        chave: "b",
        conversaId: "2",
        carga: "b",
        revalidar: () =>
          revalidarAntesDeTranscrever(audioOk, { estado: estadoAtual }),
      },
      0,
    );
    estadoAtual = "atendente_assumiu"; // atendente assume enquanto espera
    expect(await primeiro.desfecho).toEqual({ tipo: "concluido", resultado: "a" });
    // Reauditoria item E: o desfecho carrega a decisão nova inteira.
    expect(await segundo.desfecho).toEqual({
      tipo: "nao_executado",
      motivo: "atendente_assumiu",
      decisao: {
        acao: "registrar_para_atendente",
        motivo: "atendente_assumiu",
        contaInsistencia: false,
        avisarPainel: true,
        registrarHistorico: true,
      },
    });
    expect(chamados).toEqual(["a"]);
  });

  it("revalidação que lança erro não executa (fail-closed)", async () => {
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
        revalidar: () => {
          throw new Error("banco fora");
        },
      },
      0,
    );
    expect(await job.desfecho).toEqual({ tipo: "nao_executado", motivo: "erro_revalidacao" });
    expect(chamou).toBe(0);
  });

  it("prioridade de estados combinados", () => {
    expect(resolverEstadoAudio({ atendenteAssumiu: true, pedidoNaCozinha: true }))
      .toBe("atendente_assumiu");
    expect(resolverEstadoAudio({ pedidoNaCozinha: true, lojaFechada: true })).toBe("cozinha");
    expect(resolverEstadoAudio({ atendenteAssumiu: true, lojaFechada: true }))
      .toBe("atendente_assumiu");
    expect(resolverEstadoAudio({ bloqueado: true, atendenteAssumiu: true })).toBe("bloqueado");
    expect(resolverEstadoAudio({ pedidoNaEntrega: true, lojaFechada: true })).toBe("entrega");
    expect(resolverEstadoAudio({})).toBe("livre");
    // Atendente + cozinha nunca manda status:
    const d = decidirTranscricao(audioOk, {
      estado: resolverEstadoAudio({ atendenteAssumiu: true, pedidoNaCozinha: true }),
    });
    expect(d.acao).toBe("registrar_para_atendente");
  });

  it("throttle: 5 áudios na cozinha não viram 5 status + 5 avisos", () => {
    const agora = 1_000_000;
    const primeiro = decidirTranscricao(audioOk, { estado: "cozinha", agoraMs: agora });
    expect(primeiro.acao).toBe("responder_status");
    expect(primeiro.avisarPainel).toBe(true);
    const repetido = decidirTranscricao(audioOk, {
      estado: "cozinha",
      agoraMs: agora + 30_000,
      ultimoStatusEmMs: agora,
      ultimoAvisoPainelEmMs: agora,
    });
    expect(repetido.acao).toBe("quieto_status");
    expect(repetido.avisarPainel).toBe(false);
    // Passado o intervalo, volta a responder.
    const depois = decidirTranscricao(audioOk, {
      estado: "cozinha",
      agoraMs: agora + 6 * 60_000,
      ultimoStatusEmMs: agora,
      ultimoAvisoPainelEmMs: agora,
    });
    expect(depois.acao).toBe("responder_status");
    // Aviso de painel da atendente também tem throttle.
    const avisoRepetido = decidirTranscricao(audioOk, {
      estado: "atendente_assumiu",
      agoraMs: agora + 30_000,
      ultimoAvisoPainelEmMs: agora,
    });
    expect(avisoRepetido.acao).toBe("registrar_para_atendente");
    expect(avisoRepetido.avisarPainel).toBe(false);
  });
});

describe("item 6 — resultado não pede modelo maior que já é o atual", () => {
  it("incerto já no small não tenta small de novo", () => {
    const r = interpretarResultado(
      { texto: "quero uma calabresa", confianca: 0.3, modelo: "small" },
      { tentativasFeitas: 1, naoEntendeuSeguidos: 0 },
    );
    expect(r.acao).toBe("nao_entendeu");
    expect(r.proximoModelo).toBeUndefined();
  });

  it("confiança NaN não sobe de modelo nem finge que entendeu", () => {
    const r = interpretarResultado(
      { texto: "quero uma calabresa", confianca: Number.NaN, modelo: "base" },
      { tentativasFeitas: 1, naoEntendeuSeguidos: 0 },
    );
    expect(r.acao).toBe("nao_entendeu");
  });
});

describe("item 7 — atendente: protocolo não pausa, wrapper desembrulha, grupo não pausa", () => {
  it("apagar/editar e pacotes de protocolo não pausam", () => {
    for (const message of [
      { protocolMessage: { type: 0 } },
      { senderKeyDistributionMessage: {} },
      { messageContextInfo: {} },
      {},
    ]) {
      const tipo = detectarTipoMensagemAtendente(message);
      expect(tipo).toBe("protocolo");
      expect(efeitosAtendenteRespondeu(tipo).pausarRobo).toBe(false);
    }
  });

  it("áudio dentro de ephemeral/viewOnce é detectado como áudio", () => {
    expect(
      detectarTipoMensagemAtendente({
        ephemeralMessage: { message: { audioMessage: { seconds: 3 } } },
      }),
    ).toBe("audio");
    expect(
      detectarTipoMensagemAtendente({
        viewOnceMessage: { message: { audioMessage: {} } },
      }),
    ).toBe("audio");
    expect(
      detectarTipoMensagemAtendente({
        viewOnceMessageV2: { message: { imageMessage: {} } },
      }),
    ).toBe("foto");
  });

  it("mensagem dela em grupo/status/broadcast não pausa conversa de cliente", () => {
    expect(ehConversaIndividual("5511999999999@s.whatsapp.net")).toBe(true);
    expect(ehConversaIndividual("123456@g.us")).toBe(false);
    expect(ehConversaIndividual("status@broadcast")).toBe(false);
    expect(
      efeitosAtendenteRespondeu("audio", { remoteJid: "123456@g.us" }).pausarRobo,
    ).toBe(false);
    expect(
      efeitosAtendenteRespondeu("audio", {
        remoteJid: "5511999999999@s.whatsapp.net",
      }).pausarRobo,
    ).toBe(true);
  });
});

describe("item 8 — validações e limites", () => {
  it("duração NaN/negativa e tentativas NaN não transcrevem", () => {
    expect(decidirTranscricao({ duracaoSeg: Number.NaN }, { estado: "livre" }).acao)
      .toBe("pedir_texto");
    expect(decidirTranscricao({ duracaoSeg: -5 }, { estado: "livre" }).acao).toBe("pedir_texto");
    expect(
      decidirTranscricao(audioOk, { estado: "livre", tentativasDesteAudio: Number.NaN }).acao,
    ).toBe("pedir_texto");
  });

  it("cache só com espaços não é reusado", () => {
    const d = decidirTranscricao(audioOk, { estado: "livre", transcricaoEmCache: "   " });
    expect(d.acao).toBe("transcrever");
  });

  it("cache tem teto e limpa vencidos ao guardar", () => {
    const cache = new CacheTranscricao(1000, 100);
    for (let i = 0; i < 5000; i++) {
      cache.guardar(`k${i}`, { texto: "oi", confianca: 0.9, modelo: "base" }, 0);
    }
    expect(cache.tamanho).toBeLessThanOrEqual(100);
    // Guardar depois do TTL limpa os vencidos.
    cache.guardar("novo", { texto: "oi", confianca: 0.9, modelo: "base" }, 5000);
    expect(cache.tamanho).toBe(1);
  });

  it("corte de silêncio: trecho fora da duração não gera útil negativo", () => {
    const r = planejarCorteSilencio([{ inicioSeg: 50, fimSeg: 60 }], 10);
    expect(r.duracaoUtilSeg).toBeGreaterThanOrEqual(0);
    expect(r.duracaoUtilSeg).toBeLessThanOrEqual(10);
    expect(r.economia).toBeGreaterThanOrEqual(0);
    expect(r.economia).toBeLessThanOrEqual(1);
    const nan = planejarCorteSilencio(
      [{ inicioSeg: Number.NaN, fimSeg: 5 }],
      Number.NaN,
    );
    expect(nan.semFala).toBe(true);
    expect(nan.duracaoUtilSeg).toBe(0);
  });

  it("métricas: útil maior que original e custo negativo são clampados", () => {
    const registro: RegistroTranscricao = {
      emMs: 0,
      modelo: "base",
      duracaoAudioSeg: 10,
      duracaoUtilSeg: 15,
      tempoMs: -100,
      confianca: 0.9,
      resultado: "entendeu",
      tentativas: 1,
    };
    const r = resumirMetricas([registro]);
    expect(r.economiaSilencioMedia).toBe(0);
    expect(r.tempoMedioMs).toBe(0);
    expect(custoMemoriaCarregada("base", -3600, 0.01).gbHora).toBe(0);
    expect(custoMemoriaCarregada("base", 3600, -1).custoEstimado).toBeNull();
  });
});
