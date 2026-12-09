import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { getMENUDinamico } from "@/lib/menu.server";
import { redis } from "@/lib/redis";
import { buildSimpleCatalog } from "@/lib/catalog/simpleProducts";
import { bebidasControleInterno } from "@/lib/catalog/variantesBebidas";

// Separado do estoque de venda, do preço e das APIs públicas de pedidos.
const CHAVE = "cardapio:bebidas:contagem-interna:v1";
const responder = (dados: unknown, status = 200) =>
  NextResponse.json(dados, { status, headers: { "Cache-Control": "private, no-store" } });

async function podeAcessar(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value;
  const sessao = token ? await verifyToken(token) : null;
  return sessao && ["admin", "dev", "atendente"].includes(sessao.role);
}

function mesmaOrigem(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  try {
    const origem = new URL(req.headers.get("origin") ?? "");
    const host = (req.headers.get("host") ?? req.nextUrl.host).toLowerCase();
    const local = origem.hostname === "127.0.0.1" || origem.hostname === "localhost";
    return origem.host === host && (origem.protocol === "https:" || (local && origem.protocol === "http:"));
  } catch { return false; }
}

async function itensInternos() {
  const menu = await getMENUDinamico();
  return bebidasControleInterno(buildSimpleCatalog(menu).bebidas);
}

export async function GET(req: NextRequest) {
  if (!await podeAcessar(req)) return responder({ ok: false, erro: "Sem acesso ao estoque." }, 401);
  try {
    const [itens, salvos] = await Promise.all([itensInternos(), redis.hgetall<Record<string, number>>(CHAVE)]);
    return responder({
      ok: true,
      quantidades: Object.fromEntries(itens.flatMap(({ id }) =>
        salvos && Object.hasOwn(salvos, id) && Number.isSafeInteger(salvos[id]) && salvos[id] >= 0 ? [[id, salvos[id]]] : [])),
    });
  } catch {
    return responder({ ok: false, erro: "Não deu para carregar a contagem." }, 503);
  }
}

export async function PATCH(req: NextRequest) {
  if (!await podeAcessar(req)) return responder({ ok: false, erro: "Sem acesso ao estoque." }, 401);
  if (!mesmaOrigem(req)) return responder({ ok: false, erro: "Origem não permitida." }, 403);
  const dados: unknown = await req.json().catch(() => null);
  if (!dados || typeof dados !== "object" || Array.isArray(dados) ||
      !("id" in dados) || typeof dados.id !== "string" || !("quantidade" in dados) ||
      typeof dados.quantidade !== "number" || !Number.isSafeInteger(dados.quantidade) ||
      dados.quantidade < 0 || dados.quantidade > 100_000) {
    return responder({ ok: false, erro: "Informe um número inteiro de unidades." }, 400);
  }
  try {
    const { id, quantidade } = dados;
    if (!(await itensInternos()).some(item => item.id === id)) {
      return responder({ ok: false, erro: "Essa opção não faz parte do controle interno." }, 404);
    }
    await redis.hset(CHAVE, { [id]: quantidade });
    return responder({ ok: true, id, quantidade });
  } catch {
    return responder({ ok: false, erro: "Não deu para salvar a contagem." }, 503);
  }
}
