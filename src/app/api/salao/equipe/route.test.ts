import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const doubles = vi.hoisted(() => ({
  lerSessaoAdministrativa: vi.fn(),
  cadastrarPessoaEquipeSalao: vi.fn(),
  criarConvitePessoaEquipeSalao: vi.fn(),
  listarPessoasEquipeSalao: vi.fn(),
  obterPessoaEquipeSalao: vi.fn(),
  executarEnvioTexto: vi.fn(),
  revogar: vi.fn(),
}));
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: doubles.lerSessaoAdministrativa }));
vi.mock("@/lib/salaoConvite", () => ({ ...doubles, ACESSO_SALAO_DIAS: 30 }));
vi.mock("@/lib/whatsappMensagem", () => ({ executarEnvioTexto: doubles.executarEnvioTexto }));

import { GET, POST } from "./route";

const base = "https://chefedapizza.com.br";
const pessoa = { id: "a".repeat(64), nome: "Ana", whatsapp: "98999999999" };
const get = (capacidade = "") => new NextRequest(base + "/api/salao/equipe" + capacidade);
const post = (body: unknown, origin = base) => new NextRequest(base + "/api/salao/equipe", {
  method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  doubles.lerSessaoAdministrativa.mockResolvedValue({ role: "atendente" });
});

describe("equipe do Salão", () => {
  it("verifica capacidade sem ler telefones", async () => {
    const res = await GET(get("?capacidade=1"));
    expect(await res.json()).toEqual({ ok: true });
    expect(doubles.listarPessoasEquipeSalao).not.toHaveBeenCalled();
  });

  it("não permite trabalhar só com uma sessão de convite", async () => {
    doubles.lerSessaoAdministrativa.mockResolvedValue(null);
    const req = post({ acao: "enviar", id: pessoa.id });
    req.cookies.set("salao-session", "convite");
    expect((await POST(req)).status).toBe(401);
    expect(doubles.executarEnvioTexto).not.toHaveBeenCalled();
    expect((await GET(get())).status).toBe(401);
  });

  it("rejeita operação de outra origem e qualquer operação no preview", async () => {
    expect((await POST(post({ acao: "enviar", id: pessoa.id }, "https://outro.example"))).status).toBe(403);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await POST(post({ acao: "enviar", id: pessoa.id }))).status).toBe(403);
    expect((await GET(get())).status).toBe(403);
    expect(doubles.obterPessoaEquipeSalao).not.toHaveBeenCalled();
  });

  it("normaliza o número sem enviar mensagem no cadastro e rejeita duplicidade", async () => {
    const body = { acao: "cadastrar", nome: " Ana ", whatsapp: "+55 (98) 99999-9999" };
    doubles.cadastrarPessoaEquipeSalao.mockResolvedValueOnce(pessoa).mockResolvedValueOnce(null);
    expect(await (await POST(post(body))).json()).toEqual({ ok: true, pessoa });
    expect(doubles.cadastrarPessoaEquipeSalao).toHaveBeenCalledWith("Ana", pessoa.whatsapp);
    expect((await POST(post(body))).status).toBe(409);
    expect(doubles.executarEnvioTexto).not.toHaveBeenCalled();
  });

  it("só envia ao número cadastrado, não devolve o link e revoga quando falha", async () => {
    const link = base + "/salao/login#convite=privado";
    doubles.obterPessoaEquipeSalao.mockResolvedValue(pessoa);
    doubles.criarConvitePessoaEquipeSalao.mockResolvedValue({ link, revogar: doubles.revogar });
    doubles.executarEnvioTexto.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
    const body = { acao: "enviar", id: pessoa.id, whatsapp: "11111111111" };
    expect(await (await POST(post(body))).json()).toEqual({ ok: true, linkEnviado: true });
    expect(doubles.executarEnvioTexto).toHaveBeenCalledWith("55" + pessoa.whatsapp, expect.stringContaining(link));
    expect(doubles.revogar).not.toHaveBeenCalled();
    expect(await (await POST(post(body))).json()).toEqual({ ok: true, linkEnviado: false });
    expect(doubles.revogar).toHaveBeenCalledOnce();
  });
});
