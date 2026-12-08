import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { getMENUDinamico } from "@/lib/menu.server";
import { redis } from "@/lib/redis";
import { PROMOS_KEY, type Promocao } from "@/lib/promocoes";
import { slugify } from "@/lib/catalog/ids";
import { buildSimpleCatalog, todosOsProdutos } from "@/lib/catalog/simpleProducts";
import {
  comporAlteracoesBebidas, listarBebidasComerciais, nomeBebidaValido, precoBebidaValido, revisaoBebidaValida,
  type AcaoBebidaComercial, type CatalogoBebidasComerciais,
} from "@/lib/catalog/bebidasComerciais";
import { bebidasComerciaisAtivas, gravarBebidasComerciais } from "@/lib/catalog/bebidasComerciais.server";

export const dynamic = "force-dynamic";

const responder = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function sessaoComercial(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value;
  const sessao = token ? await verifyToken(token) : null;
  return sessao?.role === "admin" || sessao?.role === "dev" ? sessao : null;
}

function view(estado: CatalogoBebidasComerciais) {
  return { ok: true, revisao: estado.revisao, bebidas: listarBebidasComerciais(estado) };
}

export async function GET(req: NextRequest) {
  if (!bebidasComerciaisAtivas()) return responder({ ok: false, erro: "Gestão comercial de bebidas indisponível." }, 404);
  if (!await sessaoComercial(req)) return responder({ ok: false, erro: "Acesso de gestão necessário." }, 403);
  try {
    const menu = await getMENUDinamico();
    return menu.bebidasComerciais ? responder(view(menu.bebidasComerciais)) : responder({ ok: false, erro: "O cardápio não está disponível." }, 503);
  } catch {
    return responder({ ok: false, erro: "O cardápio não está disponível." }, 503);
  }
}

function lerAcao(valor: Record<string, unknown>): AcaoBebidaComercial | null {
  const somente = (...chaves: string[]) => Object.keys(valor).every(k => k === "revisao" || chaves.includes(k));
  const { acao, id, name, priceCents } = valor;
  if ((acao === "arquivar" || acao === "reativar") && typeof id === "string" && id.length <= 65 && somente("acao", "id")) return { acao, id };
  if (acao === "preco" && typeof id === "string" && id.length <= 65 && precoBebidaValido(priceCents) && somente("acao", "id", "priceCents")) return { acao, id, priceCents };
  if (acao === "cadastrar" && nomeBebidaValido(name) && precoBebidaValido(priceCents) && somente("acao", "name", "priceCents")) return { acao, name, priceCents };
  return null;
}

function mesmaOrigem(req: NextRequest): boolean {
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  try {
    const origin = new URL(req.headers.get("origin") ?? "");
    // O URL interno do Next pode usar o endereço do proxy de execução.
    // Host é preenchido pelo navegador/proxy, não pelo JavaScript visitante.
    const host = (req.headers.get("host") ?? req.nextUrl.host).toLowerCase();
    const loopback = origin.hostname === "127.0.0.1" || origin.hostname === "localhost";
    return origin.host === host
      && (origin.protocol === "https:" || (origin.protocol === "http:" && loopback));
  } catch {
    return false;
  }
}

export async function PATCH(req: NextRequest) {
  if (!bebidasComerciaisAtivas()) return responder({ ok: false, erro: "Gestão comercial de bebidas indisponível." }, 404);
  const sessao = await sessaoComercial(req);
  if (!sessao) return responder({ ok: false, erro: "Acesso de gestão necessário." }, 403);
  if (!mesmaOrigem(req)) {
    return responder({ ok: false, erro: "Origem inválida." }, 403);
  }
  if (Number(req.headers.get("content-length") ?? 0) > 4096) return responder({ ok: false, erro: "Pedido grande demais." }, 413);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) || !revisaoBebidaValida(body.revisao)) {
    return responder({ ok: false, erro: "Dados da alteração inválidos." }, 400);
  }
  const acao = lerAcao(body);
  if (!acao) return responder({ ok: false, erro: "Confira os dados antes de salvar." }, 400);
  try {
    const menu = await getMENUDinamico();
    const estado = menu.bebidasComerciais;
    if (!estado) return responder({ ok: false, erro: "O cardápio não está disponível." }, 503);
    const conflito = () => responder({ ok: false, erro: "O cardápio mudou. Recarregue antes de salvar." }, 409);
    if (estado.revisao !== body.revisao) return conflito();
    const id = acao.acao === "cadastrar" ? `bebida-cadastrada-${randomUUID().replace(/-/g, "")}` : acao.id;
    const antes = listarBebidasComerciais(estado).find(b => b.id === id);
    const nomesReservados = acao.acao === "cadastrar" ? [
      ...menu.bebidas.map(b => b.name), ...menu.sucos.map(b => b.name), ...menu.lanches.map(b => b.name),
      ...todosOsProdutos(buildSimpleCatalog(menu)).map(b => b.name),
    ] : [];
    const mutacao = comporAlteracoesBebidas(estado, acao, { novoId: id, nomesReservados });
    if (!mutacao.ok) return responder({ ok: false, erro: mutacao.erro }, mutacao.status);
    if (acao.acao === "arquivar" && antes) {
      const promos = (await redis.get<Promocao[]>(PROMOS_KEY)) ?? [];
      if (!Array.isArray(promos)) return responder({ ok: false, erro: "Não consegui verificar as promoções." }, 503);
      const nome = slugify(antes.name);
      if (promos.some(p => p.active && [...p.mainItems, ...p.freeItems].some(it => it.category === "bebida" && slugify(it.productName) === nome))) {
        return responder({ ok: false, erro: "Esta bebida está em uma promoção ativa. Desative a promoção antes de arquivar." }, 409);
      }
    }
    const proximo: CatalogoBebidasComerciais = { schema: 1, revisao: randomUUID(), alteracoes: mutacao.alteracoes };
    const confirmado = await gravarBebidasComerciais({
      anterior: estado.revisao, proximo,
      evento: { data: new Date().toISOString(), admin: sessao.username, acao: acao.acao, id, precoAntes: antes?.priceCents, precoDepois: "priceCents" in acao ? acao.priceCents : antes?.priceCents },
    });
    return confirmado ? responder(view(proximo)) : conflito();
  } catch {
    return responder({ ok: false, erro: "Não consegui confirmar a alteração. Recarregue a lista para conferir." }, 503);
  }
}
