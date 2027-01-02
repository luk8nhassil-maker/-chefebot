import type { PainelPixDashboard } from "./pixDashboardMetricas";

// Traduz as contas do Pix em palavras comuns. Função pura, sem I/O.
// Esta tela é histórico: ela não sabe se o Pix está no ar agora, então
// nunca dá veredito verde, só informa.

const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** 800 → "menos de 1 segundo"; 95000 → "1 minuto e 35 segundos"; 600000 → "10 minutos". */
export function duracao(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 1) return "menos de 1 segundo";
  if (s < 60) return plural(s, "segundo", "segundos");
  const min = Math.floor(s / 60);
  const resto = s % 60;
  if (min < 60) return plural(min, "minuto", "minutos") + (min < 10 && resto ? ` e ${plural(resto, "segundo", "segundos")}` : "");
  const h = Math.floor(min / 60);
  return plural(h, "hora", "horas") + (min % 60 ? ` e ${plural(min % 60, "minuto", "minutos")}` : "");
}

type Numero = { nome: string; valor: number; texto: string; perda?: boolean };

const ORIGEM: Record<string, { nome: string; texto: string }> = {
  webhook: { nome: "Na hora, sozinho", texto: "O Mercado Pago avisou o sistema" },
  conciliador_mercadopago: { nome: "Pela conferência, sozinho", texto: "O sistema foi perguntar ao Mercado Pago e achou o pagamento" },
  manual: { nome: "Na mão, pela equipe", texto: "Alguém da loja tocou em confirmar" },
  comprovante: { nome: "Pelo comprovante", texto: "O cliente mandou o comprovante" },
};
const SERIE: Record<string, string> = {
  sentinela_confirmou: "Pagamentos que a conferência achou",
  sentinela_bloqueio_cooldown: "Esperou porque tinha acabado de conferir",
  sentinela_bloqueio_rate_limit: "Esperou porque o Mercado Pago pediu",
  sentinela_bloqueio_proxima_consulta: "Esperou a hora certa de conferir",
  sentinela_bloqueio_lock: "Esperou porque outra conferência já estava fazendo",
};

export function resumirPix(d: PainelPixDashboard) {
  const r = d.resumo;
  const cancelados = Math.max(0, r.encontrados - r.confirmados - r.pendentes - r.expirados);
  const situacao: Numero[] = [
    { nome: "Pagos", valor: r.confirmados, texto: "O dinheiro foi confirmado" },
    { nome: "Esperando pagar", valor: r.pendentes, texto: "O cliente ainda está no prazo de 45 minutos" },
    { nome: "Passaram do prazo", valor: r.expirados, texto: "O cliente não pagou em 45 minutos" },
    { nome: "Cancelados", valor: cancelados, texto: "O pedido foi cancelado sem pagar", perda: cancelados > 0 },
  ];
  const origem: Numero[] = Object.entries(d.origem)
    .filter(([k, v]) => k !== "identificadasPeloSentinelaUltimos30Dias" && v > 0)
    .map(([k, valor]) => ({ valor, ...(ORIGEM[k] ?? { nome: "De outro jeito", texto: "O sistema não guardou quem confirmou" }) }))
    .sort((a, b) => b.valor - a.valor);

  const l = d.latencia;
  const e = d.eficiencia;
  const ultima = d.saude.ultimaConfirmacaoAutomatica?.ts ?? null;
  return {
    titulo: r.encontrados === 0 ? "Nenhum Pix na lista de pedidos" : `${r.confirmados.toLocaleString("pt-BR")} de ${plural(r.encontrados, "Pix foi pago", "Pix foram pagos")}`,
    frase: r.pendentes > 0 ? `${plural(r.pendentes, "cliente ainda está", "clientes ainda estão")} no prazo para pagar.` : null,
    situacao,
    origem,
    tempo: l.amostras > 0 && l.p50Ms !== null && l.p95Ms !== null
      ? {
          metade: duracao(l.p50Ms),
          quaseTodos: duracao(l.p95Ms),
          amostras: l.amostras,
          faixas: [
            { nome: "Até 5 s", valor: l.faixas.ate5s },
            { nome: "5 a 10 s", valor: l.faixas.de5a10s },
            { nome: "10 a 30 s", valor: l.faixas.de10a30s },
            { nome: "30 s a 2 min", valor: l.faixas.de30sa2min },
            { nome: "Mais de 2 min", valor: l.faixas.acimaDe2min },
          ],
        }
      : null,
    ultimaPelaConferencia: ultima,
    conferencias: [
      { nome: "Perguntas ao Mercado Pago", valor: e.consultasRealizadas, texto: "O sistema perguntou se o cliente pagou" },
      { nome: "Perguntas poupadas", valor: e.consultasEvitadas + e.consultasCoalescidas, texto: "Não precisou perguntar de novo" },
      { nome: "Avisos repetidos ou velhos", valor: e.mensagensAntigasIgnoradas + e.mensagensDuplicadasIgnoradas, texto: "O sistema ignorou, como deve ser" },
    ] as Numero[],
    tropecos: [
      { nome: "Mercado Pago demorou", valor: d.saude.timeout, texto: "Não respondeu a tempo" },
      { nome: "Mercado Pago pediu para esperar", valor: d.saude.rateLimited, texto: "Foram perguntas demais em pouco tempo" },
      { nome: "Conferências retomadas", valor: d.saude.locksRecuperados, texto: "Uma travou e outra continuou" },
    ] as Numero[],
    ultimos30Dias: d.series.map((s) => ({
      nome: SERIE[s.nome] ?? "Outro registro do sistema",
      dia: s.horas.reduce((t, p) => t + p.valor, 0),
      mes: s.dias.reduce((t, p) => t + p.valor, 0),
    })),
  };
}
