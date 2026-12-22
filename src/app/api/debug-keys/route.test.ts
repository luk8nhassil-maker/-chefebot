import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { keysMock } = vi.hoisted(() => ({ keysMock: vi.fn(async () => ["perfil-cliente:5500000000000"]) }));
vi.mock("@/lib/redis", () => ({ redis: { keys: keysMock } }));

import { GET } from "./route";
import { createToken } from "@/lib/auth";

async function req(role?: "dev" | "admin") {
  const r = new NextRequest("http://localhost/api/debug-keys");
  if (role) r.cookies.set("auth-token", await createToken({ username: "sintetico", name: "Sintético", role }));
  return r;
}

describe("GET /api/debug-keys", () => {
  it("sem login ou sem perfil dev não lista chaves (que contêm telefones)", async () => {
    expect((await GET(await req())).status).toBe(401);
    expect((await GET(await req("admin"))).status).toBe(403);
    expect(keysMock).not.toHaveBeenCalled();
  });
  it("dev logado consulta", async () => {
    const r = await GET(await req("dev"));
    expect(r.status).toBe(200);
    expect((await r.json()).keys).toHaveLength(1);
  });
});
