import { describe, expect, it } from "vitest";
import { janelaTemporada, type Resultado } from "./domain";
import { evolucaoParticipantes, todosDoResultado } from "./participantes";

const janela = (i: number) => janelaTemporada("2026-10-21", i);
const lista = (...ids: string[]) => ids.map((clienteId) => ({ clienteId, score: 5 }));

describe("participantes por temporada", () => {
  it("conta participantes, novos e quem voltou, da mais nova para a mais antiga", () => {
    const r = evolucaoParticipantes([
      { janela: janela(0), emAndamento: false, entradas: lista("a", "b") },
      { janela: janela(1), emAndamento: false, entradas: lista("b", "c", "d") },
      { janela: janela(2), emAndamento: true, entradas: lista("a", "d") },
    ]);
    expect(r.map((t) => [t.numero, t.participantes, t.novos, t.voltaram, t.pontos, t.emAndamento])).toEqual([
      [3, 2, 0, 1, 10, true], [2, 3, 2, 1, 15, false], [1, 2, 2, 0, 10, false],
    ]);
    expect(JSON.stringify(r)).not.toContain("clienteId");
  });
  it("temporada sem resultado confirmado aparece sem número, nunca como zero", () => {
    expect(evolucaoParticipantes([{ janela: janela(0), emAndamento: false, entradas: null }])[0].participantes).toBeNull();
  });
  it("ciclo antigo com dois níveis soma as duas listas", () => {
    const c = (clienteId: string) => ({ clienteId, score: 1, atingidoEm: 1 });
    expect(todosDoResultado({ normal: [c("a")], top10: [c("b")] } as Resultado)).toHaveLength(2);
  });
});
