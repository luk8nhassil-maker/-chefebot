import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { custoLeituraUsd, EventoComprovante, resumirMonitoramento } from "./monitoramento";
import { PainelDevComprovante } from "./PainelDevComprovante";

const ev = (extra: Partial<EventoComprovante>): EventoComprovante => ({
  tipo: "entrada", em: "2026-12-31T01:00:00-03:00", pedidoId: "ped-1", clienteId: "cli-1", ...extra,
});

describe("monitoramento ponta a ponta", () => {
  const eventos: EventoComprovante[] = [
    ev({ tipo: "entrada", entrada: "pdf_pix" }),
    ev({ tipo: "pix_pendente_conferido", detalhe: "antes:pendente" }),
    ev({ tipo: "leitura_gratis", detalhe: "faltou:status" }),
    ev({ tipo: "ia_paga", tokensEntrada: 1000, tokensSaida: 100, custoUsd: 0.0015, duracaoMs: 800 }),
    ev({ tipo: "campos_comparacao", detalhe: "valor bate" }),
    ev({ tipo: "confirmacao_mercado_pago" }),
    ev({ tipo: "decisao", detalhe: "ja_confirmado_mp" }),
    ev({ tipo: "entrada", entrada: "foto_comum", pedidoId: "ped-2", clienteId: "cli-2" }),
    ev({ tipo: "duplicado", pedidoId: "ped-2", clienteId: "cli-2" }),
    ev({ tipo: "ia_paga", pedidoId: "ped-2", clienteId: "cli-2", tokensEntrada: 5000, tokensSaida: 500, custoUsd: 0.09, duracaoMs: 1200 }),
    // Outro dia: não entra nos totais do dia.
    ev({ tipo: "ia_paga", em: "2026-12-30T01:00:00-03:00", custoUsd: 5 }),
  ];

  it("totais do dia/pedido/cliente, custo, tokens, tempo e alertas", () => {
    const r = resumirMonitoramento(eventos, {
      dia: "2026-12-31", alertaCustoUsdDia: 0.05, alertaCustoUsdPorLeitura: 0.02,
    });
    expect(r.totaisDia.entradas).toBe(2);
    expect(r.totaisDia.leiturasPagas).toBe(2);
    expect(r.totaisDia.custoUsd).toBeCloseTo(0.0915);
    expect(r.totaisDia.tokensEntrada).toBe(6000);
    expect(r.totaisDia.tempoMedioIaMs).toBe(1000);
    expect(r.totaisDia.duplicados).toBe(1);
    expect(r.totaisDia.confirmadosMercadoPago).toBe(1);
    expect(r.porPedido["ped-2"].custoUsd).toBeCloseTo(0.09);
    expect(r.porCliente["cli-1"].leiturasGratis).toBe(1);
    expect(r.alertas.join(" ")).toContain("passou do limite");
    expect(r.alertas.join(" ")).toContain("Leitura paga cara");
  });

  it("custo por leitura a partir de tokens e preços", () => {
    expect(custoLeituraUsd(1000, 100, 0.001, 0.005)).toBe(0.0015);
  });

  it("painel Dev escuro forte legível renderiza totais, alertas e eventos", () => {
    const r = resumirMonitoramento(eventos, {
      dia: "2026-12-31", alertaCustoUsdDia: 0.05, alertaCustoUsdPorLeitura: 0.02,
    });
    const html = renderToString(<PainelDevComprovante resumo={r} />);
    expect(html).toContain("#0a0e13"); // fundo escuro
    expect(html).toContain("Comprovantes — monitoramento Dev");
    expect(html).toContain("IA paga");
    expect(html).toContain("Confirmado: Mercado Pago");
    expect(html).toContain("Duplicado");
    expect(html).toContain("US$ 0.0915");
    expect(html).not.toContain("#fff"); // nada de card branco fraco
  });
});
