import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const estado = vi.hoisted(() => ({ pedidos: [] as Record<string, unknown>[] }));
vi.mock("@/lib/redis", () => ({ redis: { get: async () => estado.pedidos } }));
vi.mock("@/lib/auth", () => ({ verifyToken: async () => ({ role: "atendente" }) }));
vi.mock("@/lib/pedidosConcorrencia", () => ({
  mutarPedidos: async (fn: (p: unknown[]) => { persistir: boolean; pedidos?: Record<string, unknown>[]; resultado: unknown }) => {
    const r = await fn(estado.pedidos);
    if (r.persistir) estado.pedidos = r.pedidos!;
    return r.resultado;
  },
}));
import { POST } from "./route";

const chamar = (body: unknown) => POST(new NextRequest("https://x.test/api/arquivar", {
  method: "POST", body: JSON.stringify(body), headers: { cookie: "auth-token=t" },
}));
const editando = (ms: number) => ({ id: "e", status: "novo", editStatus: "editing", editExpiresAt: new Date(Date.now() + ms).toISOString() });
const arquivado = (id: string) => estado.pedidos.find((p) => p.id === id)?.isArchived === true;

describe("POST /api/arquivar com cliente editando", () => {
  beforeEach(() => { estado.pedidos = [editando(60_000), { id: "n", status: "novo" }]; });

  it("arquivar todos mantém na fila o pedido em edição e diz quantos ficaram", async () => {
    expect(await (await chamar({ todos: true })).json()).toEqual({ ok: true, arquivados: 1, mantidosEditando: 1 });
    expect([arquivado("e"), arquivado("n")]).toEqual([false, true]);
  });
  it("arquivar só ele responde 409; edição vencida volta a arquivar", async () => {
    const res = await chamar({ id: "e" });
    expect([res.status, (await res.json()).code, arquivado("e")]).toEqual([409, "cliente_editando", false]);
    estado.pedidos = [editando(-1)];
    expect((await chamar({ id: "e" })).status).toBe(200);
    expect(arquivado("e")).toBe(true);
  });
});
