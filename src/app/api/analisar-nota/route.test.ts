import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn(async () => ({ content: [{ type: "text", text: '{"descricao":"Farinha","valor":10,"categoria":"ingredientes"}' }] })) }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: createMock }; } }));

import { POST } from "./route";
import { createToken } from "@/lib/auth";

async function req(role?: "admin" | "atendente") {
  const r = new NextRequest("http://localhost/api/analisar-nota", { method: "POST", body: JSON.stringify({ base64: "AAAA", mimeType: "image/png" }) });
  if (role) r.cookies.set("auth-token", await createToken({ username: "sintetico", name: "Sintético", role }));
  return r;
}

describe("POST /api/analisar-nota", () => {
  it("sem login ou sem perfil de gestão não chama a IA", async () => {
    expect((await POST(await req())).status).toBe(401);
    expect((await POST(await req("atendente"))).status).toBe(403);
    expect(createMock).not.toHaveBeenCalled();
  });
  it("admin logado analisa a nota", async () => {
    const r = await POST(await req("admin"));
    expect(r.status).toBe(200);
    expect(createMock).toHaveBeenCalledTimes(1);
  });
});
