import { describe, expect, test } from "vitest";
import {
  bilhetesPreviaFicticia,
  entregadoresPreviaFicticia,
  pedidosPainelPreviaFicticia,
  previaFicticiaLocalAtiva,
} from "./previaFicticiaLocal";

describe("prévia fictícia local — nunca enfraquece login/produção", () => {
  test("só liga em development com ?previa=ficticia", () => {
    expect(previaFicticiaLocalAtiva("?previa=ficticia", "development")).toBe(true);
    expect(previaFicticiaLocalAtiva("previa=ficticia", "development")).toBe(true);
    expect(previaFicticiaLocalAtiva(new URLSearchParams("previa=ficticia"), "development")).toBe(true);
  });

  test("produção nunca liga, mesmo com o parâmetro na URL", () => {
    expect(previaFicticiaLocalAtiva("?previa=ficticia", "production")).toBe(false);
    expect(previaFicticiaLocalAtiva("?previa=ficticia", "test")).toBe(false);
    expect(previaFicticiaLocalAtiva("?previa=ficticia", undefined)).toBe(false);
  });

  test("sem parâmetro exato não liga", () => {
    expect(previaFicticiaLocalAtiva("", "development")).toBe(false);
    expect(previaFicticiaLocalAtiva(null, "development")).toBe(false);
    expect(previaFicticiaLocalAtiva("?previa=1", "development")).toBe(false);
    expect(previaFicticiaLocalAtiva("?previa=ficticia2", "development")).toBe(false);
  });

  test("bilhetes fictícios cobrem os estados sem rota/mapa real", () => {
    const bilhetes = bilhetesPreviaFicticia();
    expect(bilhetes.map((b) => b.status)).toEqual(["novo", "em_preparo", "saiu_entrega", "entregue"]);
    expect(bilhetes.every((b) => b.id.startsWith("previa-ficticia-"))).toBe(true);
    expect(bilhetes.every((b) => !b.rotaAoVivo && !b.mapaAguardandoLocalizacao && !b.rotaIniciada)).toBe(true);
  });

  test("painel fictício usa só cliente/telefone/endereço fictícios", () => {
    const pedidos = pedidosPainelPreviaFicticia(new Date("2027-01-01T23:40:00-03:00"));
    expect(pedidos.map((p) => p.status)).toEqual(["novo", "em_preparo", "saiu_entrega", "entregue"]);
    expect(pedidos.every((p) => p.cliente === "Cliente fictício")).toBe(true);
    expect(pedidos.every((p) => p.telefone === "5500000000000")).toBe(true);
    expect(pedidos.every((p) => p.endereco.startsWith("Rua Fictícia"))).toBe(true);
    expect(entregadoresPreviaFicticia()[0].nome).toContain("fictício");
  });
});
