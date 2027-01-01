import { beforeEach, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const { autenticar, ler } = vi.hoisted(() => ({ autenticar: vi.fn(), ler: vi.fn() }));
vi.mock("@/lib/apiAuth", async (original) => ({ ...(await original<object>()), autenticarRequisicao: autenticar }));
vi.mock("@/lib/entregaWhatsapp", () => ({ lerResumoEntrega: ler }));
import { GET } from "./route";

const req = () => new NextRequest("https://chefedapizza.com.br/api/dev/entrega-whatsapp");
beforeEach(() => { ler.mockReset().mockResolvedValue([]); });

test("só dev lê os totais", async () => {
  autenticar.mockResolvedValue(null);
  expect((await GET(req())).status).toBe(401);
  for (const role of ["atendente", "admin"]) {
    autenticar.mockResolvedValue({ role });
    expect((await GET(req())).status).toBe(403);
  }
  expect(ler).not.toHaveBeenCalled();
  autenticar.mockResolvedValue({ role: "dev" });
  expect((await GET(req())).status).toBe(200);
});
