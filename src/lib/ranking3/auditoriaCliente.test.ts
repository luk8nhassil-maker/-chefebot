import { describe, expect, it, vi } from "vitest";
import type { MovimentoPontos } from "../fidelidade";
import type { EventoAnalitico } from "../historicoAnalitico";
import { montarAuditoriaCliente, type FontesAuditoria } from "./auditoriaCliente";
import { concederPremios, fechar, janelaTemporada } from "./domain";

vi.mock("server-only", () => ({}));
vi.mock("../redis", () => ({ redis: {} }));

const ID = "cli_5599970000001", RIVAL = "cli_5599970000002";
const janela = janelaTemporada("2026-10-21", 0);
const em = (dias: number) => Date.parse(janela.inicio) + dias * 86_400_000;
const credito = (pedidoId: string, pontos: number, dias: number, extra: Partial<MovimentoPontos> = {}): MovimentoPontos => ({
  movimentoId: `m-${pedidoId}`, clienteId: ID, pedidoId, tipo: "confirmado", pontos, motivo: "Pedido entregue",
  createdAt: new Date(em(dias)).toISOString(), eventoId: `confirmado:${pedidoId}`, regraVersao: "estrelas-faixas-v1", ...extra,
});
const pedido = (pedidoId: string, valorElegivelCents: number, dias: number, extra: Partial<EventoAnalitico> = {}): EventoAnalitico => ({
  pedidoId, clienteId: ID, tenantId: "default", criadoEmMs: em(dias), expedienteId: "x", valorElegivelCents,
  statusAnalitico: "entregue", canal: "app", estrelasGeradas: 0, schemaVersao: 1, regraVersao: "v1", ...extra,
});
function honesto(): FontesAuditoria {
  const resultado = fechar(janela, [{ clienteId: ID, score: 10, atingidoEm: 1 }, { clienteId: RIVAL, score: 5, atingidoEm: 2 }], { top10: [], nivel3: [], pendentes: [], meta: null });
  return {
    clienteId: ID, nome: "Cliente Teste", cadastradoEm: null,
    movimentos: [credito("p1", 5, 1), credito("p2", 5, 8)], pedidos: [pedido("p1", 5500, 1), pedido("p2", 6300, 8)],
    ciclos: [{ janela, resultado, bonus: [] }], premios: concederPremios(resultado),
  };
}
const conferir = (f: FontesAuditoria) => montarAuditoriaCliente(f).alertas.filter((a) => a.nivel === "conferir").map((a) => a.texto);

describe("auditoria de pontos por cliente", () => {
  it("vencedor honesto: nenhuma divergência, e a conta fecha com o resultado oficial", () => {
    const r = montarAuditoriaCliente(honesto());
    expect(r.alertas).toEqual([]);
    expect(r.ciclos[0]).toMatchObject({ nivel: 1, posicao: 1, campeaoNivel: 1, pontosOficiais: 10, pontosRecalculados: 10 });
    expect(r.resumo).toEqual({ pedidosEntregues: 2, totalComprasCents: 11800, pontosDeCompras: 10, premios: 1 });
  });
  it("não expõe telefone nem ID de outros clientes", () => {
    const texto = JSON.stringify(montarAuditoriaCliente(honesto()));
    expect(texto).not.toContain(RIVAL);
    expect(texto).not.toContain("5599970000002");
    expect(texto).toContain('"final":"0002"');
  });
  it("aponta pontos sem pedido entregue", () => {
    const f = honesto(); f.pedidos.pop();
    expect(conferir(f)).toEqual([expect.stringContaining("sem pedido entregue")]);
  });
  it("aponta pontos acima da regra e diferença contra o resultado fechado", () => {
    const f = honesto(); f.movimentos[1].pontos = 12;
    expect(conferir(f)).toEqual([expect.stringContaining("pela regra seriam 5"), expect.stringContaining("fechou com 10 pontos")]);
  });
  it("aponta o mesmo pedido pontuado duas vezes, mas ignora a cópia do mesmo evento", () => {
    const copia = honesto(); copia.movimentos.push({ ...copia.movimentos[0] });
    expect(conferir(copia)).toEqual([]);
    const dobro = honesto(); dobro.movimentos.push(credito("p1", 5, 2, { movimentoId: "outro", eventoId: "outro" }));
    expect(conferir(dobro)).toContain("O mesmo pedido deu pontos 2 vezes.");
  });
  it("aponta pedido cancelado que manteve os pontos, e aceita o que foi estornado", () => {
    const f = honesto(); f.pedidos[1].statusAnalitico = "estornado";
    expect(conferir(f)).toEqual([expect.stringContaining("não foram retirados")]);
    f.movimentos.push(credito("p2", 5, 9, { movimentoId: "e", eventoId: "estornado:p2", tipo: "estornado" }));
    expect(conferir(f)).toEqual([expect.stringContaining("fechou com 10 pontos")]);
  });
  it("aponta ajuste manual e prêmio sem título no ciclo", () => {
    const f = honesto(); f.movimentos.push(credito("", 0, 3, { movimentoId: "a", eventoId: "ajuste:1", tipo: "ajuste", motivo: "manual" }));
    f.premios[0] = { ...f.premios[0], liga: 2 };
    expect(conferir(f)).toEqual([expect.stringContaining("Ajuste de 0"), expect.stringContaining("não corresponde ao campeão")]);
  });
  it("compra dividida, pedido pequeno, lançamento da equipe e bônus são só atenção", () => {
    const f = honesto();
    f.movimentos = ["a", "b", "c"].map((id) => credito(id, 3, 1));
    f.pedidos = ["a", "b", "c"].map((id) => pedido(id, 900, 1, { canal: "painel" }));
    f.ciclos[0].bonus = [{ movimentoId: "b1", eventoId: "b1", tipo: "ajuste", pontos: 1, motivo: "bônus", createdAt: janela.inicio }];
    const r = montarAuditoriaCliente(f);
    expect(r.alertas.every((a) => a.nivel === "atencao")).toBe(true);
    expect(r.alertas.map((a) => a.texto).join(" ")).toMatch(/1 pontos vieram de bônus.*3 pedidos no mesmo dia.*3 pedido\(s\) abaixo.*3 pedido\(s\) lançado/);
  });
});

describe("variantes do telefone", () => {
  it("cobre com e sem 55 e nono dígito; recusa número incompleto", async () => {
    const { variantesTelefone } = await import("./auditoriaCliente.server");
    expect(variantesTelefone("(99) 97000-0001").sort()).toEqual(["5599970000001", "559970000001", "9970000001", "99970000001"].sort());
    expect(variantesTelefone("+55 99 7000-0001")).toContain("5599970000001");
    expect(variantesTelefone("970000001")).toEqual([]);
  });
});
