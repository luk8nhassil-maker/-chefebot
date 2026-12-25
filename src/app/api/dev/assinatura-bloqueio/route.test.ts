import { describe, it, expect, vi, beforeEach } from "vitest";

const { lerMock, bloquearMock, desbloquearMock } = vi.hoisted(() => ({
  lerMock: vi.fn(),
  bloquearMock: vi.fn(),
  desbloquearMock: vi.fn(),
}));

vi.mock("@/lib/bloqueioManualAssinatura.server", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/bloqueioManualAssinatura.server")>();
  return {
    ...original,
    lerBloqueioManualAssinatura: lerMock,
    bloquearManualmenteAssinatura: bloquearMock,
    desbloquearManualmenteAssinatura: desbloquearMock,
  };
});

import { GET, POST } from "./route";
import { createToken } from "@/lib/auth";

const LIVRE = { blocked: false, valorCentavos: null, pixLinkOuCodigo: null, updatedAt: null, updatedBy: null };
const BLOQUEADO = {
  blocked: true,
  valorCentavos: 24999,
  pixLinkOuCodigo: "https://nubank.com.br/cobrar/abc",
  updatedAt: "2026-12-25T20:00:00.000Z",
  updatedBy: "ominix",
};

function makeReq(token: string | null, body?: unknown) {
  return {
    cookies: {
      get: (name: string) => (name === "auth-token" && token ? { value: token } : undefined),
    },
    json: async () => body ?? null,
  } as never;
}

async function tokenDev() {
  return createToken({ username: "ominix", name: "Ominix Dev", role: "dev" });
}

beforeEach(() => {
  vi.clearAllMocks();
  lerMock.mockResolvedValue(LIVRE);
  bloquearMock.mockResolvedValue(BLOQUEADO);
  desbloquearMock.mockResolvedValue({ ...BLOQUEADO, blocked: false });
});

describe("/api/dev/assinatura-bloqueio — autorização", () => {
  it("sem token → 401", async () => {
    expect((await GET(makeReq(null))).status).toBe(401);
    expect((await POST(makeReq(null, { action: "desbloquear" }))).status).toBe(401);
  });

  it("role admin e atendente → 401 (só dev)", async () => {
    for (const role of ["admin", "atendente"] as const) {
      const token = await createToken({ username: "x", name: "X", role });
      expect((await GET(makeReq(token))).status).toBe(401);
    }
    expect(lerMock).not.toHaveBeenCalled();
  });

  it("dev lê o estado atual", async () => {
    const res = await GET(makeReq(await tokenDev()));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, bloqueioManual: { blocked: false } });
  });
});

describe("/api/dev/assinatura-bloqueio — ações", () => {
  it("bloquear com dados válidos grava com updatedBy do dev", async () => {
    const res = await POST(
      makeReq(await tokenDev(), {
        action: "bloquear",
        valorCentavos: 24999,
        pixLinkOuCodigo: "https://nubank.com.br/cobrar/abc",
      }),
    );
    expect(res.status).toBe(200);
    expect(bloquearMock).toHaveBeenCalledWith({
      valorCentavos: 24999,
      pixLinkOuCodigo: "https://nubank.com.br/cobrar/abc",
      updatedBy: "ominix",
    });
  });

  it("bloquear com valor ou Pix inválido → 400 sem gravar", async () => {
    const token = await tokenDev();
    expect(
      (await POST(makeReq(token, { action: "bloquear", valorCentavos: 0, pixLinkOuCodigo: "https://x.com" }))).status,
    ).toBe(400);
    expect(
      (await POST(makeReq(token, { action: "bloquear", valorCentavos: 100, pixLinkOuCodigo: "chave solta" }))).status,
    ).toBe(400);
    expect(bloquearMock).not.toHaveBeenCalled();
  });

  it("desbloquear chama o desbloqueio manual", async () => {
    const res = await POST(makeReq(await tokenDev(), { action: "desbloquear" }));
    expect(res.status).toBe(200);
    expect(desbloquearMock).toHaveBeenCalledWith({ updatedBy: "ominix" });
  });

  it("ação desconhecida → 400", async () => {
    const res = await POST(makeReq(await tokenDev(), { action: "apagar" }));
    expect(res.status).toBe(400);
  });
});
