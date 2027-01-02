import { describe, expect, it } from "vitest";
import { resumirMemoria, type DadosMemoria } from "./resumoMemoria";

const bom = { status: "ok" as const, detail: "ok", checkedAt: 1, latencyMs: 300 };
const base: DadosMemoria = {
  health: { overall: "ok", redis: bom, whatsapp: bom, orders: bom, checkedAt: 1 },
  memoria: { lastError: null },
  amostra: { mesAtual: {}, diaAtual: { total: 85124, errors: 2, "group:orders": 10, "group:whatsapp": 50 } },
  tendencia: { amostraObservada: 345308, limiteReferencia: 500000, percentualDaAmostra: 69.06 }, geradoEm: 1,
};
const com = (h: Partial<DadosMemoria["health"]>, diaAtual = base.amostra.diaAtual) => resumirMemoria({ ...base, health: { ...base.health, ...h }, amostra: { mesAtual: {}, diaAtual } });

describe("memória do sistema", () => {
  it("fica verde com poucas falhas e mostra para que foi usada", () => {
    const r = resumirMemoria(base);
    expect(r).toMatchObject({ nivel: "ok", uso: { mes: "345.308", referencia: "500.000", de100: 69 } });
    expect(r.itens[2].texto).toBe("2 em 85.124 idas à memória. Quase nada");
    expect(r.assuntos).toEqual([{ nome: "Conversas", valor: 50 }, { nome: "Pedidos", valor: 10 }]);
  });
  it("fora do ar é problema, e não mostra uso zerado como se fosse real", () => {
    expect(com({ redis: { ...bom, status: "down" } }, {})).toMatchObject({ nivel: "problema", uso: null, assuntos: [] });
    expect(com({ orders: { ...bom, status: "degraded" } }).titulo).toBe("O sistema não consegue ler os pedidos");
  });
  it("lenta ou falhando muito vira atenção", () => {
    expect(com({ redis: { ...bom, latencyMs: 1234 } })).toMatchObject({ nivel: "atencao", titulo: "A memória está lenta agora" });
    expect(com({}, { total: 1000, errors: 30 }).titulo).toBe("A memória falhou várias vezes hoje");
  });
});
