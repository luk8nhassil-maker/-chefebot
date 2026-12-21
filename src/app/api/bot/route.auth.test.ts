import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { redisMock } = vi.hoisted(() => ({ redisMock: { del: vi.fn(async () => 1) } }));
const { mutarPedidosMock } = vi.hoisted(() => ({ mutarPedidosMock: vi.fn(async () => undefined) }));
vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/pedidosConcorrencia", () => ({ mutarPedidos: mutarPedidosMock }));
vi.mock("@/lib/numeracao", () => ({ gerarIdPedidoUnico: async () => "id-sintetico", proximoNumeroPedido: async () => 1 }));
vi.mock("@/lib/fallbackInteligente", () => ({ resolverFallbackInteligente: async (x: { mensagensFallback: string[] }) => ({ messages: x.mensagensFallback }) }));
vi.mock("@/lib/bot", async (orig) => ({
  ...await orig<typeof import("@/lib/bot")>(),
  createInitialSession: () => ({ step: "inicio", cart: [] }),
  processMessage: (_m: string, s: unknown) => ({ session: s, messages: ["ok"], escalar: false }),
}));

import { DELETE, POST } from "./route";
import { POST as RESET } from "../reset-session/route";
import { createToken } from "@/lib/auth";

const sessaoConfirmar = { step: "confirm", cart: [{ name: "Pizza", price: 0.01 }], deliveryFee: 0, deliveryType: "retirada" };
async function r(url: string, method: string, body?: unknown, role?: "admin" | "dev" | "atendente") {
  const q = new NextRequest(`http://localhost${url}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (role) q.cookies.set("auth-token", await createToken({ username: "sintetico", name: "Sintético", role }));
  return q;
}

describe("simulador /api/bot e reset de sessão — autorização", () => {
  beforeEach(() => vi.clearAllMocks());

  it("visitante sem login conversa, mas o pedido simulado NÃO entra na fila real", async () => {
    const res = await POST(await r("/api/bot", "POST", { message: "1", session: sessaoConfirmar, phone: "5500000000000" }));
    expect(res.status).toBe(200);
    expect((await res.json()).pedidoSimulado).toBe(true);
    expect(mutarPedidosMock).not.toHaveBeenCalled();
  });

  it("equipe logada continua gravando o pedido do simulador", async () => {
    const res = await POST(await r("/api/bot", "POST", { message: "1", session: sessaoConfirmar, phone: "5500000000000" }, "atendente"));
    expect(res.status).toBe(200);
    expect(mutarPedidosMock).toHaveBeenCalledTimes(1);
  });

  it("DELETE (apagar todos os pedidos) exige perfil dev", async () => {
    expect((await DELETE(await r("/api/bot", "DELETE"))).status).toBe(401);
    expect((await DELETE(await r("/api/bot", "DELETE", undefined, "admin"))).status).toBe(403);
    expect(redisMock.del).not.toHaveBeenCalled();
    expect((await DELETE(await r("/api/bot", "DELETE", undefined, "dev"))).status).toBe(200);
    expect(redisMock.del).toHaveBeenCalledWith("pedidos");
  });

  it("reset de sessão exige admin/dev", async () => {
    expect((await RESET(await r("/api/reset-session", "POST", { phone: "5500000000000" }))).status).toBe(401);
    expect((await RESET(await r("/api/reset-session", "POST", { phone: "5500000000000" }, "atendente"))).status).toBe(403);
    expect(redisMock.del).not.toHaveBeenCalled();
    expect((await RESET(await r("/api/reset-session", "POST", { phone: "5500000000000" }, "admin"))).status).toBe(200);
    expect(redisMock.del).toHaveBeenCalled();
  });
});
