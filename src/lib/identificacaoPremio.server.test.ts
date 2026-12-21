import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, redis } = vi.hoisted(() => {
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
  return { store, redis };
});
vi.mock("./redis", () => ({ redis }));
vi.mock("./fidelidade", () => ({ obterReservasResgatePontos: vi.fn(async () => []) }));
vi.mock("./ranking3/server", () => ({ ranking3: () => ({ premio: async () => null }) }));
vi.mock("./pedidosConcorrencia", () => ({
  mutarPedidos: async (fn: (p: unknown[]) => { persistir: boolean; pedidos?: unknown[]; resultado: unknown }) => {
    const r = fn(store.get("pedidos") as unknown[] ?? []);
    if (r.persistir) store.set("pedidos", r.pedidos);
    return r.resultado;
  },
}));

import { cpfValido, formatarCpf, formatarNascimento, validarDados } from "./identificacaoPremio";
import { confirmarCodigo, estadoLiberacao, listarIdentificacoes, prepararCodigo, revisarIdentificacao, vincularPedido } from "./identificacaoPremio.server";

const ANA = "cli_11900000001", BIA = "cli_11900000002";
const premio = { tipo: "ranking", ref: "r3-teste" } as const, outro = { tipo: "estrelas", ref: "rsg-teste" } as const;
const dados = { nome: "Ana de Teste", cpf: "52998224725", nascimento: "01/02/1990" };
const pedir = async (c = ANA, p: typeof premio | typeof outro = premio, d = dados) => {
  store.delete(`premio:codigo:espera:${c}`);
  const r = await prepararCodigo(c, p, d);
  if (!r.ok) throw new Error(r.motivo);
  return r.codigo;
};
const liberar = async (c = ANA, p: typeof premio | typeof outro = premio, d = dados) => confirmarCodigo(c, p, await pedir(c, p, d));

beforeEach(() => { store.clear(); vi.clearAllMocks(); });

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
  it("só o código certo libera, e só aquele prêmio daquele cliente", async () => {
    const codigo = await pedir();
    expect(await confirmarCodigo(ANA, premio, codigo === "111111" ? "222222" : "111111")).toEqual({ ok: false, motivo: "codigo_invalido" });
    expect(await estadoLiberacao(ANA, premio)).toBe("falta_identificar");
    expect(await confirmarCodigo(BIA, premio, codigo)).toMatchObject({ ok: false });
    expect(await confirmarCodigo(ANA, outro, codigo)).toMatchObject({ ok: false });
    expect(await confirmarCodigo(ANA, premio, codigo)).toEqual({ ok: true });
    expect(await confirmarCodigo(ANA, premio, codigo)).toEqual({ ok: true }); // a resposta se perdeu e o cliente repetiu
    expect(await estadoLiberacao(ANA, premio)).toBe("liberado");
    expect(await estadoLiberacao(ANA, outro)).toBe("falta_identificar");
    expect(await estadoLiberacao(BIA, premio)).toBe("falta_identificar");
  });
  it("cinco erros anulam o código certo", async () => {
    const codigo = await pedir(), errado = codigo === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) await confirmarCodigo(ANA, premio, errado);
    expect(await confirmarCodigo(ANA, premio, codigo)).toEqual({ ok: false, motivo: "codigo_expirado" });
  });
  it("limita os envios por minuto e por hora", async () => {
    expect((await prepararCodigo(ANA, premio, dados)).ok).toBe(true);
    expect(await prepararCodigo(ANA, premio, dados)).toEqual({ ok: false, motivo: "aguarde" });
    for (let i = 0; i < 4; i++) await pedir();
    await expect(pedir()).rejects.toThrow("muitos_envios");
  });
  it("nada fica legível no banco", async () => {
    const codigo = await pedir();
    expect(JSON.stringify([...store])).not.toContain(codigo);
    await confirmarCodigo(ANA, premio, codigo);
    expect(JSON.stringify([...store])).not.toMatch(/52998224725|529\.982|1990/);
  });
});

describe("um CPF por conta", () => {
  it("a segunda conta é barrada antes do código", async () => {
    await liberar();
    await expect(pedir(BIA, outro)).rejects.toThrow("cpf_em_uso");
    expect(await liberar(ANA, outro)).toEqual({ ok: true });
  });
  it("duas contas confirmando juntas: só uma passa", async () => {
    const [a, b] = [await pedir(ANA), await pedir(BIA, outro)];
    const r = await Promise.all([confirmarCodigo(ANA, premio, a), confirmarCodigo(BIA, outro, b)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
  });
});

describe("conferência da loja", () => {
  const preparar = async () => {
    store.set("pedidos", [{ id: "p1", observacao: "sem cebola" }, { id: "p2" }]);
    await liberar(); await vincularPedido(ANA, premio, { id: "p1", numero: 5 });
    return (await listarIdentificacoes())[0];
  };
  it("mostra os dados e, conferidos, apaga CPF e nascimento", async () => {
    const linha = await preparar();
    expect(linha).toMatchObject({ nome: dados.nome, cpf: "529.982.247-25", nascimento: dados.nascimento, pedidoNumero: 5, situacao: "pendente", final: "0001" });
    expect(await revisarIdentificacao(linha.id, "conferido", "Dono")).toBe(true);
    expect((await listarIdentificacoes())[0]).toMatchObject({ cpf: "•••.•••.•••-25", nascimento: null, situacao: "conferido", bloqueado: false, revisadoPor: "Dono" });
    expect(await estadoLiberacao(ANA, premio)).toBe("liberado");
  });
  it("dados errados: marca só aquele pedido, bloqueia o cliente e solta o CPF do dono verdadeiro", async () => {
    const { id } = await preparar();
    await revisarIdentificacao(id, "dados_errados", "Dono");
    expect(store.get("pedidos")).toEqual([{ id: "p1", observacao: "sem cebola", alertaPremio: "Dados do prêmio não conferem na Receita" }, { id: "p2" }]);
    expect(await estadoLiberacao(ANA, premio)).toBe("bloqueado");
    expect(await estadoLiberacao(ANA, outro)).toBe("bloqueado");
    expect(await liberar(BIA, outro)).toEqual({ ok: true });
    await revisarIdentificacao(id, "desbloquear", "Dono");
    expect(await estadoLiberacao(ANA, premio)).toBe("liberado");
  });
  it("marcou errado por engano: conferir desfaz a punição e a observação", async () => {
    const { id } = await preparar();
    await revisarIdentificacao(id, "dados_errados", "Dono");
    await revisarIdentificacao(id, "conferido", "Dono");
    expect(await estadoLiberacao(ANA, premio)).toBe("liberado");
    expect(store.get("pedidos")).toEqual([{ id: "p1", observacao: "sem cebola" }, { id: "p2" }]);
    await expect(pedir(BIA, outro)).rejects.toThrow("cpf_em_uso");
  });
  it("cliente que trocou de telefone pode usar o CPF na conta nova", async () => {
    const { id } = await preparar();
    await revisarIdentificacao(id, "liberar_cpf", "Dono");
    expect(await liberar(BIA, outro)).toEqual({ ok: true });
  });
  it("registro inexistente não faz nada", async () => expect(await revisarIdentificacao("0".repeat(32), "conferido", "Dono")).toBe(false));
});
