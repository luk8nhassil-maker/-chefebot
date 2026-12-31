import { describe, expect, it, vi } from "vitest";
import { classificarEntrada } from "./classificar";
import { compararComPedido } from "./comparar";
import { PortasComprovante, processarComprovante } from "./fluxo";
import { extrairCamposDoTexto } from "./leituraLocal";
import { CamposComprovante, PedidoPixEsperado } from "./tipos";

// Regressões da auditoria independente de 2026-12-31 (sondas A–K).
// Cada teste afirma o comportamento CORRIGIDO.

const AGORA = new Date("2026-12-31T01:00:00-03:00");
const pedido: PedidoPixEsperado = {
  pedidoId: "ped-1", clienteId: "cli-1", valorEsperado: 52,
  chavePixEsperada: "12.345.678/0001-90", recebedorEsperado: "Pizzaria Chefe da Pizza",
  criadoEmIso: "2026-12-31T00:50:00-03:00",
};
const ctxPix = { pixPendente: true, atendenteAssumiu: false, lojaFechada: false };

const camposBons: CamposComprovante = {
  valor: 52, chavePix: "12345678000190", recebedor: "Pizzaria Chefe da Pizza",
  dataPagamento: "2026-12-31", horaPagamento: "00:55",
  e2eId: "E12345678202612310055abcdef1234", codigoAutenticacao: null, status: "concluido",
};
const LEGENDA_FABRICADA =
  "paguei R$ 52,00 chave loja@chefepizza.com recebedor: Pizzaria Chefe da Pizza " +
  "31/12/2026 00:55 pagamento confirmado";

function portas(extra: Partial<PortasComprovante> = {}) {
  const cache = new Map<string, CamposComprovante>();
  const codigos = new Map<string, string>(); // codigo normalizado -> pedido dono
  const p: PortasComprovante & {
    cache: typeof cache; codigos: typeof codigos;
  } = {
    cache, codigos,
    conferirPix: vi.fn(async () => "pendente" as const),
    baixarArquivo: vi.fn(async () => new Uint8Array([1, 2, 3])),
    hashArquivo: () => "hash-1",
    cacheLer: async (h) => cache.get(h) ?? null,
    cacheGravar: async (h, c) => void cache.set(h, c),
    gravarCodigoUsado: vi.fn(async (codigo: string, pedidoId: string) => {
      if (!codigos.has(codigo)) codigos.set(codigo, pedidoId);
      return codigos.get(codigo)!;
    }),
    registrarTentativa: vi.fn(async () => 1),
    iaPaga: vi.fn(async () => ({ campos: camposBons, tokensEntrada: 1000, tokensSaida: 100 })),
    agora: () => AGORA,
    ...extra,
  };
  return p;
}

const fotoLegenda = (legenda: string) => ({
  tipoMidia: "image", mimetype: "image/jpeg", legenda,
});

describe("auditoria A/K — legenda nunca vira campo lido nem entra no cache", () => {
  it("A: foto qualquer + legenda fabricada não bate sem ler a imagem", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { ...camposBons, valor: 7, recebedor: "Outra Loja", chavePix: "99999999000199" },
        tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r = await processarComprovante(
      { entrada: fotoLegenda(LEGENDA_FABRICADA), contexto: ctxPix, pedido, tentativasAnteriores: 0 },
      p,
    );
    expect(p.iaPaga).toHaveBeenCalledTimes(1); // imagem foi lida de verdade
    expect(r.decisao).toBe("nao_bate_atendente");
    expect(r.campos?.valor).toBe(7); // valor da imagem, não o da legenda
    expect(r.campos?.chavePix).not.toContain("chefepizza");
  });

  it("A2: PDF real de R$ 1 agendado vence a legenda fabricada", async () => {
    const textoPdf = [
      "Comprovante Pix agendado",
      "Valor: R$ 1,00",
      "Recebedor: Outra Loja",
      "Data: 31/12/2026 00:55",
      "E2E: E99999999202612310055abcdef9999",
    ].join("\n");
    const p = portas({
      extratorTextoPdf: { extrair: async () => ({ texto: textoPdf, paginas: 1 }) },
    });
    const r = await processarComprovante(
      {
        entrada: {
          tipoMidia: "document", mimetype: "application/pdf",
          nomeArquivo: "comprovante.pdf", legenda: LEGENDA_FABRICADA,
        },
        contexto: ctxPix, pedido, tentativasAnteriores: 0,
      },
      p,
    );
    expect(r.decisao).toBe("nao_bate_atendente");
    expect(r.campos?.valor).toBe(1);
    expect(r.campos?.status).toBe("agendado");
  });

  it("K: cache guarda só leitura do arquivo; outro pedido não herda legenda", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { ...camposBons, valor: 7 }, tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r1 = await processarComprovante(
      { entrada: fotoLegenda(LEGENDA_FABRICADA), contexto: ctxPix, pedido, tentativasAnteriores: 0 },
      p,
    );
    const outroPedido = { ...pedido, pedidoId: "ped-2", clienteId: "cli-2" };
    const r2 = await processarComprovante(
      { entrada: fotoLegenda("comprovante"), contexto: ctxPix, pedido: outroPedido, tentativasAnteriores: 0 },
      p,
    );
    expect(r1.decisao).toBe("nao_bate_atendente");
    expect(r2.usouCache).toBe(true);
    expect(r2.campos?.valor).toBe(7); // leitura do arquivo, não os 52 da legenda
    // Reauditoria C: nao_bate NÃO grava código (não queima o do legítimo),
    // então o outro pedido também é nao_bate — não codigo_repetido.
    expect(r2.decisao).toBe("nao_bate_atendente");
    expect(p.gravarCodigoUsado).not.toHaveBeenCalled();
  });
});

describe("auditoria B/C — figurinha/vídeo/legenda fraca não pagam IA", () => {
  it("B: sticker webp, vídeo, áudio e documento com mimetype de foto = arquivo qualquer", () => {
    for (const entrada of [
      { tipoMidia: "sticker", mimetype: "image/webp", legenda: null },
      { tipoMidia: "stickerMessage", mimetype: "image/webp" },
      { tipoMidia: "video", mimetype: "image/jpeg" },
      { tipoMidia: "audio", mimetype: "image/png" },
      { tipoMidia: "document", mimetype: "image/jpeg", nomeArquivo: "foto.jpg" },
    ]) {
      const r = classificarEntrada(entrada, ctxPix);
      expect(r.tipo).toBe("arquivo_qualquer");
      expect(r.candidataIaPaga).toBe(false);
      expect(r.podeAbrir).toBe(false);
    }
  });

  it("B: figurinha com Pix pendente não baixa nem chama IA no fluxo", async () => {
    const p = portas();
    const r = await processarComprovante(
      {
        entrada: { tipoMidia: "sticker", mimetype: "image/webp" },
        contexto: ctxPix, pedido, tentativasAnteriores: 0,
      },
      p,
    );
    expect(r.decisao).toBe("sem_leitura");
    expect(p.baixarArquivo).not.toHaveBeenCalled();
    expect(p.iaPaga).not.toHaveBeenCalled();
  });

  it("C: 'vou pagar no pix depois' é foto comum; 'paguei o pix' é comprovante", () => {
    expect(
      classificarEntrada(fotoLegenda("olha a pizza! vou pagar no pix depois"), ctxPix).tipo,
    ).toBe("foto_comum");
    expect(
      classificarEntrada(fotoLegenda("qual a chave pix de voces?"), ctxPix).tipo,
    ).toBe("foto_comum");
    expect(classificarEntrada(fotoLegenda("paguei o pix"), ctxPix).tipo)
      .toBe("comprovante_provavel");
    expect(classificarEntrada(fotoLegenda("segue o comprovante"), ctxPix).tipo)
      .toBe("comprovante_provavel");
  });
});

describe("auditoria D — Pix cancelado/sem pedido encerra quieto", () => {
  it("D: cancelado depois da leitura grátis: sem pronto, sem mensagem, sem gravar código", async () => {
    let chamadas = 0;
    const textoPdf = [
      "Transferência realizada", "Valor: R$ 52,00",
      "Recebedor: Pizzaria Chefe da Pizza", "Chave Pix: 12.345.678/0001-90",
      "Data: 31/12/2026 00:55", "E2E: E12345678202612310055abcdef1234",
    ].join("\n");
    const p = portas({
      conferirPix: vi.fn(async () =>
        (++chamadas >= 2 ? "cancelado" : "pendente") as "pendente" | "cancelado"),
      extratorTextoPdf: { extrair: async () => ({ texto: textoPdf, paginas: 1 }) },
    });
    const r = await processarComprovante(
      {
        entrada: { tipoMidia: "document", mimetype: "application/pdf", nomeArquivo: "comprovante.pdf" },
        contexto: ctxPix, pedido, tentativasAnteriores: 0,
      },
      p,
    );
    expect(r.decisao).toBe("pix_cancelado");
    expect(r.mensagemCliente).toBeNull();
    expect(r.avisoAtendente).not.toContain("Confirmar no banco");
    expect(p.gravarCodigoUsado).not.toHaveBeenCalled();
  });

  it("D: cancelado antes da IA paga: IA não é chamada", async () => {
    let chamadas = 0;
    const p = portas({
      conferirPix: vi.fn(async () =>
        (++chamadas >= 2 ? "sem_pedido" : "pendente") as "pendente" | "sem_pedido"),
    });
    const r = await processarComprovante(
      { entrada: fotoLegenda("comprovante"), contexto: ctxPix, pedido, tentativasAnteriores: 0 },
      p,
    );
    expect(r.decisao).toBe("pix_cancelado");
    expect(r.mensagemCliente).toBeNull();
    expect(p.iaPaga).not.toHaveBeenCalled();
  });
});

describe("auditoria E — código repetido: E2E + código, normalizados e gravados", () => {
  it("E: E2E novo + código de autenticação já usado em outro pedido bloqueia", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: {
          ...camposBons,
          e2eId: "E11111111202612310055abcdef1111",
          codigoAutenticacao: "cod-repetido-1234", // caixa/pontuação da IA
        },
        tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    p.codigos.set("CODREPETIDO1234", "ped-outro");
    const r = await processarComprovante(
      { entrada: fotoLegenda("comprovante"), contexto: ctxPix, pedido, tentativasAnteriores: 0 },
      p,
    );
    expect(r.decisao).toBe("codigo_repetido");
    // Os DOIS foram conferidos/gravados, já normalizados.
    expect(p.gravarCodigoUsado).toHaveBeenCalledWith(
      "E11111111202612310055ABCDEF1111", "ped-1",
    );
    expect(p.gravarCodigoUsado).toHaveBeenCalledWith("CODREPETIDO1234", "ped-1");
  });

  it("uso é gravado: mesmo código em outro pedido depois bloqueia; tentativa registrada", async () => {
    const p = portas();
    const r1 = await processarComprovante(
      { entrada: fotoLegenda("comprovante"), contexto: ctxPix, pedido, tentativasAnteriores: 0 },
      p,
    );
    expect(r1.decisao).toBe("pronto_para_atendente");
    expect(p.registrarTentativa).toHaveBeenCalledWith("ped-1");
    expect([...p.codigos.values()]).toContain("ped-1");

    const outroPedido = { ...pedido, pedidoId: "ped-2", clienteId: "cli-2" };
    const r2 = await processarComprovante(
      { entrada: fotoLegenda("comprovante"), contexto: ctxPix, pedido: outroPedido, tentativasAnteriores: 0 },
      p,
    );
    expect(r2.decisao).toBe("codigo_repetido"); // mesmo arquivo/código, outro pedido
  });
});

describe("auditoria F — erro transitório de IA não envenena o cache", () => {
  it("F: IA falha, reenvio do mesmo arquivo rechama a IA e decide", async () => {
    let chamadasIa = 0;
    const p = portas({
      iaPaga: vi.fn(async () => {
        if (++chamadasIa === 1) throw new Error("timeout");
        return { campos: camposBons, tokensEntrada: 900, tokensSaida: 90 };
      }),
    });
    const entrada = {
      entrada: fotoLegenda("comprovante"), contexto: ctxPix, pedido, tentativasAnteriores: 0,
    };
    const r1 = await processarComprovante(entrada, p);
    expect(r1.decisao).toBe("erro_leitura_atendente");
    expect(p.cache.size).toBe(0); // erro não gravou
    const r2 = await processarComprovante(entrada, p);
    expect(r2.usouCache).toBe(false);
    expect(r2.decisao).toBe("pronto_para_atendente");
    expect(p.iaPaga).toHaveBeenCalledTimes(2);
  });
});

describe("auditoria G/H/I — comparação não diz 'bate' à toa", () => {
  const comparar = (campos: Partial<CamposComprovante>, pedidoExtra = {}) =>
    compararComPedido(
      { ...camposBons, ...campos },
      { ...pedido, ...pedidoExtra },
      { agoraIso: AGORA.toISOString() },
    );

  it("G: data 31/02 e hora 25:99 não batem (parse e comparação)", () => {
    const lido = extrairCamposDoTexto("Valor R$ 52,00 em 31/02/2026 25:99");
    expect(lido.dataPagamento).toBeNull();
    const c = comparar({ dataPagamento: "2026-02-31", horaPagamento: "25:99" });
    expect(c.dataHora).toBe("nao_bate");
    expect(c.tudoBate).toBe(false);
    expect(comparar({ horaPagamento: "25:99" }).tudoBate).toBe(false);
  });

  it("H: negação de status não vira concluído", () => {
    expect(extrairCamposDoTexto("pagamento nao concluido").status).not.toBe("concluido");
    expect(extrairCamposDoTexto("transferencia nao realizada").status).not.toBe("concluido");
    expect(extrairCamposDoTexto("pagamento não foi confirmado").status).not.toBe("concluido");
    expect(extrairCamposDoTexto("transferencia realizada").status).toBe("concluido");
  });

  it("I: chave aleatória UUID é comparada inteira", () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    const outra = "123e4567-e89b-12d3-a456-426614174999"; // mesmos dígitos-base, outra chave
    expect(comparar({ chavePix: outra }, { chavePixEsperada: uuid }).chave).toBe("nao_bate");
    expect(comparar({ chavePix: uuid.toUpperCase() }, { chavePixEsperada: uuid }).chave)
      .toBe("bate");
  });

  it("I: recebedor fraco ('Pizza') não bate; nome de verdade bate", () => {
    expect(comparar({ recebedor: "Pizza", chavePix: null }).recebedor).toBe("nao_bate");
    expect(comparar({ recebedor: "Pizza", chavePix: null }).tudoBate).toBe(false);
    expect(comparar({ recebedor: "Chefe da Pizza" }).recebedor).toBe("bate");
    expect(comparar({ recebedor: "Pizzaria Chefe da Pizza" }).recebedor).toBe("bate");
  });

  it("I: sem identificador bem-formado, tudoBate é falso", () => {
    const c = comparar({ e2eId: null, codigoAutenticacao: null });
    expect(c.identificador).toBe("nao_lido");
    expect(c.tudoBate).toBe(false);
    expect(comparar({ e2eId: "E123" }).tudoBate).toBe(false);
  });
});

describe("auditoria J + atendente no meio", () => {
  it("J: MP confirmado vence tentativas esgotadas e arquivo grande, quieto", async () => {
    const p = portas({ conferirPix: vi.fn(async () => "confirmado" as const) });
    const r = await processarComprovante(
      {
        entrada: { ...fotoLegenda("comprovante"), tamanhoBytes: 99 * 1024 * 1024 },
        contexto: ctxPix, pedido, tentativasAnteriores: 3,
      },
      p,
    );
    expect(r.decisao).toBe("ja_confirmado_mp");
    expect(r.mensagemCliente).toBeNull();
    expect(p.registrarTentativa).not.toHaveBeenCalled();
    expect(p.iaPaga).not.toHaveBeenCalled();
  });

  it("atendente assume no meio: antes da IA paga, robô cala e não gasta", async () => {
    const p = portas({ conferirAtendente: vi.fn(async () => true) });
    const r = await processarComprovante(
      { entrada: fotoLegenda("comprovante"), contexto: ctxPix, pedido, tentativasAnteriores: 0 },
      p,
    );
    expect(r.decisao).toBe("sem_leitura");
    expect(r.mensagemCliente).toBeNull();
    expect(p.iaPaga).not.toHaveBeenCalled();
  });
});
