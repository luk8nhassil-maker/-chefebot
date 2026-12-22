import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock("server-only", () => ({}));
vi.mock("./redis", () => ({
  redis: {
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: unknown, o?: { nx?: boolean }) => (o?.nx && store.has(k) ? null : (store.set(k, v), "OK"))),
    scan: vi.fn(async (_c: string, { match }: { match: string }) => ["0", [...store.keys()].filter((k) => k.startsWith(match.slice(0, -1)))]),
  },
}));
const premios = vi.hoisted(() => new Map<string, unknown[]>());
vi.mock("./ranking3/server", () => ({ ranking3: () => ({ carteira: async (id: string) => premios.get(id) ?? [] }) }));

import { contaDoTelefone, pedidoNaContaDoCliente } from "./contaCliente";
import { listarContasRepetidas } from "./contasRepetidas.server";
import { formasDoTelefone } from "./telefone";

const COM55 = "5599970000001", SEM55 = "99970000001", JID = "559970000001";
const perfil = (telefone: string, ativo = false) => store.set(`perfil-cliente:${telefone}`, {
  clienteId: `cli_${telefone}`, telefone, nome: "Cliente Teste", createdAt: "2026-10-01T00:00:00Z", ...(ativo ? { fidelidadeAtivadaEm: "2026-10-01T00:00:00Z" } : {}),
});
const pontos = (telefone: string, ...pedidos: string[]) => store.set(`fidelidade:pontos:estado:cli_${telefone}`, {
  extrato: pedidos.map((p) => ({ movimentoId: p, clienteId: `cli_${telefone}`, pedidoId: p, tipo: "confirmado", pontos: 5, motivo: "x", eventoId: `confirmado:${p}`, createdAt: "2026-11-01T00:00:00Z", regraVersao: "estrelas-faixas-v1" })),
  recompensas: [], reservas: [],
});

beforeEach(() => { store.clear(); premios.clear(); });

describe("um número, uma conta", () => {
  it("todas as formas do mesmo número caem na conta que já existe", async () => {
    perfil(COM55);
    for (const t of [SEM55, COM55, JID, "9970000001", "+55 (99) 97000-0001"]) expect(await contaDoTelefone(t)).toBe(COM55);
  });
  it("conta antiga sem o 55 continua valendo, sem perder saldo", async () => {
    perfil(SEM55, true); pontos(SEM55, "p1");
    expect(await contaDoTelefone(COM55)).toBe(SEM55);
  });
  it("cliente novo: a primeira forma vale para sempre", async () => {
    expect(await contaDoTelefone(COM55)).toBe(COM55);
    perfil(SEM55, true);
    expect(await contaDoTelefone(SEM55)).toBe(COM55);
  });
  it("duas contas: fica a que tem cadastro ativo; no empate, a que mais pontuou", async () => {
    perfil(COM55, true); perfil(SEM55); pontos(SEM55, "a", "b"); pontos(COM55, "c");
    expect(await contaDoTelefone(SEM55)).toBe(COM55);
    store.clear(); perfil(COM55, true); perfil(SEM55, true); pontos(SEM55, "a", "b"); pontos(COM55, "c");
    expect(await contaDoTelefone(COM55)).toBe(SEM55);
  });
  it("duas decisões ao mesmo tempo chegam à mesma conta", async () => {
    expect(new Set(await Promise.all([contaDoTelefone(COM55), contaDoTelefone(SEM55), contaDoTelefone(JID)])).size).toBe(1);
  });
  it("não mistura fixo, outro DDD nem número inválido", async () => {
    expect(formasDoTelefone("9932220001")).toEqual(["559932220001", "9932220001"]);
    perfil(COM55);
    expect(await contaDoTelefone("88970000001")).toBe("88970000001");
    expect(await contaDoTelefone("123")).toBe("123");
    expect(await contaDoTelefone("")).toBe("");
  });
});

describe("telefone do pedido que recebe pontos", () => {
  it("troca para a conta do cliente", async () => {
    perfil(COM55);
    expect(await pedidoNaContaDoCliente({ id: "p1", telefone: SEM55 })).toEqual({ id: "p1", telefone: COM55 });
  });
  it("pedido com presente mantém o telefone do dono do presente", async () => {
    perfil(COM55);
    for (const extra of [{ premioRankingId: "r" }, { resgateId: "r" }, { recompensaJornadaId: "r" }]) {
      expect((await pedidoNaContaDoCliente({ id: "p1", telefone: SEM55, ...extra })).telefone).toBe(SEM55);
    }
  });
  it("estorno sai da conta antiga que já tinha recebido por este pedido", async () => {
    perfil(COM55, true); pontos(SEM55, "p1");
    expect((await pedidoNaContaDoCliente({ id: "p1", telefone: SEM55 })).telefone).toBe(SEM55);
    expect((await pedidoNaContaDoCliente({ id: "p2", telefone: SEM55 })).telefone).toBe(COM55);
  });
  it("pedido sem telefone passa direto", async () => {
    expect(await pedidoNaContaDoCliente({ id: "p1" })).toEqual({ id: "p1" });
  });
});

describe("lista de contas repetidas", () => {
  it("mostra só número com mais de uma conta, soma os pontos e não grava nada", async () => {
    perfil(COM55, true); pontos(COM55, "a", "b"); pontos(SEM55, "c"); premios.set(`cli_${COM55}`, [{}, {}]);
    perfil("5588970000009"); pontos("5588970000009", "z");
    const antes = JSON.stringify([...store]);
    const lista = await listarContasRepetidas();
    expect(lista).toEqual([{
      ddd: "99", final: "0001", nome: "Cliente Teste", pontosJuntos: 15,
      contas: [
        { principal: true, nome: "Cliente Teste", cadastradoEm: "2026-10-01T00:00:00Z", pontos: 10, pedidos: 2, premios: 2 },
        { principal: false, nome: null, cadastradoEm: null, pontos: 5, pedidos: 1, premios: 0 },
      ],
    }]);
    expect(JSON.stringify([...store])).toBe(antes);
    expect(JSON.stringify(lista)).not.toContain("970000001");
  });
  it("pedido apenas previsto não vira conta repetida", async () => {
    perfil(COM55);
    store.set(`fidelidade:pontos:estado:cli_${SEM55}`, { extrato: [{ movimentoId: "m", pedidoId: "p", tipo: "previsto", pontos: 30, motivo: "x", eventoId: "previsto:p", createdAt: "2026-11-01T00:00:00Z" }], recompensas: [], reservas: [] });
    expect(await listarContasRepetidas()).toEqual([]);
  });
});
