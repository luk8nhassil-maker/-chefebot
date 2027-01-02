import { expect, test } from "vitest";
import { avisoDesde, inicioDoPeriodo, juntarPorMes, lerPeriodo, mesCurto } from "./periodo";

const AGORA = Date.parse("2027-01-02T01:30:00Z"); // 22h30 de 01/01 na loja

test("só aceita os quatro períodos", () => {
  expect(lerPeriodo("ano", "semana")).toBe("ano");
  for (const v of ["toString", "", null, "365"]) expect(lerPeriodo(v, "semana")).toBe("semana");
  expect(lerPeriodo(null, null)).toBeNull();
});
test("começa à meia-noite da loja, contando hoje", () => {
  expect(new Date(inicioDoPeriodo("hoje", AGORA)).toISOString()).toBe("2027-01-01T03:00:00.000Z");
  expect(new Date(inicioDoPeriodo("semana", AGORA)).toISOString()).toBe("2026-12-26T03:00:00.000Z");
  expect(new Date(inicioDoPeriodo("ano", AGORA)).toISOString()).toBe("2026-01-02T03:00:00.000Z");
});
test("junta por mês sem transformar falta de dado em zero", () => {
  expect(juntarPorMes([{ dia: "2026-11-30", valor: null }, { dia: "2026-12-30", valor: null }, { dia: "2026-12-31", valor: 2 }, { dia: "2027-01-01", valor: 3 }]))
    .toEqual([{ mes: "2026-11", valor: null }, { mes: "2026-12", valor: 2 }, { mes: "2027-01", valor: 3 }]);
  expect(mesCurto("2027-01")).toBe("jan/27");
});
test("avisa só quando falta começo", () => {
  expect(avisoDesde("ano", "2026-12-30", AGORA)).toContain("desde 30/12");
  expect(avisoDesde("semana", "2026-12-26", AGORA)).toBeNull();
  expect(avisoDesde("ano", null, AGORA)).toBeNull();
});
