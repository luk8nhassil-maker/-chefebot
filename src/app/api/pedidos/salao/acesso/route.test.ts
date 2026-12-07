import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  sessao: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  oficial: vi.fn(),
  enviar: vi.fn(),
}));
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: m.sessao }));
vi.mock("@/lib/redis", () => ({ redis: { get: m.get, set: m.set } }));
vi.mock("@/lib/salaoAuth", () => ({ obterConfigSalao: m.oficial }));
vi.mock("@/lib/whatsappMensagem", () => ({ enviarTextoWhatsApp: m.enviar }));

import { GET, POST } from "./route";
const endpoint = "https://loja.example/api/pedidos/salao/acesso";
const corpo = (acao: string, whatsappAtendimento = "99900000000") => new NextRequest(endpoint,{
  method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({acao,whatsappAtendimento}),
});
beforeEach(() => {
  vi.resetAllMocks();
  m.sessao.mockResolvedValue({ role:"atendente", username:"teste" });
  m.get.mockResolvedValue(null);
  m.set.mockResolvedValue("OK");
  m.oficial.mockResolvedValue({ whatsappAtendimento:"99900000001" });
  m.enviar.mockResolvedValue({ ok:true });
});
afterEach(() => vi.unstubAllEnvs());

it("permite à atendente ver e mudar só o destino do link, sem disparo automático", async () => {
  const inicial = await GET(new NextRequest(endpoint));
  expect((await inicial.json()).whatsappAtendimento).toBe("99900000001");
  expect(inicial.headers.get("Cache-Control")).toBe("no-store");
  expect((await POST(corpo("salvar"))).status).toBe(200);
  expect(m.set).toHaveBeenCalledExactlyOnceWith("salao:link:destino:v1",{whatsappAtendimento:"99900000000"});
  expect(m.enviar).not.toHaveBeenCalled();
});

it("envia só quando acionado e só para o destino salvo", async () => {
  expect((await POST(corpo("enviar"))).status).toBe(409);
  expect(m.enviar).not.toHaveBeenCalled();
  m.get.mockResolvedValue({whatsappAtendimento:"99900000000"});
  expect((await (await POST(corpo("enviar"))).json()).linkEnviado).toBe(true);
  expect(m.enviar).toHaveBeenCalledExactlyOnceWith("5599900000000",expect.stringContaining("/salao/login"));
  expect(m.set).not.toHaveBeenCalled();
});

it("exige sessão da equipe para leitura ou envio", async () => {
  m.sessao.mockResolvedValue(null);
  expect((await GET(new NextRequest(endpoint))).status).toBe(401);
  expect((await POST(corpo("enviar"))).status).toBe(401);
  expect(m.enviar).not.toHaveBeenCalled();
  expect(m.get).not.toHaveBeenCalled();
});

it("não grava nem envia WhatsApp em Preview", async () => {
  vi.stubEnv("VERCEL_ENV","preview");
  expect((await POST(corpo("salvar"))).status).toBe(403);
  expect((await POST(corpo("enviar"))).status).toBe(403);
  expect(m.set).not.toHaveBeenCalled();
  expect(m.enviar).not.toHaveBeenCalled();
});
