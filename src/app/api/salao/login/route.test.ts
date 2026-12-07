import { SignJWT } from "jose";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createToken } from "@/lib/auth";
import { SALAO_COOKIE, lerSessaoSalao } from "@/lib/salaoAuth";
import { POST } from "./route";

const secret = "qa-terminal-sem-servicos-externos-v1";
beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", secret);
  vi.stubEnv("SALAO_SESSION_SECRET", "");
});
afterEach(() => vi.unstubAllEnvs());

function request(cookie?: string) {
  return new NextRequest("https://chefedapizza.example/api/salao/login", {
    method: "POST",
    headers: cookie ? { cookie } : {},
  });
}

describe("autorizar terminal do Salão", () => {
  it("não emite cookie para visitante ou papel sem permissão operacional", async () => {
    const entregador = await createToken({ username: "teste", name: "Teste", role: "entregador" });
    for (const req of [request(), request("auth-token="+entregador)]) {
      const response = await POST(req);
      expect(response.status).toBe(401);
      expect(response.cookies.get(SALAO_COOKIE)).toBeUndefined();
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("inicia com conta da equipe e reutiliza a mesma sessão sem estender o prazo", async () => {
    const staff = await createToken({ username: "teste", name: "Teste", role: "atendente" });
    const response = await POST(request("auth-token="+staff));
    const session = response.cookies.get(SALAO_COOKIE);
    expect(session).toMatchObject({ httpOnly: true, sameSite: "lax", maxAge: 43200 });
    const terminal = request(SALAO_COOKIE+"="+session?.value);
    expect(await lerSessaoSalao(terminal)).toEqual({ tipo: "salao" });
    const consult = await POST(terminal);
    expect(consult.status).toBe(200);
    expect(consult.cookies.get(SALAO_COOKIE)).toBeUndefined();
  });

  it("recusa token legado, antes emitido sem autenticação", async () => {
    const legacy = await new SignJWT({ tipo: "salao" })
      .setProtectedHeader({ alg: "HS256" }).setExpirationTime("12h").sign(new TextEncoder().encode(secret));
    const req = request(SALAO_COOKIE+"="+legacy);
    expect(await lerSessaoSalao(req)).toBeNull();
    expect((await POST(req)).status).toBe(401);
  });

  it("recusa conta em produção se a chave da autenticação da equipe não foi configurada", async () => {
    vi.stubEnv("NODE_ENV","production");
    vi.stubEnv("AUTH_SECRET","");
    expect((await POST(request())).status).toBe(401);
  });
});
