import { expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const { usuario, aprovar } = vi.hoisted(() => ({ usuario: { role: "" }, aprovar: vi.fn(async () => true) }));
vi.mock("@/lib/auth", () => ({ verifyToken: async () => (usuario.role ? { username: "u", name: "U", role: usuario.role } : null) }));
vi.mock("@/lib/sinalWhatsapp", () => ({ lerSinalWhatsapp: async () => ({ nivel: "ok" }), aprovarVersaoEvolution: aprovar }));

import { GET, POST } from "./route";

const req = (method = "GET") =>
  new NextRequest("http://localhost/api/whatsapp/sinal", { method, headers: { cookie: "auth-token=x" }, ...(method === "POST" ? { body: JSON.stringify({ versao: "2.5.0" }) } : {}) });

test("equipe vê o sinal; só admin e dev aprovam a versão", async () => {
  expect((await GET(req())).status).toBe(401);
  usuario.role = "entregador";
  expect((await GET(req())).status).toBe(403);
  usuario.role = "atendente";
  expect(await (await GET(req())).json()).toEqual({ ok: true, sinal: { nivel: "ok" }, podeResolver: false });
  expect((await POST(req("POST"))).status).toBe(403);
  expect(aprovar).not.toHaveBeenCalled();
  usuario.role = "admin";
  expect((await POST(req("POST"))).status).toBe(200);
});
