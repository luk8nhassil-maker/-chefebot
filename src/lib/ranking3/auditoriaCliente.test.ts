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
    ciclos: [{ janela, resultado, bonus: [] }], premios: concederPremios(resultado), pedidosIndicados: {},
  };
}
const conferir = (f: FontesAuditoria) => montarAuditoriaCliente(f).alertas.filter((a) => a.nivel === "conferir").map((a) => a.texto);

describe("auditoria de pontos por cliente", () => {
  it("vencedor honesto: nenhuma divergência, e a conta fecha com o resultado oficial", () => {
    const r = montarAuditoriaCliente(honesto());
    expect(r.alertas).toEqual([]);
    expect(r.ciclos[0]).toMatchObject({ nivel: 1, posicao: 1, campeaoNivel: 1, pontosOficiais: 10, pontosRecalculados: 10 });
    expect(r.resumo).toEqual({ pedidosEntregues: 2, totalComprasCents: 11800, pontosDeCompras: 10, pontosDeIndicacao: 0, pontosDeBonus: 0, saldoCinquenta: 10, premios: 1 });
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
    f.pedidos = ["a", "b", "c"].map((id) => pedido(id, 900, 1, { canal: "painel", estrelasGeradas: 3 }));
    f.ciclos[0].bonus = [{ movimentoId: "b1", eventoId: "b1", tipo: "ajuste", pontos: 1, motivo: "bônus", createdAt: janela.inicio }];
    const r = montarAuditoriaCliente(f);
    expect(r.alertas.every((a) => a.nivel === "atencao")).toBe(true);
    expect(r.alertas.map((a) => a.texto).join(" ")).toMatch(/1 pontos vieram de bônus.*3 pedidos no mesmo dia.*3 compras foram de menos de.*3 pedidos foram lançados/);
  });
  it("pedido com pizza grátis: o antigo que pontuou é explicado, o novo sem pontos não gera aviso", () => {
    const f = honesto();
    f.premios[0] = { ...f.premios[0], pedidoId: "g" };
    f.pedidos.push(pedido("g", 500, 40, { estrelasGeradas: 0 }));
    expect(montarAuditoriaCliente(f).alertas).toEqual([]);
    f.movimentos.push(credito("g", 3, 40)); f.pedidos[2].estrelasGeradas = 3;
    expect(montarAuditoriaCliente(f).alertas).toEqual([{ nivel: "atencao", texto: expect.stringContaining("1 pedido com pizza grátis rendeu pontos") }]);
  });
});

describe("de onde veio cada ponto", () => {
  const AMIGO = "cli_5599970000003";
  function comIndicacao(): FontesAuditoria {
    const f = honesto();
    f.movimentos.push(
      credito("i1", 6, 3, { movimentoId: "ind", eventoId: `indicacao:${AMIGO}:primeira-compra:i1` }),
      credito("i2", 1, 4, { movimentoId: "apo", eventoId: `apoio:${AMIGO}:expediente:e1` }),
    );
    f.pedidosIndicados = { [AMIGO]: [pedido("i1", 9000, 3, { clienteId: AMIGO }), pedido("i2", 3000, 4, { clienteId: AMIGO })] };
    f.ciclos[0].resultado!.normal[0].score = 17;
    return f;
  }
  const linha = (f: FontesAuditoria, id: string) => montarAuditoriaCliente(f).movimentos.find((m) => m.id === id);

  it("separa indicação de compra própria sem falso alarme, e a conta fecha", () => {
    const f = comIndicacao(), r = montarAuditoriaCliente(f);
    expect(r.alertas).toEqual([]);
    expect(r.resumo).toMatchObject({ pontosDeCompras: 10, pontosDeIndicacao: 7, saldoCinquenta: 17, pedidosEntregues: 2 });
    expect(r.ciclos[0]).toMatchObject({ pontosRecalculados: 17, pontosCompras: 10, pontosIndicacao: 7, pontosBonus: 0, pontosOutros: 0 });
    expect(linha(f, "m-p1")).toMatchObject({ origem: "compra", valePara: "ambos", indicadoFinal: null, valorCents: 5500 });
    expect(linha(f, "ind")).toMatchObject({ origem: "indicacao", valePara: "ambos", indicadoFinal: "0003", valorCents: 9000 });
    expect(linha(f, "apo")).toMatchObject({ origem: "apoio", valorCents: 3000 });
    expect(JSON.stringify(r)).not.toContain("5599970000003");
  });
  it("aponta indicação sem compra, compra indicada cancelada e indicação de si mesmo", () => {
    const sem = comIndicacao(); sem.pedidosIndicados = {};
    expect(conferir(sem)).toEqual([expect.stringContaining("6 pontos de indicação"), expect.stringContaining("1 pontos de indicação")]);
    const cancelada = comIndicacao(); cancelada.pedidosIndicados[AMIGO][0].statusAnalitico = "estornado";
    expect(conferir(cancelada)).toEqual([expect.stringContaining("indicada foi cancelada")]);
    cancelada.movimentos.push(credito("i1", 6, 5, { movimentoId: "est", eventoId: `estorno:indicacao:${AMIGO}:primeira-compra:i1`, tipo: "estornado" }));
    cancelada.ciclos[0].resultado!.normal[0].score = 11;
    expect(conferir(cancelada)).toEqual([]);
    expect(montarAuditoriaCliente(cancelada).resumo).toMatchObject({ pontosDeCompras: 10, pontosDeIndicacao: 1 });
    const proprio = honesto(); proprio.movimentos = [credito("p1", 6, 1, { eventoId: `indicacao:${ID}:primeira-compra:p1` })];
    expect(conferir(proprio)).toContain("6 pontos por indicar a si mesmo.");
  });
  it("bônus vale só para o ranking e entra no mesmo extrato", () => {
    const f = honesto();
    f.ciclos[0].bonus = [{ movimentoId: "b1", eventoId: "b1", tipo: "ajuste", pontos: 4, motivo: "Missão", createdAt: janela.inicio }];
    expect(linha(f, "b1")).toMatchObject({ origem: "bonus", valePara: "ranking", tipo: "confirmado", pontos: 4 });
    expect(montarAuditoriaCliente(f).resumo).toMatchObject({ pontosDeBonus: 4, saldoCinquenta: 10 });
  });
  it("presente dos 50 pontos não mexe no ranking e mostra quando foi devolvido", () => {
    const f = honesto();
    f.movimentos.push(credito("p9", 50, 10, { movimentoId: "uso", eventoId: "resgatado:p9:rsg1", tipo: "resgatado" }));
    let r = montarAuditoriaCliente(f);
    expect(r.presentes).toEqual([expect.objectContaining({ pedidoId: "p9", pontos: 50, devolvido: false })]);
    expect(r.ciclos[0].pontosRecalculados).toBe(10);
    expect(linha(f, "uso")).toMatchObject({ origem: "presente", valePara: "cinquenta" });
    f.movimentos.push(credito("p9", 50, 11, { movimentoId: "volta", eventoId: "reversao-resgate:rsg1", tipo: "ajuste" }));
    r = montarAuditoriaCliente(f);
    expect(r.presentes[0].devolvido).toBe(true);
    expect(r.alertas).toEqual([]);
    expect(r.resumo.saldoCinquenta).toBe(10);
  });
});

describe("variantes do telefone", () => {
  it("cobre com e sem 55 e nono dígito; recusa número incompleto", async () => {
    const { formasDoTelefone: variantesTelefone } = await import("../telefone");
    expect(variantesTelefone("(99) 97000-0001").sort()).toEqual(["5599970000001", "559970000001", "9970000001", "99970000001"].sort());
    expect(variantesTelefone("+55 99 7000-0001")).toContain("5599970000001");
    expect(variantesTelefone("970000001")).toEqual([]);
  });
});
