import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { SignJWT } from "jose";

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown) => {
      store.set(key, value);
      return "OK";
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    eval: vi.fn(async (_script: string, keys: string[]) => {
      const value = store.get(keys[0]);
      if (value === undefined) return null;
      store.delete(keys[0]);
      return value;
    }),
  };
  return { store, redisMock };
});

vi.mock("./redis", () => ({ redis: redisMock }));

import {
  ENTREGADOR_COOKIE,
  autenticarEntregador,
  consumirTicketAcesso,
  cookieEntregadorOptions,
  criarTicketAcessoEntregador,
  criarTokenEntregador,
  hashTicketAcesso,
  montarLinkAcessoEntregador,
  pedidoIdValido,
  renovarSessaoEntregador,
  verificarTokenEntregador,
} from "./entregadorAuth";
import { createToken } from "./auth";
import { autenticarRequisicao } from "./apiAuth";

const entregador = { id: "ent-1", nome: "Rafael", telefone: "86999990000", ativo: true };

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  vi.stubEnv("AUTH_SECRET", "segredo-de-teste-com-entropia-suficiente");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("VERCEL_ENV", "");
  store.set("entregadores", [entregador]);
});

describe("ticket opaco do entregador", () => {
  it("usa 256 bits, armazena somente o hash e falha no replay", async () => {
    const { ticket } = await criarTicketAcessoEntregador(entregador.id);
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect([...store.keys()]).toContain(`entregador:acesso:${hashTicketAcesso(ticket)}`);
    expect(JSON.stringify([...store.entries()])).not.toContain(ticket);

    expect((await consumirTicketAcesso(ticket))?.entregadorId).toBe(entregador.id);
    expect(await consumirTicketAcesso(ticket)).toBeNull();
  });

  it("rejeita ticket expirado", async () => {
    const ticket = "a".repeat(43);
    store.set(`entregador:acesso:${hashTicketAcesso(ticket)}`, JSON.stringify({
      entregadorId: entregador.id,
      criadoEm: new Date(Date.now() - 10_000).toISOString(),
      expiraEm: new Date(Date.now() - 1_000).toISOString(),
    }));
    expect(await consumirTicketAcesso(ticket)).toBeNull();
  });

  it("gera link com fragmento e nunca coloca o ticket na query string", () => {
    const ticket = "a".repeat(43);
    const link = montarLinkAcessoEntregador(ticket);
    expect(link).toContain(`https://chefedapizza.com.br/entregador#acesso=${ticket}`);
    expect(link).not.toContain("?acesso=");
  });
});

describe("sessão separada do entregador", () => {
  it("valida issuer, audience, tipo, iat, exp e entregador ativo", async () => {
    const token = await criarTokenEntregador(entregador);
    const payload = await verificarTokenEntregador(token);
    expect(payload).toMatchObject({
      entregadorId: entregador.id,
      nome: entregador.nome,
      tipo: "entregador",
    });
    expect(payload!.expiresAt).toBeGreaterThan(payload!.issuedAt);

    const req = new NextRequest("https://x.test/api/entregador/auth/me", {
      headers: { cookie: `${ENTREGADOR_COOKIE}=${token}` },
    });
    expect((await autenticarEntregador(req))?.entregador.id).toBe(entregador.id);
  });

  it("revoga imediatamente a sessão quando o entregador fica inativo", async () => {
    const token = await criarTokenEntregador(entregador);
    store.set("entregadores", [{ ...entregador, ativo: false }]);
    const req = new NextRequest("https://x.test/api/entregador/auth/me", {
      headers: { cookie: `${ENTREGADOR_COOKIE}=${token}` },
    });
    expect(await autenticarEntregador(req)).toBeNull();
  });

  it("JWT da equipe não é aceito como sessão do entregador", async () => {
    const tokenEquipe = await createToken({ username: "admin", name: "Admin", role: "admin" });
    expect(await verificarTokenEntregador(tokenEquipe)).toBeNull();
  });

  it("rejeita issuer, audience e tipo diferentes", async () => {
    const segredoDerivado = createHash("sha256")
      .update("segredo-de-teste-com-entropia-suficiente:entregador-session:v1", "utf8")
      .digest();
    const criarTokenIncompativel = (issuer: string, audience: string, tipo: string) =>
      new SignJWT({ nome: entregador.nome, tipo })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(entregador.id)
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(segredoDerivado);

    expect(await verificarTokenEntregador(await criarTokenIncompativel(
      "outro-issuer",
      "chefebot:area-entregador",
      "entregador"
    ))).toBeNull();
    expect(await verificarTokenEntregador(await criarTokenIncompativel(
      "chefebot:entregador-auth",
      "outra-audience",
      "entregador"
    ))).toBeNull();
    expect(await verificarTokenEntregador(await criarTokenIncompativel(
      "chefebot:entregador-auth",
      "chefebot:area-entregador",
      "equipe"
    ))).toBeNull();
  });

  it("produção sem AUTH_SECRET não assina nem valida tokens", async () => {
    const tokenValido = await criarTokenEntregador(entregador);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", "");

    await expect(criarTokenEntregador(entregador)).rejects.toThrow(/AUTH_SECRET/);
    expect(await verificarTokenEntregador(tokenValido)).toBeNull();
  });

  it("Preview da Vercel sem AUTH_SECRET falha fechado mesmo com NODE_ENV diferente de production", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("AUTH_SECRET", "");

    await expect(criarTokenEntregador(entregador)).rejects.toThrow(/AUTH_SECRET/);
  });

  it("VERCEL_ENV=production sem AUTH_SECRET falha fechado mesmo com NODE_ENV diferente de production", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("AUTH_SECRET", "");

    await expect(criarTokenEntregador(entregador)).rejects.toThrow(/AUTH_SECRET/);
  });

  it("desenvolvimento continua funcional com fallback exclusivamente local", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("AUTH_SECRET", "");
    const token = await criarTokenEntregador(entregador);
    expect(await verificarTokenEntregador(token)).toMatchObject({
      entregadorId: entregador.id,
      tipo: "entregador",
    });
  });

  it("entregador-token não é aceito como auth-token da equipe", async () => {
    const tokenEntregador = await criarTokenEntregador(entregador);
    const req = new NextRequest("https://x.test/api/financeiro", {
      headers: { cookie: `auth-token=${tokenEntregador}` },
    });
    expect(await autenticarRequisicao(req)).toBeNull();
  });

  it("cookie é HttpOnly, SameSite=Lax e Secure em produção", () => {
    vi.stubEnv("NODE_ENV", "production");
    const options = cookieEntregadorOptions();
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe("lax");
    expect(options.secure).toBe(true);
    expect(options.path).toBe("/");
    expect(options.maxAge).toBeGreaterThan(0);
    expect(options.expires).toBeInstanceOf(Date);
  });

  it("cookie é Secure em Preview da Vercel mesmo com NODE_ENV diferente de production", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(cookieEntregadorOptions().secure).toBe(true);
  });

  it("cookie não é Secure fora de produção/Preview", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL_ENV", "");
    expect(cookieEntregadorOptions().secure).toBe(false);
  });
});

describe("pedidoIdValido", () => {
  it("aceita charset seguro dentro do limite de tamanho", () => {
    expect(pedidoIdValido("1768000000000")).toBe(true);
    expect(pedidoIdValido("e2e-pedido-222")).toBe(true);
    expect(pedidoIdValido("a".repeat(128))).toBe(true);
  });

  it("rejeita valores fora do charset, vazios, longos demais ou não-string", () => {
    expect(pedidoIdValido("ped:1")).toBe(false);
    expect(pedidoIdValido("ped 1")).toBe(false);
    expect(pedidoIdValido("../pedidos")).toBe(false);
    expect(pedidoIdValido("")).toBe(false);
    expect(pedidoIdValido("a".repeat(129))).toBe(false);
    expect(pedidoIdValido(123)).toBe(false);
    expect(pedidoIdValido(null)).toBe(false);
  });
});

describe("renovação da sessão em uso", () => {
  const comIdade = (horas: number) => ({
    entregador,
    sessao: {
      entregadorId: entregador.id, nome: entregador.nome, tipo: "entregador" as const,
      issuedAt: Math.floor(Date.now() / 1000) - horas * 3600, expiresAt: Math.floor(Date.now() / 1000) + 3600,
    },
  });

  it("não troca o cookie no primeiro dia e dá mais 7 dias depois dele", async () => {
    const cedo = NextResponse.json({});
    await renovarSessaoEntregador(cedo, comIdade(23));
    expect(cedo.cookies.get(ENTREGADOR_COOKIE)).toBeUndefined();

    const tarde = NextResponse.json({});
    await renovarSessaoEntregador(tarde, comIdade(25));
    const cookie = tarde.cookies.get(ENTREGADOR_COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, path: "/", maxAge: 7 * 24 * 60 * 60 });
    const nova = await verificarTokenEntregador(cookie!.value);
    expect(nova?.entregadorId).toBe(entregador.id);
    expect(nova!.expiresAt - Date.now() / 1000).toBeGreaterThan(6.9 * 24 * 3600);
  });

  it("cadastro desativado continua sem acesso, mesmo com sessão renovada", async () => {
    const res = NextResponse.json({});
    await renovarSessaoEntregador(res, comIdade(25));
    store.set("entregadores", [{ ...entregador, ativo: false }]);
    const req = new NextRequest("https://x.test/", { headers: { cookie: `${ENTREGADOR_COOKIE}=${res.cookies.get(ENTREGADOR_COOKIE)!.value}` } });
    expect(await autenticarEntregador(req)).toBeNull();
  });
});
