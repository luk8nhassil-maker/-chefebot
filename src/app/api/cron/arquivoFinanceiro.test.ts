import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { redis, store, arquivo, falha, premio } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const arquivo = new Map<string, Record<string, unknown>>();
  const falha = { gravacao: false, lockExpirado: false, bilhete: false };
  const premio = vi.fn();
  const redis = {
    get: vi.fn(async (chave: string) => store.get(chave) ?? null),
    set: vi.fn(async (chave: string, valor: unknown) => {
      store.set(chave, valor);
      return "OK";
    }),
    hgetall: vi.fn(async (chave: string) => arquivo.get(chave) ?? null),
    eval: vi.fn(async (script: string, keys: string[], [token, lista, grupos, grupoBilhetes]: string[]) => {
      if (script.includes('redis.call("HVALS"')) return keys.flatMap(key => Object.values(arquivo.get(key) ?? {}));
      const [lock, pedidos, revisao, ...meses] = keys;
      if (!meses.length) {
        if (store.get(lock) === token) store.delete(lock);
        return 1;
      }
      if (falha.lockExpirado || store.get(lock) !== token) return 0;
      expect(script).toContain('redis.call("GET", KEYS[1]) ~= ARGV[1]');
      expect(script.indexOf('redis.call("HSET"')).toBeLessThan(script.indexOf('redis.call("SET", KEYS[2]'));
      const lotes = JSON.parse(grupos) as [string, string][][];
      for (const [indice, entradas] of lotes.entries()) {
        const gravados = arquivo.get(meses[indice]) ?? {};
        arquivo.set(meses[indice], gravados);
        for (const [id, registro] of entradas) {
          gravados[id] = JSON.parse(registro);
          if (falha.gravacao) throw new Error("resultado parcial do Redis");
        }
      }
      expect(script.indexOf('redis.call("HSETNX"')).toBeLessThan(script.indexOf('redis.call("SET", KEYS[2]'));
      for (const [indice, entradas] of (JSON.parse(grupoBilhetes ?? "[]") as [string, string][][]).entries()) {
        if (falha.bilhete) throw new Error("arquivo de bilhetes indisponível");
        const chave = meses[lotes.length + indice];
        const gravados = arquivo.get(chave) ?? {};
        arquivo.set(chave, gravados);
        for (const [id, registro] of entradas) gravados[id] ??= JSON.parse(registro);
      }
      store.set(pedidos, JSON.parse(lista));
      store.set(revisao, Number(store.get(revisao) ?? 0) + 1);
      return 1;
    }),
  };
  return { redis, store, arquivo, falha, premio };
});

vi.mock("@/lib/redis", () => ({ redis }));
vi.mock("@/lib/ranking3/server", () => ({ ranking3: () => ({ premio }) }));

import { GET } from "./route";
import { GET as GET_LEGADO } from "./limpeza/route";
import { lerBilhetesArquivados } from "@/lib/arquivoBilhetesCliente.server";
import { lerArquivoFinanceiroPedidos } from "@/lib/arquivoFinanceiroPedidos.server";

const pedido = {
  id: "venda-1",
  status: "entregue",
  criadoEm: "2026-11-01T05:55:00.000Z",
  total: 39.9,
  cliente: "Nome de teste",
  endereco: "Endereço de teste",
  telefone: "Telefone de teste",
};

function executarCron() {
  return GET(new Request("https://exemplo.test/api/cron", {
    headers: { authorization: "Bearer teste-arquivo" },
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", "teste-arquivo");
  vi.stubEnv("BILHETES_ARQUIVO_SECRET", "segredo-estavel-ficticio");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_PROJECT_ID", "projeto-teste");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T06:00:00.000Z"));
  store.clear();
  arquivo.clear();
  falha.gravacao = false;
  falha.bilhete = false;
  falha.lockExpirado = false;
  premio.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("arquivo financeiro antes da limpeza diária de pedidos", () => {
  it("guarda mais de 900 pedidos, mantém pendências e usa o mês do expediente sem guardar dados pessoais", async () => {
    const vendasNovembro = Array.from({ length: 1003 }, (_, index) => ({
      ...pedido,
      id: `novembro-${index}`,
      criadoEm: "2026-11-10T20:05:00.000Z",
      total: index === 0 ? 0 : "39.90",
      escalonado: index === 1,
    }));
    const novo = { ...pedido, id: "novo", status: "novo" };
    const recente = { ...pedido, id: "recente", criadoEm: "2026-11-25T20:05:00.000Z" };
    const premioPendente = { ...pedido, id: "premio", premioRankingId: "pendente" };
    const semValor = { ...pedido, id: "incompleto", total: "" };
    const cancelado = { ...pedido, id: "cancelado", status: "cancelado", total: undefined };
    store.set("pedidos", [...vendasNovembro, pedido, novo, recente, premioPendente, semValor, cancelado]);

    const resposta = await executarCron();
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toMatchObject({ removidos: 1005, mantidos: 4, pendentesArquivo: 1 });
    expect(store.get("pedidos")).toEqual([novo, recente, premioPendente, semValor]);
    expect(store.get("pedidos:revision")).toBe(1);
    const novembro = await lerArquivoFinanceiroPedidos("2026-11");
    expect(novembro).toHaveLength(1003);
    expect(novembro[0].totalCentavos).toBe(0);
    expect(novembro[1].totalCentavos).toBe(3990);
    expect(novembro[1].escalonado).toBe(true);
    expect(novembro[0].escalonado).toBe(false);
    expect(await lerArquivoFinanceiroPedidos("2026-10")).toEqual([
      { pedidoId: "venda-1", expediente: "2026-10-31", status: "entregue", totalCentavos: 3990, escalonado: false },
      { pedidoId: "cancelado", expediente: "2026-10-31", status: "cancelado", totalCentavos: null, escalonado: false },
    ]);

    expect((await executarCron()).status).toBe(200);
    expect(store.get("pedidos:revision")).toBe(1);
    expect(await lerArquivoFinanceiroPedidos("2026-11")).toHaveLength(1003);
  });

  it("mantém a origem quando o Redis falha e conclui a próxima tentativa sem duplicar", async () => {
    const segundaVenda = { ...pedido, id: "venda-2" };
    store.set("pedidos", [pedido, segundaVenda]);
    falha.gravacao = true;

    expect((await executarCron()).status).toBe(500);
    expect(store.get("pedidos")).toEqual([pedido, segundaVenda]);
    expect(store.has("pedidos:revision")).toBe(false);
    expect(await lerArquivoFinanceiroPedidos("2026-10")).toHaveLength(1);

    falha.gravacao = false;
    expect((await executarCron()).status).toBe(200);
    expect(store.get("pedidos")).toEqual([]);
    expect(await lerArquivoFinanceiroPedidos("2026-10")).toHaveLength(2);
  });

  it("rejeita a limpeza se o lock venceu antes da gravação", async () => {
    store.set("pedidos", [pedido]);
    falha.lockExpirado = true;
    expect((await executarCron()).status).toBe(500);
    expect(store.get("pedidos")).toEqual([pedido]);
    expect(await lerArquivoFinanceiroPedidos("2026-10")).toEqual([]);
  });

  it("rejeita a limpeza se a credencial não estiver configurada", async () => {
    vi.stubEnv("CRON_SECRET", undefined);
    const resposta = await GET(new Request("https://exemplo.test/api/cron", {
      headers: { authorization: "Bearer undefined" },
    }));
    expect(resposta.status).toBe(401);
    expect(redis.get).not.toHaveBeenCalled();
  });

  it("ignora a execução em Preview sem acessar o banco", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await (await executarCron()).json()).toMatchObject({ skipped: true, motivo: "preview" });
    expect(redis.get).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });
});

describe("retenção de bilhetes do cliente", () => {
  const identificavel = {
    ...pedido, clienteId: "cli_a", telefone: "11900000001", numero: 105,
    itens: ["Pizza Família, borda de requeijão", "Observação: dado interno", "Telefone: 11900000001"],
    pagamento: "Pix (chave: segredo-pix)",
    statusToken: "segredo-token",
    pix: { qrCode: "segredo-qr" },
    bairro: "bairro que não pertence à cópia",
  };

  it("arquiva só o papel por proprietário canônico, sem chave de Pix ou dados operacionais", async () => {
    const legado = { ...identificavel, id: "venda-2", clienteId: undefined, telefone: "+55 (11) 90000-0001", status: "cancelado" };
    const conflito = { ...identificavel, id: "venda-3", clienteId: "cli_b" };
    store.set("pedidos", [identificavel, legado, conflito]);
    expect((await executarCron()).status).toBe(200);
    expect(store.get("pedidos")).toEqual([]);
    const papeis = await lerBilhetesArquivados("cli_a", "11900000001");
    expect(papeis.map(p => p.id)).toEqual(["venda-1", "venda-2"]);
    expect(papeis[0]).toEqual({ id: "venda-1", numero: 105, status: "entregue", total: 39.9, itens: ["Pizza Família, borda de requeijão"], pagamento: "Pix" });
    expect(JSON.stringify(papeis)).not.toMatch(/11900000001|segredo|Endereço de teste|Nome de teste|bairro/);
    expect([...arquivo.keys()].join()).not.toMatch(/cli_a|11900000001/);
    expect(await lerBilhetesArquivados("cli_b", "11900000002")).toMatchObject([{ id: "venda-3" }]);
    expect((await executarCron()).status).toBe(200);
    expect(await lerBilhetesArquivados("cli_a", "11900000001")).toEqual(papeis);
  });

  it("mantém o original se faltar segredo ou a gravação do papel falhar", async () => {
    vi.stubEnv("BILHETES_ARQUIVO_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "");
    store.set("pedidos", [identificavel]);
    expect(await (await executarCron()).json()).toMatchObject({ removidos: 0, pendentesArquivo: 1 });
    expect(store.get("pedidos")).toEqual([identificavel]);
    vi.stubEnv("AUTH_SECRET", "fallback-ficticio");
    falha.bilhete = true;
    expect((await executarCron()).status).toBe(500);
    expect(store.get("pedidos")).toEqual([identificavel]);
    falha.bilhete = false;
    expect((await executarCron()).status).toBe(200);
    expect(await lerBilhetesArquivados("cli_a", "11900000001")).toHaveLength(1);
  });

  it("o endpoint legado é a mesma rotina guardada, nunca uma remoção à parte", async () => {
    expect(GET_LEGADO).toBe(GET);
  });
});
