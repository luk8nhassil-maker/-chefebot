import { beforeEach, describe, expect, test } from "vitest";

type Pedido = { id: string; status?: string };
const url = process.env.KV_REST_API_URL ?? "";
const enabled = process.env.CHEFEBOT_TEST_FENCING_REDIS === "1";

// The runner must start a fresh localhost Redis + HTTP shim, never reuse
// deployment credentials: these tests intentionally write the order keys.
describe.runIf(enabled)("mutarPedidos com Redis real descartável", () => {
  beforeEach(async () => {
    const token = process.env.KV_REST_API_TOKEN;
    const local = /^http:\/\/127\.0\.0\.1:\d+$/.test(url) && token === "local-fencing-pedidos-test";
    const ci = process.env.GITHUB_ACTIONS === "true" && process.env.CHEFEBOT_E2E === "1" &&
      url === "http://srh:80" && token === "e2e-entregador-222-srh-local-token-nao-sensivel";
    if (!local && !ci) throw new Error("Use somente o Redis descartável local para este teste");
    const { redis } = await import("./redis");
    await redis.del("pedidos", "pedidos:revision", "pedidos:mutex:global");
  });

  test("um lease vencido não grava o snapshot em cima do vencedor", async () => {
    const { redis } = await import("./redis");
    const { mutarPedidos, MutexPedidosIndisponivelError } = await import("./pedidosConcorrencia");
    await redis.set("pedidos", [{ id: "1", status: "novo" }]);
    await redis.set("pedidos:revision", 7);
    await expect(mutarPedidos<Pedido, string>(async (pedidos) => {
      // Keep the test fast but let Redis itself expire and replace the lease.
      expect(await redis.pexpire("pedidos:mutex:global", 10)).toBe(1);
      expect(await mutarPedidos<Pedido, string>((frescos) => ({
        persistir: true,
        pedidos: frescos.map((p) => ({ ...p, status: "em_preparo" })),
        resultado: "vencedor",
      }))).toBe("vencedor");
      return { persistir: true, pedidos, resultado: "não retorna" };
    })).rejects.toBeInstanceOf(MutexPedidosIndisponivelError);
    expect(await redis.get("pedidos")).toEqual([{ id: "1", status: "em_preparo" }]);
    expect(await redis.get("pedidos:revision")).toBe(8);
    expect(await redis.get("pedidos:mutex:global")).toBeNull();
  });

  test("mutadores simultâneos não perdem pedidos e cada gravação avança uma revisão", async () => {
    const { redis } = await import("./redis");
    const { mutarPedidos } = await import("./pedidosConcorrencia");
    const ids = ["1", "2", "3", "4", "5", "6"];
    const confirmados = await Promise.all(ids.map((id) =>
      mutarPedidos<Pedido, string>((pedidos) => ({
        persistir: true,
        pedidos: [...pedidos, { id }],
        resultado: id,
      }))));
    expect(confirmados).toEqual(ids);
    const pedidos = await redis.get<Pedido[]>("pedidos");
    expect(pedidos?.map((p) => p.id).sort()).toEqual(ids);
    expect(await redis.get("pedidos:revision")).toBe(ids.length);
  });

  test("revisão corrompida rejeita sem sobrescrever o array de pedidos", async () => {
    const { redis } = await import("./redis");
    const { mutarPedidos } = await import("./pedidosConcorrencia");
    await redis.set("pedidos", [{ id: "1" }]);
    await redis.set("pedidos:revision", "não-numérica");
    await expect(mutarPedidos<Pedido, boolean>((pedidos) => ({
      persistir: true,
      pedidos: [...pedidos, { id: "2" }],
      resultado: true,
    }))).rejects.toThrow();
    expect(await redis.get("pedidos")).toEqual([{ id: "1" }]);
    expect(await redis.get("pedidos:revision")).toBe("não-numérica");
    expect(await redis.get("pedidos:mutex:global")).toBeNull();
  });

  test("a perda de qualquer chave de arquivo preserva pedidos; retry grava papel único", async () => {
    const { redis } = await import("./redis");
    const { mutarPedidos } = await import("./pedidosConcorrencia");
    const { prepararBilheteCliente, lerBilhetesArquivados } = await import("./arquivoBilhetesCliente.server");
    const { vi } = await import("vitest");
    vi.stubEnv("BILHETES_ARQUIVO_SECRET", "chave-local-ficticia");
    const ordem = { id: "ordem-local-1", clienteId: "cli_posse_local", status: "entregue" as const, total: 31, itens: ["Pizza"] };
    const bilhete = prepararBilheteCliente(ordem, 3100)!;
    const financeiro = "financeiro:pedidos:v1:2026-01";
    try {
      await redis.del(bilhete.chave, financeiro);
      await redis.set("pedidos", [ordem]);
      const arquivar = () => mutarPedidos<Pedido, boolean>(() => ({
        persistir: true, pedidos: [], resultado: true,
        arquivoFinanceiro: [{ pedidoId: ordem.id, expediente: "2026-01-04", status: "entregue", totalCentavos: 3100 }],
        arquivoBilhetes: [bilhete],
      }));
      for (const chave of [bilhete.chave, financeiro]) {
        await redis.set(chave, "tipo-incorreto");
        await expect(arquivar()).rejects.toThrow();
        expect(await redis.get("pedidos")).toEqual([ordem]);
        expect(await redis.get("pedidos:revision")).toBeNull();
        await redis.del(chave);
      }
      expect(await arquivar()).toBe(true);
      expect(await redis.get("pedidos")).toEqual([]);
      expect(await lerBilhetesArquivados("cli_posse_local", "11900000001")).toEqual([bilhete.bilhete]);
      expect(await lerBilhetesArquivados("cli_outra_conta", "11900000001")).toEqual([]);
      expect(await arquivar()).toBe(true);
      expect(await lerBilhetesArquivados("cli_posse_local", "11900000001")).toEqual([bilhete.bilhete]);
    } finally {
      await redis.del(bilhete.chave, financeiro);
      vi.unstubAllEnvs();
    }
  });

});
