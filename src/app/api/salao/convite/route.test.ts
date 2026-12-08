import { NextRequest } from "next/server";
import { decodeJwt } from "jose";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({ records: new Map<string, unknown>() }));
vi.mock("@/lib/redis", () => ({ redis: {
  get: async (key: string) => state.records.get(key) ?? null,
  set: async (key: string, value: unknown) => { state.records.set(key, value); return "OK"; },
  eval: async (_script: string, keys: string[]) => {
    const key = keys[0];
    const value = state.records.get(key) ?? null;
    state.records.delete(key);
    return value;
  },
} }));

import { POST } from "./route";
import { GET as painel } from "../../pedidos/salao/acesso/route";
import { lerSessaoSalao, criarTokenSalao, SALAO_COOKIE } from "@/lib/salaoAuth";
import { cadastroLinkSalao, criarConviteSalao, ocultarConviteSalao, salvarCadastroLinkSalao } from "@/lib/salaoConvite";

const origin = "https://loja.example";
const submit = (convite?: string, from = origin) => new NextRequest(origin + "/api/salao/convite", {
  method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify({ convite }),
});
function requestCookie(cookie: string) {
  return new NextRequest(origin + "/api/salao/comandas", { headers: { cookie } });
}
async function emitir() {
  const cadastro = await cadastroLinkSalao();
  if (!cadastro) throw Error("sem cadastro");
  const { link } = await criarConviteSalao(cadastro.vinculo);
  return new URLSearchParams(new URL(link).hash.slice(1)).get("convite")!;
}
beforeEach(async () => {
  vi.stubEnv("VERCEL_ENV", "development");
  state.records.clear();
  await salvarCadastroLinkSalao("99900000000");
});
afterEach(() => vi.unstubAllEnvs());

it("abre o Salão sem conta, uma vez, e não libera o painel", async () => {
  const ticket = await emitir();
  const rs = await Promise.all([POST(submit(ticket)), POST(submit(ticket))]);
  expect(rs.map((r) => r.status).sort()).toEqual([200, 401]);
  const cookie = rs.find((r) => r.status === 200)!.headers.get("set-cookie")!;
  expect(cookie).toContain("HttpOnly");
  expect(await lerSessaoSalao(requestCookie(cookie))).toEqual({tipo:"salao"});
  expect((await painel(requestCookie(cookie))).status).toBe(401);
});

it("sem link, expirado, acesso externo ou Preview não ganha sessão", async () => {
  expect((await POST(submit())).status).toBe(401);
  const ticket = await emitir();
  expect((await POST(submit(ticket, "https://outra.example"))).status).toBe(403);
  vi.stubEnv("VERCEL_ENV","preview");
  expect((await POST(submit(ticket))).status).toBe(403);
  vi.stubEnv("VERCEL_ENV", "development");
  const registro = [...state.records.entries()].find(([k])=>k.startsWith("salao:convite:v1:"))!;
  state.records.set(registro[0],JSON.stringify({...JSON.parse(registro[1] as string),expiraEm:0}));
  expect((await POST(submit(ticket))).status).toBe(401);
});

it("trocar o número invalida os convites e sessões anteriores, sem afetar equipe", async () => {
  const aberto = await POST(submit(await emitir()));
  const antes = aberto.headers.get("set-cookie")!;
  const antigo = await emitir();
  const equipe = SALAO_COOKIE + "=" + await criarTokenSalao();
  await salvarCadastroLinkSalao("99900000001");
  expect((await POST(submit(antigo))).status).toBe(401);
  expect(await lerSessaoSalao(requestCookie(antes))).toBeNull();
  expect(await lerSessaoSalao(requestCookie(equipe))).toEqual({tipo:"salao"});
});

it("não replica a credencial no histórico de conversas", async () => {
  const cadastro = await cadastroLinkSalao();
  const { link } = await criarConviteSalao(cadastro!.vinculo);
  expect(ocultarConviteSalao(`Seu acesso: ${link}\nNão compartilhe.`)).toBe("Seu acesso: [Convite privado do Salão]\nNão compartilhe.");
  expect(ocultarConviteSalao("https://chefedapizza.com.br/salao/login")).toBe("https://chefedapizza.com.br/salao/login");
});

it("o convite e a sessão do celular duram 30 dias; o login da equipe fica em 12 horas", async () => {
  const periodo = 30 * 24 * 60 * 60;
  const inicio = Date.now();
  const ticket = await emitir();
  const registro = [...state.records.entries()].find(([k]) => k.startsWith("salao:convite:v1:"))!;
  const expiraEm = JSON.parse(registro[1] as string).expiraEm;
  expect(expiraEm - inicio).toBeGreaterThanOrEqual(periodo * 1000);
  expect(expiraEm - inicio - periodo * 1000).toBeLessThan(1000);
  const r = await POST(submit(ticket));
  expect(r.headers.get("set-cookie")).toContain("Max-Age=" + periodo);
  const token = r.cookies.get(SALAO_COOKIE)!.value;
  expect(decodeJwt(token).exp! - Math.floor(inicio / 1000)).toBeGreaterThanOrEqual(periodo);
  expect(decodeJwt(token).exp! - Math.floor(inicio / 1000)).toBeLessThan(periodo + 2);
  const equipe = decodeJwt(await criarTokenSalao());
  expect(equipe.exp! - Math.floor(inicio / 1000)).toBeLessThanOrEqual(12 * 60 * 60 + 1);
});
