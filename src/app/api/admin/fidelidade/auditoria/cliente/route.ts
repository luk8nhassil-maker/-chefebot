import type { NextRequest } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { lerAuditoriaPorTelefone } from "@/lib/ranking3/auditoriaCliente.server";
import { formasDoTelefone } from "@/lib/telefone";

const headers = { "Cache-Control": "private, no-store" };

// Só leitura. É POST para o telefone não ficar na URL, no histórico do
// navegador nem nos logs de acesso (mesmo motivo de /api/orders/busca).
export async function POST(req: NextRequest) {
  const erro = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (erro) return erro;
  if (!req.headers.get("content-type")?.startsWith("application/json") || req.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ ok: false, error: "Busca inválida." }, { status: 400, headers });
  }
  const corpo: unknown = await req.json().catch(() => null);
  const telefone = corpo && typeof corpo === "object" ? (corpo as { telefone?: unknown }).telefone : null;
  if (typeof telefone !== "string" || telefone.length > 30 || !formasDoTelefone(telefone).length) {
    return Response.json({ ok: false, error: "Digite o telefone com DDD." }, { status: 400, headers });
  }
  try {
    return Response.json({ ok: true, contas: await lerAuditoriaPorTelefone(telefone) }, { headers });
  } catch (err) {
    console.error("[ChefeBot] Auditoria de pontos indisponível:", err instanceof Error ? err.name : "erro");
    return Response.json({ ok: false, error: "Não consegui ler os pontos agora. Tente de novo." }, { status: 503, headers });
  }
}
