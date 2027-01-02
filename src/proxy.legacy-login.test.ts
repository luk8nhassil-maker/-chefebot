import { afterEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

import { proxy } from "./proxy";
import { VERCEL_PROJECTS_CHEFEBOT_LEGADOS, VERCEL_PROJECT_CHEFEBOT_OFICIAL } from "./lib/vercelProjeto";

afterEach(() => {
  vi.unstubAllEnvs();
});

function req(url: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  const parsed = new URL(url);
  const headers = new Headers(init?.headers);
  if (!headers.has("host")) headers.set("host", parsed.host);
  return new NextRequest(url, { ...init, headers });
}

describe("proxy — login canônico do ChefeBot", () => {
  test("alias legado conhecido redireciona /login para o domínio oficial preservando callback", async () => {
    vi.stubEnv("VERCEL_PROJECT_ID", VERCEL_PROJECT_CHEFEBOT_OFICIAL);

    const res = await proxy(req("https://chefebot-pjif.vercel.app/login?callbackUrl=%2Fadmin"));

    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://chefedapizza.com.br/login?callbackUrl=%2Fadmin");
  });

  test("API de autenticação também é redirecionada antes de validar credenciais no legado", async () => {
    vi.stubEnv("VERCEL_PROJECT_ID", VERCEL_PROJECT_CHEFEBOT_OFICIAL);

    const res = await proxy(req("https://chefebot-pjif.vercel.app/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "usuario", password: "segredo-nao-real" }),
    }));

    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://chefedapizza.com.br/api/auth/login");
  });

  test("deployment com project id legado redireciona mesmo usando hostname efêmero", async () => {
    vi.stubEnv("VERCEL_PROJECT_ID", VERCEL_PROJECTS_CHEFEBOT_LEGADOS[1]);

    const res = await proxy(req("https://deployment-antigo.vercel.app/login"));

    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://chefedapizza.com.br/login");
  });

  test("domínio oficial permanece no fluxo normal de login", async () => {
    vi.stubEnv("VERCEL_PROJECT_ID", VERCEL_PROJECT_CHEFEBOT_OFICIAL);

    const res = await proxy(req("https://chefedapizza.com.br/login"));

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy — prévia fictícia local sem login (Lucas)", () => {
  test("dev + ?previa=ficticia abre /pedidos e /configuracoes sem cookie", async () => {
    vi.stubEnv("NODE_ENV", "development");
    for (const rota of ["/pedidos", "/configuracoes"]) {
      const res = await proxy(req(`https://brito.tailea28e2.ts.net${rota}?previa=ficticia`));
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    }
  });

  test("produção com ?previa=ficticia continua indo para o login", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const rota of ["/pedidos", "/configuracoes"]) {
      const res = await proxy(req(`https://chefedapizza.com.br${rota}?previa=ficticia`));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/login?callbackUrl=");
    }
  });

  test("dev sem o parâmetro continua indo para o login", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const res = await proxy(req("https://brito.tailea28e2.ts.net/pedidos"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login?callbackUrl=%2Fpedidos");
  });

  test("dev com prévia não libera subrota", async () => {
    vi.stubEnv("NODE_ENV", "development");
    for (const rota of ["/pedidos/mapa", "/configuracoes/nota-fiscal"]) {
      const res = await proxy(req(`https://brito.tailea28e2.ts.net${rota}?previa=ficticia`));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/login?callbackUrl=");
    }
  });
});
