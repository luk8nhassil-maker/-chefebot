import { afterEach, describe, expect, it, vi } from "vitest";

const { zrange, efetivar } = vi.hoisted(() => ({
  zrange: vi.fn(async () => ["ped-a", "ped-b"]),
  efetivar: vi.fn(async (_id: string) => {}),
}));
vi.mock("@/lib/redis", () => ({ redis: { zrange } }));
vi.mock("@/lib/efetivarEntrega.server", () => ({
  CHAVE_ENTREGAS_PENDENTES: "entregas-pendentes",
  efetivarEntregaPendente: efetivar,
}));
vi.mock("@/lib/vercelProjeto", () => ({ ehProjetoVercelLegado: () => false }));

import { GET } from "./route";
const req = (authorization: string) => new Request("https://example.test/api/cron/entregas-confirmadas", { headers: { authorization } });

afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe("cron entregas confirmadas", () => {
  it("falha fechado quando não há segredo e não visita a fila", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(req("Bearer undefined"))).status).toBe(401);
    expect(zrange).not.toHaveBeenCalled();
  });

  it("tenta apenas vencidas em lote e continua se uma falhar", async () => {
    vi.stubEnv("CRON_SECRET", "segredo-ficticio");
    efetivar.mockRejectedValueOnce(new Error("Indisponível"));
    const res = await GET(req("Bearer segredo-ficticio"));
    expect(await res.json()).toEqual({ ok: true, pendentes: 1 });
    expect(zrange).toHaveBeenCalledWith("entregas-pendentes", "-inf", expect.any(Number), { byScore: true, offset: 0, count: 15 });
    expect(efetivar.mock.calls).toEqual([["ped-a"], ["ped-b"]]);
  });
});
