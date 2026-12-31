import { describe, expect, it, vi } from "vitest";
import { confirmarPrimeiroGanha, PortasComprovante, processarComprovante } from "./fluxo";
import { extrairCamposDoTexto } from "./leituraLocal";
import { CamposComprovante, PedidoPixEsperado } from "./tipos";

const AGORA = new Date("2026-12-31T01:00:00-03:00");
const pedido: PedidoPixEsperado = {
  pedidoId: "ped-1", clienteId: "cli-1", valorEsperado: 52,
  chavePixEsperada: "12.345.678/0001-90", recebedorEsperado: "Pizzaria Chefe da Pizza",
  criadoEmIso: "2026-12-31T00:50:00-03:00",
};
const ctxPix = { pixPendente: true, atendenteAssumiu: false, lojaFechada: false };
const foto = { tipoMidia: "image", mimetype: "image/jpeg", legenda: "comprovante pix" };

const camposBons: CamposComprovante = {
  valor: 52, chavePix: "12345678000190", recebedor: "Pizzaria Chefe da Pizza",
  dataPagamento: "2026-12-31", horaPagamento: "00:55",
  e2eId: "E12345678202612310055abcdef1234", codigoAutenticacao: null, status: "concluido",
};

function portas(extra: Partial<PortasComprovante> = {}): PortasComprovante & {
  cache: Map<string, CamposComprovante>;
} {
  const cache = new Map<string, CamposComprovante>();
  return {
    cache,
    conferirPix: vi.fn(async () => "pendente" as const),
    baixarArquivo: vi.fn(async () => new Uint8Array([1, 2, 3])),
    hashArquivo: () => "hash-1",
    cacheLer: async (h) => cache.get(h) ?? null,
    cacheGravar: async (h, c) => void cache.set(h, c),
    gravarCodigoUsado: vi.fn(async (_codigo: string, pedidoId: string) => pedidoId),
    registrarTentativa: vi.fn(async () => 1),
    iaPaga: vi.fn(async () => ({ campos: camposBons, tokensEntrada: 1000, tokensSaida: 100 })),
    agora: () => AGORA,
    ...extra,
  };
}

const rodar = (p: PortasComprovante, extra: object = {}) =>
  processarComprovante(
    { entrada: foto, contexto: ctxPix, pedido, tentativasAnteriores: 0, ...extra }, p,
  );

describe("fluxo seguro", () => {
  it("campos batem: NÃO aprova sozinho, entrega p/ atendente confirmar no banco", async () => {
    const p = portas();
    const r = await rodar(p);
    expect(r.decisao).toBe("pronto_para_atendente");
    expect(r.mensagemCliente).not.toMatch(/confirmado/i);
    expect(r.avisoAtendente).toContain("Confirmar no banco");
    expect(r.usouIaPaga).toBe(true);
    expect(r.custoUsd).toBeGreaterThan(0);
    expect(r.eventos.map((e) => e.tipo)).toContain("ia_paga");
  });

  it("MP já confirmou antes: acabou, sem baixar, sem IA, sem mensagem dupla", async () => {
    const p = portas({ conferirPix: vi.fn(async () => "confirmado" as const) });
    const r = await rodar(p);
    expect(r.decisao).toBe("ja_confirmado_mp");
    expect(r.mensagemCliente).toBeNull();
    expect(p.baixarArquivo).not.toHaveBeenCalled();
    expect(p.iaPaga).not.toHaveBeenCalled();
  });

  it("MP confirma depois da leitura: cancela decisão, sem mensagem dupla", async () => {
    let chamadas = 0;
    const p = portas({
      conferirPix: vi.fn(async () => (++chamadas >= 3 ? "confirmado" : "pendente") as "pendente" | "confirmado"),
    });
    const r = await rodar(p);
    expect(r.decisao).toBe("ja_confirmado_mp");
    expect(r.mensagemCliente).toBeNull();
  });

  it("leitura grátis do PDF suficiente: IA paga não é chamada; PDF não aprova sozinho", async () => {
    const textoPdf = [
      "Comprovante Pix — transferência realizada",
      "Valor: R$ 52,00",
      "Recebedor: Pizzaria Chefe da Pizza",
      "Chave Pix: 12.345.678/0001-90",
      "Data: 31/12/2026 00:55",
      "E2E: E12345678202612310055abcdef1234",
    ].join("\n");
    const p = portas({
      extratorTextoPdf: { extrair: async () => ({ texto: textoPdf, paginas: 1 }) },
    });
    const r = await processarComprovante(
      {
        entrada: { tipoMidia: "document", mimetype: "application/pdf", nomeArquivo: "comprovante.pdf" },
        contexto: ctxPix, pedido, tentativasAnteriores: 0,
      },
      p,
    );
    expect(p.iaPaga).not.toHaveBeenCalled();
    expect(r.decisao).toBe("pronto_para_atendente");
    expect(r.comparacao?.tudoBate).toBe(true);
  });

  it("mesmo arquivo = uma leitura só, inclusive reprovado (cache por hash)", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { ...camposBons, valor: 10 }, tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r1 = await rodar(p);
    const r2 = await rodar(p);
    expect(r1.decisao).toBe("nao_bate_atendente");
    expect(r2.usouCache).toBe(true);
    expect(r2.usouIaPaga).toBe(false);
    expect(r2.custoUsd).toBe(0);
    expect(p.iaPaga).toHaveBeenCalledTimes(1);
  });

  it("código repetido em outro pedido bloqueia", async () => {
    const p = portas({ gravarCodigoUsado: vi.fn(async () => "ped-outro") });
    const r = await rodar(p);
    expect(r.decisao).toBe("codigo_repetido");
    expect(r.comparacao?.alertas).toContain("duplicado");
  });

  it("agendado não bate e gera alerta", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { ...camposBons, status: "agendado" as const },
        tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r = await rodar(p);
    expect(r.decisao).toBe("nao_bate_atendente");
    expect(r.comparacao?.alertas).toContain("agendado");
  });

  it("valor/chave divergentes = suspeita de falso", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { ...camposBons, valor: 1, chavePix: "99999999000199" },
        tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r = await rodar(p);
    expect(r.comparacao?.alertas).toContain("suspeita_falso");
  });

  it("limites: tamanho, resolução, páginas e tentativas caem p/ atendente sem IA", async () => {
    const p = portas();
    expect((await rodar(p, { entrada: { ...foto, tamanhoBytes: 99 * 1024 * 1024 } })).decisao)
      .toBe("arquivo_recusado");
    expect((await rodar(p, { entrada: { ...foto, larguraPx: 8000 } })).decisao)
      .toBe("arquivo_recusado");
    expect((await rodar(p, { tentativasAnteriores: 3 })).decisao).toBe("tentativas_esgotadas");
    expect(p.iaPaga).not.toHaveBeenCalled();
  });

  it("atendente assumiu / sem Pix pendente / foto comum: sem leitura, sem gasto", async () => {
    const p = portas();
    const r1 = await rodar(p, { contexto: { ...ctxPix, atendenteAssumiu: true } });
    expect(r1.decisao).toBe("sem_leitura");
    expect(r1.mensagemCliente).toBeNull();
    const r2 = await rodar(p, { contexto: { ...ctxPix, pixPendente: false } });
    expect(r2.decisao).toBe("sem_leitura");
    const r3 = await rodar(p, {
      entrada: { tipoMidia: "image", mimetype: "image/jpeg", legenda: "olha a pizza" },
    });
    expect(r3.classificacao.tipo).toBe("foto_comum");
    expect(p.baixarArquivo).not.toHaveBeenCalled();
    expect(p.iaPaga).not.toHaveBeenCalled();
  });

  it("quem confirmar primeiro ganha: segundo não confirma nem avisa", async () => {
    const confirmados = new Set<string>();
    const porta = {
      tentarConfirmar: async (id: string) => {
        if (confirmados.has(id)) return false;
        confirmados.add(id);
        return true;
      },
    };
    const mp = await confirmarPrimeiroGanha(porta, "ped-1", "mercado_pago");
    const manual = await confirmarPrimeiroGanha(porta, "ped-1", "manual_atendente");
    expect(mp).toEqual({ ganhou: true, deveAvisarCliente: true });
    expect(manual).toEqual({ ganhou: false, deveAvisarCliente: false });
  });
});

describe("leitura local grátis (parse de texto)", () => {
  it("extrai valor/chave/recebedor/data/hora/E2E/status", () => {
    const c = extrairCamposDoTexto(
      "Pix agendado\nValor R$ 1.234,56\nRecebedor: Pizzaria Chefe\nChave Pix: loja@exemplo.com\n31/12/2026 às 00:55",
    );
    expect(c.valor).toBe(1234.56);
    expect(c.chavePix).toBe("loja@exemplo.com");
    expect(c.dataPagamento).toBe("2026-12-31");
    expect(c.horaPagamento).toBe("00:55");
    expect(c.status).toBe("agendado");
  });
});
