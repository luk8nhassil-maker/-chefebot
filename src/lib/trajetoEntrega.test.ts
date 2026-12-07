import { describe, expect, it } from "vitest";
import grafo from "./rotasLocais/alto-alegre.json";
import { enviarAmostraGps, obterCalculadorDeRota, type AmostraGps } from "./trajetoEntrega";
const p = { lat: -4.211, lng: -44.450 };

describe("rota local de Alto Alegre", () => {
  it("carrega o grafo uma vez, segue ruas mapeadas e recusa ponto fora do recorte", async () => {
    const primeira = obterCalculadorDeRota();
    expect(obterCalculadorDeRota()).toBe(primeira);
    const calcular = await primeira;
    const [a, b] = grafo.edges.find(([i, j]) => i !== j)!;
    const [latA, lngA] = grafo.nodes[a], [latB, lngB] = grafo.nodes[b];
    const pontoA = { lat: latA, lng: lngA }, pontoB = { lat: latB, lng: lngB };
    const rota = calcular(pontoA, pontoB) ?? calcular(pontoB, pontoA);
    expect(rota?.shape.length).toBeGreaterThan(1);
    expect(calcular({ lat: 0, lng: 0 }, pontoB)).toBeNull();
  });

  it("descarta GPS vencido, limita movimento a 4s e renova só com amostra nova", () => {
    const ultima = { ...p, timestamp: 10_000 };
    expect(enviarAmostraGps(null, ultima, 21_000)).toBe(false);
    expect(enviarAmostraGps(ultima, { ...p, lng: p.lng + .002, timestamp: 13_999 }, 13_999)).toBe(false);
    expect(enviarAmostraGps(ultima, { ...p, lng: p.lng + .002, timestamp: 14_000 }, 14_000)).toBe(true);
    expect(enviarAmostraGps(ultima, { ...p, timestamp: 21_999 }, 21_999)).toBe(false);
    expect(enviarAmostraGps(ultima, { ...p, timestamp: 22_000 }, 22_000)).toBe(true);
  });

  it("em 60 callbacks parados de 1s envia cinco amostras, sem extrapolar economia da fatura", () => {
    let ultima: AmostraGps | null = null, envios = 0;
    for (let seg = 0; seg < 60; seg++) {
      const nova = { ...p, timestamp: seg * 1000 };
      if (enviarAmostraGps(ultima, nova, nova.timestamp)) { envios++; ultima = nova; }
    }
    expect(envios).toBe(5);
  });
});
