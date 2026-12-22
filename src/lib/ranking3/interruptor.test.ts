import { describe, expect, it } from "vitest";
import { concederPremios, fechar, janelaTemporada } from "./domain";
import { lerMudancas, ligadoEm } from "./interruptor";
import { evolucaoParticipantes } from "./participantes";

const t = (iso: string) => Date.parse(iso);
const janela = janelaTemporada("2026-10-21", 0);
const entradas = [{ clienteId: "a", score: 9, atingidoEm: 1 }, { clienteId: "b", score: 5, atingidoEm: 1 }];

describe("Liga e desliga do ranking", () => {
  it("sem registro está ligado; depois vale o que estava marcado naquele instante", () => {
    expect(ligadoEm(lerMudancas(null), t("2026-12-22T00:00:00Z"))).toBe(true);
    const m = lerMudancas([{ ligado: false, em: "2026-12-22T10:00:00Z" }, { ligado: true, em: "2026-12-24T10:00:00Z" }]);
    expect(["2026-12-22T09:59:59Z", "2026-12-22T10:00:00Z", "2026-12-24T09:59:59Z", "2026-12-25T00:00:00Z"].map((i) => ligadoEm(m, t(i)))).toEqual([true, false, false, true]);
  });
  it.each(["x", -1, {}, [{}], [{ ligado: "sim", em: "2026-12-22T10:00:00Z" }], [{ ligado: true, em: "ontem" }]])("registro estragado não é adivinhado: %j", (valor) => {
    expect(() => lerMudancas(valor)).toThrow("interruptor_ranking_invalido");
  });
  it("temporada que acaba com o ranking desligado guarda quem jogou, mas não premia", () => {
    const r = fechar(janela, entradas, false);
    expect(r.normal).toHaveLength(2);
    expect(r).toMatchObject({ campeoes: [], desligado: true });
    expect(concederPremios(r)).toEqual([]);
  });
  it("ligado, o resultado é idêntico ao de antes do botão", () => {
    expect(fechar(janela, entradas)).not.toHaveProperty("desligado");
    expect(concederPremios(fechar(janela, entradas))).toHaveLength(1);
  });
  it("a lista de participantes conta a temporada e marca que estava desligado", () => {
    expect(evolucaoParticipantes([{ janela, emAndamento: false, entradas, desligado: true }])[0]).toMatchObject({ participantes: 2, desligado: true });
  });
});
