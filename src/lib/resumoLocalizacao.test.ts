import { expect, it } from "vitest";
import { resumirLocalizacaoCheckout } from "./localizacaoCheckoutMetricas";
import { resumirContagemAntiga, resumirTentativas } from "./resumoLocalizacao";

const medicao = (total: Record<string, number>, andamento = 1, semConfirmacao = 2) => ({ total, andamento, semConfirmacao });
const cheia = medicao({
  sessoes: 20, validaram: 17, gps_usaram: 18, "cliques:1": 18, "cliques:2": 5, gps1: 10, gps2: 2, gps3: 1, gps_ms: 31_000, gps_tempos: 10,
  mapa_aberto: 6, mapa_arrastado: 5, mapa_enviado: 5, mapa_com_arrasto: 3, mapa_sem_arrasto: 1, "evento:avancou:0": 15,
  "evento:gps_negado:1": 3, "evento:gps_negado:2": 1, "evento:gps_tempo:1": 6, "evento:gps_validado:1": 10,
  "aparelho:chrome_android": 15, "validaram:chrome_android": 13, "aparelho:safari_ios": 5, "validaram:safari_ios": 4,
});

it("cada visita entra em uma linha e a soma dá o total", () => {
  const r = resumirTentativas(cheia);
  expect(r.titulo).toBe("17 de 20 visitas marcaram o lugar da entrega");
  expect(r.situacao.map((s) => s.valor)).toEqual([13, 4, 2, 1]);
  expect(r.situacao.reduce((t, s) => t + s.valor, 0)).toBe(r.visitas);
  expect(r.frase).toBe("15 visitas seguiram para o pagamento.");
  expect(r.gps?.segundos).toBe("3,1");
});
it("junta o mesmo problema em uma linha, do mais comum para o menos", () => {
  const f = resumirTentativas(cheia).falhas;
  expect(f.map((x) => [x.nome, x.valor])).toEqual([["O GPS demorou demais", 6], ["Não deixou usar a localização", 4]]);
  expect(f[1].texto).toContain("3 no 1º toque, 1 no 2º");
});
it("sem visitas não inventa número nem tempo", () => {
  const r = resumirTentativas(medicao({}, 0, 0));
  expect(r.titulo).toBe("Nenhuma visita neste período");
  expect([r.frase, r.gps, r.falhas, r.celulares]).toEqual([null, null, [], []]);
});
it("na contagem antiga os três resultados somam as visitas", () => {
  const totals = resumirLocalizacaoCheckout({ 1: 4, 257: 3, 83: 5 });
  const a = resumirContagemAntiga({ totals, series: [{ dia: "2027-01-01", ...totals }] });
  expect(a.resultado.map((x) => x.valor)).toEqual([5, 3, 4]);
  expect(a.dias).toEqual([{ nome: "01/01", tentaram: 5, acharam: 5 }]);
});
