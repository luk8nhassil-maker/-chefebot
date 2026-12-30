import { vi, describe, it, expect, beforeEach } from "vitest";
const store = new Map<string, unknown>();
vi.mock("./redis", () => ({ redis: {
  get: vi.fn(async (k: string) => store.get(k) ?? null),
  set: vi.fn(async (k: string, v: unknown) => { store.set(k, v); return "OK"; }),
  del: vi.fn(async (k: string) => { store.delete(k); return 1; }),
} }));
import { pausarLinkAutomatico, retomarLinkAutomatico, linkAutomaticoPausado, removerLinkCardapio, normalizarTelefoneLink, mensagemPorStatusPedido } from "./linkAutomatico";
const LINK = "https://chefedapizza.com.br/cardapio";
describe("link automático por número (regra Lucas)", () => {
  beforeEach(() => store.clear());
  it("começa automático, humano pausa, pedido concluído retoma", async () => {
    expect(await linkAutomaticoPausado("5599999999999")).toBe(false);
    await pausarLinkAutomatico("5599999999999");
    expect(await linkAutomaticoPausado("(99) 99999-9999")).toBe(true);
    await retomarLinkAutomatico("5599999999999");
    expect(await linkAutomaticoPausado("5599999999999")).toBe(false);
  });
  it("pausa é por número, não afeta outro cliente", async () => {
    await pausarLinkAutomatico("5511111111111");
    expect(await linkAutomaticoPausado("5522222222222")).toBe(false);
  });
  it("remove o link da resposta quando pausado", () => {
    const msg = `Oi! Bem-vindo!\n\nSe preferir ver o cardápio digital, é só acessar:\n${LINK}?t=abc`;
    expect(removerLinkCardapio(msg, LINK)).not.toContain(LINK);
    expect(removerLinkCardapio(msg, LINK)).toContain("Bem-vindo");
  });
  it("normaliza telefone com/sem 55", () => {
    expect(normalizarTelefoneLink("(99) 99999-9999")).toBe("5599999999999");
    expect(normalizarTelefoneLink("5599999999999")).toBe("5599999999999");
  });
});

describe("status do pedido", () => {
  it("em_preparo e saiu_entrega sem link; entregue volta automático", () => {
    expect(mensagemPorStatusPedido("em_preparo")).toContain("cozinha");
    expect(mensagemPorStatusPedido("em_preparo")).not.toContain(LINK);
    expect(mensagemPorStatusPedido("saiu_entrega")).toContain("entrega");
    expect(mensagemPorStatusPedido("entregue")).toBeNull();
    expect(mensagemPorStatusPedido("novo")).toBeNull();
  });
});
import { textoLinkPorEtapa, proximaEtapaLink, resetarEtapaLink } from "./linkAutomatico";
describe("sequência 1-2-3", () => {
  it("textos por etapa, um link só", () => {
    expect(textoLinkPorEtapa(1, LINK)).toContain("bem mais rápido");
    expect(textoLinkPorEtapa(1, LINK)).not.toContain("muitos pedidos");
    expect(textoLinkPorEtapa(2, LINK)).toContain("muitos pedidos");
    expect(textoLinkPorEtapa(3, LINK)).toContain("direto pra cozinha");
    expect(textoLinkPorEtapa(5, LINK)).toContain("ainda está ocupada");
  });
  it("contador sobe e reseta", async () => {
    store.clear();
    expect(await proximaEtapaLink("5599999999999")).toBe(1);
    expect(await proximaEtapaLink("5599999999999")).toBe(2);
    await resetarEtapaLink("5599999999999");
    expect(await proximaEtapaLink("5599999999999")).toBe(1);
  });
});
