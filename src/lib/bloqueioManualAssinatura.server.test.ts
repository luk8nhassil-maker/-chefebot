import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { redisGet, redisSet } = vi.hoisted(() => ({
  redisGet: vi.fn(),
  redisSet: vi.fn(),
}));

vi.mock("./redis", () => ({
  redis: { get: redisGet, set: redisSet },
}));

import {
  BLOQUEIO_MANUAL_KEY,
  bloquearManualmenteAssinatura,
  desbloquearManualmenteAssinatura,
  ehCodigoPixCopiaECola,
  lerBloqueioManualAssinatura,
  validarBloqueioManual,
} from "./bloqueioManualAssinatura.server";

import { gerarPixCopiaEColaEstatico } from "./pixCopiaECola";

// Código de teste com CRC válido e valor embutido de R$ 249,99.
const CODIGO_PIX = gerarPixCopiaEColaEstatico({
  chavePix: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
  valor: 249.99,
  nomeRecebedor: "Recebedor Teste",
  cidade: "SAO PAULO",
})!;

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.VERCEL_ENV;
  redisSet.mockResolvedValue("OK");
});

afterEach(() => {
  delete process.env.VERCEL_ENV;
});

describe("validarBloqueioManual", () => {
  it("aceita link https com valor válido", () => {
    expect(
      validarBloqueioManual({ valorCentavos: 24999, pixLinkOuCodigo: "https://nubank.com.br/cobrar/abc" }),
    ).toEqual({ ok: true, valorCentavos: 24999, pixLinkOuCodigo: "https://nubank.com.br/cobrar/abc" });
  });

  it("aceita código Pix copia-e-cola plausível", () => {
    expect(ehCodigoPixCopiaECola(CODIGO_PIX)).toBe(true);
    expect(validarBloqueioManual({ valorCentavos: 24999, pixLinkOuCodigo: CODIGO_PIX }).ok).toBe(true);
  });

  it("rejeita valor zero, negativo, fracionário e absurdo", () => {
    for (const valorCentavos of [0, -1, 10.5, "24999", 99_999_999]) {
      expect(validarBloqueioManual({ valorCentavos, pixLinkOuCodigo: "https://x.com" })).toEqual({
        ok: false,
        error: "valor_invalido",
      });
    }
  });

  it("rejeita valor diferente do valor embutido no código Pix", () => {
    expect(validarBloqueioManual({ valorCentavos: 10000, pixLinkOuCodigo: CODIGO_PIX })).toEqual({
      ok: false,
      error: "valor_divergente_codigo_pix",
      valorCodigoCentavos: 24999,
    });
  });

  it("sem valor enviado, usa o valor embutido no código Pix", () => {
    expect(validarBloqueioManual({ pixLinkOuCodigo: CODIGO_PIX })).toEqual({
      ok: true,
      valorCentavos: 24999,
      pixLinkOuCodigo: CODIGO_PIX,
    });
  });

  it("rejeita código Pix com CRC inválido", () => {
    const adulterado = CODIGO_PIX.replace("5406249.99", "5406999.99");
    expect(validarBloqueioManual({ valorCentavos: 99999, pixLinkOuCodigo: adulterado })).toEqual({
      ok: false,
      error: "pix_crc_invalido",
    });
  });

  it("link https continua exigindo valor digitado", () => {
    expect(validarBloqueioManual({ pixLinkOuCodigo: "https://nubank.com.br/cobrar/abc" })).toEqual({
      ok: false,
      error: "valor_invalido",
    });
  });

  it("rejeita http, texto solto e código Pix incompleto", () => {
    for (const pixLinkOuCodigo of ["http://nubank.com.br/x", "minha chave pix", "000201abc", ""]) {
      expect(validarBloqueioManual({ valorCentavos: 100, pixLinkOuCodigo })).toEqual({
        ok: false,
        error: "pix_invalido",
      });
    }
  });
});

describe("estado no Redis", () => {
  it("sem estado guardado → livre", async () => {
    redisGet.mockResolvedValue(null);
    await expect(lerBloqueioManualAssinatura()).resolves.toMatchObject({ blocked: false });
  });

  it("falha de leitura do Redis → livre (fail-open)", async () => {
    redisGet.mockRejectedValue(new Error("redis down"));
    await expect(lerBloqueioManualAssinatura()).resolves.toMatchObject({ blocked: false });
  });

  it("estado incompleto nunca bloqueia", async () => {
    redisGet.mockResolvedValue({ blocked: true, valorCentavos: null, pixLinkOuCodigo: null });
    await expect(lerBloqueioManualAssinatura()).resolves.toMatchObject({ blocked: false });
  });

  it("bloquear grava na chave separada com updatedBy", async () => {
    const estado = await bloquearManualmenteAssinatura({
      valorCentavos: 24999,
      pixLinkOuCodigo: CODIGO_PIX,
      updatedBy: "ominix",
    });
    expect(estado.blocked).toBe(true);
    expect(redisSet).toHaveBeenCalledWith(
      BLOQUEIO_MANUAL_KEY,
      expect.objectContaining({ blocked: true, valorCentavos: 24999, updatedBy: "ominix" }),
    );
  });

  it("desbloquear mantém valor/Pix para o mês seguinte", async () => {
    redisGet.mockResolvedValue({
      blocked: true,
      valorCentavos: 24999,
      pixLinkOuCodigo: CODIGO_PIX,
      updatedAt: "2026-12-25T20:00:00.000Z",
      updatedBy: "ominix",
    });
    const estado = await desbloquearManualmenteAssinatura({ updatedBy: "ominix" });
    expect(estado).toMatchObject({ blocked: false, valorCentavos: 24999, pixLinkOuCodigo: CODIGO_PIX });
  });
});

describe("preview", () => {
  it("em preview usa memória e não toca o Redis real", async () => {
    process.env.VERCEL_ENV = "preview";
    await desbloquearManualmenteAssinatura({ updatedBy: "ominix" });
    const estado = await bloquearManualmenteAssinatura({
      valorCentavos: 100,
      pixLinkOuCodigo: "https://nubank.com.br/cobrar/teste",
      updatedBy: "ominix",
    });
    expect(estado.blocked).toBe(true);
    await expect(lerBloqueioManualAssinatura()).resolves.toMatchObject({ blocked: true, valorCentavos: 100 });
    expect(redisGet).not.toHaveBeenCalled();
    expect(redisSet).not.toHaveBeenCalled();
    await desbloquearManualmenteAssinatura({ updatedBy: "ominix" });
  });
});
