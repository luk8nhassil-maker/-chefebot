import type { NextRequest } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { listarContasRepetidas } from "@/lib/contasRepetidas.server";

const headers = { "Cache-Control": "private, no-store" };

// Só leitura: mostra os números com mais de uma conta. Não junta nada.
export async function GET(req: NextRequest) {
  const erro = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (erro) return erro;
  try {
    return Response.json({ ok: true, repetidas: await listarContasRepetidas() }, { headers });
  } catch (err) {
    console.error("[ChefeBot] Lista de contas repetidas indisponível:", err instanceof Error ? err.name : "erro");
    return Response.json({ ok: false, error: "Não consegui ler as contas agora. Tente de novo." }, { status: 503, headers });
  }
}
