import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown) => { store.set(key, value); return "OK"; }),
  };
  return { store, redisMock };
});

const { verifyTokenMock } = vi.hoisted(() => ({ verifyTokenMock: vi.fn() }));

vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/auth", () => ({ verifyToken: verifyTokenMock }));

import { GET, POST, DELETE } from "./route";
import { gravarDestinoConfirmado } from "@/lib/destinoEntrega.server";

function reqGET(comToken = true) {
  return new NextRequest("https://x.test/api/entregadores", {
    headers: comToken ? { cookie: "auth-token=tok" } : {},
  });
}

function reqBody(method: string, body: unknown, comToken = true) {
  return new NextRequest("https://x.test/api/entregadores", {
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
  redisMock.set.mockClear();
});

describe("GET /api/entregadores (leitura)", () => {
  it("401 sem cookie", async () => {
    const res = await GET(reqGET(false));
    expect(res.status).toBe(401);
  });

  it("403 role sem permissão (financeiro)", async () => {
    verifyTokenMock.mockResolvedValue({ role: "financeiro" });
    const res = await GET(reqGET());
    expect(res.status).toBe(403);
  });

  it("200 para atendente (call site real: /pedidos lê para atribuir entregador)", async () => {
    verifyTokenMock.mockResolvedValue({ role: "atendente" });
    const res = await GET(reqGET());
    expect(res.status).toBe(200);
  });

  it("distingue lista vazia de falha do banco", async () => {
    verifyTokenMock.mockResolvedValue({ role: "atendente" });
    const vazio = await GET(reqGET());
    expect(vazio.status).toBe(200);
    expect(await vazio.json()).toEqual([]);
    expect(vazio.headers.get("Cache-Control")).toBe("no-store");
    redisMock.get.mockRejectedValueOnce(new Error("falha simulada"));
    const erro = await GET(reqGET());
    expect(erro.status).toBe(503);
    expect(Array.isArray(await erro.json())).toBe(false);
  });

  it("oculta todos sem pino e libera os ativos com pino vinculado", async () => {
    verifyTokenMock.mockResolvedValue({ role: "atendente" });
    const ativo = { id: "um", nome: "Entregador", telefone: "86999999999", ativo: true };
    store.set("entregadores", [ativo, { ...ativo, id: "dois", ativo: false }]);
    const pedido = { id: "ped-1", tipoEntrega: "delivery", status: "em_preparo", endereco: "Rua Teste", bairro: "Centro" };
    store.set("pedidos", [pedido]);
    const consulta = () => GET(new NextRequest("https://x.test/api/entregadores?pedidoId=ped-1", { headers: { cookie: "auth-token=tok" } }));
    const semPino = await consulta();
    expect(await semPino.json()).toEqual([]);
    expect(semPino.headers.get("X-Chefe-Pino-Pendente")).toBe("1");
    await gravarDestinoConfirmado(pedido, { lat: -4.211, lng: -44.45 });
    expect(await (await consulta()).json()).toEqual([ativo]);
    store.set("pedidos", [{ ...pedido, endereco: "Rua diferente" }]);
    expect(await (await consulta()).json()).toEqual([]);
  });

  it("200 para admin e dev", async () => {
    for (const role of ["admin", "dev"]) {
      verifyTokenMock.mockResolvedValue({ role });
      const res = await GET(reqGET());
      expect(res.status).toBe(200);
    }
  });

  it("403 para contador e entregador (sem call site)", async () => {
    for (const role of ["contador", "entregador"]) {
      verifyTokenMock.mockResolvedValue({ role });
      const res = await GET(reqGET());
      expect(res.status).toBe(403);
    }
  });
});

describe("POST /api/entregadores (cadastro/edição — só /admin chama)", () => {
  const novo = { nome: "João", telefone: "86988887777" };

  it("401 sem cookie", async () => {
    const res = await POST(reqBody("POST", novo, false));
    expect(res.status).toBe(401);
  });

  it("403 para atendente (lê mas não cadastra/edita)", async () => {
    verifyTokenMock.mockResolvedValue({ role: "atendente" });
    const res = await POST(reqBody("POST", novo));
    expect(res.status).toBe(403);
    expect(redisMock.set).not.toHaveBeenCalled();
  });

  it("200 para admin e cria o registro", async () => {
    verifyTokenMock.mockResolvedValue({ role: "admin" });
    const res = await POST(reqBody("POST", novo));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.entregador.nome).toBe("João");
  });

  it("200 para dev", async () => {
    verifyTokenMock.mockResolvedValue({ role: "dev" });
    const res = await POST(reqBody("POST", novo));
    expect(res.status).toBe(200);
  });
});

describe("DELETE /api/entregadores (remoção — só /admin chama)", () => {
  const body = { id: "1" };

  it("401 sem cookie", async () => {
    const res = await DELETE(reqBody("DELETE", body, false));
    expect(res.status).toBe(401);
  });

  it("403 para atendente", async () => {
    verifyTokenMock.mockResolvedValue({ role: "atendente" });
    const res = await DELETE(reqBody("DELETE", body));
    expect(res.status).toBe(403);
  });

  it("200 para admin", async () => {
    store.set("entregadores", [{ id: "1", nome: "x", telefone: "86988887777", ativo: true }]);
    verifyTokenMock.mockResolvedValue({ role: "admin" });
    const res = await DELETE(reqBody("DELETE", body));
    expect(res.status).toBe(200);
  });
});
