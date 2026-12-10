import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { GET as editor } from "../editor/route";
import { GET as ruas } from "../ruas/route";
import { POST } from "./route";
const { sessao, menu, get, mget, evalRedis } = vi.hoisted(() => ({
  sessao: vi.fn(), menu: vi.fn(), get: vi.fn(), mget: vi.fn(), evalRedis: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/redis", () => ({ redis: {get, mget, eval: evalRedis} }));
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: sessao }));
vi.mock("@/lib/menu.server", () => ({ getMENUDinamico: menu }));

const dominio = "https://chefedapizza.com.br";
const request = (acao: unknown, origin = dominio) => new NextRequest(dominio + "/api/atendimento/mapa/zonas", {
  method: "POST",
  headers: { origin, host: "chefedapizza.com.br", "content-type": "application/json" },
  body: JSON.stringify(acao),
});

beforeEach(() => {
  vi.resetAllMocks();
  menu.mockResolvedValue({ neighborhoods: [{ name: "Santo Antonio", fee: 5 }] });
  get.mockResolvedValue(null);
  mget.mockResolvedValue(Array(15).fill(null));
});

describe("Editor de áreas do atendimento", () => {
  it("nega API e documentos de operação sem sessão", async () => {
    sessao.mockResolvedValue(null);
    expect((await POST(request({ action: "list" }))).status).toBe(401);
    expect((await ruas(new NextRequest(dominio + "/api/atendimento/mapa/ruas"))).status).toBe(401);
    const doc = await editor(new NextRequest(dominio + "/api/atendimento/mapa/editor"));
    expect(doc.headers.get("location")).toContain("/login?");
    expect(get).not.toHaveBeenCalled();
  });

  it("rejeita outra origem antes de ler o mapa", async () => {
    sessao.mockResolvedValue({ role: "atendente" });
    expect((await POST(request({ action: "list" }, "https://externo.invalid"))).status).toBe(403);
    expect(get).not.toHaveBeenCalled();
  });

  it("renderiza os controles de paridade sob sessão e não traz o piloto externo", async () => {
    sessao.mockResolvedValue({ role: "atendente" });
    const doc = await editor(new NextRequest(dominio + "/api/atendimento/mapa/editor"));
    const html = await doc.text();
    expect(doc.status).toBe(200);
    expect(doc.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
    expect(html).toContain("Publicar todos os rascunhos");
    expect(html).toContain("Restaurar rascunhos");
    expect(html).not.toContain("chatgpt.site");
    expect(html).not.toMatch(/cobertura do piloto|entrar no piloto/i);
    expect(html).toContain("vale para os próximos pedidos da loja");
    const acoes = readFileSync("public/mapa-editor/bairros.js", "utf8");
    expect(acoes).not.toMatch(/no piloto|do piloto|loja não será alterada/i);
    expect(acoes).toContain("A área e a taxa poderão mudar para os próximos pedidos.");
    expect(acoes).toContain("A taxa do cliente não mudou."); // mensagem do rascunho, não da publicação
  });

  it("lê as áreas sem criar o registro em produção", async () => {
    sessao.mockResolvedValue({ role: "atendente" });
    const r = await POST(request({ action: "list" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ revision: 955, areas: { Centro: { active: { fee: 3 } } } });
    expect(menu).toHaveBeenCalledWith({ somenteLegado: true, semMapaEntrega: true });
    expect(evalRedis).not.toHaveBeenCalled();
  });

  it("nega publicação contra revisão antiga sem escrita", async () => {
    sessao.mockResolvedValue({ role: "atendente" });
    const r = await POST(request({ action: "publish-drafts", revision: 954, names: ["Centro"], confirm: true }));
    expect(r.status).toBe(409);
    expect(evalRedis).not.toHaveBeenCalled();
  });
});
