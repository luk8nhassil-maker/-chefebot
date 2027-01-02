import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ler = (arquivo: string) => readFileSync(`src/app/${arquivo}`, "utf8");

describe("telas do layout novo no celular", () => {
  // O aviso do WhatsApp no topo ocupa altura: sem descontar, os botões de
  // assumir e o campo de resposta ficavam embaixo do menu.
  it("Conversas desconta o aviso do WhatsApp em todas as larguras", () => {
    const alturas = ler("conversas/page.tsx").match(/height: calc\(100[sd]?vh - .*\);/g) ?? [];
    expect(alturas).toHaveLength(3);
    for (const altura of alturas) expect(altura).toContain("--sinal-altura");
  });

  it("Tempo real esconde o que empurrava a lista e abre a conversa no lugar dela", () => {
    const tela = ler("pedidos/page.tsx");
    expect(tela).toMatch(/\.ps-content:has\(\.cb-chat-mode\) \.cb-header > :is\(a,section,details\) \{ display:none; \}/);
    expect(tela).toMatch(/\.cb-chat-left\.cb-mob-hidden \{ display:none; \}/);
  });

  // Depois do pedido pronto o carrinho da tela ainda existe; reabri-lo
  // mandaria a mesma compra de novo.
  it("Início e Sacola começam do zero depois do pedido confirmado", () => {
    const menu = ler("cardapio/page.tsx").split("<ClientBottomNav")[1]?.split("/>")[0] ?? "";
    expect(menu).toContain('cartCount={screen === "sc-done" ? 0 : cartCount}');
    expect(menu).toContain('onInicioClick={() => (screen === "sc-done" ? resetAll() : go("sc-start"))}');
    expect(menu).toContain('if (screen === "sc-done") resetAll(); go("sc-cart")');
  });
});
