import type { NextRequest } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { listarIdentificacoes, revisarIdentificacao, type AcaoRevisao } from "@/lib/identificacaoPremio.server";

const headers = { "Cache-Control": "private, no-store" };
const ACOES: AcaoRevisao[] = ["conferido", "dados_errados", "desbloquear", "liberar_cpf"];

// CPF é dado pessoal: só admin/dev leem ou decidem; atendente não.
export async function GET(req: NextRequest) {
  const erro = exigirRole(await autenticarRequisicao(req), ["admin", "dev"]);
  if (erro) return erro;
  try {
    return Response.json({ ok: true, identificacoes: await listarIdentificacoes() }, { headers });
  } catch (e) {
    console.error("[ChefeBot] Lista de identificações indisponível:", e instanceof Error ? e.name : "erro");
    return Response.json({ ok: false, error: "Não consegui abrir a lista agora. Tente de novo." }, { status: 503, headers });
  }
}

export async function POST(req: NextRequest) {
  const auth = await autenticarRequisicao(req);
  const erro = exigirRole(auth, ["admin", "dev"]);
  if (erro) return erro;
  if (!req.headers.get("content-type")?.startsWith("application/json") || req.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ ok: false, error: "Pedido inválido." }, { status: 400, headers });
  }
  const corpo = await req.json().catch(() => null) as { id?: unknown; acao?: unknown } | null;
  if (typeof corpo?.id !== "string" || !/^[a-f0-9]{32}$/.test(corpo.id) || !ACOES.includes(corpo.acao as AcaoRevisao)) {
    return Response.json({ ok: false, error: "Pedido inválido." }, { status: 400, headers });
  }
  try {
    const achou = await revisarIdentificacao(corpo.id, corpo.acao as AcaoRevisao, auth!.name);
    if (!achou) return Response.json({ ok: false, error: "Não encontrei este registro." }, { status: 404, headers });
    return Response.json({ ok: true, identificacoes: await listarIdentificacoes() }, { headers });
  } catch (e) {
    console.error("[ChefeBot] Revisão de identificação falhou:", e instanceof Error ? e.name : "erro");
    return Response.json({ ok: false, error: "Não consegui salvar agora. Tente de novo." }, { status: 503, headers });
  }
}
