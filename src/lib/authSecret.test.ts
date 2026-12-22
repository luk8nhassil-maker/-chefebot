import { describe, expect, it } from "vitest";
import { obterAuthSecret } from "./authSecret";

describe("obterAuthSecret", () => {
  it("usa AUTH_SECRET quando configurado (sem mudar o valor)", () => {
    expect(obterAuthSecret({ AUTH_SECRET: "segredo-sintetico-x", NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBe("segredo-sintetico-x");
  });
  it("produção sem AUTH_SECRET falha fechada em vez de usar o segredo fixo", () => {
    expect(() => obterAuthSecret({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toThrow(/AUTH_SECRET/);
    expect(() => obterAuthSecret({ NODE_ENV: "development", VERCEL_ENV: "production", AUTH_SECRET: "   " } as NodeJS.ProcessEnv)).toThrow(/AUTH_SECRET/);
  });
  it("dev/teste sem AUTH_SECRET mantém o segredo local de desenvolvimento", () => {
    expect(obterAuthSecret({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBe("chefebot-dev-secret-troque-em-producao");
  });
});
