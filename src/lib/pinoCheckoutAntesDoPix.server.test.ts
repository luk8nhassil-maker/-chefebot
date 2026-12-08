import { describe, expect, it, vi } from "vitest";
const redis = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/redis", () => ({ redis }));
import { bairrosSemAreaDePino, validarPinoAntesDoPix } from "./pinoCheckoutAntesDoPix.server";
import { gravarDestinoAntesDoPix, lerDestinoConfirmado } from "./destinoEntrega.server";

const gps = { lat: -4.2109, lng: -44.451, confirmado: true, precisao: 12 };
describe("pino confirmado antes do Pix", () => {
  it("exige um ponto válido e o mesmo bairro da taxa", () => {
    expect(validarPinoAntesDoPix(gps, "Centro")).toEqual({ lat: gps.lat, lng: gps.lng });
    expect(validarPinoAntesDoPix(gps, "Tucum")).toBeNull();
    expect(validarPinoAntesDoPix({ ...gps, precisao: 90 }, "Centro")).toBeNull();
    expect(validarPinoAntesDoPix({ ...gps, confirmado: false }, "Centro")).toBeNull();
  });
  it("identifica as áreas atendidas que ainda não foram validadas", () => {
    expect(bairrosSemAreaDePino(["Centro", "Santo Antônio", "Próximo ao Posto Recreio"]))
      .toEqual(["Santo Antônio", "Próximo ao Posto Recreio"]);
  });
  it("grava privadamente com o mesmo vínculo e exige confirmação da gravação", async () => {
    const pedido = { id: "ficticio", status: "novo", tipoEntrega: "delivery", endereco: "Rua de teste 2", bairro: "Centro", revision: 1 };
    redis.set.mockResolvedValueOnce(null).mockResolvedValueOnce("OK");
    await expect(gravarDestinoAntesDoPix(pedido, gps)).rejects.toThrow("pino_checkout_nao_confirmado");
    await gravarDestinoAntesDoPix(pedido, gps);
    const [, armazenado, opcoes] = redis.set.mock.calls.at(-1)!;
    expect(opcoes).toEqual({ ex: 21600 });
    expect(Object.keys(armazenado).sort()).toEqual(["lat", "lng", "validadoNoCheckout", "vinculo"]);
    redis.get.mockResolvedValue(armazenado);
    await expect(lerDestinoConfirmado(pedido)).resolves.toEqual({ lat: gps.lat, lng: gps.lng });
    await expect(lerDestinoConfirmado({ ...pedido, bairro: "Tucum" })).resolves.toBeNull();
  });
});

it("preserva o ponto real nos dois bairros atendidos sem contorno, sem aceitar conflito com área conhecida", () => {
  const foraDosPoligonos = { lat: -4.231, lng: -44.48, confirmado: true, precisao: 12 };
  for (const bairro of ["Santo Antônio", "Próximo ao Posto Recreio"]) {
    expect(validarPinoAntesDoPix(foraDosPoligonos, bairro)).toEqual({ lat: -4.231, lng: -44.48 });
    expect(validarPinoAntesDoPix(gps, bairro)).toBeNull();
    expect(validarPinoAntesDoPix({ ...foraDosPoligonos, lat: -5 }, bairro)).toBeNull();
  }
  expect(validarPinoAntesDoPix(foraDosPoligonos, "Bairro não atendido")).toBeNull();
});
