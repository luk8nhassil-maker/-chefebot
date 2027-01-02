import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { obterConfigEvolution } from "@/lib/evolutionApi";
import { redis } from "@/lib/redis";
import { encerrarCanarioVinculadoSemReenvio, encerrarCanariosExpiradosSemReenvio, resumoFilaWhatsapp } from "@/lib/whatsappOutbox";
import { lerDiagnosticoWhatsapp } from "@/lib/whatsappDiag";
import { iniciarCanario, lerCanarioAtual, obterTelefoneCanario } from "@/lib/whatsappCanary";
import { maskPhone } from "@/lib/sanitizeLog";

// Canário permanente de baixo custo (Etapa G): teste real ponta-a-ponta do
// WhatsApp, disparado só sob demanda por um admin/dev autenticado — nunca
// por polling/cron. POST inicia um novo teste; GET ?so=teste lê só o registro
// do teste (a tela acompanha por aqui enquanto espera a resposta); GET devolve diagnóstico
// completo (config, connectionState real, webhook configurado, sinais de
// saúde e o último/atual teste de canário) para o painel /dev/whatsapp.

async function checkAuth(req: NextRequest): Promise<{ status: 401 | 403 } | { status: 200 }> {
  const token = req.cookies.get("auth-token")?.value ?? null;
  if (!token) return { status: 401 };
  const payload = await verifyToken(token);
  if (!payload) return { status: 401 };
  if (!["admin", "dev"].includes(payload.role as string)) return { status: 403 };
  return { status: 200 };
}

const FETCH_TIMEOUT_MS = 4000;

async function fetchComTimeout(url: string, apiKey: string): Promise<{ status: number; data: unknown } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { apikey: apiKey }, cache: "no-store", signal: controller.signal });
    const data = await res.json().catch(() => undefined);
    return { status: res.status, data };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req);
  if (auth.status === 401) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  if (auth.status === 403) return NextResponse.json({ error: "Sem permissao" }, { status: 403 });

  // Somente no POST, após autenticação: abandonar canários técnicos antigos
  // comprovadamente expirados, sem alegar entrega e sem repetir o provider.
  // Nunca libera jobs ambíguos de clientes nem inicia teste com fila incerta.
  const destinoTeste = obterTelefoneCanario();
  if (!destinoTeste.configured) {
    return NextResponse.json({ ok: false, error: "Número de teste não configurado." }, { status: 503 });
  }
  let encerradosSemReenvio = 0;
  try {
    const canarioAnterior = await lerCanarioAtual();
    encerradosSemReenvio = await encerrarCanariosExpiradosSemReenvio(destinoTeste.phone, canarioAnterior);
    if (encerradosSemReenvio === 0) {
      encerradosSemReenvio = await encerrarCanarioVinculadoSemReenvio(destinoTeste.phone, canarioAnterior);
    }
    const fila = await resumoFilaWhatsapp();
    if (fila.ambiguous > 0 || fila.unresolved > 0) {
      console.warn("[whatsapp-canary] quarentena bloqueia novo teste", {
        ambiguous: fila.ambiguous, unresolved: fila.unresolved, closedCanary: encerradosSemReenvio,
      });
      return NextResponse.json({
        ok: false,
        error: "A fila ainda contém um resultado incerto. Nenhuma mensagem foi enviada. Reenvio proibido até reconciliação.",
      }, { status: 409 });
    }
    console.info("[whatsapp-canary] fila liberada para teste restrito", { closedCanary: encerradosSemReenvio });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível conferir a quarentena; nenhum teste iniciado." }, { status: 503 });
  }

  const resultado = await iniciarCanario();
  if (!resultado.ok) {
    if (resultado.motivo === "provider_not_configured") {
      return NextResponse.json(
        { ok: false, error: "WHATSAPP_CANARY_PHONE não configurado." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: "Aguarde antes de iniciar outro teste.", retryAfterSeconds: resultado.retryAfterSeconds },
      { status: 429 }
    );
  }
  return NextResponse.json({ ok: true, canary: resultado.record, encerradosSemReenvio });
}

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req);
  if (auth.status === 401) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  if (auth.status === 403) return NextResponse.json({ error: "Sem permissao" }, { status: 403 });

  // Acompanhamento do teste: no máximo duas leituras no Redis, sem Evolution.
  if (req.nextUrl.searchParams.get("so") === "teste") {
    return NextResponse.json({ canary: await lerCanarioAtual() }, { headers: { "Cache-Control": "no-store" } });
  }

  const config = obterConfigEvolution();
  const destino = obterTelefoneCanario();

  const [diag, canary, botGlobalEnabled] = await Promise.all([
    lerDiagnosticoWhatsapp(),
    lerCanarioAtual(),
    redis.get<boolean>("bot_ativo").then((botAtivo) => botAtivo !== false).catch(() => null),
  ]);

  const manualConversation = destino.configured
    ? await redis.get<boolean>(`manual:${destino.phone}`).catch(() => null)
    : null;

  // Diagnóstico restrito, só leitura. Não retorna IDs, telefone, texto,
  // token, conteúdo de pedido nem referência reversível.
  // Mostra por que um canário antigo NÃO pôde ser reconciliado com segurança.
  const quarantine: {
    total: number;
    lastCanaryHasJobId: boolean;
    items: Array<{
      hasJob: boolean; state: string; leaseRecovery: boolean;
      linkedToLastCanary: boolean; sameAuthorizedPhone: boolean;
      exactCanaryText: boolean; canaryDedupe: boolean;
      withinLastTestWindow: boolean; olderThan20Min: boolean;
    }>;
  } = { total: 0, lastCanaryHasJobId: !!canary?.outboundOutboxJobId, items: [] };
  try {
    const ids = await redis.zrange<string[]>("whatsapp:outbox:reconciliation", 0, 9);
    quarantine.total = Number(await redis.zcard("whatsapp:outbox:reconciliation"));
    for (const id of ids) {
      if (typeof id !== "string") continue;
      const job = await redis.get<import("@/lib/whatsappOutbox").JobOutboxWhatsapp>(`whatsapp:outbox:job:${id}`);
      const validTime = !!job && !!canary && job.createdAt >= canary.createdAt - 30_000 &&
        job.createdAt <= canary.expiresAt;
      const expected = canary ? `Teste técnico do ChefeBot: ${canary.token}\nResponda exatamente: ${canary.token}` : "";
      quarantine.items.push({
        hasJob: !!job,
        state: job?.state ?? "missing",
        leaseRecovery: job?.result?.motivo === "lease_expired_without_provider_confirmation",
        linkedToLastCanary: !!canary?.outboundOutboxJobId && id === canary.outboundOutboxJobId,
        sameAuthorizedPhone: !!job && destino.configured && job.phone === destino.phone,
        exactCanaryText: !!job && !!canary && job.text === expected,
        canaryDedupe: !!job && !!canary && job.idempotencyKey === `canary:${canary.token}`,
        withinLastTestWindow: validTime,
        olderThan20Min: !!job && Date.now() - job.createdAt >= 20 * 60000,
      });
    }
  } catch {
    // Dados desconhecidos não devem ser confundidos com fila vazia.
    quarantine.total = -1;
    quarantine.items = [];
  }


  let connectionState: { erro?: string; estado?: unknown } = { erro: "provider_not_configured" };
  let webhookConfigured: { erro?: string; urlConfigurada?: string; apontaParaProducao?: boolean; eventosOk?: boolean } = {
    erro: "provider_not_configured",
  };

  if (config) {
    const stateRes = await fetchComTimeout(`${config.baseUrl}/instance/connectionState/${config.instanceName}`, config.apiKey);
    connectionState = stateRes
      ? { estado: (stateRes.data as { instance?: { state?: string } })?.instance?.state ?? stateRes.data }
      : { erro: "falha_ao_consultar" };

    const webhookRes = await fetchComTimeout(`${config.baseUrl}/webhook/find/${config.instanceName}`, config.apiKey);
    if (webhookRes && webhookRes.status >= 200 && webhookRes.status < 300) {
      const w = webhookRes.data as { url?: string; enabled?: boolean; events?: string[] } | undefined;
      const urlConfigurada = w?.url ?? "";
      webhookConfigured = {
        urlConfigurada,
        apontaParaProducao: urlConfigurada === config.webhookUrl,
        eventosOk:
          Array.isArray(w?.events) &&
          w!.events!.includes("MESSAGES_UPSERT") &&
          w!.events!.includes("CONNECTION_UPDATE"),
      };
    } else {
      webhookConfigured = { erro: "falha_ao_consultar" };
    }
  }

  return NextResponse.json({
    providerConfigured: !!config,
    providerConnectionState: connectionState,
    webhookConfigured,
    inboundLastSeenAt: diag.inboundLastSeenAt,
    outboundLastSuccessAt: diag.outboundLastSuccessAt,
    botGlobalEnabled,
    canaryPhoneConfigured: destino.configured,
    canaryPhoneMascarado: destino.configured ? maskPhone(destino.phone) : null,
    manualConversation: manualConversation === true,
    quarantine,
    canary,
  });
}
