import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { dados, redisMock } = vi.hoisted(() => {
  const dados = new Map<string, unknown>();
  return { dados, redisMock: {
    get: vi.fn(async (key: string): Promise<unknown> => dados.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown) => { dados.set(key, value); return "OK"; }),
    hgetall: vi.fn(async (): Promise<null> => null),
    eval: vi.fn(async (_lua: string, keys: string[], args: string[]) => {
      const [key, log] = keys;
      const [padrao, esperada, registro, evento] = args;
      const atual = dados.get(key) as { revisao?: string } | undefined;
      if ((atual?.revisao ?? padrao) !== esperada) return 0;
      dados.set(key, JSON.parse(registro));
      dados.set(log, [JSON.parse(evento), ...((dados.get(log) as object[] | undefined) ?? [])]);
      return 1;
    }),
    lpush: vi.fn(async () => 1),
    ltrim: vi.fn(async () => "OK"),
  } };
});
vi.mock("@/lib/redis", () => ({ redis: redisMock }));

import { createToken } from "@/lib/auth";
import { CHAVE_BEBIDAS_COMERCIAIS, CHAVE_LOG_BEBIDAS } from "@/lib/catalog/bebidasComerciais.server";
import { buildBotMenu2026 } from "@/lib/catalog/botMenu2026";
import { buildSimpleCatalog } from "@/lib/catalog/simpleProducts";
import { getMENUDinamico, CardapioIndisponivelError } from "@/lib/menu.server";
import { MENU } from "@/lib/menu";
import { officialUnitPrice } from "@/lib/pedidoAppItens";
import { construirSnapshotItem } from "@/lib/pedidoSnapshot";
import { resolverItemComSelecaoSimplesEstruturada } from "@/lib/pedidoAppSelecaoEstruturada";
import { catalogoDoMenu, PROMOS_KEY } from "@/lib/promocoes";
import { GET as cardapioPublico, POST as salvarLegado, PATCH as estoque } from "../route";
import { listarEstoqueDoCardapio } from "@/app/cardapio/estoqueDoCardapio";
import { GET, PATCH } from "./route";

const host = "https://chefedapizza.example";
const id = "bebida-guarana-1l";
const nome = "Guaraná 1L";
type Role = "admin" | "dev" | "atendente";
type Bebida = { id: string; name: string; priceCents: number; arquivada: boolean };

async function req(role?: Role, body?: object, origin = host, op = "PATCH", url = "/api/cardapio/bebidas-comerciais") {
  const token = role ? await createToken({ username: "qa-gestao", name: "Gestor", role }) : "";
  return new NextRequest(host + url, { headers: { Origin: origin, Cookie: `auth-token=${token}`, "Content-Type": "application/json" }, ...(body ? { method: op, body: JSON.stringify(body) } : {}) });
}

beforeEach(() => {
  dados.clear();
  vi.clearAllMocks();
  vi.stubEnv("CHEFEBOT_BEBIDAS_COMERCIAIS", "1");
});
afterEach(() => vi.unstubAllEnvs());

describe("gestão comercial real de bebidas", () => {
  it("fica desligada por padrão, sem leituras adicionais nem gravações", async () => {
    vi.stubEnv("CHEFEBOT_BEBIDAS_COMERCIAIS", undefined);
    expect((await GET(await req("admin"))).status).toBe(404);
    expect((await PATCH(await req("admin", { acao: "preco", id, priceCents: 1350, revisao: "oficial" }))).status).toBe(404);
    expect(redisMock.get).not.toHaveBeenCalled();
    expect(redisMock.eval).not.toHaveBeenCalled();
    const menu = await getMENUDinamico();
    expect(menu).toEqual(MENU);
    expect(redisMock.get.mock.calls).toEqual([["cardapio"]]);
  });

  it("recusa escrita de atendente, público, origem externa e renomeação/alteração de categoria", async () => {
    const dados = { acao: "preco", id, priceCents: 1350, revisao: "oficial" };
    expect((await GET(await req("atendente"))).status).toBe(403);
    expect((await PATCH(await req(undefined, dados))).status).toBe(403);
    expect((await PATCH(await req("atendente", dados))).status).toBe(403);
    expect((await PATCH(await req("admin", dados, "https://fora.example"))).status).toBe(403);
    expect((await PATCH(await req("admin", { ...dados, name: "Outro" }))).status).toBe(400);
    expect((await PATCH(await req("admin", { ...dados, priceCents: 13.3 }))).status).toBe(400);
    expect(redisMock.eval).not.toHaveBeenCalled();
  });

  it("altera o preço exato por ID sem mudar o preço já gravado nem a regra da pizza", async () => {
    const cardapioAntes = await (await cardapioPublico()).json();
    const snapshotAnterior = { kind: "simple" as const, name: nome, qty: 1, price: 9, simpleSelection: { productId: id } };
    const imutavel = construirSnapshotItem({ kind: "simple", nome, quantidade: 1, precoUnitarioReais: snapshotAnterior.price, selecao: snapshotAnterior.simpleSelection });
    const salvo = await PATCH(await req("admin", { acao: "preco", id, priceCents: 1350, revisao: "oficial" }));
    expect(salvo.status).toBe(200);
    expect((await salvo.json()).bebidas.find((b: Bebida) => b.id === id)).toMatchObject({ id, name: nome, priceCents: 1350 });
    const menu = await getMENUDinamico();
    const cardapioDepois = await (await cardapioPublico()).json();
    expect(cardapioDepois.catalog.bebidas.find((b: Bebida) => b.id === id)).toMatchObject({ id, name: nome, priceCents: 1350 });
    expect(cardapioDepois.pizzaCatalog).toEqual(cardapioAntes.pizzaCatalog);
    expect(cardapioDepois.bebidasComerciais).toBeUndefined();
    expect(JSON.stringify(cardapioDepois)).not.toContain("qa-gestao");
    expect(officialUnitPrice({ ...snapshotAnterior, name: "Guarana 1L" }, menu)).toBe(13.5);
    expect(officialUnitPrice(snapshotAnterior, menu)).toBe(13.5);
    expect(catalogoDoMenu(menu).find(b => b.productId === "bebida:Guarana 1L")?.price).toBe(13.5);
    expect(buildBotMenu2026(menu).bebidas.find(b => b.name === nome)?.price).toBe(13.5);
    for (const scope of ["public", "salao"] as const) {
      const resolvido = resolverItemComSelecaoSimplesEstruturada({ ...snapshotAnterior, price: 0.01 }, buildSimpleCatalog(menu, [], [], scope));
      expect(resolvido).toMatchObject({ ok: true, item: { name: nome, price: 13.5 } });
    }
    expect(imutavel).toMatchObject({ precoUnitarioCents: 900, nome, selecao: { productId: id } });
    expect(dados.get(CHAVE_LOG_BEBIDAS)).toMatchObject([{ admin: "qa-gestao", acao: "preco", id, precoAntes: 900, precoDepois: 1350 }]);
  });

  it("cadastra com ID imutável, impede duplicidade de nomes, arquiva sem apagar e reativa o mesmo ID", async () => {
    const nome = "Refresco da casa 700 ml";
    const primeiro = await PATCH(await req("admin", { acao: "cadastrar", name: nome, priceCents: 725, revisao: "oficial" }));
    expect(primeiro.status).toBe(200);
    const a = await primeiro.json();
    const id = a.bebidas.find((b: Bebida) => b.name === nome).id;
    expect(id).toMatch(/^bebida-cadastrada-[a-f0-9]{32}$/);
    const publico = await (await cardapioPublico()).json();
    expect(publico.catalog.bebidas.find((b: Bebida) => b.id === id)).toMatchObject({ available: true, priceCents: 725 });
    expect(listarEstoqueDoCardapio(publico)).toContainEqual({ id, nome, categoria: "Bebidas", preco: 7.25 });
    const mudarEstoque = async (esgotado: boolean) =>
      estoque(await req("atendente", { id, nome, esgotado }, host, "PATCH", "/api/cardapio"));
    expect((await mudarEstoque(true)).status).toBe(200);
    expect((await (await cardapioPublico()).json()).catalog.bebidas.find((b: Bebida) => b.id === id).available).toBe(false);
    expect((await mudarEstoque(false)).status).toBe(200);
    const reposto = await (await cardapioPublico()).json();
    expect(reposto.catalog.bebidas.find((b: Bebida) => b.id === id).available).toBe(true);
    const pedido = resolverItemComSelecaoSimplesEstruturada(
      { kind: "simple", name: nome, qty: 1, price: 0.01, simpleSelection: { productId: id } },
      reposto.catalog,
    );
    expect(pedido).toMatchObject({ ok: true, item: { name: nome, price: 7.25 } });
    const duplicado = await PATCH(await req("dev", { acao: "cadastrar", name: "REFRESCO da CASA 700 ml", priceCents: 600, revisao: a.revisao }));
    expect(duplicado.status).toBe(409);
    dados.set(PROMOS_KEY, [{ active: true, mainItems: [], freeItems: [{ category: "bebida", productName: nome }] }]);
    expect((await PATCH(await req("admin", { acao: "arquivar", id, revisao: a.revisao }))).status).toBe(409);
    dados.delete(PROMOS_KEY);
    const arquivar = await PATCH(await req("admin", { acao: "arquivar", id, revisao: a.revisao }));
    expect(arquivar.status).toBe(200);
    const b = await arquivar.json();
    expect(b.bebidas.find((b: Bebida) => b.id === id)).toMatchObject({ name: nome, arquivada: true });
    const vendavel = await getMENUDinamico();
    expect(officialUnitPrice({ kind: "simple", name: nome, qty: 1, price: 7.25 }, vendavel)).toBeNull();
    expect(buildBotMenu2026(vendavel).bebidas.find(b => b.name === nome)).toBeUndefined();
    expect((await (await cardapioPublico()).json()).catalog.bebidas.find((b: Bebida) => b.id === id)).toBeUndefined();
    expect((await (await cardapioPublico()).json()).esgotados).toContain(nome);
    const reativar = await PATCH(await req("dev", { acao: "reativar", id, revisao: b.revisao }));
    expect(reativar.status).toBe(200);
    expect((await reativar.json()).bebidas.find((b: Bebida) => b.id === id)).toMatchObject({ id, name: nome, arquivada: false });
  });

  it("bloqueia edição desatualizada, exclusão da bebida oficial e sobrescrita por editor legado", async () => {
    const antiga = { bebidas: [{ name: "Guarana 1L", price: 7 }] };
    dados.set("cardapio", antiga);
    const a = await (await PATCH(await req("admin", { acao: "preco", id, priceCents: 1000, revisao: "oficial" }))).json();
    expect((await PATCH(await req("admin", { acao: "preco", id, priceCents: 1100, revisao: "oficial" }))).status).toBe(409);
    expect((await PATCH(await req("admin", { acao: "arquivar", id, revisao: a.revisao }))).status).toBe(409);
    expect((await salvarLegado(await req("admin", { bebidas: [{ name: "Guarana 1L", price: 0.01 }] }, host, "POST", "/api/cardapio"))).status).toBe(409);
    expect(dados.get("cardapio")).toEqual(antiga);
    expect((await salvarLegado(await req("admin", { neighborhoods: [{ name: "Centro", fee: 3 }] }, host, "POST", "/api/cardapio"))).status).toBe(200);
    expect(dados.get("cardapio")).toMatchObject(antiga);
    vi.stubEnv("CHEFEBOT_BEBIDAS_COMERCIAIS", "0");
    expect((await getMENUDinamico()).bebidas).toEqual(antiga.bebidas);
  });

  it("falha fechado quando o dado comercial estiver corrompido, sem voltar a cobrar um preço antigo", async () => {
    dados.set(CHAVE_BEBIDAS_COMERCIAIS, { schema: 99, revisao: "oficial", alteracoes: {} });
    await expect(getMENUDinamico()).rejects.toBeInstanceOf(CardapioIndisponivelError);
    expect((await cardapioPublico()).status).toBe(503);
    expect((await GET(await req("admin"))).status).toBe(503);
  });
});
