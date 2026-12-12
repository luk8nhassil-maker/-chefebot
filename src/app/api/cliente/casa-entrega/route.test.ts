import { NextRequest } from "next/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { emitirGpsCheckout } from "@/lib/gpsCheckoutToken.server";
import { DELETE, GET, PUT } from "./route";

const deps = vi.hoisted(() => ({
  sessao: vi.fn(),
  enderecos: new Map<string, unknown>(),
}));
vi.mock("@/lib/clienteAuth", () => ({ lerSessaoCliente: deps.sessao }));
vi.mock("@/lib/redis", () => ({ redis: {
  get: async (key: string) => deps.enderecos.get(key),
  set: async (key: string, valor: unknown) => deps.enderecos.set(key, valor),
  del: async (key: string) => deps.enderecos.delete(key),
} }));

const casa = { bairro: "Centro", rua: "Rua de teste", numero: "12", referencia: "", lat: -4.21, lng: -44.451 };
const origem = "https://chefedapizza.com.br";
function req(method: string, body?: unknown, site = origem) {
  return new NextRequest(origem + "/api/cliente/casa-entrega?clienteId=outra-conta", {
    method, headers: { origin: site, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
beforeEach(() => {
  deps.enderecos.clear();
  deps.sessao.mockReset();
  vi.stubEnv("AUTH_SECRET", "segredo-ficticio-que-so-existe-no-teste");
});
afterEach(() => vi.unstubAllEnvs());
it("só a conta autenticada lê e remove a própria casa; resposta não pode ser guardada no cache", async () => {
  deps.sessao.mockResolvedValue(null);
  expect((await GET(req("GET"))).status).toBe(401);
  deps.sessao.mockResolvedValue({ clienteId: "dono" });
  const gpsConfirmacao=emitirGpsCheckout(casa,casa.bairro,Date.now(),"mapa")?.gpsConfirmacao;
  expect((await PUT(req("PUT",{ casa,origem:"mapa",gpsConfirmacao }))).status).toBe(200);
  deps.sessao.mockResolvedValue({ clienteId: "outra-conta" });
  expect(await (await GET(req("GET"))).json()).toEqual({ casa: null });
  expect((await DELETE(req("DELETE"))).status).toBe(200);
  deps.sessao.mockResolvedValue({ clienteId: "dono" });
  const res=await GET(req("GET"));
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(await res.json()).toEqual({ casa });
  expect((await DELETE(req("DELETE"))).status).toBe(200);
  expect(await (await GET(req("GET"))).json()).toEqual({ casa: null });
});
it("recusa ponto trocado, prova ausente e gravação ou exclusão vindas de outro site", async () => {
  deps.sessao.mockResolvedValue({ clienteId: "dono" });
  const gpsConfirmacao=emitirGpsCheckout(casa,casa.bairro,Date.now(),"mapa")?.gpsConfirmacao;
  expect((await PUT(req("PUT",{casa,origem:"mapa"}))).status).toBe(422);
  expect((await PUT(req("PUT",{casa:{...casa,lat:-4.211},origem:"mapa",gpsConfirmacao}))).status).toBe(422);
  expect((await PUT(req("PUT",{casa,origem:"mapa",gpsConfirmacao},"https://outro.example"))).status).toBe(403);
  expect((await DELETE(req("DELETE"))).status).toBe(200);
  expect((await DELETE(req("DELETE",undefined,"https://outro.example"))).status).toBe(403);
  expect(deps.enderecos.size).toBe(0);
});
