import { expect, it, vi } from "vitest";

const { zrange } = vi.hoisted(() => ({ zrange: vi.fn(async () => ["ped-a", "ped-b"]) }));
vi.mock("./redis", () => ({ redis: { zrange } }));
vi.mock("./pedidosConcorrencia", () => ({ mutarPedidos: vi.fn() }));
vi.mock("./fidelidadeEfeitos", () => ({ processarEfeitosPedidoEntregue: vi.fn() }));

import { CHAVE_ENTREGAS_PENDENTES, processarEntregasConfirmadasPendentes } from "./efetivarEntrega.server";

it("tenta só entregas vencidas, em lote pequeno, e continua se um pedido falhar", async () => {
  const efetivar = vi.fn().mockRejectedValueOnce(new Error("Indisponível")).mockResolvedValue(undefined);
  expect(await processarEntregasConfirmadasPendentes(efetivar)).toBe(1);
  expect(zrange).toHaveBeenCalledWith(CHAVE_ENTREGAS_PENDENTES, "-inf", expect.any(Number), { byScore: true, offset: 0, count: 15 });
  expect(efetivar.mock.calls).toEqual([["ped-a"], ["ped-b"]]);
});
