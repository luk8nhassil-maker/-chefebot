import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, redis, carteiras, reservas, legados } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redis = {
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: unknown, o?: { nx?: boolean }) => (o?.nx && store.has(k) ? null : (store.set(k, v), "OK"))),
    del: vi.fn(async (k: string) => (store.delete(k) ? 1 : 0)),
    incr: vi.fn(async (k: string) => { const n = Number(store.get(k) ?? 0) + 1; store.set(k, n); return n; }),
    expire: vi.fn(async () => 1),
    sadd: vi.fn(async (k: string, v: string) => { store.set(k, [...new Set([...(store.get(k) as string[] ?? []), v])]); return 1; }),
    smembers: vi.fn(async (k: string) => store.get(k) ?? []),
  };
  return { store, redis, carteiras: new Map<string, unknown[]>(), reservas: new Map<string, unknown[]>(), legados: new Set<string>() };
});
vi.mock("./redis", () => ({ redis }));
vi.mock("./fidelidade", () => ({ obterReservasResgatePontos: vi.fn(async (c: string) => reservas.get(c) ?? []) }));
vi.mock("./ranking3/server", () => ({ ranking3: () => ({ carteira: async (c: string) => carteiras.get(c) ?? [] }) }));
vi.mock("./ranking3/historico", () => ({ PRIMEIRA_TEMPORADA_HISTORICA: "t-1" }));
vi.mock("./temporadaPremioResgate", () => ({ obterResgatePremio: async (_t: string, _s: string, c: string) => (legados.has(c) ? {} : null) }));
vi.mock("./pedidosConcorrencia", () => ({
  mutarPedidos: async (fn: (p: unknown[]) => { persistir: boolean; pedidos?: unknown[]; resultado: unknown }) => {
    const r = fn(store.get("pedidos") as unknown[] ?? []);
    if (r.persistir) store.set("pedidos", r.pedidos);
    return r.resultado;
  },
}));

import { cpfValido, formatarCpf, formatarNascimento, validarDados } from "./identificacaoPremio";
import { clienteDoTelefone, confirmarCodigo, estadoLiberacao, identificacaoPendente, listarIdentificacoes, podeSeIdentificar, prepararCodigo, revisarIdentificacao, vincularPedido } from "./identificacaoPremio.server";

const ANA = "11900000001", BIA = "11900000002";
const dados = { nome: "Ana de Teste", cpf: "52998224725", nascimento: "01/02/1990" };
const pedir = async (c = ANA, d = dados) => {
  store.delete(`premio:codigo:espera:${c}`);
  const r = await prepararCodigo(c, d);
  if (!r.ok) throw new Error(r.motivo);
  return r;
};
const confirmar = (c: string, r: { ticket: string; codigo: string }) => confirmarCodigo(c, r.ticket, r.codigo);
const liberar = async (c = ANA, d = dados) => confirmar(c, await pedir(c, d));
const errar = (r: { ticket: string; codigo: string }) => ({ ...r, codigo: r.codigo === "111111" ? "222222" : "111111" });

beforeEach(() => { store.clear(); vi.clearAllMocks(); carteiras.clear(); reservas.clear(); legados.clear(); });

describe("dados digitados", () => {
  it("confere os dígitos do CPF", () => {
    expect(cpfValido("52998224725")).toBe(true);
    for (const ruim of ["52998224724", "11111111111", "123", ""]) expect(cpfValido(ruim)).toBe(false);
  });
  it.each([
    [{ ...dados, nome: "Ana" }, "nome"], [{ ...dados, nome: "Ana 123" }, "nome"], [{ ...dados, cpf: "529.982.247-24" }, "cpf"],
    [{ ...dados, nascimento: "31/02/1990" }, "nascimento"], [{ ...dados, nascimento: "01/02/2999" }, "nascimento"], [{}, "nome"],
  ])("recusa %j", (d, campo) => expect(validarDados(d)).toMatchObject({ ok: false, campo }));
  it("aceita com máscara e normaliza", () => {
    expect(validarDados({ nome: "  Ana   d'Ávila ", cpf: formatarCpf(dados.cpf), nascimento: formatarNascimento("01021990") }))
      .toEqual({ ok: true, dados: { nome: "Ana d'Ávila", cpf: dados.cpf, nascimento: dados.nascimento } });
  });
});

describe("código do WhatsApp", () => {
  it("só o código certo libera, e uma vez vale para sempre", async () => {
    const r = await pedir();
    expect(await confirmar(ANA, errar(r))).toEqual({ ok: false, motivo: "codigo_invalido" });
    expect(await estadoLiberacao(ANA)).toBe("falta_identificar");
    expect(await confirmar(BIA, r)).toMatchObject({ ok: false });
    expect(await confirmar(ANA, r)).toEqual({ ok: true });
    expect(await confirmar(ANA, r)).toEqual({ ok: true }); // a resposta se perdeu e o cliente repetiu
    expect(await estadoLiberacao(ANA)).toBe("liberado");
    expect(await estadoLiberacao(BIA)).toBe("falta_identificar");
  });
  it("cinco erros anulam o código certo", async () => {
    const r = await pedir();
    for (let i = 0; i < 5; i++) await confirmar(ANA, errar(r));
    expect(await confirmar(ANA, r)).toEqual({ ok: false, motivo: "codigo_expirado" });
  });
  it("código pedido por outra pessoa não confirma os dados dela", async () => {
    const minha = await pedir();
    const intruso = await pedir(ANA, { ...dados, cpf: "11144477735" });
    expect(await confirmarCodigo(ANA, minha.ticket, intruso.codigo)).toEqual({ ok: false, motivo: "codigo_invalido" });
  });
  it("limita os envios por minuto e por hora", async () => {
    expect((await prepararCodigo(ANA, dados)).ok).toBe(true);
    expect(await prepararCodigo(ANA, dados)).toEqual({ ok: false, motivo: "aguarde" });
    for (let i = 0; i < 4; i++) await pedir();
    await expect(pedir()).rejects.toThrow("muitos_envios");
  });
  it("nada fica legível no banco", async () => {
    const r = await pedir();
    expect(JSON.stringify([...store])).not.toContain(r.codigo);
    await confirmar(ANA, r);
    expect(JSON.stringify([...store])).not.toMatch(/52998224725|529\.982|1990/);
  });
});

describe("um CPF por conta", () => {
  it("a segunda conta é barrada antes do código", async () => {
    await liberar();
    await expect(pedir(BIA)).rejects.toThrow("cpf_em_uso");
  });
  it("duas contas confirmando juntas: só uma passa", async () => {
    const [a, b] = [await pedir(ANA), await pedir(BIA)];
    const r = await Promise.all([confirmar(ANA, a), confirmar(BIA, b)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
  });
});

describe("quem precisa preencher", () => {
  it.each([
    ["prêmio do ranking entregue", () => carteiras.set(`cli_${ANA}`, [{ estado: "entregue" }])],
    ["conta gravada com 55", () => carteiras.set(`cli_55${ANA}`, [{ estado: "entregue" }])],
    ["prêmio da primeira temporada", () => legados.add(`cli_${ANA}`)],
    ["pizza dos 50 pontos usada", () => reservas.set(`cli_${ANA}`, [{ status: "confirmado" }])],
  ])("já recebeu (%s): exigido até preencher, uma vez só", async (_nome, preparar) => {
    preparar();
    expect(await identificacaoPendente(ANA)).toBe(true);
    expect(await podeSeIdentificar(ANA)).toBe(true);
    await liberar();
    expect(await identificacaoPendente(ANA)).toBe(false);
  });
  it("quem só tem prêmio guardado preenche ao usar; quem nunca ganhou não é incomodado", async () => {
    carteiras.set(`cli_${ANA}`, [{ estado: "disponivel" }]);
    expect(await identificacaoPendente(ANA)).toBe(false); expect(await podeSeIdentificar(ANA)).toBe(true);
    expect(await identificacaoPendente(BIA)).toBe(false); expect(await podeSeIdentificar(BIA)).toBe(false);
  });
  it("telefone com e sem 55 é o mesmo cliente", () => {
    expect(clienteDoTelefone("+55 (11) 90000-0001")).toBe(ANA); expect(clienteDoTelefone("(11) 90000-0001")).toBe(ANA);
    expect(clienteDoTelefone("55 99700-0001")).toBe("55997000001"); expect(clienteDoTelefone("123")).toBeNull();
  });
});

describe("conferência da loja", () => {
  const preparar = async () => {
    store.set("pedidos", [{ id: "p1", observacao: "sem cebola" }, { id: "p2" }]);
    await liberar(); await vincularPedido(ANA, { id: "p1", numero: 5 });
    return (await listarIdentificacoes())[0];
  };
  it("mostra os dados e, conferidos, apaga CPF e nascimento", async () => {
    const linha = await preparar();
    expect(linha).toMatchObject({ nome: dados.nome, cpf: "529.982.247-25", nascimento: dados.nascimento, pedidoNumero: 5, situacao: "pendente", final: "0001" });
    expect(await revisarIdentificacao(linha.id, "conferido", "Dono")).toBe(true);
    expect((await listarIdentificacoes())[0]).toMatchObject({ cpf: "•••.•••.•••-25", nascimento: null, situacao: "conferido", bloqueado: false, revisadoPor: "Dono" });
    expect(await estadoLiberacao(ANA)).toBe("liberado");
  });
  it("dados errados: marca só aquele pedido, bloqueia o cliente e solta o CPF do dono verdadeiro", async () => {
    const { id } = await preparar();
    await revisarIdentificacao(id, "dados_errados", "Dono");
    expect(store.get("pedidos")).toEqual([{ id: "p1", observacao: "sem cebola", alertaPremio: "Dados do prêmio não conferem na Receita" }, { id: "p2" }]);
    expect(await estadoLiberacao(ANA)).toBe("bloqueado");
    expect(await liberar(BIA)).toEqual({ ok: true });
    await revisarIdentificacao(id, "desbloquear", "Dono");
    expect(await estadoLiberacao(ANA)).toBe("falta_identificar"); // precisa preencher de novo
    expect(await liberar(ANA, { ...dados, cpf: "11144477735" })).toEqual({ ok: true });
    expect(await estadoLiberacao(ANA)).toBe("liberado");
    expect((await listarIdentificacoes()).find((l) => l.id === id)).toMatchObject({ situacao: "pendente", bloqueado: false });
  });
  it("marcou errado por engano: conferir desfaz a punição e a observação", async () => {
    const { id } = await preparar();
    await revisarIdentificacao(id, "dados_errados", "Dono");
    await revisarIdentificacao(id, "conferido", "Dono");
    expect(await estadoLiberacao(ANA)).toBe("liberado");
    expect(store.get("pedidos")).toEqual([{ id: "p1", observacao: "sem cebola" }, { id: "p2" }]);
    await expect(pedir(BIA)).rejects.toThrow("cpf_em_uso");
  });
  it("cliente que trocou de telefone pode usar o CPF na conta nova", async () => {
    const { id } = await preparar();
    await revisarIdentificacao(id, "liberar_cpf", "Dono");
    expect(await liberar(BIA)).toEqual({ ok: true });
  });
  it("registro inexistente não faz nada", async () => expect(await revisarIdentificacao("0".repeat(32), "conferido", "Dono")).toBe(false));
});
