import { SignJWT, jwtVerify } from "jose";
import { redis } from "./redis";
import { cadastroLinkSalao, SESSAO_CONVITE_SALAO_SEGUNDOS } from "./salaoConvite";

// Cookie operacional emitido depois do login da equipe; não dá acesso ao painel.
const AUDIENCIA_TERMINAL = "chefebot-salao-terminal";

export const SALAO_COOKIE = "salao-session";
const SESSAO_DURACAO = "12h";
const CHAVE_CONFIG_SALAO = "config:salao";

type ConfigSalao = { whatsappAtendimento?: string; atualizadoEm?: string };

function getSecretSalao() {
  const secret = process.env.SALAO_SESSION_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("Sessão do Salão não configurada.");
  }
  return new TextEncoder().encode(secret || "chefebot-dev-secret-troque-em-producao");
}

export async function obterConfigSalao(): Promise<ConfigSalao> {
  return (await redis.get<ConfigSalao>(CHAVE_CONFIG_SALAO)) || {};
}

export async function definirWhatsappAtendimentoSalao(numero: string): Promise<void> {
  await redis.set(CHAVE_CONFIG_SALAO, { whatsappAtendimento: numero.trim(), atualizadoEm: new Date().toISOString() });
}

export async function criarTokenSalao(vinculo?: string): Promise<string> {
  return new SignJWT({ tipo: "salao", ...(vinculo ? { vinculo } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(AUDIENCIA_TERMINAL)
    .setJti(crypto.randomUUID())
    .setExpirationTime(vinculo ? Math.floor(Date.now() / 1000) + SESSAO_CONVITE_SALAO_SEGUNDOS : SESSAO_DURACAO)
    .sign(getSecretSalao());
}

async function verificarTokenSalao(token: string): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, getSecretSalao(), {
      algorithms: ["HS256"], audience: AUDIENCIA_TERMINAL, requiredClaims: ["exp"],
    });
    if (payload.tipo !== "salao") return false;
    if (payload.vinculo === undefined) return true;
    return typeof payload.vinculo === "string" && (await cadastroLinkSalao())?.vinculo === payload.vinculo;
  } catch {
    return false;
  }
}

type RequisicaoComCookies = {
  cookies?: { get?: (nome: string) => { value?: string } | undefined };
};

/**
 * Sessão do Salão da requisição, ou `null`. Mesma filosofia de
 * lerSessaoAdministrativa: nunca lança, e `null` é sempre a direção segura
 * do erro.
 */
export async function lerSessaoSalao(
  req: RequisicaoComCookies | null | undefined
): Promise<{ tipo: "salao" } | null> {
  try {
    const token = req?.cookies?.get?.(SALAO_COOKIE)?.value;
    if (!token || typeof token !== "string") return null;
    const valido = await verificarTokenSalao(token);
    return valido ? { tipo: "salao" } : null;
  } catch {
    return null;
  }
}
