import { beforeEach, describe, expect, test } from "vitest";

type Pedido = { id: string; status?: string };
const url = process.env.KV_REST_API_URL ?? "";
const enabled = process.env.CHEFEBOT_TEST_FENCING_REDIS === "1";

// The runner must start a fresh localhost Redis + HTTP shim, never reuse
// deployment credentials: these tests intentionally write the order keys.
describe.runIf(enabled)("mutarPedidos com Redis real descartável", () => {
  beforeEach(async () => {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url) ||
        process.env.KV_REST_API_TOKEN !== "local-fencing-pedidos-test") {
      throw new Error("Use somente o Redis descartável local para este teste");
    }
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
});
