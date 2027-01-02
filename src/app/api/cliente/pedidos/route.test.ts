import { vi, describe, test, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/clienteAuth", () => ({
  CLIENTE_COOKIE: "cliente-token",
  // A rota usa lerSessaoCliente (cookie ou Bearer); o mock resolve o mesmo
  // mapa de tokens de teste a partir do cookie do request.
  lerSessaoCliente: vi.fn(async (req: { cookies: { get(n: string): { value: string } | undefined } }) => {
    const token = req.cookies.get("cliente-token")?.value ?? "";
    if (token === "token-cliente-a") return { clienteId: "cli_a", telefone: "11900000001" };
    if (token === "token-cliente-b") return { clienteId: "cli_b", telefone: "11900000002" };
    if (token === "token-cliente-fantasma") return { clienteId: "cli_fantasma", telefone: "11900000099" };
    // Perfil com telefone verificado salvo SEM DDI — pedido antigo (abaixo)
    // está salvo COM DDI 55.
    if (token === "token-cliente-c") return { clienteId: "cli_c", telefone: "99974000691" };
    // Perfil com telefone verificado salvo COM DDI — pedido antigo (abaixo)
    // está salvo SEM DDI.
    if (token === "token-cliente-d") return { clienteId: "cli_d", telefone: "5588988887777" };
    return null;
  }),
}));

vi.mock("@/lib/clientes", () => ({
  buscarClientePorId: vi.fn(async (clienteId: string) => {
    if (clienteId === "cli_a") return { clienteId: "cli_a", telefone: "11900000001", nome: "Cliente A", createdAt: "", updatedAt: "", lastLoginAt: "" };
    if (clienteId === "cli_b") return { clienteId: "cli_b", telefone: "11900000002", nome: "Cliente B", createdAt: "", updatedAt: "", lastLoginAt: "" };
    if (clienteId === "cli_c") return { clienteId: "cli_c", telefone: "99974000691", nome: "Cliente C", createdAt: "", updatedAt: "", lastLoginAt: "" };
    if (clienteId === "cli_d") return { clienteId: "cli_d", telefone: "5588988887777", nome: "Cliente D", createdAt: "", updatedAt: "", lastLoginAt: "" };
    // cli_fantasma: token válido mas cliente não existe mais no cadastro.
    return null;
  }),
}));

const PEDIDOS_FIXTURE = [
  // Pedido recente do cliente A, criado depois da Área do Cliente (clienteId direto).
  {
    id: "1700000000000",
    clienteId: "cli_a",
    telefone: "11900000001",
    numero: 10,
    cliente: "Ana",
    data: "10/01/2026",
    horario: "20:00",
    total: 55.9,
    status: "entregue",
    tipoEntrega: "delivery",
    itens: ["1x Pizza G - Calabresa"],
    pagamento: "Pix",
    bairro: "Centro",
    statusToken: "segredo-token-1",
    acompanhamentoToken: "segredo-acomp-1",
    pix: { qrCode: "segredo-pix" },
  },
  // Pedido do cliente B — nunca deve aparecer para o cliente A.
  {
    id: "1700000000001",
    clienteId: "cli_b",
    telefone: "11900000002",
    numero: 11,
    total: 60,
    status: "entregue",
    itens: ["1x Pizza M - Frango"],
  },
  // Pedido antigo, anterior à Área do Cliente: sem clienteId, mas telefone
  // bate com o do cliente A (verificado por OTP) — deve ser incluído.
  {
    id: "1600000000000",
    telefone: "(11) 90000-0001",
    numero: 3,
    total: 40,
    status: "cancelado",
    itens: ["1x Lanche X"],
  },
  // Pedido antigo de outro telefone — nunca deve aparecer para o cliente A.
  {
    id: "1600000000001",
    telefone: "11900000009",
    numero: 4,
    total: 30,
    status: "entregue",
    itens: ["1x Suco"],
  },
  // Pedido arquivado do cliente A — deve continuar aparecendo (histórico completo).
  {
    id: "1650000000000",
    clienteId: "cli_a",
    numero: 7,
    total: 45,
    status: "cancelado",
    isArchived: true,
    itens: ["1x Pizza P - Portuguesa"],
  },
  // Mesmo id repetido na fonte (anomalia defensiva) — nunca deve duplicar na resposta.
  {
    id: "1700000000000",
    clienteId: "cli_a",
    numero: 10,
    total: 55.9,
    status: "entregue",
    itens: ["1x Pizza G - Calabresa"],
  },
  // Pedido antigo do cliente C, salvo COM DDI 55 — perfil do cliente C está
  // salvo SEM DDI ("99974000691"). Precisa aparecer (hotfix de canonização).
  {
    id: "1500000000000",
    telefone: "5599974000691",
    numero: 1,
    total: 20,
    status: "entregue",
    itens: ["1x Pizza P - Calabresa"],
  },
  // Pedido antigo do cliente D, salvo SEM DDI — perfil do cliente D está
  // salvo COM DDI ("5588988887777"). Precisa aparecer (caso inverso).
  {
    id: "1500000000001",
    telefone: "88988887777",
    numero: 2,
    total: 25,
    status: "entregue",
    itens: ["1x Pizza P - Frango"],
  },
  // Pedido antigo de um telefone parecido mas diferente do cliente C —
  // nunca deve aparecer para cli_c mesmo após a canonização.
  {
    id: "1500000000002",
    telefone: "5599974000699",
    numero: 5,
    total: 99,
    status: "entregue",
    itens: ["1x Pizza G - Baiana"],
  },
];

vi.mock("@/lib/redis", () => ({
  redis: { get: vi.fn(async () => PEDIDOS_FIXTURE), mget: vi.fn(), eval: vi.fn(async () => []) },
}));

import { GET } from "./route";
import { prepararBilheteCliente } from "@/lib/arquivoBilhetesCliente.server";
import { redis } from "@/lib/redis";

beforeEach(() => {
  vi.stubEnv("BILHETES_ARQUIVO_SECRET", "segredo-estavel-ficticio");
  vi.mocked(redis.eval).mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

function requestComCookie(token?: string, query = "") {
  const url = `http://localhost/api/cliente/pedidos${query}`;
  const init = token ? { headers: { cookie: `cliente-token=${token}` } } : undefined;
  return new NextRequest(url, init);
}

describe("GET /api/cliente/pedidos — autenticação", () => {
  test("sem cookie retorna 401", async () => {
    const res = await GET(requestComCookie());
    expect(res.status).toBe(401);
  });

  test("token inválido/adulterado retorna 401", async () => {
    const res = await GET(requestComCookie("token-adulterado"));
    expect(res.status).toBe(401);
  });

  test("token válido mas cliente inexistente no cadastro retorna 401", async () => {
    const res = await GET(requestComCookie("token-cliente-fantasma"));
    expect(res.status).toBe(401);
  });

  test("nunca aceita clienteId/telefone por query string para trocar de cliente", async () => {
    const res = await GET(requestComCookie("token-cliente-a", "?clienteId=cli_b&telefone=11900000002"));
    const body = await res.json();
    expect(res.status).toBe(200);
    // Mesmo com query maliciosa, só os pedidos do cliente A (do cookie) voltam.
    expect(body.pedidos.every((p: { id: string }) => ["1700000000000", "1600000000000", "1650000000000"].includes(p.id))).toBe(true);
    expect(body.pedidos.some((p: { id: string }) => p.id === "1700000000001")).toBe(false);
  });
});

describe("GET /api/cliente/pedidos — associação por clienteId e telefone verificado", () => {
  test("retorna só os pedidos do cliente autenticado (por clienteId)", async () => {
    const res = await GET(requestComCookie("token-cliente-b"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.pedidos).toHaveLength(1);
    expect(body.pedidos[0].id).toBe("1700000000001");
  });

  test("inclui pedido antigo sem clienteId quando o telefone verificado coincide", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    const body = await res.json();
    expect(body.pedidos.some((p: { id: string }) => p.id === "1600000000000")).toBe(true);
  });

  test("exclui pedidos com outro telefone (sem clienteId)", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    const body = await res.json();
    expect(body.pedidos.some((p: { id: string }) => p.id === "1600000000001")).toBe(false);
  });

  test("deduplica pedidos com o mesmo id (anomalia defensiva) e inclui ativos + arquivados", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    const body = await res.json();
    const ids = body.pedidos.map((p: { id: string }) => p.id);
    expect(ids.filter((id: string) => id === "1700000000000")).toHaveLength(1);
    expect(body.pedidos.some((p: { id: string; isArchived?: boolean }) => p.id === "1650000000000" && p.isArchived === true)).toBe(true);
  });

  test("não limita a cinco/dez pedidos — retorna o histórico completo do cliente", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    const body = await res.json();
    // Cliente A tem 3 pedidos únicos na fonte (1700000000000, 1600000000000, 1650000000000).
    expect(body.pedidos).toHaveLength(3);
  });

  test("ordena do mais novo para o mais antigo (timestamp numérico do id)", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    const body = await res.json();
    const ids = body.pedidos.map((p: { id: string }) => p.id);
    expect(ids).toEqual(["1700000000000", "1650000000000", "1600000000000"]);
  });
});

describe("GET /api/cliente/pedidos — hotfix: associação por telefone com/sem DDI 55", () => {
  test("perfil salvo sem DDI + pedido antigo salvo com DDI -> pedido aparece", async () => {
    const res = await GET(requestComCookie("token-cliente-c"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.pedidos.some((p: { id: string }) => p.id === "1500000000000")).toBe(true);
  });

  test("caso inverso: perfil salvo com DDI + pedido antigo salvo sem DDI -> pedido aparece", async () => {
    const res = await GET(requestComCookie("token-cliente-d"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.pedidos.some((p: { id: string }) => p.id === "1500000000001")).toBe(true);
  });

  test("pedido antigo de outro telefone nunca aparece, mesmo canonizando DDI", async () => {
    const res = await GET(requestComCookie("token-cliente-c"));
    const body = await res.json();
    expect(body.pedidos.some((p: { id: string }) => p.id === "1500000000002")).toBe(false);
    expect(body.pedidos).toHaveLength(1);
  });

  test("resposta desses pedidos continua sanitizada (sem telefone/clienteId/tokens)", async () => {
    const res = await GET(requestComCookie("token-cliente-c"));
    const texto = JSON.stringify(await res.json());
    expect(texto).not.toContain("99974000691");
    expect(texto).not.toContain("5599974000691");
    expect(texto).not.toContain("cli_c");
    expect(texto).not.toContain("telefone");
    expect(texto).not.toContain("clienteId");
  });
});

describe("GET /api/cliente/pedidos — sanitização (nunca vaza dado sensível)", () => {
  test("resposta nunca contém telefone, clienteId, tokens ou metadados de Pix", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    const texto = JSON.stringify(await res.json());
    expect(texto).not.toContain("11900000001");
    expect(texto).not.toContain("cli_a");
    expect(texto).not.toContain("clienteId");
    expect(texto).not.toContain("telefone");
    expect(texto).not.toContain("statusToken");
    expect(texto).not.toContain("acompanhamentoToken");
    expect(texto).not.toContain("segredo");
    expect(texto).not.toContain("pix");
  });

  test("mantém os campos públicos esperados no resumo", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    const body = await res.json();
    const p = body.pedidos.find((x: { id: string }) => x.id === "1700000000000");
    expect(p).toMatchObject({
      id: "1700000000000",
      numero: 10,
      cliente: "Ana",
      data: "10/01/2026",
      horario: "20:00",
      total: 55.9,
      status: "entregue",
      tipoEntrega: "delivery",
      pagamento: "Pix",
      bairro: "Centro",
    });
    expect(Array.isArray(p.itens)).toBe(true);
  });

  test("responde com Cache-Control: no-store", async () => {
    const res = await GET(requestComCookie("token-cliente-a"));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("Selo de entrega em rota", () => {
  test("usa a fila e o GPS da rota ativa do próprio cliente, sem expor coordenadas ou sessão", async () => {
    const agora = Date.now();
    const id = PEDIDOS_FIXTURE[0].id;
    const terceiro = PEDIDOS_FIXTURE[1].id;
    vi.mocked(redis.get).mockResolvedValueOnce([
      { ...PEDIDOS_FIXTURE[0], status: "saiu_entrega", entregador: { id: "motoboy-a" } },
      { ...PEDIDOS_FIXTURE[1], status: "saiu_entrega", tipoEntrega: "delivery", entregador: { id: "motoboy-b" } }
    ]);
    vi.mocked(redis.mget).mockResolvedValueOnce([
      [{ pedidoId: id, status: "em_rota" }],
      { pedidoId: id, iniciouEm: agora - 10000, sessaoId: "sessao-gps" },
      { pedidoId: id, entregadorId: "motoboy-a", lat: -4.21, lng: -44.45, timestamp: agora - 1000, sessaoGpsId: "sessao-gps" },
    ]);
    const data = await (await GET(requestComCookie("token-cliente-a"))).json();
    expect(data.pedidos).toHaveLength(1);
    expect(data.pedidos[0]).toMatchObject({ id, rotaAoVivo: true, rotaIniciada: true });
    expect(vi.mocked(redis.mget)).toHaveBeenLastCalledWith("entregador:pedidos:motoboy-a", "entregador:rota-gps-ativa:motoboy-a", "loc:" + id);
    const texto = JSON.stringify(data);
    for (const interno of ["lat", "entregadorId", "sessao-gps", terceiro]) expect(texto).not.toContain(interno);
  });

  test.each(["atribuido", "velho", "sessao-diferente", "falha"])("não mostra selo quando o GPS está %s", async (motivo) => {
    const agora = Date.now();
    const id = PEDIDOS_FIXTURE[0].id;
    vi.mocked(redis.get).mockResolvedValueOnce([{ ...PEDIDOS_FIXTURE[0], status: "saiu_entrega", entregador: { id: "motoboy-a" } }]);
    if (motivo === "falha") vi.mocked(redis.mget).mockRejectedValueOnce(new Error("redis indisponível"));
    else vi.mocked(redis.mget).mockResolvedValueOnce([
      [{ pedidoId: id, status: motivo === "atribuido" ? "pendente" : "em_rota" }],
      { pedidoId: id, iniciouEm: agora - 80000, sessaoId: "sessao-gps" },
      { pedidoId: id, entregadorId: "motoboy-a", lat: -4.21, lng: -44.45, timestamp: agora - (motivo === "velho" ? 45000 : 1000), sessaoGpsId: motivo === "sessao-diferente" ? "outra" : "sessao-gps" },
    ]);
    const res = await GET(requestComCookie("token-cliente-a"));
    expect(res.status).toBe(200);
    expect((await res.json()).pedidos[0]).not.toHaveProperty("rotaAoVivo");
  });
});

describe("Saiu abre o mapa no bilhete", () => {
  test("sem motoboy acionado ou sem pino marca mapaAguardandoLocalizacao; acionado aguardando, não", async () => {
    vi.mocked(redis.get).mockResolvedValueOnce([{ ...PEDIDOS_FIXTURE[0], status: "saiu_entrega", tipoEntrega: "delivery", entregador: undefined }]);
    let data = await (await GET(requestComCookie("token-cliente-a"))).json();
    expect(data.pedidos[0]).toMatchObject({ mapaAguardandoLocalizacao: true });
    expect(data.pedidos[0]).not.toHaveProperty("rotaAoVivo");
    expect(data.pedidos[0]).not.toHaveProperty("semMapa");
    vi.mocked(redis.get).mockResolvedValueOnce([{ ...PEDIDOS_FIXTURE[0], status: "saiu_entrega", tipoEntrega: "delivery", entregador: { id: "motoboy-a" }, saidaSemPino: true }]);
    vi.mocked(redis.mget).mockResolvedValueOnce([[{ pedidoId: PEDIDOS_FIXTURE[0].id, status: "em_rota" }], null, null]);
    data = await (await GET(requestComCookie("token-cliente-a"))).json();
    expect(data.pedidos[0]).toMatchObject({ mapaAguardandoLocalizacao: true });
    vi.mocked(redis.get).mockResolvedValueOnce([{ ...PEDIDOS_FIXTURE[0], status: "saiu_entrega", tipoEntrega: "delivery", entregador: { id: "motoboy-a" } }]);
    vi.mocked(redis.mget).mockResolvedValueOnce([[{ pedidoId: PEDIDOS_FIXTURE[0].id, status: "pendente" }], null, null]);
    data = await (await GET(requestComCookie("token-cliente-a"))).json();
    expect(data.pedidos[0]).not.toHaveProperty("mapaAguardandoLocalizacao");
  });
});

describe("GET /api/cliente/pedidos — arquivo durável de bilhetes", () => {
  test("mescla papel terminal de dezenas de dias, sem duplicar e sem filtrar cancelados", async () => {
    const antigo = prepararBilheteCliente({
      id: "1599000000000", telefone: "+55 11 90000-0001", status: "cancelado", data: "01/09/2020", itens: ["1x Pizza"],
    }, 5000)!;
    const pedeDuplicado = prepararBilheteCliente({
      ...PEDIDOS_FIXTURE[0], status: "cancelado", itens: ["Outro item"],
    }, 1)!;
    const conflito = prepararBilheteCliente({
      ...PEDIDOS_FIXTURE[1], clienteId: "cli_a",
    }, 1)!;
    vi.mocked(redis.eval).mockImplementation(async (_script, keys) => keys.flatMap(key => ({
      [antigo.chave]: [antigo.bilhete],
      [pedeDuplicado.chave]: [pedeDuplicado.bilhete, conflito.bilhete],
    })[key] ?? []));
    const res = await GET(requestComCookie("token-cliente-a"));
    expect(res.status).toBe(200);
    expect(redis.eval).toHaveBeenLastCalledWith(expect.stringContaining("HVALS"), [pedeDuplicado.chave, antigo.chave], []);
    const { pedidos } = await res.json();
    expect(pedidos.map((p: { id: string }) => p.id)).toEqual([
      "1700000000000", "1650000000000", "1600000000000", "1599000000000",
    ]);
    expect(pedidos[0]).toMatchObject({ status: "entregue", total: 55.9 });
    expect(pedidos.at(-1)).toMatchObject({ status: "cancelado", total: 50, itens: ["1x Pizza"] });
    const outraConta = await GET(requestComCookie("token-cliente-b"));
    expect((await outraConta.json()).pedidos.map((p: { id: string }) => p.id)).toEqual(["1700000000001"]);
  });

  test("erros de Redis e de configuração não fingem que o histórico está vazio", async () => {
    vi.mocked(redis.eval).mockRejectedValueOnce(new Error("arquivo indisponível"));
    expect((await GET(requestComCookie("token-cliente-a"))).status).toBe(502);
    vi.stubEnv("BILHETES_ARQUIVO_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "");
    expect((await GET(requestComCookie("token-cliente-a"))).status).toBe(502);
  });
});
