import { expect, it } from "vitest";
import { resumirJornada, type Evento, type RespostaJornada } from "./resumoJornadaCliente";

const T = Date.UTC(2027, 0, 1, 22);
let n = 0;
const ev = (sessionId: string, min: number, type: Evento["type"], context: Evento["context"] = {}): Evento => ({ eventId: `e${n++}`, sessionId, type, occurredAtMs: T + min * 60_000, context });
const falha = (s: string, min: number) => ev(s, min, "action_result", { outcome: "failure", failureCode: "network_error" });
const resposta = (events: Evento[], costume: Partial<RespostaJornada["purchaseTiming"]> = {}): RespostaJornada => ({
  periodoDias: 30, timeline: { events, truncated: false },
  summary: { searches: 1, productViews: 2, totalEngagementSeconds: 240, medianDaysBetweenSessions: 6.6 },
  purchaseTiming: { janelaAnaliseDias: 180, pedidosAnalisados: 2, faseMes: "insuficiente", confianca: "insuficiente", janelaProvavel: null, diaSemanaMaisForte: null, horarioMaisForte: null, distribuicaoMes: { inicio: 0, meio: 0, fim: 0 }, ...costume },
});

it("sem registro não afirma que o cliente não entrou", () => {
  const r = resumirJornada(resposta([]));
  expect([r.nivel, r.titulo, r.ultima]).toEqual(["neutro", "Nenhum registro deste cliente", null]);
});
it("erro sem pedido depois pede atenção; com pedido na mesma visita ou depois, não", () => {
  expect(resumirJornada(resposta([falha("a", 1)])).nivel).toBe("atencao");
  expect(resumirJornada(resposta([falha("a", 1), ev("a", 2, "order_created")])).nivel).toBe("neutro");
  expect(resumirJornada(resposta([falha("a", 1), ev("b", 60, "order_created")])).nivel).toBe("neutro");
  expect(resumirJornada(resposta([ev("b", 0, "order_created"), falha("a", 60)])).nivel).toBe("atencao");
});
it("visitas da mais nova para a mais velha, passos na ordem em que aconteceram", () => {
  const r = resumirJornada(resposta([
    ev("b", 62, "payment_step_view"), ev("b", 60, "app_open"),
    ev("a", 3, "order_created"), ev("a", 2, "product_view", { productId: "x1" }), ev("a", 1, "product_view", { productId: "x1" }),
  ]), new Map([["x1", "Calabresa"]]));
  expect(r.titulo).toBe("Pediu em 1 de 2 visitas");
  expect(r.visitas.map((v) => v.etapa)).toEqual(["Parou no pagamento", "Fez o pedido"]);
  expect(r.visitas[1].passos.map((p) => [p.texto, p.vezes])).toEqual([["Olhou: Calabresa", 2], ["Pedido feito", 1]]);
  expect(r.numeros.map((x) => x.valor)).toEqual([2, 1, 1, 0]);
  expect(r.repetido).toContain("Olhou Calabresa 2 vezes");
  expect(r.volta).toBe("Costuma voltar a cada 7 dias.");
});
it("nunca mostra código de tela, produto ou erro", () => {
  const r = resumirJornada(resposta([ev("a", 1, "screen_view", { screen: "sc-xyz" }), ev("a", 2, "product_view", { productId: "prod_9" }), ev("a", 3, "action_result", { outcome: "failure", failureCode: "unknown" })]));
  expect(r.visitas[0].passos.map((p) => p.texto)).toEqual(["Abriu uma tela", "Olhou um produto", "Não conseguiu enviar: motivo não guardado"]);
});
it("costume de compra só com 3 pedidos ou mais", () => {
  expect(resumirJornada(resposta([])).costume).toMatchObject({ titulo: "Ainda não dá para saber", meses: null });
  const c = resumirJornada(resposta([], { pedidosAnalisados: 6, faseMes: "inicio", confianca: "alta", janelaProvavel: { inicioDia: 3, fimDia: 7 }, diaSemanaMaisForte: { indice: 6, label: "sabado", percentual: 50 }, horarioMaisForte: { inicioHora: 18, fimHora: 21, percentual: 80 } })).costume;
  expect(c.texto).toBe("Entre os dias 3 e 7, mais no sábado, das 18h às 21h. Conta feita com 6 pedidos entregues nos últimos 180 dias.");
});
