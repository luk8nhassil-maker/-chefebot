import { describe, it, expect, vi, beforeEach } from "vitest";

const { lerBloqueioMock } = vi.hoisted(() => ({ lerBloqueioMock: vi.fn() }));

vi.mock("./redis", () => ({
  redis: { get: vi.fn().mockResolvedValue(null), set: vi.fn().mockResolvedValue("OK") },
}));

vi.mock("./bloqueioManualAssinatura.server", () => ({
  lerBloqueioManualAssinatura: lerBloqueioMock,
}));

import { assinaturaBloqueiaOperacao, statusAssinaturaChefeBot } from "./assinaturaChefeBot.server";

const LIVRE = { blocked: false, valorCentavos: null, pixLinkOuCodigo: null, updatedAt: null, updatedBy: null };
const BLOQUEADO = {
  blocked: true,
  valorCentavos: 24999,
  pixLinkOuCodigo: "https://nubank.com.br/cobrar/abc",
  updatedAt: "2026-12-25T20:00:00.000Z",
  updatedBy: "ominix",
};

beforeEach(() => {
  vi.clearAllMocks();
  // InfinitePay desligada, como em produção hoje.
  delete process.env.ASSINATURA_CHEFEBOT_ENABLED;
  delete process.env.INFINITEPAY_HANDLE;
});

describe("bloqueio manual na operação", () => {
  it("manual ativo bloqueia mesmo sem InfinitePay configurada", async () => {
    lerBloqueioMock.mockResolvedValue(BLOQUEADO);
    await expect(assinaturaBloqueiaOperacao()).resolves.toBe(true);
    const status = await statusAssinaturaChefeBot("2026-12-25");
    expect(status.avaliacao.blocked).toBe(true);
    expect(status.bloqueioManual).toEqual(BLOQUEADO);
  });

  it("manual inativo e InfinitePay desligada → não bloqueia", async () => {
    lerBloqueioMock.mockResolvedValue(LIVRE);
    await expect(assinaturaBloqueiaOperacao()).resolves.toBe(false);
  });
});
