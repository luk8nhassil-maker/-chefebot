import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResultadoEnvioWhatsApp } from "@/lib/whatsappMensagem";

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown) => {
      store.set(key, value);
      return "OK";
    }),
  };
  return { store, redisMock };
});

const { verifyTokenMock } = vi.hoisted(() => ({ verifyTokenMock: vi.fn() }));
const { enviarTextoWhatsAppMock } = vi.hoisted(() => ({
  enviarTextoWhatsAppMock: vi.fn(async (): Promise<ResultadoEnvioWhatsApp> => ({ ok: true, latenciaMs: 1, tentativas: 1 })),
}));

vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  verifyToken: verifyTokenMock,
}));
vi.mock("@/lib/whatsappMensagem", () => ({ enviarTextoWhatsApp: enviarTextoWhatsAppMock }));

import { GET, POST } from "./route";

function req(comToken: boolean) {
  return {
    cookies: { get: (nome: string) => (comToken && nome === "auth-token" ? { value: "tok" } : undefined) },
  } as never;
}
function postReq(body: unknown, comToken = true) {
  return {
    json: async () => body,
    cookies: { get: (nome: string) => (comToken && nome === "auth-token" ? { value: "tok" } : undefined) },
  } as never;
}

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  verifyTokenMock.mockResolvedValue({ username: "brito", name: "Brito", role: "admin" });
});

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/admin/salao/config", () => {
  it("bloqueia sem sessão", async () => {
    const res = await GET(req(false));
    expect(res.status).toBe(401);
  });

  it("bloqueia atendente (só admin/dev)", async () => {
    verifyTokenMock.mockResolvedValue({ username: "kellyne", name: "Kellyne", role: "atendente" });
    const res = await GET(req(true));
    expect(res.status).toBe(401);
  });

  it("aceita admin e dev", async () => {
    for (const role of ["admin", "dev"]) {
      verifyTokenMock.mockResolvedValue({ username: "x", name: "X", role });
      const res = await GET(req(true));
      expect(res.status).toBe(200);
    }
  });

  it("informa configurado:false quando nenhum WhatsApp foi definido", async () => {
    const res = await GET(req(true));
    const data = await res.json();
    expect(data.configurado).toBe(false);
    expect(data.whatsappAtendimento).toBe("");
  });
});

describe("POST /api/admin/salao/config", () => {
  it("bloqueia sem sessão administrativa", async () => {
    const res = await POST(postReq({ whatsappAtendimento: "11999998888" }, false));
    expect(res.status).toBe(401);
  });

  it("não altera cadastro nem dispara WhatsApp em preview", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const res = await POST(postReq({ whatsappAtendimento: "11999998888" }));
    expect(res.status).toBe(403);
    expect(redisMock.set).not.toHaveBeenCalled();
    expect(enviarTextoWhatsAppMock).not.toHaveBeenCalled();
  });

  it("recusa número inválido", async () => {
    const res = await POST(postReq({ whatsappAtendimento: "123" }));
    expect(res.status).toBe(400);
  });

  it("define o WhatsApp e ele passa a aparecer no GET", async () => {
    const res = await POST(postReq({ whatsappAtendimento: "(11) 99999-8888" }));
    expect(res.status).toBe(200);
    const check = await GET(req(true));
    const data = await check.json();
    expect(data.configurado).toBe(true);
    expect(data.whatsappAtendimento).toBe("11999998888");
  });

  it("manda o link do terminal por WhatsApp para o número recém-cadastrado, com DDI 55", async () => {
    const res = await POST(postReq({ whatsappAtendimento: "(11) 99999-8888" }));
    const data = await res.json();
    expect(data.linkEnviado).toBe(true);
    expect(enviarTextoWhatsAppMock).toHaveBeenCalledWith(
      "5511999998888",
      expect.stringContaining("https://chefedapizza.com.br/salao/login")
    );
  });

  it("o cadastro não é desfeito se o envio da mensagem falhar", async () => {
    enviarTextoWhatsAppMock.mockResolvedValueOnce({ ok: false, motivo: "provider_not_configured", latenciaMs: 1, tentativas: 0 });
    const res = await POST(postReq({ whatsappAtendimento: "11999998888" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.linkEnviado).toBe(false);
    const check = await GET(req(true));
    expect((await check.json()).configurado).toBe(true);
  });

  it("GET informa a data da última alteração depois de configurar o WhatsApp", async () => {
    const antes = await GET(req(true));
    expect((await antes.json()).atualizadoEm).toBeUndefined();

    await POST(postReq({ whatsappAtendimento: "11999998888" }));

    const depois = await GET(req(true));
    const data = await depois.json();
    expect(typeof data.atualizadoEm).toBe("string");
    expect(new Date(data.atualizadoEm).toString()).not.toBe("Invalid Date");
  });
});

describe("Janela do Salão", () => {
  it("salva sem enviar; o envio explícito não regrava o cadastro", async () => {
    const whatsappAtendimento = "99900000000";
    expect((await POST(postReq({ acao: "salvar", whatsappAtendimento }))).status).toBe(200);
    expect(enviarTextoWhatsAppMock).not.toHaveBeenCalled();
    expect(redisMock.set).toHaveBeenCalledTimes(1);
    expect((await (await POST(postReq({ acao: "enviar", whatsappAtendimento }))).json()).linkEnviado).toBe(true);
    expect(redisMock.set).toHaveBeenCalledTimes(1);
    expect(enviarTextoWhatsAppMock).toHaveBeenCalledTimes(1);
  });

  it("recusa enviar para um número diferente do que está salvo", async () => {
    await POST(postReq({ acao: "salvar", whatsappAtendimento: "99900000000" }));
    expect((await POST(postReq({ acao: "enviar", whatsappAtendimento: "99900000001" }))).status).toBe(409);
    expect(enviarTextoWhatsAppMock).not.toHaveBeenCalled();
  });

  it("mantém a restrição de permissão nas duas ações", async () => {
    verifyTokenMock.mockResolvedValue({ username: "mock", name: "Teste", role: "atendente" });
    for (const acao of ["salvar", "enviar"]) {
      expect((await POST(postReq({ acao, whatsappAtendimento: "99900000000" }))).status).toBe(401);
    }
    expect(enviarTextoWhatsAppMock).not.toHaveBeenCalled();
    expect(redisMock.set).not.toHaveBeenCalled();
  });
});
