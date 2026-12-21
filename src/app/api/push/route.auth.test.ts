import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { redisMock, sendMock } = vi.hoisted(() => ({
  redisMock: { set: vi.fn(async () => "OK"), keys: vi.fn(async () => ["push:abc"]), get: vi.fn(async () => ({ endpoint: "https://push.invalid/x", keys: { p256dh: "p", auth: "a" } })) },
  sendMock: vi.fn(async () => ({})),
}));
vi.mock("@upstash/redis", () => ({ Redis: class { constructor() { return redisMock; } } }));
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification: sendMock } }));

import { POST } from "./route";
import { createToken } from "@/lib/auth";
import { cabecalhoPushInterno } from "@/lib/pushInterno";

async function req(body: unknown, opts: { equipe?: boolean; interno?: boolean } = {}) {
  const r = new NextRequest("http://localhost/api/push", { method: "POST", body: JSON.stringify(body), headers: opts.interno ? cabecalhoPushInterno() : {} });
  if (opts.equipe) r.cookies.set("auth-token", await createToken({ username: "sintetico", name: "Sintético", role: "atendente" }));
  return r;
}
const sub = { endpoint: "https://push.invalid/abc", keys: { p256dh: "p", auth: "a" } };

describe("POST /api/push — autorização", () => {
  beforeEach(() => vi.clearAllMocks());
  it("visitante não dispara notificação nem inscreve aparelho", async () => {
    expect((await POST(await req({ action: "notify", title: "golpe" }))).status).toBe(401);
    expect((await POST(await req({ action: "subscribe", subscription: sub }))).status).toBe(401);
    expect(sendMock).not.toHaveBeenCalled();
    expect(redisMock.set).not.toHaveBeenCalled();
  });
  it("cabeçalho interno forjado é recusado", async () => {
    const r = new NextRequest("http://localhost/api/push", { method: "POST", body: JSON.stringify({ action: "notify" }), headers: { "x-chefebot-push-interno": "0".repeat(64) } });
    expect((await POST(r)).status).toBe(401);
  });
  it("rota interna (cabeçalho assinado) notifica; equipe logada inscreve", async () => {
    expect((await POST(await req({ action: "notify", title: "Pedido #1" }, { interno: true }))).status).toBe(200);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect((await POST(await req({ action: "subscribe", subscription: sub }, { equipe: true }))).status).toBe(200);
  });
});
