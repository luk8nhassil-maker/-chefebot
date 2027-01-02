import { vi, describe, test, expect } from "vitest";
import { NextRequest } from "next/server";

const CONFIG_MOCK = vi.hoisted(() => ({
  nomePizzaria: "Chefe da Pizza",
  horaAbertura: 18,
  horaFechamento: 23,
  chavePix: "chave-pix-secreta",
  nomeTitularPix: "Fulano de Tal",
  limitePico: 0,
  whatsappPizzaria: "5511999999999",
  tempoEntregaDelivery: "40-60 minutos",
  tempoEntregaRetirada: "20-30 minutos",
}));

vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn().mockResolvedValue(CONFIG_MOCK),
    set: vi.fn().mockResolvedValue("OK"),
  },
}));

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    verifyToken: vi.fn(async (token: string) => {
      const role = { "token-admin": "admin", "token-dev": "dev", "token-atendente": "atendente" }[token];
      return role ? { username: `dev-${role}`, name: `Dev QA (${role})`, role } : null;
    }),
  };
});

import { redis } from "@/lib/redis";
import { GET, PATCH, POST } from "./route";

function requestComCookie(token?: string) {
  const url = "http://localhost/api/configuracoes";
  const init = token ? { headers: { cookie: `auth-token=${token}` } } : undefined;
  return new NextRequest(url, init);
}

function requestComBody(method: "POST" | "PATCH", token: string | undefined, body: Record<string, unknown>) {
  const url = "http://localhost/api/configuracoes";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.cookie = `auth-token=${token}`;
  return new NextRequest(url, { method, headers, body: JSON.stringify(body) });
}

function postRequestComCookie(token: string | undefined, body: Record<string, unknown>) {
  return requestComBody("POST", token, body);
}

describe("GET /api/configuracoes — autorizacao e sanitizacao por role", () => {
  test("sem cookie retorna 401", async () => {
    const res = await GET(requestComCookie());
    expect(res.status).toBe(401);
  });

  test("role admin retorna 200 com chavePix e nomeTitularPix", async () => {
    const res = await GET(requestComCookie("token-admin"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.chavePix).toBe("chave-pix-secreta");
    expect(body.nomeTitularPix).toBe("Fulano de Tal");
  });

  test("role dev retorna 200 com chavePix e nomeTitularPix", async () => {
    const res = await GET(requestComCookie("token-dev"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.chavePix).toBe("chave-pix-secreta");
    expect(body.nomeTitularPix).toBe("Fulano de Tal");
  });

  test("role atendente retorna 200 sem chavePix e sem nomeTitularPix", async () => {
    const res = await GET(requestComCookie("token-atendente"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.chavePix).toBeUndefined();
    expect(body.nomeTitularPix).toBeUndefined();
    expect(body.nomePizzaria).toBe("Chefe da Pizza");
  });
});

describe("POST /api/configuracoes — autorizacao e protecao do Pix por role", () => {
  const payloadComPix = {
    nomePizzaria: "Chefe da Pizza",
    horaAbertura: 18,
    horaFechamento: 23,
    chavePix: "chave-pix-tentativa-invasora",
    nomeTitularPix: "Invasor",
    whatsappPizzaria: "5511999999999",
    tempoEntregaDelivery: "40-60 minutos",
    tempoEntregaRetirada: "20-30 minutos",
  };

  test("sem cookie retorna 401 e nao chama redis.set", async () => {
    vi.mocked(redis.set).mockClear();
    const res = await POST(postRequestComCookie(undefined, payloadComPix));
    expect(res.status).toBe(401);
    expect(redis.set).not.toHaveBeenCalled();
  });

  test("token invalido retorna 401 e nao chama redis.set", async () => {
    vi.mocked(redis.set).mockClear();
    const res = await POST(postRequestComCookie("token-inexistente", payloadComPix));
    expect(res.status).toBe(401);
    expect(redis.set).not.toHaveBeenCalled();
  });

  test("role admin salva com sucesso, incluindo chavePix e nomeTitularPix", async () => {
    const res = await POST(postRequestComCookie("token-admin", payloadComPix));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.chavePix).toBe("chave-pix-tentativa-invasora");
    expect(body.config.nomeTitularPix).toBe("Invasor");
  });

  test("role dev salva com sucesso, incluindo chavePix e nomeTitularPix", async () => {
    const res = await POST(postRequestComCookie("token-dev", payloadComPix));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.chavePix).toBe("chave-pix-tentativa-invasora");
    expect(body.config.nomeTitularPix).toBe("Invasor");
  });

  test("role atendente salva configuracao geral, mas chavePix/nomeTitularPix do body sao ignorados (preserva valor ja salvo)", async () => {
    const res = await POST(postRequestComCookie("token-atendente", payloadComPix));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.config.chavePix).toBeUndefined();
    expect(body.config.nomeTitularPix).toBeUndefined();
    expect(body.config.nomePizzaria).toBe("Chefe da Pizza");

    const configSalva = vi.mocked(redis.set).mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(configSalva.chavePix).toBe(CONFIG_MOCK.chavePix);
    expect(configSalva.nomeTitularPix).toBe(CONFIG_MOCK.nomeTitularPix);
  });
});

describe("PATCH /api/configuracoes — horario instantaneo", () => {
  test("atualiza somente o horario e preserva as demais configuracoes", async () => {
    vi.mocked(redis.set).mockClear();
    const res = await PATCH(requestComBody("PATCH", "token-admin", { horaAbertura: 18, horaFechamento: 23 }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.config).toMatchObject({
      horaAbertura: 18,
      horaFechamento: 23,
      chavePix: CONFIG_MOCK.chavePix,
      limitePico: CONFIG_MOCK.limitePico,
    });
    expect(redis.set).toHaveBeenCalledWith("config:pizzaria", body.config);
  });

  test.each([
    { horaAbertura: -1, horaFechamento: 23 },
    { horaAbertura: 18, horaFechamento: 25 },
    { horaAbertura: 23, horaFechamento: 18 },
    { horaAbertura: 18.5, horaFechamento: 23 },
  ])("rejeita horario invalido sem alterar o Redis: $horaAbertura-$horaFechamento", async (payload) => {
    vi.mocked(redis.set).mockClear();
    const res = await PATCH(requestComBody("PATCH", "token-admin", payload));
    expect(res.status).toBe(400);
    expect(redis.set).not.toHaveBeenCalled();
  });

  test("grava qualquer minuto, inclusive depois da meia-noite", async () => {
    const horario = { horaAbertura: 17, minutoAbertura: 31, horaFechamento: 1, minutoFechamento: 5 };
    const res = await PATCH(requestComBody("PATCH", "token-atendente", horario));
    expect(res.status).toBe(200);
    expect(vi.mocked(redis.set).mock.calls.at(-1)?.[1]).toMatchObject(horario);
  });

  test("salvamento geral sem horário preserva o que já vale; com horário inválido, recusa", async () => {
    const { horaAbertura, horaFechamento, ...semHorario } = CONFIG_MOCK;
    expect((await POST(postRequestComCookie("token-admin", semHorario))).status).toBe(200);
    expect(vi.mocked(redis.set).mock.calls.at(-1)?.[1]).toMatchObject({ horaAbertura, horaFechamento });
    vi.mocked(redis.set).mockClear();
    expect((await POST(postRequestComCookie("token-admin", { ...CONFIG_MOCK, horaFechamento: 10 }))).status).toBe(400);
    expect(redis.set).not.toHaveBeenCalled();
  });

  test("grava a semana por dia, com fechado e 24 horas", async () => {
    const dia = { horaAbertura: 18, minutoAbertura: 0, horaFechamento: 23, minutoFechamento: 0 };
    const horariosSemana = [null, dia, dia, dia, dia, dia, { horaAbertura: 0, minutoAbertura: 0, horaFechamento: 24, minutoFechamento: 0 }];
    const res = await PATCH(requestComBody("PATCH", "token-atendente", { horariosSemana }));
    expect(res.status).toBe(200);
    expect(vi.mocked(redis.set).mock.calls.at(-1)?.[1]).toMatchObject({ horariosSemana });
    vi.mocked(redis.set).mockClear();
    expect((await PATCH(requestComBody("PATCH", "token-admin", { horariosSemana: [dia] }))).status).toBe(400);
    expect(redis.set).not.toHaveBeenCalled();
  });

  test("exige autenticacao", async () => {
    vi.mocked(redis.set).mockClear();
    const res = await PATCH(requestComBody("PATCH", undefined, { horaAbertura: 18, horaFechamento: 23 }));
    expect(res.status).toBe(401);
    expect(redis.set).not.toHaveBeenCalled();
  });
});

describe("modo econômico do cliente no horário do expediente", () => {
  test("salva a opção e os dias sem alterar o Pix da loja", async () => {
    const agenda = { modoEconomicoCliente: true, diasExpedienteCliente: [0, 5, 6] };
    const res = await POST(postRequestComCookie("token-atendente", { ...CONFIG_MOCK, ...agenda }));
    expect(res.status).toBe(200);
    expect((await res.json()).config).toMatchObject(agenda);
    expect(vi.mocked(redis.set).mock.calls.at(-1)?.[1]).toMatchObject({ ...agenda, chavePix: CONFIG_MOCK.chavePix });
  });
  test.each([{ dias: [] }, { dias: [7] }, { dias: [1, 1] }, { dias: ["1"] }])("rejeita dias inválidos sem gravar", async ({ dias }) => {
    vi.mocked(redis.set).mockClear();
    const res = await POST(postRequestComCookie("token-admin", { ...CONFIG_MOCK, modoEconomicoCliente: true, diasExpedienteCliente: dias }));
    expect(res.status).toBe(400);
    expect(redis.set).not.toHaveBeenCalled();
  });
});

describe("tempo estimado salva sozinho (Lucas, 2027-01-02)", () => {
  test("PATCH só dos tempos preserva horário e Pix, sem vazar Pix à atendente", async () => {
    const res = await PATCH(requestComBody("PATCH", "token-atendente", { tempoEntregaDelivery: "45-65 minutos", tempoEntregaRetirada: "20-30 minutos" }));
    expect(res.status).toBe(200);
    const gravado = vi.mocked(redis.set).mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(gravado).toMatchObject({ tempoEntregaDelivery: "45-65 minutos", chavePix: CONFIG_MOCK.chavePix, horaAbertura: CONFIG_MOCK.horaAbertura });
    expect((await res.json()).config.chavePix).toBeUndefined();
  });
  test.each(["40 minutos", "60-40 minutos", "0-10 minutos", "40-999 minutos", 40])("rejeita tempo inválido sem gravar: %s", async (tempoEntregaDelivery) => {
    vi.mocked(redis.set).mockClear();
    expect((await PATCH(requestComBody("PATCH", "token-admin", { tempoEntregaDelivery }))).status).toBe(400);
    expect(redis.set).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/configuracoes — identidade salva sozinha (Lucas, 2027-01-02)", () => {
  test("admin atualiza só nome/WhatsApp e preserva Pix, horário e tempos", async () => {
    const res = await PATCH(requestComBody("PATCH", "token-admin", { nomePizzaria: "Chefe da Pizza", whatsappPizzaria: "55 98 99999-9999" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.config).toMatchObject({ nomePizzaria: "Chefe da Pizza", whatsappPizzaria: "5598999999999", chavePix: CONFIG_MOCK.chavePix, horaAbertura: 18, tempoEntregaDelivery: "40-60 minutos" });
  });
  test("atendente não muda identidade", async () => {
    vi.mocked(redis.set).mockClear();
    const res = await PATCH(requestComBody("PATCH", "token-atendente", { nomePizzaria: "Outra" }));
    expect(res.status).toBe(403);
    expect(redis.set).not.toHaveBeenCalled();
  });
  test("nome vazio ou WhatsApp curto não grava", async () => {
    vi.mocked(redis.set).mockClear();
    expect((await PATCH(requestComBody("PATCH", "token-admin", { nomePizzaria: "  " }))).status).toBe(400);
    expect((await PATCH(requestComBody("PATCH", "token-admin", { whatsappPizzaria: "123" }))).status).toBe(400);
    expect(redis.set).not.toHaveBeenCalled();
  });
});

describe("furos fechados: atendente não grava identidade/limite e PATCH de horário não devolve Pix", () => {
  test("POST da atendente ignora nome, WhatsApp, limite, endereço e aceita* — preserva o salvo, mas grava tempo", async () => {
    vi.mocked(redis.get).mockResolvedValueOnce({
      ...CONFIG_MOCK, limitePico: 7, endereco: "Rua salva", aceitaDinheiro: true, aceitaCartao: true,
    });
    const res = await POST(postRequestComCookie("token-atendente", {
      nomePizzaria: "Pizzaria Invadida",
      whatsappPizzaria: "5500000000000",
      limitePico: 999,
      endereco: "Rua invadida",
      aceitaDinheiro: false,
      aceitaCartao: false,
      temMotoboy: false,
      fazDelivery: false,
      aceitaRetirada: false,
      chavePix: "chave-invasora",
      nomeTitularPix: "Invasor",
      tempoEntregaDelivery: "45-65 minutos",
      tempoEntregaRetirada: "20-30 minutos",
    }));
    expect(res.status).toBe(200);
    const gravado = vi.mocked(redis.set).mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(gravado).toMatchObject({
      nomePizzaria: CONFIG_MOCK.nomePizzaria,
      whatsappPizzaria: CONFIG_MOCK.whatsappPizzaria,
      limitePico: 7,
      endereco: "Rua salva",
      aceitaDinheiro: true,
      aceitaCartao: true,
      chavePix: CONFIG_MOCK.chavePix,
      nomeTitularPix: CONFIG_MOCK.nomeTitularPix,
      tempoEntregaDelivery: "45-65 minutos",
    });
    const body = await res.json();
    expect(body.config.chavePix).toBeUndefined();
    expect(body.config.nomePizzaria).toBe(CONFIG_MOCK.nomePizzaria);
    expect(body.config.limitePico).toBe(7);
  });

  test("POST do admin continua gravando identidade e limite", async () => {
    const res = await POST(postRequestComCookie("token-admin", {
      ...CONFIG_MOCK, nomePizzaria: "Chefe da Pizza Nova", whatsappPizzaria: "5598888888888", limitePico: 12,
    }));
    expect(res.status).toBe(200);
    expect(vi.mocked(redis.set).mock.calls.at(-1)?.[1]).toMatchObject({
      nomePizzaria: "Chefe da Pizza Nova", whatsappPizzaria: "5598888888888", limitePico: 12,
    });
  });

  test("PATCH de horário simples da atendente grava, mas a resposta não traz Pix", async () => {
    const res = await PATCH(requestComBody("PATCH", "token-atendente", { horaAbertura: 17, horaFechamento: 23 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.config.horaAbertura).toBe(17);
    expect(body.config.chavePix).toBeUndefined();
    expect(body.config.nomeTitularPix).toBeUndefined();
    // No banco o Pix continua intacto.
    expect(vi.mocked(redis.set).mock.calls.at(-1)?.[1]).toMatchObject({ chavePix: CONFIG_MOCK.chavePix });
  });

  test("PATCH da semana da atendente grava, mas a resposta não traz Pix; admin recebe", async () => {
    const dia = { horaAbertura: 18, minutoAbertura: 0, horaFechamento: 23, minutoFechamento: 0 };
    const horariosSemana = [dia, dia, dia, dia, dia, dia, dia];
    const resAtendente = await PATCH(requestComBody("PATCH", "token-atendente", { horariosSemana }));
    expect(resAtendente.status).toBe(200);
    const bodyAtendente = await resAtendente.json();
    expect(bodyAtendente.config.chavePix).toBeUndefined();
    expect(bodyAtendente.config.nomeTitularPix).toBeUndefined();
    const resAdmin = await PATCH(requestComBody("PATCH", "token-admin", { horariosSemana }));
    expect((await resAdmin.json()).config.chavePix).toBe(CONFIG_MOCK.chavePix);
  });
});

test("horário único com semana salva muda os dias que abrem e mantém o fechado", async () => {
  const H = { horaAbertura: 18, minutoAbertura: 0, horaFechamento: 23, minutoFechamento: 0 };
  vi.mocked(redis.get).mockResolvedValueOnce({ ...CONFIG_MOCK, horariosSemana: [null, H, H, H, H, H, H] });
  const res = await PATCH(requestComBody("PATCH", "token-admin", { horaAbertura: 17, horaFechamento: 22 }));
  expect(res.status).toBe(200);
  const gravado = vi.mocked(redis.set).mock.calls.at(-1)![1] as { horariosSemana: unknown[] };
  expect(gravado.horariosSemana[0]).toBeNull();
  expect(gravado.horariosSemana[1]).toMatchObject({ horaAbertura: 17, horaFechamento: 22 });
});
