import { describe, expect, it } from "vitest";
import { blocosMapaRegional, limitarCentroMapa } from "./mapaRegionalEntrega";

describe("mapa regional da entrega", () => {
  it("carrega somente blocos visíveis da cidade vizinha em zoom aberto e aproximado", () => {
    const centro = { x: 197 + (-44.735 + 44.451) * 25700, y: 385 - (-4.583 + 4.211) * 25700 };
    expect(limitarCentroMapa(centro.x, centro.y)).toEqual(centro);
    for (const zoom of [.025, .2, 1, 12]) {
      const w = 210 / zoom, h = 290 / zoom;
      const blocos = blocosMapaRegional(centro, w, h, zoom);
      expect(blocos.length).toBeGreaterThan(0);
      expect(blocos.length).toBeLessThan(25);
      expect(blocos.some(b => b.x <= centro.x && b.x + b.largura >= centro.x &&
        b.y <= centro.y && b.y + b.altura >= centro.y)).toBe(true);
      for (const b of blocos) {
        expect(b.url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
        expect(b.x < centro.x + w && b.x + b.largura > centro.x - w &&
          b.y < centro.y + h && b.y + b.altura > centro.y - h).toBe(true);
      }
    }
  });
});
