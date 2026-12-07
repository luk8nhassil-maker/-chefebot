import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  sessao: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  enviar: vi.fn(),
}));
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: m.sessao }));
vi.mock("@/lib/redis", () => ({ redis: { get: m.get, set: m.set, del: m.del } }));
vi.mock("@/lib/whatsappMensagem", () => ({ executarEnvioTexto: m.enviar }));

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
  m.del.mockResolvedValue(1);
  m.enviar.mockResolvedValue({ ok:true });
});
afterEach(() => vi.unstubAllEnvs());

it("permite à atendente ver e mudar só o destino do link, sem disparo automático", async () => {
  const inicial = await GET(new NextRequest(endpoint));
  expect((await inicial.json()).whatsappAtendimento).toBe("");
  expect(inicial.headers.get("Cache-Control")).toBe("no-store");
  expect((await POST(corpo("salvar"))).status).toBe(200);
  expect(m.set).toHaveBeenCalledExactlyOnceWith("salao:link:destino:v1",{whatsappAtendimento:"99900000000",versao:expect.any(String)});
  expect(m.enviar).not.toHaveBeenCalled();
});

it("envia só quando acionado e só para o destino salvo", async () => {
  expect((await POST(corpo("enviar"))).status).toBe(409);
  expect(m.enviar).not.toHaveBeenCalled();
  m.get.mockResolvedValue({whatsappAtendimento:"99900000000"});
  expect((await (await POST(corpo("enviar"))).json()).linkEnviado).toBe(true);
  expect(m.enviar).toHaveBeenCalledExactlyOnceWith("5599900000000",expect.stringContaining("/salao/login#convite="));
  expect(m.set).toHaveBeenCalledTimes(1);
  expect(m.set.mock.calls[0]?.[0]).toMatch(/^salao:convite:v1:[a-f0-9]{64}$/);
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

it("revoga convite se WhatsApp não confirmar", async () => {
  m.get.mockResolvedValue({whatsappAtendimento:"99900000000"});
  m.enviar.mockResolvedValue({ok:false});
  expect(await (await POST(corpo("enviar"))).json()).toEqual({ok:true,linkEnviado:false});
  expect(m.del).toHaveBeenCalledExactlyOnceWith(m.set.mock.calls[0]?.[0]);
});
