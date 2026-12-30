import { describe, expect, test } from "vitest";
import { normalizarLinksPublicosWhatsApp } from "./whatsappMensagem";

describe("link oficial único nas mensagens do WhatsApp", () => {
  test("remove link duplicado do cardápio (uma prévia só)", () => {
    const texto =
      "Bem-vindo! https://chefedapizza.com.br/cardapio\n\nhttps://chefedapizza.com.br/cardapio";
    const out = normalizarLinksPublicosWhatsApp(texto);
    expect(out.match(/chefedapizza\.com\.br\/cardapio/g)).toHaveLength(1);
  });

  test("troca encurtador e domínio antigo pelo oficial", () => {
    expect(normalizarLinksPublicosWhatsApp("Peça: https://bit.ly/abc123")).toBe(
      "Peça: https://chefedapizza.com.br/cardapio",
    );
    expect(
      normalizarLinksPublicosWhatsApp("Peça: https://chefebot-xyz.vercel.app/cardapio"),
    ).toBe("Peça: https://chefedapizza.com.br/cardapio");
  });
});
