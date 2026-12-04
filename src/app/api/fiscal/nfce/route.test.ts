import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  autenticar: vi.fn(), preview: vi.fn(), painel: vi.fn(), emitir: vi.fn(), ativar: vi.fn(),
}));
vi.mock("@/lib/apiAuth", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/apiAuth")>(), autenticarRequisicao: mocks.autenticar,
}));
vi.mock("@/lib/previewSafety", () => ({ emPreviewVercel: mocks.preview }));
vi.mock("@/lib/fiscal/nfce/emissao.server", () => ({
  ativarProducao: mocks.ativar, emitirNfce: mocks.emitir, painelNfce: mocks.painel,
  pedidoFicticio: { id: "sim" }, lerDocumento: vi.fn(), configurarNfce: vi.fn(), consultarNfce: vi.fn(),
}));
import { GET, POST } from "./route";

const req = (method: string, body?: object, origem = "https://painel.example.test") => new NextRequest(
  "https://painel.example.test/api/fiscal/nfce", {
    method, headers: { origin: origem, host: "painel.example.test", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  },
);

describe("acesso à API fiscal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.preview.mockReturnValue(false);
    mocks.autenticar.mockResolvedValue({ username: "teste", role: "admin" });
    mocks.painel.mockResolvedValue({ ativa: false });
  });
  it("nega leitura e escrita a pessoas sem acesso de administrador", async () => {
    mocks.autenticar.mockResolvedValue(null);
    expect((await GET(req("GET"))).status).toBe(401);
    mocks.autenticar.mockResolvedValue({ username: "atendente", role: "atendente" });
    expect((await POST(req("POST", { acao: "emitir" }))).status).toBe(403);
    expect(mocks.emitir).not.toHaveBeenCalled();
  });
  it("bloqueia Preview e origem externa antes de chegar à camada de emissão", async () => {
    mocks.preview.mockReturnValue(true);
    expect((await GET(req("GET"))).status).toBe(403);
    mocks.preview.mockReturnValue(false);
    expect((await POST(req("POST", { acao: "ativar" }, "https://outra-origem.example.test"))).status).toBe(403);
    expect(mocks.ativar).not.toHaveBeenCalled();
  });
  it("painel começa com emissão real bloqueada", async () => {
    const r = await GET(req("GET"));
    expect(await r.json()).toMatchObject({ ativa: false });
    expect(r.headers.get("cache-control")).toContain("no-store");
  });
});
