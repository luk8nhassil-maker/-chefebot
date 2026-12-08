import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import mapa from "@/lib/delivery-local-fixtures/mapa-teste.json";
import { inferAddress } from "@/lib/delivery-local-fixtures/geo.mjs";
import rotulos from "./rotulos-alto-alegre.json";

const bairros = (rotulos as [string, number, number, number][]).filter(([, , , nivel]) => nivel === 0);
describe("rótulos de bairros sobre a área correta", () => {
  it("posiciona cada rótulo no mesmo bairro devolvido pelo pino, longe da divisa", () => {
    expect(bairros.map(([nome]) => nome).sort()).toEqual(["Centro", "DR", "Residencial Ville", "Santa Luzia", "Tucum"]);
    for (const [nome, x, y] of bairros) {
      const ponto = { lat: (385 - y) / 25700 - 4.211, lon: (x - 197) / 25700 - 44.451, accuracy: 12 };
      expect(inferAddress(ponto, mapa, mapa.areas, () => true)).toMatchObject({ district: nome, zone: true });
    }
  });

  it("mantém os nomes na mesma posição no mapa normal e no satélite", () => {
    for (const nome of ["mapa-alto-alegre-localizacao.svg", "mapa-alto-alegre-entrega.svg"]) {
      const svg = readFileSync(resolve("public", nome), "utf8");
      const posicoes = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)" class="district">([^<]+)<\/text>/g)]
        .map(([, x, y, bairro]) => [bairro, Number(x), Number(y)])
        .sort(([a], [b]) => String(a).localeCompare(String(b)));
      expect(posicoes).toEqual(bairros.map(([bairro, x, y]) => [bairro, x, y]).sort(([a], [b]) => String(a).localeCompare(String(b))));
    }
  });
});
