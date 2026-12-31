import { describe, expect, it } from "vitest";
import { classificarEntrada, type ContextoEntrada } from "./entradas";

const CTX: ContextoEntrada = { telefone: "5511", nome: "Ana", agora: 1_700_000_000_000, id: "msg-1" };

describe("entradas que geram aviso", () => {
  it("vídeo: não baixa, só aviso, atendente vê no WhatsApp", () => {
    const r = classificarEntrada({ kind: "video" }, CTX);
    expect(r.aviso?.tipo).toBe("video");
    expect(r.baixar).toBe(false);
    expect(r.enviarLink).toBe(false);
    expect(r.urgente).toBe(false);
    expect(r.aviso?.motivo).toContain("WhatsApp");
  });

  it("localização de entrega: urgente, com botão de mapa; comum fica quieta", () => {
    const entrega = classificarEntrada(
      { kind: "localizacao", latitude: -5.09, longitude: -42.8, paraEntrega: true },
      CTX,
    );
    expect(entrega.aviso?.tipo).toBe("localizacao-entrega");
    expect(entrega.urgente).toBe(true);
    expect(entrega.aviso?.mapaUrl).toContain("-5.09,-42.8");
    expect(entrega.responder).toContain("localização");
    expect(entrega.enviarLink).toBe(false);

    const comum = classificarEntrada({ kind: "localizacao", latitude: -5.09, longitude: -42.8 }, CTX);
    expect(comum.aviso?.tipo).toBe("localizacao");
    expect(comum.urgente).toBe(false);
  });

  it("contato compartilhado: nome e número no aviso, sem link", () => {
    const r = classificarEntrada(
      { kind: "contato", nomeContato: "João", telefoneContato: "5586999990000" },
      CTX,
    );
    expect(r.aviso?.tipo).toBe("contato");
    expect(r.aviso?.detalhe).toContain("João");
    expect(r.aviso?.detalhe).toContain("5586999990000");
    expect(r.enviarLink).toBe(false);
  });

  it("reação negativa avisa; positiva não gera nada", () => {
    expect(classificarEntrada({ kind: "reacao", emoji: "👎" }, CTX).aviso?.tipo).toBe("reacao-negativa");
    const positiva = classificarEntrada({ kind: "reacao", emoji: "❤️" }, CTX);
    expect(positiva.aviso).toBeNull();
    expect(positiva.responder).toBeNull();
  });

  it("enquete: aviso agrupado, não vota nem manda link", () => {
    const r = classificarEntrada({ kind: "enquete" }, CTX);
    expect(r.aviso?.tipo).toBe("enquete");
    expect(r.responder).toBeNull();
    expect(r.enviarLink).toBe(false);
  });

  it("mensagem editada de endereço/pedido avisa; edição comum não", () => {
    expect(
      classificarEntrada({ kind: "editada", textoNovo: "Rua das Flores, 123, bairro Centro" }, CTX)
        .aviso?.tipo,
    ).toBe("editada-endereco");
    // editada com intenção: urgente de mudar é o principal, editada continua registrada
    const editadaMudar = classificarEntrada(
      { kind: "editada", textoNovo: "troca o sabor da pizza" },
      CTX,
    );
    expect(editadaMudar.aviso?.tipo).toBe("mudar-pedido");
    expect(editadaMudar.avisos.map((a) => a.tipo)).toContain("editada-pedido");
    expect(classificarEntrada({ kind: "editada", textoNovo: "oi" }, CTX).aviso).toBeNull();
  });

  it("citada com dúvida do pedido avisa sem link; citado de obrigado não", () => {
    const duvida = classificarEntrada(
      { kind: "citada", texto: "esse valor tá certo?", textoCitado: "Total do pedido: R$ 59,90" },
      CTX,
    );
    expect(duvida.aviso?.tipo).toBe("citada-duvida-pedido");
    expect(duvida.enviarLink).toBe(false);
    const obrigado = classificarEntrada(
      { kind: "citada", texto: "obrigado!", textoCitado: "Seu pedido saiu para entrega" },
      CTX,
    );
    expect(obrigado.aviso).toBeNull();
    expect(obrigado.responder).toBeNull();
  });

  it("foto comum avisa quieta com legenda; comprovante pra conferir é urgente", () => {
    const foto = classificarEntrada({ kind: "foto", legenda: "olha isso" }, CTX);
    expect(foto.aviso?.tipo).toBe("foto");
    expect(foto.aviso?.detalhe).toBe("olha isso");
    expect(foto.urgente).toBe(false);
    expect(foto.responder).not.toContain("http");

    const comprovante = classificarEntrada({ kind: "foto", comprovanteConferencia: true }, CTX);
    expect(comprovante.aviso?.tipo).toBe("comprovante-conferencia");
    expect(comprovante.urgente).toBe(true);
  });

  it("arquivo qualquer: não abre/baixa, nome no aviso; PDF de Pix é conferência urgente", () => {
    const arquivo = classificarEntrada({ kind: "arquivo", nomeArquivo: "curriculo.pdf" }, CTX);
    expect(arquivo.aviso?.tipo).toBe("arquivo");
    expect(arquivo.aviso?.detalhe).toBe("curriculo.pdf");
    expect(arquivo.baixar).toBe(false);
    expect(arquivo.abrir).toBe(false);

    const pdfPix = classificarEntrada({ kind: "arquivo", nomeArquivo: "pix.pdf", pdfPix: true }, CTX);
    expect(pdfPix.aviso?.tipo).toBe("comprovante-conferencia");
    expect(pdfPix.urgente).toBe(true);
  });

  it("visualização única: robô não abre nem guarda, só avisa", () => {
    const r = classificarEntrada({ kind: "visualizacao-unica" }, CTX);
    expect(r.aviso?.tipo).toBe("visualizacao-unica");
    expect(r.abrir).toBe(false);
    expect(r.baixar).toBe(false);
    expect(r.responder).not.toContain("http");
  });

  it("links: pagamento avisa sem confirmar, mapa guarda, desconhecido não abre, oficial não avisa", () => {
    expect(
      classificarEntrada({ kind: "link", url: "https://www.mercadopago.com.br/pagar/123" }, CTX)
        .aviso?.tipo,
    ).toBe("link-pagamento");
    const mapa = classificarEntrada({ kind: "link", url: "https://maps.app.goo.gl/abc" }, CTX);
    expect(mapa.aviso?.tipo).toBe("link-mapa");
    expect(mapa.aviso?.mapaUrl).toBe("https://maps.app.goo.gl/abc");
    const desconhecido = classificarEntrada({ kind: "link", url: "https://exemplo-qualquer.com/x" }, CTX);
    expect(desconhecido.aviso?.tipo).toBe("link-desconhecido");
    expect(desconhecido.abrir).toBe(false);
    expect(
      classificarEntrada({ kind: "link", url: "https://chefedapizza.com.br/cardapio" }, CTX).aviso,
    ).toBeNull();
  });

  it("com pedido, aviso vai pro card; atendente assumiu, robô quieto mas aviso fica", () => {
    const noCard = classificarEntrada({ kind: "video" }, { ...CTX, pedidoId: "p1" });
    expect(noCard.destinoAviso).toBe("card");
    expect(noCard.aviso?.pedidoId).toBe("p1");

    const assumiu = classificarEntrada(
      { kind: "foto", legenda: "oi" },
      { ...CTX, atendenteAssumiu: true },
    );
    expect(assumiu.responder).toBeNull();
    expect(assumiu.aviso?.tipo).toBe("foto");
  });
});
