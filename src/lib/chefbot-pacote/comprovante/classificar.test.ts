import { describe, expect, it } from "vitest";
import { classificarEntrada } from "./classificar";
import { ContextoConversa } from "./tipos";

const ctx = (extra: Partial<ContextoConversa> = {}): ContextoConversa => ({
  pixPendente: false, atendenteAssumiu: false, lojaFechada: false, ...extra,
});

describe("classificarEntrada", () => {
  it("foto com legenda de comprovante e Pix pendente = comprovante provável", () => {
    const r = classificarEntrada(
      { tipoMidia: "image", mimetype: "image/jpeg", legenda: "paguei o pix" },
      ctx({ pixPendente: true }),
    );
    expect(r.tipo).toBe("comprovante_provavel");
    expect(r.candidataIaPaga).toBe(true);
    expect(r.legendaLida).toBe("paguei o pix");
  });

  it("foto sem legenda com Pix pendente = comprovante provável", () => {
    const r = classificarEntrada({ tipoMidia: "image", mimetype: "image/png" }, ctx({ pixPendente: true }));
    expect(r.tipo).toBe("comprovante_provavel");
  });

  it("foto comum: legenda lida, aviso, recebido sem link, sem IA paga", () => {
    const r = classificarEntrada(
      { tipoMidia: "image", mimetype: "image/jpeg", legenda: "olha como chegou a pizza" },
      ctx(),
    );
    expect(r.tipo).toBe("foto_comum");
    expect(r.candidataIaPaga).toBe(false);
    expect(r.podeAbrir).toBe(false);
    expect(r.mensagemRecebido).not.toContain("http");
    expect(r.avisoAtendente).toContain("olha como chegou a pizza");
  });

  it("foto comum mesmo com Pix pendente se a legenda é outra coisa", () => {
    const r = classificarEntrada(
      { tipoMidia: "image", mimetype: "image/jpeg", legenda: "faltou a borda recheada" },
      ctx({ pixPendente: true }),
    );
    expect(r.tipo).toBe("foto_comum");
    expect(r.candidataIaPaga).toBe(false);
  });

  it("arquivo qualquer: não abre, nome no aviso, sem gasto", () => {
    const r = classificarEntrada(
      { tipoMidia: "document", mimetype: "application/zip", nomeArquivo: "fotos.zip" },
      ctx({ pixPendente: true }),
    );
    expect(r.tipo).toBe("arquivo_qualquer");
    expect(r.podeAbrir).toBe(false);
    expect(r.avisoAtendente).toContain("fotos.zip");
  });

  it("visualização única vence tudo: não abre/guardar, avisa", () => {
    const r = classificarEntrada(
      { tipoMidia: "image", mimetype: "image/jpeg", legenda: "comprovante pix", visualizacaoUnica: true },
      ctx({ pixPendente: true }),
    );
    expect(r.tipo).toBe("visualizacao_unica");
    expect(r.podeAbrir).toBe(false);
    expect(r.candidataIaPaga).toBe(false);
    expect(r.avisoAtendente).toContain("visualização única");
  });

  it("PDF com nome de comprovante = PDF Pix; PDF sem sinal e sem Pix = arquivo qualquer", () => {
    expect(
      classificarEntrada(
        { tipoMidia: "document", mimetype: "application/pdf", nomeArquivo: "comprovante-pix.pdf" },
        ctx(),
      ).tipo,
    ).toBe("pdf_pix");
    expect(
      classificarEntrada(
        { tipoMidia: "document", mimetype: "application/pdf", nomeArquivo: "cardapio.pdf" },
        ctx(),
      ).tipo,
    ).toBe("arquivo_qualquer");
    expect(
      classificarEntrada(
        { tipoMidia: "document", mimetype: "application/pdf", nomeArquivo: "documento.pdf" },
        ctx({ pixPendente: true }),
      ).tipo,
    ).toBe("pdf_pix");
  });

  it("atendente assumiu: quieto (sem mensagem), sem IA paga", () => {
    const r = classificarEntrada(
      { tipoMidia: "image", mimetype: "image/jpeg", legenda: "comprovante" },
      ctx({ pixPendente: true, atendenteAssumiu: true }),
    );
    expect(r.mensagemRecebido).toBeNull();
    expect(r.candidataIaPaga).toBe(false);
  });

  it("pedido já confirmado (cozinha/entrega): foto vira comum, sem IA", () => {
    const r = classificarEntrada(
      { tipoMidia: "image", mimetype: "image/jpeg" },
      ctx({ pixPendente: false, pedidoJaConfirmado: true }),
    );
    expect(r.tipo).toBe("foto_comum");
    expect(r.candidataIaPaga).toBe(false);
  });
});
