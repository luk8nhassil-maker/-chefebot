#!/usr/bin/env node
// E2E hermético da autenticação do entregador (Validação Entregador 2.0).
//
// Roda exclusivamente dentro do workflow .github/workflows/entregador-auth-e2e.yml,
// contra um Next.js compilado por `npm run build` + `next start` e um Redis
// local descartável exposto por uma API REST compatível com @upstash/redis
// (SRH). Nunca toca Preview/Production: os guardas em `validarAmbiente()`
// abortam antes de qualquer comando Redis se o ambiente não bater
// exatamente com o esperado deste workflow.
//
// Não importa nenhum módulo de src/ — fala com a aplicação só por HTTP
// (fetch nativo) e com o Redis só pela mesma API REST que a aplicação usa
// em produção. Onde precisa reproduzir um formato de dado interno (ticket
// opaco, chave de sessão JWT), duplica deliberadamente a regra mínima
// necessária para não acoplar o teste à implementação.

import { createHash, randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import { SignJWT } from "jose";

// ---------------------------------------------------------------------------
// Proteção absoluta contra produção
// ---------------------------------------------------------------------------

function abortar(motivo) {
  console.error(`[e2e-entregador] ABORTADO ANTES DE QUALQUER OPERAÇÃO REDIS: ${motivo}`);
  process.exit(1);
}

const PADROES_NUVEM_PROIBIDOS = [
  /upstash\.io/i,
  /upstash\.com/i,
  /vercel-storage\.com/i,
  /\.vercel\.app/i,
  /vercel\.com/i,
  /kv\.vercel/i,
  /chefebot-pjif/i,
];

function validarAmbiente() {
  if (process.env.CHEFEBOT_E2E !== "1") {
    abortar('CHEFEBOT_E2E precisa ser exatamente "1"');
  }
  if (process.env.KV_REST_API_URL !== "http://srh:80") {
    abortar('KV_REST_API_URL precisa ser exatamente "http://srh:80"');
  }
  const url = new URL(process.env.KV_REST_API_URL);
  if (url.hostname !== "srh") {
    abortar('KV_REST_API_URL não aponta para o serviço "srh" local — origem inesperada');
  }

  const token = process.env.KV_REST_API_TOKEN;
  const tokenEsperado = process.env.SRH_TOKEN;
  if (!token || !tokenEsperado || token !== tokenEsperado) {
    abortar("KV_REST_API_TOKEN precisa ser exatamente o token fixo de teste deste workflow (SRH_TOKEN)");
  }

  for (const [chave, valor] of Object.entries(process.env)) {
    if (typeof valor !== "string" || !valor) continue;
    if (PADROES_NUVEM_PROIBIDOS.some((padrao) => padrao.test(valor))) {
      abortar(`a variável de ambiente "${chave}" contém um endpoint de nuvem conhecido — suíte não pode correr contra Production/Preview reais`);
    }
  }

  const baseUrl = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
  const baseHost = new URL(baseUrl).hostname;
  if (baseHost !== "127.0.0.1" && baseHost !== "localhost") {
    abortar("E2E_BASE_URL precisa apontar para 127.0.0.1/localhost — origem inesperada");
  }
  return baseUrl;
}

const BASE_URL = validarAmbiente();
const redis = new Redis({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN });

// ---------------------------------------------------------------------------
// Dados de teste — só os identificadores explicitamente autorizados, com
// telefones claramente fictícios e não roteáveis.
// ---------------------------------------------------------------------------

const ENTREGADOR_A = "e2e-entregador-222";
const ENTREGADOR_B = "e2e-entregador-222-b";
const PEDIDO_A = "e2e-pedido-222";
const PEDIDO_PRESERVADO = "e2e-pedido-222-preservado";
const TELEFONE_FICTICIO_A = "0000000001";
const TELEFONE_FICTICIO_B = "0000000002";
const TELEFONE_FICTICIO_CLIENTE = "0000000099";

const TICKET_TTL_SEGUNDOS = 24 * 60 * 60;
const FILA_TTL_SEGUNDOS = 86400;

// ---------------------------------------------------------------------------
// Sanitização de saída — nunca imprime ticket completo, JWT, cookie
// completo, AUTH_SECRET, telefone ou payload sensível.
// ---------------------------------------------------------------------------

function sanitizar(texto) {
  return String(texto)
    .replaceAll(process.env.AUTH_SECRET || "\u0000nunca-bate\u0000", "[AUTH_SECRET]")
    .replaceAll(process.env.KV_REST_API_TOKEN || "\u0000nunca-bate\u0000", "[TOKEN]")
    .replace(/entregador-token=[^;]+/gi, "entregador-token=[cookie-redigido]")
    .replace(/auth-token=[^;]+/gi, "auth-token=[cookie-redigido]")
    .replace(/[A-Za-z0-9_-]{28,}/g, "[valor-redigido]")
    .replace(/\d{8,}/g, "[numero]")
    .slice(0, 300);
}

// ---------------------------------------------------------------------------
// Helpers de ticket — reproduzem só o contrato mínimo de
// src/lib/entregadorAuth.ts (formato do ticket, hash SHA-256, chave e
// formato do registro) para poder criar tickets diretamente no Redis, sem
// depender de envio de WhatsApp (que fica deliberadamente não configurado
// nesta suíte).
// ---------------------------------------------------------------------------

function gerarTicket() {
  return randomBytes(32).toString("base64url");
}

function hashTicket(ticket) {
  return createHash("sha256").update(ticket, "utf8").digest("hex");
}

function chaveTicket(hash) {
  return `entregador:acesso:${hash}`;
}

async function criarTicketDireto(entregadorId, { expiraEmMs } = {}) {
  const ticket = gerarTicket();
  const agora = Date.now();
  const expiraEm = new Date(expiraEmMs ?? agora + TICKET_TTL_SEGUNDOS * 1000).toISOString();
  const registro = { entregadorId, criadoEm: new Date(agora).toISOString(), expiraEm };
  await redis.set(chaveTicket(hashTicket(ticket)), JSON.stringify(registro), { ex: TICKET_TTL_SEGUNDOS });
  return ticket;
}

function derivarChaveSessao(authSecret) {
  return createHash("sha256").update(`${authSecret}:entregador-session:v1`, "utf8").digest();
}

// ---------------------------------------------------------------------------
// Helpers HTTP — fetch nativo, cookie controlado explicitamente (sem jar
// automático: cada chamada decide exatamente qual cookie envia).
// ---------------------------------------------------------------------------

async function req(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (body !== undefined) finalHeaders["Content-Type"] = "application/json";
  if (cookie) finalHeaders["Cookie"] = cookie;
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  let json = null;
  try {
    json = await res.clone().json();
  } catch {
    // corpo não é JSON — alguns caminhos de erro não retornam corpo.
  }
  const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  return { status: res.status, json, setCookies };
}

function parseSetCookie(headerValue) {
  const [pair] = headerValue.split(";");
  const idx = pair.indexOf("=");
  return { name: pair.slice(0, idx).trim(), value: pair.slice(idx + 1).trim(), raw: headerValue };
}

async function loginEntregador(entregadorId) {
  const ticket = await criarTicketDireto(entregadorId);
  const resposta = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: ticket } });
  if (resposta.status !== 200) {
    throw new Error(`login direto de ${entregadorId} falhou com status ${resposta.status}`);
  }
  const setCookie = resposta.setCookies.find((c) => c.startsWith("entregador-token="));
  if (!setCookie) throw new Error(`login direto de ${entregadorId} não retornou cookie de sessão`);
  const { value } = parseSetCookie(setCookie);
  return { cookie: `entregador-token=${value}`, tokenValor: value, setCookieRaw: setCookie };
}

async function loginAdmin() {
  const resposta = await req("/api/auth/login", {
    method: "POST",
    body: { username: "kellyne", password: process.env.KELLYNE_PASSWORD },
  });
  if (resposta.status !== 200) throw new Error(`login da equipe (admin) falhou com status ${resposta.status}`);
  const setCookie = resposta.setCookies.find((c) => c.startsWith("auth-token="));
  if (!setCookie) throw new Error("login da equipe não retornou auth-token");
  const { value } = parseSetCookie(setCookie);
  return `auth-token=${value}`;
}

// ---------------------------------------------------------------------------
// Fixtures de pedido/fila — só os identificadores autorizados.
// ---------------------------------------------------------------------------

function telefoneDe(entregadorId) {
  return entregadorId === ENTREGADOR_A ? TELEFONE_FICTICIO_A : TELEFONE_FICTICIO_B;
}

function pedidoEntregadorObj(pedidoId, entregadorId, entregadorNome, status = "pendente") {
  return {
    pedidoId,
    entregadorId,
    entregadorNome,
    entregadorTelefone: telefoneDe(entregadorId),
    clienteNome: "Cliente E2E 222",
    clienteTelefone: TELEFONE_FICTICIO_CLIENTE,
    endereco: "Endereço fictício de teste E2E",
    total: 10,
    itens: ["Pizza de teste E2E"],
    status,
    horarioSaida: "00:00",
  };
}

function pedidoMainObj(id, entregadorId, entregadorNome) {
  return {
    id,
    numero: 1,
    cliente: "Cliente E2E 222",
    telefone: TELEFONE_FICTICIO_CLIENTE,
    itens: ["Pizza de teste E2E"],
    total: 10,
    status: "saiu_entrega",
    tipoEntrega: "delivery",
    statusToken: "token-local-e2e-" + id,
    horario: "00:00",
    endereco: "Endereço fictício de teste E2E",
    entregador: { id: entregadorId, nome: entregadorNome, telefone: telefoneDe(entregadorId) },
  };
}

async function seedEntregadores(overrides = {}) {
  const base = [
    { id: ENTREGADOR_A, nome: "E2E Entregador A", telefone: TELEFONE_FICTICIO_A, ativo: true },
    { id: ENTREGADOR_B, nome: "E2E Entregador B", telefone: TELEFONE_FICTICIO_B, ativo: true },
  ];
  const lista = base.map((entregador) => ({ ...entregador, ...(overrides[entregador.id] || {}) }));
  await redis.set("entregadores", lista);
}

async function seedPedidosBase() {
  const pedidos = [
    pedidoMainObj(PEDIDO_A, ENTREGADOR_A, "E2E Entregador A"),
    pedidoMainObj(PEDIDO_PRESERVADO, ENTREGADOR_B, "E2E Entregador B"),
  ];
  await redis.set("pedidos", pedidos);
  await Promise.all(pedidos.map(p => redis.set(`destino-gps:pedido:${p.id}`, {
    lat: -4.211, lng: -44.450,
    vinculo: createHash("sha256").update(JSON.stringify([
      p.id, null, p.telefone, p.endereco, null, null, null, 1,
    ])).digest("hex"),
  }, { ex: 21600 })));
  await redis.set(`entregador:pedidos:${ENTREGADOR_A}`, [pedidoEntregadorObj(PEDIDO_A, ENTREGADOR_A, "E2E Entregador A")], {
    ex: FILA_TTL_SEGUNDOS,
  });
  await redis.set(`entregador:pedidos:${ENTREGADOR_B}`, [pedidoEntregadorObj(PEDIDO_PRESERVADO, ENTREGADOR_B, "E2E Entregador B")], {
    ex: FILA_TTL_SEGUNDOS,
  });
}

// ---------------------------------------------------------------------------
// Harness dos 23 cenários
// ---------------------------------------------------------------------------

const resultados = [];

function assert(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem);
}

async function cenario(numero, descricao, fn) {
  try {
    await fn();
    resultados.push({ numero, descricao, ok: true });
    console.log(`${String(numero).padStart(2, "0")}. [PASS] ${descricao}`);
  } catch (err) {
    const detalhe = sanitizar(err instanceof Error ? err.message : String(err));
    resultados.push({ numero, descricao, ok: false, detalhe });
    console.log(`${String(numero).padStart(2, "0")}. [FAIL] ${descricao} — ${detalhe}`);
  }
}

async function prepararRedis() {
  let pong;
  try {
    pong = await redis.ping();
  } catch (err) {
    abortar(`PING ao Redis local falhou: ${sanitizar(String(err))}`);
  }
  if (String(pong).toUpperCase() !== "PONG") {
    abortar(`PING retornou valor inesperado: ${sanitizar(String(pong))}`);
  }
  console.log("[e2e-entregador] PING ok.");

  await redis.flushdb();
  const tamanhoInicial = await redis.dbsize();
  if (tamanhoInicial !== 0) {
    abortar(`Redis local não ficou vazio após FLUSHDB inicial (dbsize=${tamanhoInicial})`);
  }
  console.log("[e2e-entregador] FLUSHDB inicial confirmado — dbsize=0.");
}

async function limparRedis() {
  try {
    await redis.del(
      "entregadores",
      "pedidos",
      `entregador:pedidos:${ENTREGADOR_A}`,
      `entregador:pedidos:${ENTREGADOR_B}`,
      `loc:${PEDIDO_A}`,
      `entregador:rate:localizacao:${ENTREGADOR_A}:${PEDIDO_A}`
    );
  } catch (err) {
    console.error("[e2e-entregador] Falha ao remover chaves conhecidas (seguindo para FLUSHDB):", sanitizar(String(err)));
  }

  await redis.flushdb();
  const tamanhoFinal = await redis.dbsize();
  if (tamanhoFinal !== 0) {
    console.error(`[e2e-entregador] LIMPEZA FALHOU: Redis terminou com dbsize=${tamanhoFinal} (esperado 0).`);
    process.exitCode = 1;
    return false;
  }
  console.log("[e2e-entregador] Limpeza final confirmada — Redis local terminou vazio (dbsize=0).");
  return true;
}

const state = {};

async function executarCenarios() {
  await cenario(1, "GET /api/entregador/auth/me sem cookie retorna 401", async () => {
    const r = await req("/api/entregador/auth/me");
    assert(r.status === 401, `status ${r.status}`);
    assert(r.json?.ok === false, "esperava ok:false");
  });

  await cenario(2, "POST /auth/trocar-acesso com ticket em formato inválido retorna 400", async () => {
    const r = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: "formato-invalido" } });
    assert(r.status === 400, `status ${r.status}`);
  });

  await cenario(3, "POST /auth/trocar-acesso com ticket inexistente retorna 401", async () => {
    const r = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: gerarTicket() } });
    assert(r.status === 401, `status ${r.status}`);
  });

  await cenario(4, "Troca de ticket válido autentica o entregador e define sessão", async () => {
    const ticket = await criarTicketDireto(ENTREGADOR_A);
    const r = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: ticket } });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.json?.entregador?.id === ENTREGADOR_A, "entregador retornado não confere");
    const setCookie = r.setCookies.find((c) => c.startsWith("entregador-token="));
    assert(setCookie, "resposta não definiu cookie entregador-token");
    state.ticketConsumidoA = ticket;
    state.setCookieSessaoA = setCookie;
    state.cookieSessaoA = `entregador-token=${parseSetCookie(setCookie).value}`;
  });

  await cenario(5, "Cookie de sessão é HttpOnly, SameSite=Lax, Path=/ e tem expiração explícita", async () => {
    const raw = state.setCookieSessaoA;
    assert(/HttpOnly/i.test(raw), "sem HttpOnly");
    assert(/SameSite=Lax/i.test(raw), "sem SameSite=Lax");
    assert(/Path=\//i.test(raw), "sem Path=/");
    assert(/(Max-Age=\d+|Expires=)/i.test(raw), "sem expiração explícita (Max-Age/Expires)");
  });

  await cenario(6, "Cookie de sessão é Secure em execução equivalente a ambiente hospedado (VERCEL_ENV=preview)", async () => {
    assert(/;\s*Secure/i.test(state.setCookieSessaoA), "cookie sem flag Secure");
  });

  await cenario(7, "Reutilizar o mesmo ticket já consumido falha (replay)", async () => {
    const r = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: state.ticketConsumidoA } });
    assert(r.status === 401, `status ${r.status}`);
  });

  await cenario(8, "Ticket expirado é rejeitado", async () => {
    const ticket = await criarTicketDireto(ENTREGADOR_A, { expiraEmMs: Date.now() - 5000 });
    const r = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: ticket } });
    assert(r.status === 401, `status ${r.status}`);
  });

  await cenario(9, "Ticket associado a entregador inativo é rejeitado (403)", async () => {
    await seedEntregadores({ [ENTREGADOR_B]: { ativo: false } });
    const ticket = await criarTicketDireto(ENTREGADOR_B);
    const r = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: ticket } });
    assert(r.status === 403, `status ${r.status}`);
    await seedEntregadores();
  });

  await cenario(10, "Sessão válida autentica em /api/entregador/auth/me", async () => {
    const r = await req("/api/entregador/auth/me", { cookie: state.cookieSessaoA });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.json?.entregador?.id === ENTREGADOR_A, "entregador retornado não confere");
  });

  await cenario(11, "Token de sessão adulterado é rejeitado", async () => {
    const original = state.cookieSessaoA.slice("entregador-token=".length);
    const idx = Math.min(20, original.length - 2);
    const substituto = original[idx] === "A" ? "B" : "A";
    const adulterado = original.slice(0, idx) + substituto + original.slice(idx + 1);
    const r = await req("/api/entregador/auth/me", { cookie: `entregador-token=${adulterado}` });
    assert(r.status === 401, `status ${r.status}`);
  });

  await cenario(12, "Token com issuer, audience ou tipo inválido é rejeitado", async () => {
    const chave = derivarChaveSessao(process.env.AUTH_SECRET);
    const casos = [
      { issuer: "outro-issuer", audience: "chefebot:area-entregador", tipo: "entregador" },
      { issuer: "chefebot:entregador-auth", audience: "outra-audience", tipo: "entregador" },
      { issuer: "chefebot:entregador-auth", audience: "chefebot:area-entregador", tipo: "equipe" },
    ];
    for (const caso of casos) {
      const jwt = await new SignJWT({ nome: "Forjado E2E", tipo: caso.tipo })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setIssuer(caso.issuer)
        .setAudience(caso.audience)
        .setSubject(ENTREGADOR_A)
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(chave);
      const r = await req("/api/entregador/auth/me", { cookie: `entregador-token=${jwt}` });
      assert(r.status === 401, `caso issuer=${caso.issuer !== "chefebot:entregador-auth"} audience=${caso.audience !== "chefebot:area-entregador"} tipo=${caso.tipo} retornou ${r.status}`);
    }
  });

  await cenario(13, "Logout remove o cookie de sessão", async () => {
    const r = await req("/api/entregador/auth/logout", { method: "POST", cookie: state.cookieSessaoA });
    assert(r.status === 200, `status ${r.status}`);
    const setCookie = r.setCookies.find((c) => c.startsWith("entregador-token="));
    assert(setCookie, "logout não setou cookie de limpeza");
    assert(/Max-Age=0/i.test(setCookie) || /Expires=/i.test(setCookie), "cookie de logout sem expiração imediata");
  });

  await cenario(14, "Entregador desativado depois do login perde acesso imediatamente", async () => {
    const sessaoTemporaria = await loginEntregador(ENTREGADOR_A);
    await seedEntregadores({ [ENTREGADOR_A]: { ativo: false } });
    const r = await req("/api/entregador/auth/me", { cookie: sessaoTemporaria.cookie });
    assert(r.status === 401, `status ${r.status} — esperava revogação imediata ao desativar`);
    await seedEntregadores();
    // Sessão nova e válida para os cenários seguintes (14+), já com A reativado.
    const sessaoFinal = await loginEntregador(ENTREGADOR_A);
    state.cookieSessaoA = sessaoFinal.cookie;
  });

  await cenario(15, "?id= na query não autentica em /api/entregador-pedidos", async () => {
    const r = await req(`/api/entregador-pedidos?id=${ENTREGADOR_A}`);
    assert(r.status === 401, `status ${r.status}`);
  });

  await cenario(16, "?acesso= em query string não autentica (ticket só troca por POST)", async () => {
    const ticket = await criarTicketDireto(ENTREGADOR_A);
    const r = await req(`/api/entregador/auth/me?acesso=${encodeURIComponent(ticket)}`);
    assert(r.status === 401, `status ${r.status}`);
    const troca = await req("/api/entregador/auth/trocar-acesso", { method: "POST", body: { acesso: ticket } });
    assert(troca.status === 200, "ticket deveria continuar íntegro após tentativa insegura via query");
  });

  await cenario(17, "Entregador só vê pedidos atribuídos a ele mesmo", async () => {
    await seedPedidosBase();
    state.cookieSessaoB = (await loginEntregador(ENTREGADOR_B)).cookie;
    const [respostaA, respostaB] = await Promise.all([
      req("/api/entregador-pedidos", { cookie: state.cookieSessaoA }),
      req("/api/entregador-pedidos", { cookie: state.cookieSessaoB }),
    ]);
    assert(respostaA.status === 200 && respostaB.status === 200, `status inesperado (${respostaA.status}/${respostaB.status})`);
    const idsA = respostaA.json.map((p) => p.pedidoId);
    const idsB = respostaB.json.map((p) => p.pedidoId);
    assert(idsA.includes(PEDIDO_A) && !idsA.includes(PEDIDO_PRESERVADO), "fila de A vazou pedido de outro entregador");
    assert(idsB.includes(PEDIDO_PRESERVADO) && !idsB.includes(PEDIDO_A), "fila de B vazou pedido de outro entregador");
  });

  await cenario(18, "Filtro defensivo remove da fila um pedido stale que não pertence mais ao entregador", async () => {
    const filaOriginal = (await redis.get(`entregador:pedidos:${ENTREGADOR_A}`)) || [];
    const filaComStale = [...filaOriginal, pedidoEntregadorObj(PEDIDO_PRESERVADO, ENTREGADOR_A, "E2E Entregador A")];
    await redis.set(`entregador:pedidos:${ENTREGADOR_A}`, filaComStale, { ex: FILA_TTL_SEGUNDOS });
    const r = await req("/api/entregador-pedidos", { cookie: state.cookieSessaoA });
    assert(r.status === 200, `status ${r.status}`);
    const ids = r.json.map((p) => p.pedidoId);
    assert(!ids.includes(PEDIDO_PRESERVADO), "pedido stale vazou para a fila de A");
    assert(ids.includes(PEDIDO_A), "pedido legítimo de A sumiu junto com a limpeza do stale");
    await redis.set(`entregador:pedidos:${ENTREGADOR_A}`, filaOriginal, { ex: FILA_TTL_SEGUNDOS });
  });

  await cenario(19, "POST /api/localizacao exige sessão e ignora identidade forjada no body", async () => {
    const semSessao = await req("/api/localizacao", { method: "POST", body: { pedidoId: PEDIDO_A, lat: -6, lng: -44 } });
    assert(semSessao.status === 401, `sem sessão retornou ${semSessao.status}`);

    const iniciar = await req("/api/entregador-pedidos", {
      method: "POST",
      cookie: state.cookieSessaoA,
      body: { pedidoId: PEDIDO_A, acao: "iniciar" },
    });
    assert(iniciar.status === 200, `ação iniciar retornou ${iniciar.status}`);
    state.sessaoGpsId = iniciar.json?.sessaoGpsId;
    assert(state.sessaoGpsId, "início retornou sem sessão de GPS");

    const r = await req("/api/localizacao", {
      method: "POST",
      cookie: state.cookieSessaoA,
      body: { pedidoId: PEDIDO_A, sessaoGpsId: state.sessaoGpsId, lat: -6.123, lng: -44.456, entregadorId: ENTREGADOR_B },
    });
    assert(r.status === 200, `status ${r.status}`);
    const salvo = await redis.get(`loc:${PEDIDO_A}`);
    assert(salvo?.entregadorId === ENTREGADOR_A, "identidade forjada do body vazou para a localização gravada");
  });

  await cenario(20, "POST /api/localizacao aplica rate limit de atualização imediata", async () => {
    const anterior = await redis.get(`loc:${PEDIDO_A}`);
    const r = await req("/api/localizacao", { method: "POST", cookie: state.cookieSessaoA, body: { pedidoId: PEDIDO_A, sessaoGpsId: state.sessaoGpsId, lat: -7, lng: -45 } });
    assert(r.status === 429, `status ${r.status}`);
    const depois = await redis.get(`loc:${PEDIDO_A}`);
    assert(JSON.stringify(depois) === JSON.stringify(anterior), "localização foi sobrescrita apesar do rate limit");
  });

  await cenario(21, "Apenas o cliente certo vê o GPS e sem dados internos", async () => {
    await redis.del(`destino-gps:pedido:${PEDIDO_A}`);
    const caminho = `/api/localizacao?pedidoId=${PEDIDO_A}`;
    assert((await req(caminho)).status === 404, "GPS apareceu sem autenticação");
    assert((await req(caminho, { headers: { "X-Chefe-Pedido": "token-local-e2e-" + PEDIDO_PRESERVADO } })).status === 404, "GPS apareceu para outro pedido");
    const r = await req(caminho, { headers: { "X-Chefe-Pedido": "token-local-e2e-" + PEDIDO_A } });
    assert(r.status === 200, `status ${r.status}`);
    const chaves = Object.keys(r.json || {}).sort();
    assert(JSON.stringify(chaves) === JSON.stringify(["lat", "lng", "pedidoId", "timestamp"]), `campos inesperados na resposta pública: ${chaves.join(",")}`);
    const bruto = JSON.stringify(r.json);
    assert(!bruto.includes(ENTREGADOR_A), "resposta pública vazou o id do entregador");
    assert(!bruto.includes(TELEFONE_FICTICIO_A), "resposta pública vazou telefone do entregador");
  });

  await cenario(22, "Reatribuição A→B atualiza pedido e filas atomicamente, preservando pedidos não relacionados", async () => {
    const cookieAdmin = await loginAdmin();
    const antes = await req("/api/entregador-pedidos", { cookie: state.cookieSessaoA });
    const ativaSemPino = antes.json?.find(p => p.pedidoId === PEDIDO_A);
    assert(antes.status === 200 && ativaSemPino?.status === "em_rota" &&
      ativaSemPino.destino?.lat === -4.211 && ativaSemPino.destino?.lng === -44.45 &&
      !ativaSemPino.destino?.vinculo && !ativaSemPino.sessaoGpsId,
      "a entrega iniciada perdeu o destino confirmado ou expôs dados internos");
    const dados = { id: PEDIDO_A, status: "saiu_entrega", entregador: { id: ENTREGADOR_B }, silent: true };
    const semPino = await req("/api/orders", { method: "PATCH", cookie: cookieAdmin, body: dados });
    assert(semPino.status === 409, `atribuição sem pino retornou ${semPino.status}`);
    const atuais = await redis.get("pedidos");
    await redis.set("pedidos", atuais.map(p => p.id === PEDIDO_A ? { ...p, status: "em_preparo", bairro: "Centro" } : p));
    const pinoGravado = await req(`/api/destino-entrega?pedidoId=${PEDIDO_A}`, {
      method:"POST", headers: { Origin: BASE_URL, "X-Chefe-Pedido": "token-local-e2e-" + PEDIDO_A },
      body:{ lat:-4.211, lng:-44.45, precisao:10, confirmado:true },
    });
    assert(pinoGravado.status === 200 && pinoGravado.json?.confirmado, `pino não salvou (${pinoGravado.status})`);
    const r = await req("/api/orders", {
      method: "PATCH",
      cookie: cookieAdmin,
      body: { id: PEDIDO_A, status: "saiu_entrega", entregador: { id: ENTREGADOR_B }, silent: true },
    });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.json?.entregador?.id === ENTREGADOR_B, "resposta não reflete o novo entregador");

    const [principais, filaA, filaB] = await Promise.all([
      redis.get("pedidos"),
      redis.get(`entregador:pedidos:${ENTREGADOR_A}`),
      redis.get(`entregador:pedidos:${ENTREGADOR_B}`),
    ]);
    const principal = (principais || []).find((p) => p.id === PEDIDO_A);
    assert(principal?.entregador?.id === ENTREGADOR_B, "pedido principal não foi reatribuído a B");

    const idsFilaA = (filaA || []).map((p) => p.pedidoId);
    assert(!idsFilaA.includes(PEDIDO_A), "fila antiga (A) ainda contém o pedido reatribuído");

    const idsFilaB = (filaB || []).map((p) => p.pedidoId);
    assert(idsFilaB.includes(PEDIDO_A), "fila nova (B) não recebeu o pedido reatribuído");
    assert(idsFilaB.includes(PEDIDO_PRESERVADO), "reatribuição perdeu o pedido não relacionado que já estava na fila de B");
    const mapaAntigo = await req(`/api/localizacao?pedidoId=${PEDIDO_A}`, { headers: { "X-Chefe-Pedido": "token-local-e2e-" + PEDIDO_A } });
    assert(mapaAntigo.status === 404, "GPS do entregador anterior permaneceu após reatribuição");
  });

  await cenario(23, "Pino confirmado acompanha só a entrega certa sem trocar endereço nem preço", async () => {
    const id = PEDIDO_PRESERVADO;
    const atuais = await redis.get("pedidos");
    await redis.set("pedidos", atuais.map(p => p.id === id ? { ...p, status: "novo", bairro: "Centro" } : p));
    const antes = (await redis.get("pedidos")).find(p => p.id === id);
    const destinoApi = `/api/destino-entrega?pedidoId=${id}`;
    const cabecalho = { "X-Chefe-Pedido": "token-local-e2e-" + id, Origin: BASE_URL };
    const dado = { lat: -4.211, lng: -44.450, precisao: 10, confirmado: true };
    const mesa = await loginAdmin();
    const listaUrl = `/api/entregadores?pedidoId=${id}`;
    const listaSemPino = await req(listaUrl, { cookie: mesa });
    assert(listaSemPino.status === 200 && listaSemPino.json?.length === 0, "seletor revelou um entregador sem pino");
    const semConfirmar = await req(destinoApi, { method: "POST", headers: cabecalho, body: { ...dado, confirmado: false } });
    assert(semConfirmar.status === 422, "aceitou ponto sem confirmação");
    const bairroErrado = await req(destinoApi, { method: "POST", headers: cabecalho, body: { ...dado, lat: -4.22 } });
    assert(bairroErrado.status === 422, "aceitou o ponto em outro bairro");
    const gravado = await req(destinoApi, { method: "POST", headers: cabecalho, body: dado });
    assert(gravado.status === 200 && gravado.json?.confirmado && !("lat" in gravado.json), `não gravou o ponto (${gravado.status})`);
    const listaComPino = await req(listaUrl, { cookie: mesa });
    assert(listaComPino.status === 200 && listaComPino.json?.some(e => e.id === ENTREGADOR_B), "seletor não liberou o entregador elegível");
    const depois = (await redis.get("pedidos")).find(p => p.id === id);
    assert(JSON.stringify(antes) === JSON.stringify(depois), "a confirmação mudou o próprio pedido");

    const cookieAdmin = await loginAdmin();
    const saida = await req("/api/orders", { method: "PATCH", cookie: cookieAdmin, body: { id, status: "saiu_entrega", silent: true } });
    assert(saida.status === 200, "pedido de teste não foi para a fila");
    const mapaAtendimentoUrl = "/api/orders/mapa-entregas";
    const pontoAtendimento = async () => {
      const r = await req(mapaAtendimentoUrl, { cookie: cookieAdmin });
      assert(r.status === 200, `mapa interno não abriu (${r.status})`);
      return r.json?.destinos?.find(p => p.pedidoId === id);
    };
    const pendente = await pontoAtendimento();
    assert(pendente?.estado === "pendente" && !pendente.localizacao, "mapa interno mostrou a rota antes de o entregador sair");
    const semAcessoMapa = await req(mapaAtendimentoUrl, { headers: cabecalho });
    assert(semAcessoMapa.status === 401 || semAcessoMapa.status === 403, "cliente conseguiu abrir o mapa interno");
    const inicio = await req("/api/entregador-pedidos", { method: "POST", cookie: state.cookieSessaoB, body: { pedidoId: id, acao: "iniciar" } });
    assert(inicio.status === 200 && inicio.json?.destino?.lat === dado.lat, "motoboy correto não recebeu o destino");
    const posicao = await req("/api/localizacao", { method: "POST", cookie: state.cookieSessaoB, body: { pedidoId: id, sessaoGpsId: inicio.json.sessaoGpsId, lat: -4.212, lng: -44.450 } });
    assert(posicao.status === 200 && !posicao.json?.destino, "posição deveria funcionar sem reenviar o destino");
    const emRota = await pontoAtendimento();
    assert(emRota?.estado === "em_rota" && emRota.localizacao?.lat === -4.212, "o GPS do entregador não apareceu na sessão do atendimento");
    assert(Object.keys(emRota).sort().join(",") === "destino,estado,localizacao,pedidoId", "mapa interno incluiu campos além de rota e posição");
    const caminho = `/api/localizacao?pedidoId=${id}`;
    const cliente = await req(caminho, { headers: cabecalho });
    assert(cliente.status === 200 && cliente.json?.destino?.lat === dado.lat, "cliente autorizado não recebeu seu mapa");
    const outro = await req(caminho, { headers: { "X-Chefe-Pedido": "token-local-e2e-" + PEDIDO_A } });
    assert(outro.status === 404, "cliente de outro pedido viu GPS");
    const fim = await req("/api/entregador-pedidos", { method: "POST", cookie: state.cookieSessaoB, body: { pedidoId: id, acao: "entregar" } });
    assert(fim.status === 200, "entrega de teste não encerrou");
    assert((await req(caminho, { headers: cabecalho })).status === 404, "destino ficou visível após concluir");
    assert(!(await pontoAtendimento()), "destino concluído ficou visível no mapa interno");
  });

  await cenario(24, "Após reserva, bilhete sai do Atendimento; só o entregador vencedor inicia", async () => {
    const id = "e2e-pedido-222-cozinha";
    const pedido = { ...pedidoMainObj(id, ENTREGADOR_A, "E2E A"), entregador: undefined,
      status: "novo", numero: 104, bairro: "Centro", taxaEntrega: 4, telefone: "", criadoEm: new Date().toISOString() };
    const atuais = await redis.get("pedidos");
    await redis.set("pedidos", [...atuais, pedido]);
    const url = "/api/entregador-pedidos";
    const sessoes = [state.cookieSessaoA, state.cookieSessaoB];
    const cookieAtendimento = await loginAdmin();
    const lerPainel = async () => {
      const r = await req("/api/orders-painel", { cookie: cookieAtendimento });
      assert(r.status === 200 && Array.isArray(r.json), "painel não conseguiu consultar pedidos");
      return r.json.find(p => p.id === id);
    };
    const antesDaCozinha = await req(`${url}?cozinha=1`, { cookie: sessoes[0] });
    assert(antesDaCozinha.status === 200 && !antesDaCozinha.json?.bilhetes?.some(b => b.pedidoId === id),
      "entregador enxergou um pedido ainda não enviado à cozinha");
    const preparo = await req("/api/orders", { method: "PATCH", cookie: cookieAtendimento,
      body: { id, status: "em_preparo", silent: true } });
    assert(preparo.status === 200 && (await lerPainel())?.status === "em_preparo",
      "o atendimento não colocou o pedido fictício na cozinha");
    const semPino = await req(`${url}?cozinha=1`, {cookie: sessoes[0]});
    const bilhetePendente = semPino.json?.bilhetes?.find(b => b.pedidoId === id);
    assert(semPino.status === 200 && bilhetePendente?.pinoConfirmado === false &&
      bilhetePendente?.numeroPedido === 104 && Object.keys(bilhetePendente).length === 3,
      "pedido em preparo sem pino não apareceu com resumo mínimo");
    const bloqueadoSemPino = await req(url, { method: "POST", cookie: sessoes[0], body: { pedidoId: id, acao: "reservar" } });
    assert(bloqueadoSemPino.status === 409, "reservou um bilhete antes de confirmar seu pino");
    const pino = await req(`/api/destino-entrega?pedidoId=${id}`, { method: "POST",
      headers: { "X-Chefe-Pedido": pedido.statusToken, Origin: BASE_URL },
      body: { lat: -4.211, lng: -44.450, precisao: 10, confirmado: true } });
    assert(pino.status === 200, "não confirmou o pino fictício");

    const listas = await Promise.all(sessoes.map(cookie => req(`${url}?cozinha=1`, { cookie })));
    assert(listas.every(r => r.status === 200 && r.json?.bilhetes?.some(b =>
      b.pedidoId === id && b.numeroPedido === 104 && Object.keys(b).length === 2)),
      "bilhete não chegou às duas sessões com resumo mínimo");
    const detalhe = await req(`${url}?cozinha=1&pedidoId=${id}`, { cookie: sessoes[0] });
    assert(detalhe.status === 200 && detalhe.json.bilhete?.taxaEntrega === 4 &&
      !("clienteTelefone" in detalhe.json.bilhete) && !("destino" in detalhe.json.bilhete), "detalhe vazou dados ou perdeu taxa");

    const acao = (cookie, acao, extra = {}) => req(url, { method: "POST", cookie, body: { pedidoId: id, acao, ...extra } });
    const reservas = await Promise.all(sessoes.map(cookie => acao(cookie, "reservar")));
    assert(reservas.map(r => r.status).sort().join(",") === "200,409", "duas sessões não disputaram a reserva atomicamente");
    const vencedor = reservas.findIndex(r => r.status === 200);
    const ler = async () => (await redis.get("pedidos")).find(p => p.id === id);
    assert((await ler())?.status === "em_preparo", "reservar avançou etapa cedo");
    const reservado = await ler();
    assert(!!reservado?.reservaCozinhaEm &&
      reservado.entregador?.id === [ENTREGADOR_A, ENTREGADOR_B][vencedor], "a reserva não ficou com o entregador vencedor");
    assert(!(await lerPainel()), "bilhete reservado permaneceu na projeção do Atendimento");
    const painelEmUso = await req("/api/orders?operacional=true", { cookie: cookieAtendimento });
    assert(painelEmUso.status === 200 && Array.isArray(painelEmUso.json) && !painelEmUso.json.some(p => p.id === id),
      "bilhete reservado permaneceu na fila que a tela realmente usa");
    const busca = await req("/api/orders/busca", { method: "POST", cookie: cookieAtendimento, body: { consulta: "#104" } });
    assert(busca.status === 200 && !busca.json?.resultados?.some(p => p.id === id), "busca mostrou o bilhete reservado");
    const mapa = await req("/api/orders/mapa-entregas", { cookie: cookieAtendimento });
    assert(mapa.status === 200 && !mapa.json?.destinos?.some(p => p.pedidoId === id), "mapa mostrou o destino reservado");
    const remover = await req(`/api/orders?id=${id}`, { method: "DELETE", cookie: cookieAtendimento });
    assert(remover.status === 409 && remover.json?.code === "reserva_entregador", "bilhete reservado pôde ser excluído");
    assert((await req(`${url}?cozinha=1&pedidoId=${id}`, { cookie: sessoes[1 - vencedor] })).status === 404,
      "o bilhete continuou visível à sessão perdedora");
    assert((await acao(sessoes[1 - vencedor], "iniciar")).status === 403, "a sessão perdedora abriu a rota");
    const painel = await req("/api/orders", { method: "PATCH", cookie: cookieAtendimento,
      body: { id, status: "saiu_entrega", silent: true } });
    assert(painel.status === 409 && painel.json?.code === "reserva_entregador", "painel adiantou a saída da reserva");
    const reatribuir = await req("/api/orders", { method: "PATCH", cookie: cookieAtendimento,
      body: { id, status: "saiu_entrega", entregador: { id: [ENTREGADOR_A, ENTREGADOR_B][1 - vencedor] }, silent: true } });
    assert(reatribuir.status === 409 && reatribuir.json?.code === "reserva_entregador", "atendimento tirou o pedido do entregador vencedor pela reatribuição");
    const cancelar = await req("/api/orders", { method: "PATCH", cookie: cookieAtendimento,
      body: { id, status: "cancelado", silent: true } });
    assert(cancelar.status === 409 && cancelar.json?.code === "reserva_entregador", "painel cancelou uma reserva aberta");
    const inicio = await acao(sessoes[vencedor], "iniciar");
    assert(inicio.status === 200 && inicio.json?.sessaoGpsId &&
      inicio.json?.destino?.lat === -4.211 && (await ler())?.status === "saiu_entrega",
      "a saída não atualizou tela, GPS e estado do pedido");
    const emSaida = await lerPainel();
    assert(emSaida?.status === "saiu_entrega" && !emSaida.reservaCozinhaEm,
      "o painel não trocou a reserva pela saída confirmada");
    const fim = await acao(sessoes[vencedor], "entregar", { sessaoGpsId: inicio.json.sessaoGpsId });
    assert(fim.status === 200 && (await ler())?.status === "entregue" && !!fim.json?.pedido?.entregueEm,
      "a conclusão não gravou o status e o horário da entrega");
    assert((await lerPainel())?.status === "entregue", "o Atendimento não recebeu a confirmação final");
  });
  await cenario(25, "Vai comigo registra saída sem mapa e não dá acesso a outra sessão", async () => {
    const id = "e2e-pedido-222-sem-pino";
    const principais = await redis.get("pedidos");
    await redis.set("pedidos", [...principais, { ...pedidoMainObj(id, ENTREGADOR_A, "E2E A"),
      entregador: undefined, status: "em_preparo", numero: 106, telefone: "", criadoEm: new Date().toISOString() }]);
    const url = "/api/entregador-pedidos";
    const ticket = await req(`${url}?cozinha=1&pedidoId=${id}`, { cookie: state.cookieSessaoA });
    assert(ticket.status === 200 && ticket.json?.bilhete?.pinoConfirmado === false &&
      ticket.json.bilhete.clienteNome === "Cliente E2E 222" && typeof ticket.json.bilhete.endereco === "string" &&
      !("clienteTelefone" in ticket.json.bilhete) && !("destino" in ticket.json.bilhete) &&
      !("total" in ticket.json.bilhete), "conferência sem pino não respeitou os dados mínimos");
    const sair = cookie => req(url, { method: "POST", cookie, body: { pedidoId:id, acao:"sair_sem_pino" } });
    const resp = await sair(state.cookieSessaoA);
    assert(resp.status === 200 && resp.json?.pedido?.status === "em_rota" &&
      resp.json?.pedido?.saidaSemPinoId && !("sessaoGpsId" in resp.json), "a saída sem mapa não foi confirmada");
    assert((await sair(state.cookieSessaoB)).status === 409, "segunda sessão pôde pegar pedido já em rota");
    const painel = await req("/api/orders-painel", { cookie: await loginAdmin() });
    assert(painel.status === 200 && painel.json?.some(p => p.id === id && p.status === "saiu_entrega" && p.saidaSemPino === true),
      "Atendimento não recebeu a saída sem mapa");
    const fila = await req(url,{cookie:state.cookieSessaoA});
    assert(fila.status===200 && fila.json?.some(p=>p.pedidoId===id && p.status==="em_rota" && !("destino" in p)),
      "pedido manual sumiu ou ganhou destino falso");
    const concluir = await req(url,{method:"POST",cookie:state.cookieSessaoA,body:{pedidoId:id,acao:"entregar",saidaSemPinoId:resp.json.pedido.saidaSemPinoId}});
    assert(concluir.status===200 && concluir.json?.pedido?.status==="entregue", "pedido manual não conseguiu concluir");
  });
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

let falhaFatal = null;
try {
  await prepararRedis();
  await seedEntregadores();
  await executarCenarios();
} catch (err) {
  falhaFatal = err;
  console.error("[e2e-entregador] Falha fatal na suíte:", sanitizar(err instanceof Error ? err.message : String(err)));
} finally {
  const limpezaOk = await limparRedis();
  const total = resultados.length;
  const falhas = resultados.filter((r) => !r.ok);
  console.log("");
  console.log(`Resumo: ${total - falhas.length}/${total} cenários passaram. Limpeza do Redis: ${limpezaOk ? "OK (dbsize=0)" : "FALHOU"}.`);
  if (falhas.length > 0) {
    console.log("Cenários com falha:");
    for (const f of falhas) console.log(`  ${f.numero}. ${f.descricao} — ${f.detalhe}`);
  }
  if (total !== 25) {
    console.error(`ERRO INTERNO DA SUÍTE: registrou ${total} cenários, esperado exatamente 25.`);
    process.exitCode = 1;
  }
  if (falhas.length > 0 || !limpezaOk || falhaFatal) {
    process.exitCode = 1;
  }
}
process.exit(process.exitCode ?? 0);
