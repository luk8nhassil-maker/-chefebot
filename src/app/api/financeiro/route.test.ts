import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    hgetall: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown) => { store.set(key, value); return "OK"; }),
  };
  return { store, redisMock };
});

const { verifyTokenMock } = vi.hoisted(() => ({ verifyTokenMock: vi.fn() }));

vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/auth", () => ({ verifyToken: verifyTokenMock }));

import { GET, POST, PATCH, DELETE } from "./route";

function reqGET(qs = "") {
  return new NextRequest(`https://x.test/api/financeiro${qs}`, {
    headers: { cookie: "auth-token=tok" },
  });
}

function reqBody(method: string, body: unknown, comToken = true) {
  return new NextRequest("https://x.test/api/financeiro", {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(comToken ? { cookie: "auth-token=tok" } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  store.clear();
  verifyTokenMock.mockReset();
  redisMock.get.mockClear();
  redisMock.hgetall.mockClear();
  redisMock.set.mockClear();
});

describe("GET /api/financeiro", () => {
  it("401 sem cookie", async () => {
    const req = new NextRequest("https://x.test/api/financeiro");
    const res = await GET(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.ok).toBe(false);
  });

  it("401 com token inválido", async () => {
    verifyTokenMock.mockResolvedValue(null);
    const res = await GET(reqGET());
    expect(res.status).toBe(401);
  });

  it("403 role sem permissão (entregador)", async () => {
    verifyTokenMock.mockResolvedValue({ role: "entregador" });
    const res = await GET(reqGET());
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.ok).toBe(false);
  });

  it("200 para financeiro", async () => {
    verifyTokenMock.mockResolvedValue({ role: "financeiro" });
    const res = await GET(reqGET("?mes=2026-07"));
    expect(res.status).toBe(200);
  });

  it("200 para contador (call site real: /contador lê /api/financeiro)", async () => {
    verifyTokenMock.mockResolvedValue({ role: "contador" });
    const res = await GET(reqGET());
    expect(res.status).toBe(200);
  });

  it("200 para admin e dev", async () => {
    for (const role of ["admin", "dev"]) {
      verifyTokenMock.mockResolvedValue({ role });
      const res = await GET(reqGET());
      expect(res.status).toBe(200);
    }
  });
});

describe("POST /api/financeiro (registrar/editar custo)", () => {
  const custo = { descricao: "Farinha", valor: "50", categoria: "ingredientes" };

  it("401 sem cookie", async () => {
    const res = await POST(reqBody("POST", custo, false));
    expect(res.status).toBe(401);
  });

  it("403 para contador (sem call site de escrita comprovado)", async () => {
    verifyTokenMock.mockResolvedValue({ role: "contador" });
    const res = await POST(reqBody("POST", custo));
    expect(res.status).toBe(403);
    expect(store.get("custos:2026-07")).toBeUndefined();
  });

  it("403 para atendente/entregador", async () => {
    for (const role of ["atendente", "entregador"]) {
      verifyTokenMock.mockResolvedValue({ role });
      const res = await POST(reqBody("POST", custo));
      expect(res.status).toBe(403);
    }
  });

  it("200 para financeiro e persiste o custo", async () => {
    verifyTokenMock.mockResolvedValue({ role: "financeiro" });
    const res = await POST(reqBody("POST", custo));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.custo.descricao).toBe("Farinha");
  });

  it("200 para admin", async () => {
    verifyTokenMock.mockResolvedValue({ role: "admin" });
    const res = await POST(reqBody("POST", custo));
    expect(res.status).toBe(200);
  });

  it("não escreve nada quando a autorização falha", async () => {
    verifyTokenMock.mockResolvedValue({ role: "contador" });
    await POST(reqBody("POST", custo));
    expect(redisMock.set).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/financeiro (fechar mês)", () => {
  const body = { mes: "2026-07" };

  it("401 sem cookie", async () => {
    const res = await PATCH(reqBody("PATCH", body, false));
    expect(res.status).toBe(401);
  });

  it("403 para financeiro (sem call site — só /contador fecha o mês)", async () => {
    verifyTokenMock.mockResolvedValue({ username: "ana", role: "financeiro" });
    const res = await PATCH(reqBody("PATCH", body));
    expect(res.status).toBe(403);
    expect(store.get("mes_status:2026-07")).toBeUndefined();
  });

  it("200 para contador e fecha o mês", async () => {
    verifyTokenMock.mockResolvedValue({ username: "carlos", role: "contador" });
    const res = await PATCH(reqBody("PATCH", body));
    expect(res.status).toBe(200);
    expect((store.get("mes_status:2026-07") as { fechado: boolean }).fechado).toBe(true);
  });

  it("200 para admin", async () => {
    verifyTokenMock.mockResolvedValue({ username: "brito", role: "admin" });
    const res = await PATCH(reqBody("PATCH", body));
    expect(res.status).toBe(200);
  });

  it("deriva fechadoPor do usuário autenticado, nunca do body — um body com fechadoPor: 'admin' não falsifica a identidade", async () => {
    verifyTokenMock.mockResolvedValue({ username: "carlos", role: "contador" });
    const res = await PATCH(reqBody("PATCH", { mes: "2026-07", fechadoPor: "admin" }));
    expect(res.status).toBe(200);
    const status = store.get("mes_status:2026-07") as { fechadoPor: string };
    expect(status.fechadoPor).toBe("carlos");
    expect(status.fechadoPor).not.toBe("admin");
  });

  it("o valor persistido de fechadoPor vem do JWT mesmo quando o body tenta sobrescrevê-lo com outro nome", async () => {
    verifyTokenMock.mockResolvedValue({ username: "maria", role: "admin" });
    const res = await PATCH(reqBody("PATCH", { mes: "2026-07", fechadoPor: "invasor" }));
    expect(res.status).toBe(200);
    const status = store.get("mes_status:2026-07") as { fechadoPor: string };
    expect(status.fechadoPor).toBe("maria");
  });
});

describe("DELETE /api/financeiro (remover custo)", () => {
  const body = { id: "1", mes: "2026-07" };

  it("401 sem cookie", async () => {
    const res = await DELETE(reqBody("DELETE", body, false));
    expect(res.status).toBe(401);
  });

  it("403 para contador", async () => {
    verifyTokenMock.mockResolvedValue({ role: "contador" });
    const res = await DELETE(reqBody("DELETE", body));
    expect(res.status).toBe(403);
  });

  it("200 para financeiro", async () => {
    store.set("custos:2026-07", [{ id: "1", descricao: "x", valor: 1, categoria: "outros", data: "01/07/2026", mes: "2026-07" }]);
    verifyTokenMock.mockResolvedValue({ role: "financeiro" });
    const res = await DELETE(reqBody("DELETE", body));
    expect(res.status).toBe(200);
  });
});

describe("respostas de erro não vazam dados sensíveis", () => {
  it("401 e 403 não incluem token, segredo ou stack", async () => {
    verifyTokenMock.mockResolvedValue({ role: "entregador" });
    const res = await GET(reqGET());
    const text = await res.text();
    expect(text).not.toMatch(/tok\b/);
    expect(text).not.toMatch(/AUTH_SECRET/i);
    expect(text).not.toMatch(/at\s+.*\(.*:\d+:\d+\)/); // stack trace shape
  });
});

describe("extrato financeiro compartilhado", () => {
  const custo = { id: "c1", descricao: "Farinha", valor: 15.9, categoria: "ingredientes", data: "31/10/2026", mes: "2026-10" }

  it("Financeiro e Contador leem os mesmos pedidos arquivados e despesas do mês", async () => {
    store.set("custos:2026-10", [custo])
    store.set("custos:2026-11", [{ ...custo, id: "c2", data: "01/11/2026", mes: "2026-11" }])
    store.set("pedidos", [
      { id: "arquivado", status: "entregue", isArchived: true, data: "29/10/2026", total: "35.10", telefone: "privado" },
      { id: "virada", status: "entregue", criadoEm: "2026-11-01T05:59:00.000Z", total: 24.2 },
      { id: "novembro", status: "entregue", criadoEm: "2026-11-01T06:00:00.000Z", total: 99 },
      { id: "cancelado", status: "cancelado", data: "31/10/2026", total: 100 },
    ])
    for (const role of ["financeiro", "contador"]) {
      verifyTokenMock.mockResolvedValue({ role })
      const res = await GET(reqGET("?mes=2026-10&extrato=mes"))
      expect(res.status).toBe(200)
      expect(res.headers.get("Cache-Control")).toBe("private, no-store")
      const extrato = await res.json()
      expect(extrato.custos).toEqual([custo])
      expect(extrato.pedidos.map((pedido: { id: string }) => pedido.id)).toEqual(["arquivado", "virada"])
      expect(extrato.pedidos[0]).not.toHaveProperty("telefone")
      expect(extrato.faturamento).toBe(59.3)
    }
    expect(redisMock.set).not.toHaveBeenCalled()
  })

  it("a semana cruza a virada do mês sem incluir datas futuras", async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-11-02T15:00:00Z"))
      verifyTokenMock.mockResolvedValue({ role: "financeiro" })
      store.set("custos:2026-10", [custo, { ...custo, id: "antigo", data: "20/10/2026" }])
      store.set("custos:2026-11", [{ ...custo, id: "c2", data: "01/11/2026" }])
      store.set("pedidos", [
        { id: "entregue", status: "entregue", data: "31/10/2026", total: 15 },
        { id: "futuro", status: "entregue", data: "03/11/2026", total: 50 },
      ])
      const extrato = await (await GET(reqGET("?mes=2026-11&extrato=semana"))).json()
      expect(extrato.custos.map((item: { id: string }) => item.id)).toEqual(["c1", "c2"])
      expect(extrato.faturamento).toBe(15)
    } finally {
      vi.useRealTimers()
    }
  })

  it("rejeita mês inválido e perfil operacional sem ler os dados", async () => {
    verifyTokenMock.mockResolvedValue({ role: "financeiro" })
    expect((await GET(reqGET("?mes=2026-13&extrato=mes"))).status).toBe(400)
    verifyTokenMock.mockResolvedValue({ role: "atendente" })
    expect((await GET(reqGET("?mes=2026-10&extrato=mes"))).status).toBe(403)
    expect(redisMock.get).not.toHaveBeenCalled()
  })

  it("uma falha de leitura retorna erro explícito e impede o fechamento", async () => {
    verifyTokenMock.mockResolvedValue({ role: "contador", username: "contador01" })
    redisMock.get.mockRejectedValueOnce(new Error("offline"))
    const leitura = await GET(reqGET("?mes=2026-10&extrato=mes"))
    expect(leitura.status).toBe(503)
    expect(await leitura.json()).toMatchObject({ ok: false })
    redisMock.get.mockRejectedValueOnce(new Error("offline"))
    const fechamento = await PATCH(reqBody("PATCH", { mes: "2026-10" }))
    expect(fechamento.status).toBe(500)
    expect(redisMock.set).not.toHaveBeenCalled()
  })
})

describe("arquivo financeiro mensal", () => {
  const registro = (pedidoId: string, expediente = "2026-11-10", totalCentavos = 3990) => ({
    pedidoId, expediente, totalCentavos, status: "entregue", escalonado: false,
  });
  const chave = "financeiro:pedidos:v1:2026-11";
  it("combina 1103 vendas arquivadas com vendas atuais, exclui cancelados e escalonados e elimina sobreposição", async () => {
    verifyTokenMock.mockResolvedValue({ role: "financeiro" });
    const registros = Array.from({ length: 1103 }, (_, i) => registro("venda-" + i));
    store.set(chave, Object.fromEntries([...registros,
      { ...registro("cancelado"), status: "cancelado" },
      { ...registro("agendado"), escalonado: true },
      registro("cancelado-atual"),
    ].map(r => [r.pedidoId, r])));
    store.set("pedidos", [
      { id: "venda-0", status: "entregue", data: "10/11/2026", total: 40, cliente: "Atual" },
      { id: "novo", status: "entregue", data: "29/11/2026", total: 10 },
      { id: "cancelado-atual", status: "cancelado", data: "10/11/2026", total: 39.9 },
    ]);
    const resposta = await GET(reqGET("?mes=2026-11&extrato=mes"));
    expect(resposta.status).toBe(200);
    const extrato = await resposta.json();
    expect(extrato.pedidos).toHaveLength(1104);
    expect(extrato.faturamento).toBe((1102 * 3990 + 4000 + 1000) / 100);
    expect(extrato.pedidos.find((p: { id: string }) => p.id === "venda-0").cliente).toBe("Atual");
    expect(redisMock.set).not.toHaveBeenCalled();
    expect(redisMock.get.mock.invocationCallOrder[2]).toBeLessThan(redisMock.hgetall.mock.invocationCallOrder[0]);
  });
  it("considera os dois meses da semana e ignora registros fora do intervalo", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-02T15:00:00Z"));
      verifyTokenMock.mockResolvedValue({ role: "contador" });
      store.set("financeiro:pedidos:v1:2026-10", { a: registro("a", "2026-10-31"), b: registro("b", "2026-10-01") });
      store.set(chave, { c: registro("c", "2026-11-01"), d: registro("d", "2026-11-03") });
      const res = await GET(reqGET("?mes=2026-11&extrato=semana"));
      expect(res.status).toBe(200);
      expect((await res.json()).faturamento).toBe(79.8);
    } finally { vi.useRealTimers(); }
  });
  it("falha explicitamente quando o arquivo não pode ser consultado ou não comprova elegibilidade", async () => {
    verifyTokenMock.mockResolvedValue({ role: "contador", username: "contador01" });
    redisMock.hgetall.mockRejectedValueOnce(new Error("offline"));
    expect((await GET(reqGET("?mes=2026-11&extrato=mes"))).status).toBe(503);
    store.set(chave, { legado: { ...registro("legado"), escalonado: undefined } });
    expect((await GET(reqGET("?mes=2026-11&extrato=mes"))).status).toBe(503);
    expect((await PATCH(reqBody("PATCH", { mes: "2026-11" }))).status).toBe(500);
    expect(redisMock.set).not.toHaveBeenCalled();
  });
});
