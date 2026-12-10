import { describe, expect, it } from "vitest";
import { aplicarMapaEntregaAoCatalogo, type MapaEntregaPublicado } from "./mapaEntregaCatalogo";
import { areasMapaSeed } from "./editorAreasMapaSeed";
import { inferAddress, clean } from "./delivery-local-fixtures/geo.mjs";
import mapa from "./delivery-local-fixtures/mapa-teste.json";
import { validarPinoAntesDoPix } from "./pinoCheckoutAntesDoPix.server";

const snapshot: MapaEntregaPublicado = {
  versao: 955, removidos: [], areas: areasMapaSeed.map(a => ({ ...a, chave: a.bairro })),
};

describe("mapa publicado de entrega", () => {
  it("importa três áreas novas e mantém Santo Antônio e Posto Recreio sem contorno", () => {
    expect(areasMapaSeed).toHaveLength(16);
    expect(areasMapaSeed.every(a => !!clean(a.points))).toBe(true);
    const taxas = aplicarMapaEntregaAoCatalogo([{ name: "Santo Antonio", fee: 5 }, { name: "Proximo ao posto Recreio", fee: 20 }], snapshot);
    expect(taxas).toEqual(expect.arrayContaining([
      { name: "Piçarreira da Caxuxa", fee: 10 }, { name: "Urucuzal", fee: 20 }, { name: "Povoado São José", fee: 30 },
      { name: "Santo Antonio", fee: 5 }, { name: "Proximo ao posto Recreio", fee: 20 },
    ]));
    expect(snapshot.areas.some(a => /santo|recreio/i.test(a.bairro))).toBe(false);
  });

  it("preserva a ordem e a taxa de bairros sem desenho e aplica essas mudanças só no mapa publicado", () => {
    const base = [{ name: "Centro", fee: 3 }, { name: "Sem desenho", fee: 20 }, { name: "Antigo", fee: 7 }];
    const areas = [{ ...snapshot.areas[0], chave: "Centro", bairro: "Centro Novo", fee: 4 }];
    expect(aplicarMapaEntregaAoCatalogo(base, { versao: 956, areas, removidos: ["Antigo"] }))
      .toEqual([{ name: "Centro Novo", fee: 4 }, { name: "Sem desenho", fee: 20 }]);
  });

  it("não substitui a taxa oficial com valores da cópia inicial", () => {
    const areas = [{ ...snapshot.areas[0], taxaDoCatalogo: true }];
    expect(aplicarMapaEntregaAoCatalogo([{ name: "Centro", fee: 7 }], { ...snapshot, areas }))
      .toEqual([{ name: "Centro", fee: 7 }]);
  });

  it.each(["Piçarreira da Caxuxa", "Urucuzal", "Povoado São José"])("usa o mesmo contorno para localizar e confirmar %s", bairro => {
    const zona = snapshot.areas.find(a => a.bairro === bairro)!;
    const ys = zona.points.map(p => p.lat), xs = zona.points.map(p => p.lon);
    const y = Math.min(...ys), x = Math.min(...xs);
    let point: {lat:number; lng:number; confirmado:true; origem:"mapa"} | undefined;
    for (let i = 1; i < 32 && !point; i++) for (let j = 1; j < 32 && !point; j++) {
      const lat = y + ((Math.max(...ys) - y) * i) / 32;
      const lng = x + ((Math.max(...xs) - x) * j) / 32;
      const found = inferAddress({ lat, lon: lng, accuracy: 20 }, mapa, snapshot.areas, () => true);
      if (found?.zone && found.district === bairro) point = { lat, lng, confirmado: true, origem: "mapa" };
    }
    expect(point).toBeDefined();
    expect(validarPinoAntesDoPix(point, bairro, snapshot.areas)).toEqual({ lat: point!.lat, lng: point!.lng });
    expect(validarPinoAntesDoPix(point, "Centro", snapshot.areas)).toBeNull();
    expect(validarPinoAntesDoPix(point, "Santo Antonio", snapshot.areas)).toBeNull();
  });
});
