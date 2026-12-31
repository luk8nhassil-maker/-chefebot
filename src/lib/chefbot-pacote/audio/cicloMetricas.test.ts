import { describe, expect, it } from "vitest";
import { avancarCicloWorker, CICLO_INICIAL } from "./workerCicloVida";
import {
  avaliarAlertas,
  custoMemoriaCarregada,
  resumirMetricas,
  type RegistroTranscricao,
} from "./metricas";
import { planejarCorteSilencio } from "./preprocessamento";
import { montarPromptVocabulario } from "./vocabulario";

describe("ciclo de vida do worker — acorda só com áudio, dorme ocioso", () => {
  it("dormindo sem áudio não acorda no tick", () => {
    const t = avancarCicloWorker(CICLO_INICIAL, { tipo: "tick" }, 999_999);
    expect(t.ciclo.estado).toBe("dormindo");
    expect(t.efeito).toBe("nenhum");
  });

  it("áudio acorda; ocioso além do limite descarrega e soma tempo carregado", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    expect(t.ciclo.estado).toBe("acordando");
    expect(t.efeito).toBe("acordar_worker");
    t = avancarCicloWorker(t.ciclo, { tipo: "modelo_carregado" }, 5_000);
    expect(t.ciclo.estado).toBe("pronto");
    t = avancarCicloWorker(t.ciclo, { tipo: "job_iniciado" }, 5_100);
    expect(t.ciclo.estado).toBe("transcrevendo");
    t = avancarCicloWorker(t.ciclo, { tipo: "job_terminou" }, 8_000);
    expect(t.ciclo.estado).toBe("pronto");
    // ainda dentro do ocioso permitido (120s): não dorme
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 60_000);
    expect(t.efeito).toBe("nenhum");
    // passou do limite: descarrega
    t = avancarCicloWorker(t.ciclo, { tipo: "tick" }, 8_000 + 121_000);
    expect(t.ciclo.estado).toBe("descarregando");
    expect(t.efeito).toBe("descarregar_modelo");
    t = avancarCicloWorker(t.ciclo, { tipo: "descarregou" }, 130_000);
    expect(t.ciclo.estado).toBe("dormindo");
    expect(t.ciclo.segundosCarregadoAcumulados).toBeCloseTo(125, 0);
  });

  it("atendente cancelou enquanto acordava: descarrega sem ficar carregado", () => {
    let t = avancarCicloWorker(CICLO_INICIAL, { tipo: "audio_chegou" }, 0);
    t = avancarCicloWorker(t.ciclo, { tipo: "fila_esvaziou" }, 1_000);
    t = avancarCicloWorker(t.ciclo, { tipo: "modelo_carregado" }, 5_000);
    expect(t.ciclo.estado).toBe("descarregando");
    expect(t.efeito).toBe("descarregar_modelo");
  });
});

const registro = (parcial: Partial<RegistroTranscricao>): RegistroTranscricao => ({
  emMs: 0,
  modelo: "base",
  duracaoAudioSeg: 20,
  duracaoUtilSeg: 12,
  tempoMs: 3000,
  confianca: 0.9,
  resultado: "entendeu",
  tentativas: 1,
  ...parcial,
});

describe("métricas — tempo, memória, custo zero por áudio, alertas", () => {
  it("resume tempo/velocidade/economia e custo por áudio é zero", () => {
    const r = resumirMetricas([registro({}), registro({ tempoMs: 5000 })]);
    expect(r.totalAudios).toBe(2);
    expect(r.tempoMedioMs).toBe(4000);
    expect(r.custoPorAudio).toBe(0);
    expect(r.economiaSilencioMedia).toBeCloseTo(0.4);
    expect(r.velocidadeMedia).toBeGreaterThan(1);
  });

  it("custo de memória só conta tempo carregado; sem preço, custo null", () => {
    const semPreco = custoMemoriaCarregada("base", 3600);
    expect(semPreco.gbHora).toBeCloseTo(400 / 1024);
    expect(semPreco.custoEstimado).toBeNull();
    const comPreco = custoMemoriaCarregada("base", 3600, 0.01);
    expect(comPreco.custoEstimado).toBeCloseTo((400 / 1024) * 0.01);
    // dormir economiza: 10 min carregado << mês inteiro
    expect(custoMemoriaCarregada("base", 600).gbHora).toBeLessThan(
      custoMemoriaCarregada("base", 30 * 24 * 3600).gbHora / 100,
    );
  });

  it("alerta quando tempo médio / não-entendeu / memória passam do limite", () => {
    const ruins = Array.from({ length: 10 }, () =>
      registro({ tempoMs: 20_000, resultado: "nao_entendeu", memoriaMedidaMB: 2000 }),
    );
    const tipos = avaliarAlertas(ruins, "base").map((a) => a.tipo);
    expect(tipos).toContain("tempo_medio");
    expect(tipos).toContain("taxa_nao_entendeu");
    expect(tipos).toContain("memoria");
    expect(avaliarAlertas([registro({})], "base")).toEqual([]);
  });
});

describe("pré-processamento — corte de silêncio", () => {
  it("remove silêncio longo, mantém curto, aplica folga", () => {
    const r = planejarCorteSilencio(
      [
        { inicioSeg: 2, fimSeg: 5 },
        { inicioSeg: 5.4, fimSeg: 7 }, // silêncio curto: junta
        { inicioSeg: 15, fimSeg: 18 }, // silêncio longo: corta o meio
      ],
      20,
    );
    expect(r.semFala).toBe(false);
    expect(r.trechosMantidos).toHaveLength(2);
    expect(r.duracaoUtilSeg).toBeLessThan(20);
    expect(r.economia).toBeGreaterThan(0.4);
  });

  it("só silêncio = sem fala", () => {
    const r = planejarCorteSilencio([], 10);
    expect(r.semFala).toBe(true);
    expect(r.duracaoUtilSeg).toBe(0);
  });

  it("respeita o teto de segundos processados", () => {
    const r = planejarCorteSilencio([{ inicioSeg: 0, fimSeg: 300 }], 300);
    expect(r.duracaoUtilSeg).toBeLessThanOrEqual(120);
  });
});

describe("vocabulário pizzaria", () => {
  it("prompt tem desistência/cancelar/produtos e aceita extras do catálogo", () => {
    const prompt = montarPromptVocabulario(["pizza de chocolate"]);
    expect(prompt).toContain("desisti");
    expect(prompt).toContain("cancela");
    expect(prompt).toContain("calabresa");
    expect(prompt).toContain("pizza de chocolate");
    expect(prompt).toContain("português do Brasil");
  });
});
