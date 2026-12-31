import { describe, expect, it, vi } from "vitest";
import { compararComPedido } from "./comparar";
import { PortasComprovante, processarComprovante } from "./fluxo";
import { camposFaltantes, camposSuficientes } from "./leituraLocal";
import { CamposComprovante, PedidoPixEsperado } from "./tipos";

// Regressões da reauditoria de 2026-12-31 (furos novos A–D, das mesmas
// classes da auditoria). Cada teste afirma o comportamento CORRIGIDO.

const AGORA = new Date("2026-12-31T01:00:00-03:00");
const pedido: PedidoPixEsperado = {
  pedidoId: "ped-1", clienteId: "cli-1", valorEsperado: 52,
  chavePixEsperada: "12.345.678/0001-90", recebedorEsperado: "Pizzaria Chefe da Pizza",
  criadoEmIso: "2026-12-31T00:50:00-03:00",
};
const ctxPix = { pixPendente: true, atendenteAssumiu: false, lojaFechada: false };
const foto = { tipoMidia: "image", mimetype: "image/jpeg", legenda: "comprovante" };

const camposBons: CamposComprovante = {
  valor: 52, chavePix: "12345678000190", recebedor: "Pizzaria Chefe da Pizza",
  dataPagamento: "2026-12-31", horaPagamento: "00:55",
  e2eId: "E12345678202612310055abcdef1234", codigoAutenticacao: null, status: "concluido",
};

function portas(extra: Partial<PortasComprovante> = {}) {
  const cache = new Map<string, CamposComprovante>();
  const codigos = new Map<string, string>();
  const tentativas = new Map<string, number>();
  const p: PortasComprovante & {
    cache: typeof cache; codigos: typeof codigos; tentativas: typeof tentativas;
  } = {
    cache, codigos, tentativas,
    conferirPix: vi.fn(async () => "pendente" as const),
    baixarArquivo: vi.fn(async () => new Uint8Array([1, 2, 3])),
    hashArquivo: () => "hash-1",
    cacheLer: async (h) => cache.get(h) ?? null,
    cacheGravar: async (h, c) => void cache.set(h, c),
    gravarCodigoUsado: vi.fn(async (codigo: string, pedidoId: string) => {
      if (!codigos.has(codigo)) codigos.set(codigo, pedidoId);
      return codigos.get(codigo)!;
    }),
    // Incremento "atômico": corpo roda sem await no meio, como um INCR.
    registrarTentativa: vi.fn(async (pedidoId: string) => {
      const total = (tentativas.get(pedidoId) ?? 0) + 1;
      tentativas.set(pedidoId, total);
      return total;
    }),
    iaPaga: vi.fn(async () => ({ campos: camposBons, tokensEntrada: 1000, tokensSaida: 100 })),
    agora: () => AGORA,
    ...extra,
  };
  return p;
}

const rodar = (p: PortasComprovante, extra: object = {}) =>
  processarComprovante(
    { entrada: foto, contexto: ctxPix, pedido, tentativasAnteriores: 0, ...extra }, p,
  );

describe("reauditoria A — hora ausente não inventa meio-dia", () => {
  it("A: sem hora, dataHora é nao_lido e tudoBate é falso (sonda N1)", () => {
    const pedidoMeioDia = { ...pedido, criadoEmIso: "2026-12-31T11:50:00-03:00" };
    const semHora = { ...camposBons, horaPagamento: null };
    const c = compararComPedido(semHora, pedidoMeioDia, {
      agoraIso: "2026-12-31T13:00:00-03:00",
    });
    expect(c.dataHora).toBe("nao_lido");
    expect(c.tudoBate).toBe(false);
    expect(camposSuficientes(semHora)).toBe(false);
    expect(camposFaltantes(semHora)).toContain("hora");
    expect(camposSuficientes(camposBons)).toBe(true);
  });

  it("A: fluxo com IA sem hora cai no atendente, sem gravar código", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { ...camposBons, horaPagamento: null },
        tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r = await rodar(p);
    expect(r.decisao).toBe("nao_bate_atendente");
    expect(r.comparacao?.dataHora).toBe("nao_lido");
    expect(p.gravarCodigoUsado).not.toHaveBeenCalled();
  });

  it("A: leitura grátis completa menos a hora tenta completar na IA uma vez", async () => {
    const textoPdf = [
      "Comprovante Pix — transferência realizada",
      "Valor: R$ 52,00",
      "Recebedor: Pizzaria Chefe da Pizza",
      "Chave Pix: 12.345.678/0001-90",
      "Data: 31/12/2026",
      "E2E: E12345678202612310055abcdef1234",
    ].join("\n");
    const p = portas({
      extratorTextoPdf: { extrair: async () => ({ texto: textoPdf, paginas: 1 }) },
      iaPaga: vi.fn(async () => ({
        campos: { horaPagamento: "00:55" }, tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r = await processarComprovante(
      {
        entrada: { tipoMidia: "document", mimetype: "application/pdf", nomeArquivo: "comprovante.pdf" },
        contexto: ctxPix, pedido, tentativasAnteriores: 0,
      },
      p,
    );
    expect(p.iaPaga).toHaveBeenCalledTimes(1);
    expect(r.decisao).toBe("pronto_para_atendente");
  });
});

describe("reauditoria B — IA vazia não envenena o cache", () => {
  it("B: IA devolve {} sem lançar; reenvio rechama a IA e decide (sonda N2)", async () => {
    let chamadasIa = 0;
    const p = portas({
      iaPaga: vi.fn(async () => {
        if (++chamadasIa === 1) return { campos: {}, tokensEntrada: 900, tokensSaida: 10 };
        return { campos: camposBons, tokensEntrada: 900, tokensSaida: 90 };
      }),
    });
    const r1 = await rodar(p);
    expect(r1.decisao).toBe("erro_leitura_atendente");
    expect(p.cache.size).toBe(0); // vazio não gravou
    const r2 = await rodar(p);
    expect(r2.usouCache).toBe(false);
    expect(r2.decisao).toBe("pronto_para_atendente");
    expect(p.iaPaga).toHaveBeenCalledTimes(2);
  });

  it("B: IA só com nulos/status desconhecido também é vazia; parcial grátis não salva o cache", async () => {
    const p = portas({
      extratorTextoPdf: {
        extrair: async () => ({ texto: "Valor: R$ 52,00", paginas: 1 }),
      },
      iaPaga: vi.fn(async () => ({
        campos: { valor: null, e2eId: null, status: "desconhecido" as const },
        tokensEntrada: 900, tokensSaida: 10,
      })),
    });
    const r = await processarComprovante(
      {
        entrada: { tipoMidia: "document", mimetype: "application/pdf", nomeArquivo: "comprovante.pdf" },
        contexto: ctxPix, pedido, tentativasAnteriores: 0,
      },
      p,
    );
    expect(r.decisao).toBe("erro_leitura_atendente");
    expect(r.campos?.valor).toBe(52); // parcial grátis fica no resultado
    expect(p.cache.size).toBe(0);
  });

  it("B: IA com NaN/string vazia também é vazia e não grava cache", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { valor: Number.NaN, chavePix: "  ", recebedor: "" },
        tokensEntrada: 900, tokensSaida: 10,
      })),
    });
    const r = await rodar(p);
    expect(r.decisao).toBe("erro_leitura_atendente");
    expect(p.cache.size).toBe(0);
  });

  it("B: lido e reprovado continua no cache (não repaga o mesmo arquivo)", async () => {
    const p = portas({
      iaPaga: vi.fn(async () => ({
        campos: { ...camposBons, valor: 1 }, tokensEntrada: 900, tokensSaida: 90,
      })),
    });
    const r1 = await rodar(p);
    const r2 = await rodar(p);
    expect(r1.decisao).toBe("nao_bate_atendente");
    expect(r2.usouCache).toBe(true);
    expect(p.iaPaga).toHaveBeenCalledTimes(1);
  });
});

describe("reauditoria C — nao_bate não queima o código do legítimo", () => {
  it("C: atacante manda primeiro e não bate; legítimo depois passa (sonda N3)", async () => {
    const p = portas();
    const atacante = { ...pedido, pedidoId: "ped-atacante", clienteId: "cli-x", valorEsperado: 999 };
    const r1 = await rodar(p, { pedido: atacante });
    expect(r1.decisao).toBe("nao_bate_atendente");
    expect(p.gravarCodigoUsado).not.toHaveBeenCalled();
    expect(p.codigos.size).toBe(0);

    const r2 = await rodar(p); // legítimo, mesmo comprovante batendo tudo
    expect(r2.decisao).toBe("pronto_para_atendente");
    expect([...p.codigos.values()]).toEqual(["ped-1"]);

    const terceiro = { ...pedido, pedidoId: "ped-3", clienteId: "cli-3" };
    const r3 = await rodar(p, { pedido: terceiro });
    expect(r3.decisao).toBe("codigo_repetido"); // agora sim: dono é o legítimo
  });
});

describe("reauditoria D — tentativas reivindicadas atomicamente", () => {
  it("D: rajada de 6 paralelas com retrato 0 paga no máximo o limite (sonda N4)", async () => {
    let n = 0;
    const p = portas({
      baixarArquivo: vi.fn(async () => new Uint8Array([++n])),
      hashArquivo: (bytes: Uint8Array) => `hash-${bytes[0]}`,
    });
    const resultados = await Promise.all(
      Array.from({ length: 6 }, () => rodar(p)),
    );
    const decisoes = resultados.map((r) => r.decisao).sort();
    expect(decisoes).toEqual([
      "pronto_para_atendente", "pronto_para_atendente", "pronto_para_atendente",
      "tentativas_esgotadas", "tentativas_esgotadas", "tentativas_esgotadas",
    ]);
    expect(p.iaPaga).toHaveBeenCalledTimes(3); // teto de 3, mesmo em rajada
    expect(p.tentativas.get("ped-1")).toBe(6); // todas reivindicaram vaga
  });

  it("D: retrato velho não fura: total reivindicado acima do limite barra sem baixar/pagar", async () => {
    const p = portas({ registrarTentativa: vi.fn(async () => 4) });
    const r = await rodar(p); // tentativasAnteriores: 0, mas o total real é 4
    expect(r.decisao).toBe("tentativas_esgotadas");
    expect(p.baixarArquivo).not.toHaveBeenCalled();
    expect(p.iaPaga).not.toHaveBeenCalled();
  });
});
