import { expect, it } from "vitest";
import mapa from "@/lib/delivery-local-fixtures/mapa-teste.json";
import { inferirPontoEntrega } from "./bairroNaDivisa";
import { validarPinoAntesDoPix } from "./pinoCheckoutAntesDoPix.server";

// Dois quadrados vizinhos com divisa em lon -44.45 (1 m ≈ 0.000009°).
const q = (bairro: string, o: number, l: number) => ({ bairro, points: [
  { lat: -4.21, lon: o }, { lat: -4.21, lon: l }, { lat: -4.2, lon: l }, { lat: -4.2, lon: o }] });
const areas = [q("Oeste", -44.46, -44.45), q("Leste", -44.45, -44.44)];
const semRuas = { ways: [] };
const ver = (lon: number, origem?: string, as = areas) =>
  inferirPontoEntrega({ lat: -4.205, lon, accuracy: 10 }, semRuas, as, () => true, origem);

it("pino na divisa vale o bairro onde o cliente pôs o pino", () => {
  expect(ver(-44.45005, "mapa")).toMatchObject({ district: "Oeste", zone: true });
  expect(ver(-44.44995, "mapa")).toMatchObject({ district: "Leste", zone: true });
});
it("GPS na divisa continua sem resposta: o erro do aparelho pode trocar o lado", () => {
  expect(ver(-44.45005)).toEqual({ edge: true });
  expect(ver(-44.45005, "gps")).toEqual({ edge: true });
});
it("aceita o outro lado da rua, mas não quem está fora", () => {
  expect(ver(-44.43995, "mapa")).toMatchObject({ district: "Leste" }); // ~5 m fora
  expect(ver(-44.4397, "mapa")).toBeNull(); // ~33 m fora
});
it("não escolhe a taxa quando os contornos se sobrepõem", () => {
  expect(ver(-44.45005, "mapa", [areas[0], q("Outro", -44.4501, -44.44)])).toEqual({ edge: true });
});

it("no mapa da loja, o pino em cada divisa fecha com um só bairro também na hora do pedido", () => {
  let casos = 0;
  for (const a of mapa.areas) for (const p of a.points) {
    const achado = inferirPontoEntrega({ ...p, accuracy: 10 }, mapa, mapa.areas, () => true, "mapa");
    if (!achado?.district) continue;
    casos++;
    const pino = { lat: p.lat, lng: p.lon, confirmado: true, origem: "mapa" };
    expect(validarPinoAntesDoPix(pino, achado.district)).toEqual({ lat: p.lat, lng: p.lon });
    const outro = mapa.areas.find(x => x.bairro !== achado.district)!.bairro;
    expect(validarPinoAntesDoPix(pino, outro)).toBeNull();
  }
  expect(casos).toBeGreaterThan(50);
});
