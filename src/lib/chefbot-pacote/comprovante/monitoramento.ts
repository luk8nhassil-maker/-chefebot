import { TipoEntrada } from "./tipos";

// Painel Dev — monitoramento ponta a ponta do comprovante.
// Modelo de eventos (registro) + agregação pura. A integração grava os
// eventos onde quiser (Redis/DB); aqui só o formato e as contas.

export type TipoEventoComprovante =
  | "entrada" // foto/PDF/arquivo/visualização única chegou
  | "pix_pendente_conferido" // antes/depois da leitura
  | "atendente_assumiu" // robô quieto por atendente
  | "leitura_gratis" // texto do PDF / OCR local / legenda
  | "ia_paga" // leitura paga com tokens/custo/tempo
  | "cache" // mesmo arquivo, leitura reaproveitada (sem novo gasto)
  | "campos_comparacao" // campos lidos x pedido
  | "duplicado"
  | "suspeita_falso"
  | "agendado"
  | "confirmacao_mercado_pago"
  | "confirmacao_manual_atendente"
  | "decisao"
  | "mensagem_enviada"
  | "erro"
  | "alerta";

export interface EventoComprovante {
  tipo: TipoEventoComprovante;
  /** ISO com fuso. */
  em: string;
  pedidoId?: string | null;
  clienteId?: string | null;
  entrada?: TipoEntrada | null;
  detalhe?: string | null;
  /** Só leitura paga/grátis. */
  tokensEntrada?: number | null;
  tokensSaida?: number | null;
  custoUsd?: number | null;
  duracaoMs?: number | null;
  /** Hash do arquivo (nunca o arquivo/base64). */
  hashArquivo?: string | null;
}

export interface TotaisComprovante {
  entradas: number;
  leiturasGratis: number;
  leiturasPagas: number;
  cacheAcertos: number;
  tokensEntrada: number;
  tokensSaida: number;
  custoUsd: number;
  tempoMedioIaMs: number | null;
  duplicados: number;
  suspeitasFalso: number;
  agendados: number;
  confirmadosMercadoPago: number;
  confirmadosManual: number;
  erros: number;
  alertas: number;
}

export interface ResumoMonitoramento {
  dia: string; // AAAA-MM-DD (America/Sao_Paulo)
  totaisDia: TotaisComprovante;
  porPedido: Record<string, TotaisComprovante>;
  porCliente: Record<string, TotaisComprovante>;
  /** Alertas legíveis p/ painel (limite de custo, erro repetido etc.). */
  alertas: string[];
  /** Últimos eventos, mais novo primeiro. */
  recentes: EventoComprovante[];
}

function totaisVazios(): TotaisComprovante {
  return {
    entradas: 0, leiturasGratis: 0, leiturasPagas: 0, cacheAcertos: 0,
    tokensEntrada: 0, tokensSaida: 0, custoUsd: 0, tempoMedioIaMs: null,
    duplicados: 0, suspeitasFalso: 0, agendados: 0,
    confirmadosMercadoPago: 0, confirmadosManual: 0, erros: 0, alertas: 0,
  };
}

function diaSaoPaulo(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(iso));
}

function somar(t: TotaisComprovante, e: EventoComprovante, temposIa: number[]): void {
  switch (e.tipo) {
    case "entrada": t.entradas++; break;
    case "leitura_gratis": t.leiturasGratis++; break;
    case "ia_paga":
      t.leiturasPagas++;
      t.tokensEntrada += e.tokensEntrada ?? 0;
      t.tokensSaida += e.tokensSaida ?? 0;
      t.custoUsd += e.custoUsd ?? 0;
      if (e.duracaoMs != null) temposIa.push(e.duracaoMs);
      break;
    case "cache": t.cacheAcertos++; break;
    case "duplicado": t.duplicados++; break;
    case "suspeita_falso": t.suspeitasFalso++; break;
    case "agendado": t.agendados++; break;
    case "confirmacao_mercado_pago": t.confirmadosMercadoPago++; break;
    case "confirmacao_manual_atendente": t.confirmadosManual++; break;
    case "erro": t.erros++; break;
    case "alerta": t.alertas++; break;
    default: break;
  }
}

export function resumirMonitoramento(
  eventos: EventoComprovante[],
  opcoes: { dia: string; alertaCustoUsdDia: number; alertaCustoUsdPorLeitura: number; recentesMax?: number },
): ResumoMonitoramento {
  const doDia = eventos.filter((e) => diaSaoPaulo(e.em) === opcoes.dia);
  const totaisDia = totaisVazios();
  const temposDia: number[] = [];
  const porPedido: Record<string, TotaisComprovante> = {};
  const porCliente: Record<string, TotaisComprovante> = {};
  const temposPedido = new Map<string, number[]>();
  const temposCliente = new Map<string, number[]>();
  const alertas: string[] = [];

  for (const e of doDia) {
    somar(totaisDia, e, temposDia);
    if (e.pedidoId) {
      porPedido[e.pedidoId] ??= totaisVazios();
      temposPedido.set(e.pedidoId, temposPedido.get(e.pedidoId) ?? []);
      somar(porPedido[e.pedidoId], e, temposPedido.get(e.pedidoId)!);
    }
    if (e.clienteId) {
      porCliente[e.clienteId] ??= totaisVazios();
      temposCliente.set(e.clienteId, temposCliente.get(e.clienteId) ?? []);
      somar(porCliente[e.clienteId], e, temposCliente.get(e.clienteId)!);
    }
    if (e.tipo === "ia_paga" && (e.custoUsd ?? 0) > opcoes.alertaCustoUsdPorLeitura) {
      alertas.push(
        `Leitura paga cara: US$ ${(e.custoUsd ?? 0).toFixed(4)} no pedido ${e.pedidoId ?? "?"}.`,
      );
    }
    if (e.tipo === "alerta" && e.detalhe) alertas.push(e.detalhe);
  }

  const media = (xs: number[]) =>
    xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  totaisDia.tempoMedioIaMs = media(temposDia);
  totaisDia.custoUsd = Number(totaisDia.custoUsd.toFixed(6));
  for (const [id, t] of Object.entries(porPedido)) {
    t.tempoMedioIaMs = media(temposPedido.get(id) ?? []);
    t.custoUsd = Number(t.custoUsd.toFixed(6));
  }
  for (const [id, t] of Object.entries(porCliente)) {
    t.tempoMedioIaMs = media(temposCliente.get(id) ?? []);
    t.custoUsd = Number(t.custoUsd.toFixed(6));
  }

  if (totaisDia.custoUsd > opcoes.alertaCustoUsdDia) {
    alertas.unshift(
      `Custo do dia passou do limite: US$ ${totaisDia.custoUsd.toFixed(4)} (limite US$ ${opcoes.alertaCustoUsdDia.toFixed(2)}).`,
    );
  }
  if (totaisDia.erros >= 3) alertas.push(`${totaisDia.erros} erros de leitura hoje — conferir.`);

  const recentes = [...doDia]
    .sort((a, b) => b.em.localeCompare(a.em))
    .slice(0, opcoes.recentesMax ?? 50);

  return { dia: opcoes.dia, totaisDia, porPedido, porCliente, alertas, recentes };
}

export function custoLeituraUsd(
  tokensEntrada: number,
  tokensSaida: number,
  precoPorMilEntrada: number,
  precoPorMilSaida: number,
): number {
  return Number(
    ((tokensEntrada / 1000) * precoPorMilEntrada +
      (tokensSaida / 1000) * precoPorMilSaida).toFixed(6),
  );
}
