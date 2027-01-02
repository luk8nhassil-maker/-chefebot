import { randomUUID, createHash } from "crypto";
import { SignJWT, jwtVerify, EncryptJWT, jwtDecrypt } from "jose";
import { redis } from "./redis";
import { sanitizeTelefoneCliente } from "./clientes";
import { obterAuthSecret } from "./authSecret";

export const CLIENTE_COOKIE = "cliente-token";

export const OTP_TTL_SEGUNDOS = 5 * 60;
const OTP_MAX_TENTATIVAS = 5;
const OTP_COOLDOWN_SEGUNDOS = 60;
// Bilhetes identificados pelo número (Lucas, 2027-01-01): confirmou uma vez,
// este celular fica reconhecido por meses. Novo celular ou dados limpos
// não têm cookie/token e pedem o código de novo.
export const CLIENTE_SESSAO_DURACAO_SEGUNDOS = 60 * 60 * 24 * 180;
const SESSAO_DURACAO = "180d";

export type ClienteTokenPayload = {
  clienteId: string;
  telefone: string;
};

type RegistroOtp = {
  codigo: string;
  tentativas: number;
};

function getSecret() {
  return new TextEncoder().encode(obterAuthSecret());
}

function chaveOtp(telefoneSanitizado: string): string {
  return `cliente:otp:${telefoneSanitizado}`;
}

function chaveCooldown(telefoneSanitizado: string): string {
  return `cliente:otp_cooldown:${telefoneSanitizado}`;
}

export async function podeReenviarOtp(telefone: string): Promise<boolean> {
  const tel = sanitizeTelefoneCliente(telefone);
  if (!tel) return false;
  const emCooldown = await redis.get(chaveCooldown(tel));
  return !emCooldown;
}

export async function gerarOtp(telefone: string): Promise<string> {
  const tel = sanitizeTelefoneCliente(telefone);
  const codigo = String(Math.floor(100000 + Math.random() * 900000));
  const registro: RegistroOtp = { codigo, tentativas: 0 };
  await redis.set(chaveOtp(tel), registro, { ex: OTP_TTL_SEGUNDOS });
  await redis.set(chaveCooldown(tel), true, { ex: OTP_COOLDOWN_SEGUNDOS });
  return codigo;
}

// Se o WhatsApp não pôde enviar, o código não fica válido nem bloqueia uma
// nova tentativa: a tela nunca diz que enviou o que não saiu.
export async function cancelarOtp(telefone: string): Promise<void> {
  const tel = sanitizeTelefoneCliente(telefone);
  if (!tel) return;
  await redis.del(chaveOtp(tel));
  await redis.del(chaveCooldown(tel));
}

export async function verificarOtp(telefone: string, codigo: string): Promise<boolean> {
  const tel = sanitizeTelefoneCliente(telefone);
  if (!tel || !codigo) return false;
  const chave = chaveOtp(tel);
  const registro = await redis.get<RegistroOtp>(chave);
  if (!registro) return false;

  if (registro.tentativas >= OTP_MAX_TENTATIVAS) {
    await redis.del(chave);
    return false;
  }

  if (registro.codigo !== codigo.trim()) {
    await redis.set(chave, { ...registro, tentativas: registro.tentativas + 1 }, { ex: OTP_TTL_SEGUNDOS });
    return false;
  }

  await redis.del(chave);
  return true;
}

// ============================================================================
// TICKET DE ATIVAÇÃO DE SESSÃO POR NAVEGAÇÃO
// O navegador interno do WhatsApp no iOS (WKWebView) não persiste de forma
// confiável um Set-Cookie vindo de resposta de fetch/XHR — comprovado em
// produção: POST /api/cliente/verificar 200 seguido de GETs 401 mesmo após
// 60s. Cookies definidos em resposta de NAVEGAÇÃO de documento persistem
// sempre. O ticket é um valor opaco de uso único (TTL 60s) que o verificar
// devolve junto com o cookie; se a sessão via fetch não "pegar", o front
// navega para GET /api/cliente/sessao?tk=..., que consome o ticket, emite o
// MESMO cookie numa resposta de navegação e redireciona de volta.
// ============================================================================

const TICKET_TTL_SEGUNDOS = 60;

function chaveTicket(ticket: string): string {
  return `cliente:ticket:${ticket}`;
}

export async function criarTicketSessao(payload: ClienteTokenPayload): Promise<string> {
  const ticket = randomUUID().replace(/-/g, "");
  await redis.set(chaveTicket(ticket), payload, { ex: TICKET_TTL_SEGUNDOS });
  return ticket;
}

// Uso único: o del acontece antes de devolver — um segundo consumo do mesmo
// ticket sempre retorna null (proteção contra replay do link de ativação).
export async function consumirTicketSessao(ticket: string | null | undefined): Promise<ClienteTokenPayload | null> {
  if (!ticket || !/^[a-f0-9]{32}$/.test(ticket)) return null;
  const chave = chaveTicket(ticket);
  const payload = await redis.get<ClienteTokenPayload>(chave);
  await redis.del(chave);
  if (!payload || typeof payload.clienteId !== "string" || typeof payload.telefone !== "string") return null;
  return { clienteId: payload.clienteId, telefone: payload.telefone };
}

// ============================================================================
// SESSÃO OPACA (fallback Bearer para navegadores sem cookie confiável)
// Validação humana em produção provou que o navegador interno do WhatsApp no
// iPhone não aplica Set-Cookie nem de resposta de fetch nem de redirect de
// navegação (dois hotfixes comprovaram: verificar 200 → perfil 401 sempre).
// Para esse navegador, a sessão é um token OPACO (128 bits aleatórios, sem
// nenhum dado do cliente embutido — pode viver em sessionStorage sem expor
// telefone), resolvido no Redis a cada uso e enviado via Authorization:
// Bearer. O cookie HttpOnly continua sendo o caminho principal em qualquer
// navegador normal; o front só usa o fallback quando o cookie comprovadamente
// não funcionou.
// ============================================================================

const SESSAO_OPACA_TTL_SEGUNDOS = CLIENTE_SESSAO_DURACAO_SEGUNDOS;
const FORMATO_TOKEN_OPACO = /^[a-f0-9]{32}$/;

function chaveSessaoOpaca(token: string): string {
  return `cliente:sessao:${token}`;
}

export async function criarSessaoOpaca(payload: ClienteTokenPayload): Promise<string> {
  const token = randomUUID().replace(/-/g, "");
  await redis.set(chaveSessaoOpaca(token), payload, { ex: SESSAO_OPACA_TTL_SEGUNDOS });
  return token;
}

// Renova o TTL a cada uso — a sessão persiste por atividade, como o cookie.
export async function resolverSessaoOpaca(token: string | null | undefined): Promise<ClienteTokenPayload | null> {
  if (!token || !FORMATO_TOKEN_OPACO.test(token)) return null;
  const payload = await redis.get<ClienteTokenPayload>(chaveSessaoOpaca(token));
  if (!payload || typeof payload.clienteId !== "string" || typeof payload.telefone !== "string") return null;
  await redis.set(chaveSessaoOpaca(token), payload, { ex: SESSAO_OPACA_TTL_SEGUNDOS });
  return { clienteId: payload.clienteId, telefone: payload.telefone };
}

export async function revogarSessaoOpaca(token: string | null | undefined): Promise<void> {
  if (!token || !FORMATO_TOKEN_OPACO.test(token)) return;
  await redis.del(chaveSessaoOpaca(token));
}

export function extrairBearer(authorization: string | null | undefined): string | null {
  const m = (authorization || "").match(/^Bearer ([a-f0-9]{32})$/);
  return m ? m[1] : null;
}

// Extrai o valor bruto de Authorization: Bearer <valor>, sem restringir o
// formato — usado para tentar a sessão portátil (JWE) antes da opaca, já que
// os dois formatos têm formas bem diferentes (JWE tem pontos, opaca é hex).
function extrairBearerBruto(authorization: string | null | undefined): string | null {
  const m = (authorization || "").match(/^Bearer (.+)$/);
  return m ? m[1].trim() : null;
}

// ============================================================================
// SESSÃO PORTÁTIL (JWE, sem leitura de Redis para validar)
// Validação em produção provou uma segunda falha, distinta do problema de
// cookie: leituras de Redis logo após a escrita (réplica atrasada) faziam a
// sessão OPACA (que exige um redis.get a cada uso) devolver 401 mesmo com o
// header correto chegando ao servidor. A sessão portátil resolve isso
// eliminando essa leitura: o próprio token, cifrado (JWE, AES-256-GCM,
// alg "dir"), carrega clienteId+telefone e é validado só por decriptação — a
// mesma garantia de confidencialidade da sessão opaca (o valor é inútil sem a
// chave do servidor; pode viver em sessionStorage), mas sem depender de o
// Redis já ter propagado a escrita mais recente.
// ============================================================================

function chaveSessaoPortatil(): Buffer {
  return createHash("sha256").update(getSecret()).digest();
}

export async function criarSessaoPortatil(payload: ClienteTokenPayload): Promise<string> {
  return new EncryptJWT({ clienteId: payload.clienteId, telefone: payload.telefone })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .setExpirationTime(SESSAO_DURACAO)
    .encrypt(chaveSessaoPortatil());
}

export async function resolverSessaoPortatil(token: string | null | undefined): Promise<ClienteTokenPayload | null> {
  return (await resolverSessaoPortatilComDiagnostico(token)).payload;
}

// Código estável do erro do "jose" (ex.: ERR_JWE_DECRYPTION_FAILED,
// ERR_JWT_EXPIRED) — nunca a mensagem livre, nunca o token/chave. Usado só
// pelo diagnóstico temporário abaixo; nunca influencia o resultado real.
function codigoErroCripto(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === "string") return code;
  const name = (err as { name?: unknown } | null)?.name;
  if (typeof name === "string") return name;
  return "erro_desconhecido";
}

// Mesma resolução de resolverSessaoPortatil, mas também devolve o código de
// erro (sanitizado, sem PII/segredo) quando a decriptação falha — só para
// lerSessaoClienteDiagnosticada provar a causa exata de um 401 inesperado.
async function resolverSessaoPortatilComDiagnostico(
  token: string | null | undefined
): Promise<{ payload: ClienteTokenPayload | null; erro?: string }> {
  if (!token || !token.includes(".")) return { payload: null };
  try {
    const { payload } = await jwtDecrypt(token, chaveSessaoPortatil());
    if (typeof payload.clienteId !== "string" || typeof payload.telefone !== "string") {
      return { payload: null, erro: "payload_invalido" };
    }
    return { payload: { clienteId: payload.clienteId, telefone: payload.telefone } };
  } catch (err) {
    return { payload: null, erro: codigoErroCripto(err) };
  }
}

// ============================================================================
// TICKET DE ATIVAÇÃO DO PERFIL (fallback de última linha, só para o PATCH do
// nome) — incidente P3-ABB28C: cookie e sessão portátil (JWE), emitidos
// juntos pelo mesmo /api/cliente/verificar, falharam no PATCH seguinte por
// um motivo que a instrumentação de cookie_erro/jwe_erro não conseguiu
// provar como transitório (retry cego com a MESMA credencial rejeitada foi
// descartado por não ser uma correção comprovada). Este ticket é uma
// segunda credencial, gerada na mesma resposta do OTP, com escopo mínimo:
// - aleatório (128 bits), sem clienteId/telefone legíveis no valor;
// - finalidade EXCLUSIVA "perfil:ativar" — nunca aceito por nenhuma outra
//   rota, nunca autentica lerSessaoCliente, nunca vira sessão geral;
// - TTL curto (10min) e uso único, consumido atomicamente (Lua GET+DEL) —
//   duas tentativas concorrentes com o mesmo ticket, no máximo uma aceita;
// - só emitido quando o próprio OTP confirma que o cliente ainda precisa
//   da primeira ativação (next === "name").
// ============================================================================

const PREFIXO_TICKET_ATIVACAO = "cliente:ticket-ativacao:";
const TICKET_ATIVACAO_TTL_SEGUNDOS = 10 * 60;
const FORMATO_TICKET_ATIVACAO = /^[a-f0-9]{32}$/;
const FINALIDADE_TICKET_ATIVACAO = "perfil:ativar" as const;

type RegistroTicketAtivacao = ClienteTokenPayload & { finalidade: typeof FINALIDADE_TICKET_ATIVACAO };

function chaveTicketAtivacao(ticket: string): string {
  return `${PREFIXO_TICKET_ATIVACAO}${ticket}`;
}

export async function criarTicketAtivacaoPerfil(payload: ClienteTokenPayload): Promise<string> {
  const ticket = randomUUID().replace(/-/g, "");
  const registro: RegistroTicketAtivacao = {
    clienteId: payload.clienteId,
    telefone: payload.telefone,
    finalidade: FINALIDADE_TICKET_ATIVACAO,
  };
  await redis.set(chaveTicketAtivacao(ticket), registro, { ex: TICKET_ATIVACAO_TTL_SEGUNDOS });
  return ticket;
}

// GET+DEL atômico via Lua: sob concorrência (duas requisições quase
// simultâneas com o mesmo ticket), o Redis executa o script inteiro sem
// intercalar com outro cliente — só a primeira observa o valor antes do DEL,
// a segunda sempre recebe null. Mesma técnica de src/lib/whatsappCanary.ts.
const CONSUMIR_TICKET_ATIVACAO_LUA = `
local atual = redis.call("GET", KEYS[1])
if not atual then return false end
redis.call("DEL", KEYS[1])
return atual
`;

export async function consumirTicketAtivacaoPerfil(ticket: string | null | undefined): Promise<ClienteTokenPayload | null> {
  if (!ticket || !FORMATO_TICKET_ATIVACAO.test(ticket)) return null;
  const bruto = await redis.eval(CONSUMIR_TICKET_ATIVACAO_LUA, [chaveTicketAtivacao(ticket)], []);
  if (typeof bruto !== "string") return null;
  let registro: RegistroTicketAtivacao | null = null;
  try {
    registro = JSON.parse(bruto) as RegistroTicketAtivacao;
  } catch {
    return null;
  }
  if (
    !registro ||
    registro.finalidade !== FINALIDADE_TICKET_ATIVACAO ||
    typeof registro.clienteId !== "string" ||
    typeof registro.telefone !== "string"
  ) {
    return null;
  }
  return { clienteId: registro.clienteId, telefone: registro.telefone };
}

// Leitura única de sessão para as rotas da área do cliente: cookie HttpOnly
// primeiro (caminho principal). Em seguida, Authorization: Bearer — tentando
// primeiro a sessão portátil (JWE, sem Redis) e só então a sessão opaca
// legada (compatibilidade com sessões emitidas antes desta mudança). Nunca
// aceita identificadores arbitrários de query/body.
export async function lerSessaoCliente(req: {
  cookies: { get(name: string): { value: string } | undefined };
  headers: { get(name: string): string | null };
}): Promise<ClienteTokenPayload | null> {
  const cookie = req.cookies.get(CLIENTE_COOKIE)?.value;
  if (cookie) {
    const payload = await verificarTokenCliente(cookie);
    if (payload) return payload;
  }
  const bruto = extrairBearerBruto(req.headers.get("authorization"));
  if (!bruto) return null;
  const portatil = await resolverSessaoPortatil(bruto);
  if (portatil) return portatil;
  return resolverSessaoOpaca(extrairBearer(`Bearer ${bruto}`));
}

// ============================================================================
// DIAGNÓSTICO TEMPORÁRIO DE AUTENTICAÇÃO (Perfil 3.0)
// Espelha exatamente a resolução de lerSessaoCliente (cookie → JWE → opaca),
// mas devolve TAMBÉM em qual etapa e por quê a autenticação falhou — nunca o
// conteúdo do cookie, do Bearer, do telefone ou do clienteId, só booleanos e
// uma classificação de formato. Função separada, NUNCA usada no lugar de
// lerSessaoCliente: existe só para instrumentar o PATCH /api/cliente/perfil
// enquanto se investiga por que sessões válidas (do ponto de vista do
// cliente) chegam como 401 em produção.
// ============================================================================

export type DiagnosticoAutenticacao = {
  cookiePresente: boolean;
  cookieValido: boolean;
  authorizationPresente: boolean;
  formatoBearer: "nenhum" | "jwe" | "opaco" | "outro";
  jweValido: boolean;
  opacoValido: boolean;
  fonte: "cookie" | "jwe" | "opaco" | "nenhuma";
  /** Código estável do erro (ex.: ERR_JWT_EXPIRED) — só quando cookieValido=false. */
  cookieErro?: string;
  /** Código estável do erro (ex.: ERR_JWE_DECRYPTION_FAILED) — só quando jweValido=false. */
  jweErro?: string;
};

const FORMATO_SESSAO_PORTATIL = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function classificarFormatoBearer(bruto: string | null): "nenhum" | "jwe" | "opaco" | "outro" {
  if (!bruto) return "nenhum";
  if (FORMATO_SESSAO_PORTATIL.test(bruto)) return "jwe";
  if (FORMATO_TOKEN_OPACO.test(bruto)) return "opaco";
  return "outro";
}

export async function lerSessaoClienteDiagnosticada(req: {
  cookies: { get(name: string): { value: string } | undefined };
  headers: { get(name: string): string | null };
}): Promise<{ payload: ClienteTokenPayload | null; diagnostico: DiagnosticoAutenticacao }> {
  const cookie = req.cookies.get(CLIENTE_COOKIE)?.value;
  const cookiePresente = !!cookie;
  let cookieValido = false;
  let cookieErro: string | undefined;

  if (cookie) {
    const { payload: payloadCookie, erro } = await verificarTokenClienteComDiagnostico(cookie);
    if (payloadCookie) {
      cookieValido = true;
      return {
        payload: payloadCookie,
        diagnostico: {
          cookiePresente,
          cookieValido,
          authorizationPresente: !!extrairBearerBruto(req.headers.get("authorization")),
          formatoBearer: "nenhum",
          jweValido: false,
          opacoValido: false,
          fonte: "cookie",
        },
      };
    }
    cookieErro = erro;
  }

  const bruto = extrairBearerBruto(req.headers.get("authorization"));
  const authorizationPresente = !!bruto;
  const formatoBearer = classificarFormatoBearer(bruto);
  let jweValido = false;
  let opacoValido = false;
  let jweErro: string | undefined;

  if (formatoBearer === "jwe") {
    const { payload: portatil, erro } = await resolverSessaoPortatilComDiagnostico(bruto);
    if (portatil) {
      jweValido = true;
      return {
        payload: portatil,
        diagnostico: { cookiePresente, cookieValido, authorizationPresente, formatoBearer, jweValido, opacoValido, fonte: "jwe", cookieErro },
      };
    }
    jweErro = erro;
  } else if (formatoBearer === "opaco") {
    const opaca = await resolverSessaoOpaca(bruto);
    if (opaca) {
      opacoValido = true;
      return {
        payload: opaca,
        diagnostico: { cookiePresente, cookieValido, authorizationPresente, formatoBearer, jweValido, opacoValido, fonte: "opaco", cookieErro },
      };
    }
  }

  return {
    payload: null,
    diagnostico: { cookiePresente, cookieValido, authorizationPresente, formatoBearer, jweValido, opacoValido, fonte: "nenhuma", cookieErro, jweErro },
  };
}

export async function criarTokenCliente(payload: ClienteTokenPayload): Promise<string> {
  return new SignJWT({ clienteId: payload.clienteId, telefone: payload.telefone })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime(SESSAO_DURACAO)
    .sign(getSecret());
}

export async function verificarTokenCliente(token: string): Promise<ClienteTokenPayload | null> {
  return (await verificarTokenClienteComDiagnostico(token)).payload;
}

// Mesma verificação de verificarTokenCliente, mas também devolve o código de
// erro (sanitizado, sem PII/segredo) quando a verificação falha — só para
// lerSessaoClienteDiagnosticada provar a causa exata de um 401 inesperado.
async function verificarTokenClienteComDiagnostico(
  token: string
): Promise<{ payload: ClienteTokenPayload | null; erro?: string }> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (typeof payload.clienteId !== "string" || typeof payload.telefone !== "string") {
      return { payload: null, erro: "payload_invalido" };
    }
    return { payload: { clienteId: payload.clienteId, telefone: payload.telefone } };
  } catch (err) {
    return { payload: null, erro: codigoErroCripto(err) };
  }
}
