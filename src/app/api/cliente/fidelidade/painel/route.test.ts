import { vi, describe, test, expect, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

let temporadaAtiva: Record<string, unknown> | null = null;
let posicaoPorCliente = new Map<string, { posicao: number; score: number } | null>();
let topRanking: Array<{ clienteId: string; score: number; posicao: number }> = [];
let rankingCompleto: Array<{ clienteId: string; score: number; posicao: number }> = [];
let identidadesPublicas = new Map<string, { participaCampanha: boolean; nomePublico: string | null; telefoneMascarado: string | null; fotoPerfilUrl: null }>();
let participaRanking = true;

vi.mock("@/lib/clienteAuth", () => ({
  CLIENTE_COOKIE: "cliente-token",
  lerSessaoCliente: vi.fn(async (req: { cookies: { get(n: string): { value: string } | undefined } }) => {
    const token = req.cookies.get("cliente-token")?.value ?? "";
    if (token === "token-cli-a") return { clienteId: "cli_a", telefone: "11900000001" };
    return null;
  }),
}));

vi.mock("@/lib/clientes", async () => {
  const actual = await vi.importActual<typeof import("@/lib/clientes")>("@/lib/clientes");
  return {
    ...actual,
    buscarClientePorId: vi.fn(async (clienteId: string) => {
      if (clienteId === "cli_a")
        return { clienteId: "cli_a", telefone: "11900000001", nome: "A", createdAt: "", updatedAt: "", lastLoginAt: "" };
      return null;
    }),
  };
});

let configFidelidadeMock: { ativo: boolean; regraVersao: string } = { ativo: true, regraVersao: "estrelas-faixas-v1" };

vi.mock("@/lib/fidelidade", async () => {
  const actual = await vi.importActual<typeof import("@/lib/fidelidade")>("@/lib/fidelidade");
  return {
    ...actual,
    derivarClienteIdPorTelefone: vi.fn((telefone: string) => `hashed_${telefone}`),
    obterConfigFidelidadePontos: vi.fn(async () => configFidelidadeMock),
    obterExtratoPontos: vi.fn(async () => [] as unknown[]),
  };
});

let rankingLigado = true;
const premiosRanking = vi.hoisted(() => vi.fn(async () => [{ id: "p1", estado: "disponivel" }]));
vi.mock("@/lib/ranking3/interruptor.server", () => ({ rankingLigado: vi.fn(async () => rankingLigado) }));
vi.mock("@/lib/ranking3/server", async () => ({
  ...await vi.importActual<typeof import("@/lib/ranking3/server")>("@/lib/ranking3/server"),
  premiosDoCliente: premiosRanking,
}));

vi.mock("@/lib/temporadas", () => ({
  obterTemporadaAtiva: vi.fn(async () => temporadaAtiva),
}));

vi.mock("@/lib/rankingClientes", async () => {
  const actual = await vi.importActual<typeof import("@/lib/rankingClientes")>("@/lib/rankingClientes");
  return {
    ...actual,
    posicaoClienteRanking: vi.fn(async (_tenantId: string, _tempId: string, clienteId: string) =>
      posicaoPorCliente.get(clienteId) ?? null,
    ),
    obterTopRanking: vi.fn(async () => topRanking),
    obterRankingCompleto: vi.fn(async () => rankingCompleto),
  };
});

vi.mock("@/lib/consentimentoRanking", () => ({
  obterParticipacaoRanking: vi.fn(async () => participaRanking),
  obterParticipacaoRankingParaClientes: vi.fn(async (ids: string[]) =>
    new Map(ids.map((id) => [
      id,
      identidadesPublicas.has(id)
        ? identidadesPublicas.get(id)?.participaCampanha === true
        : id === "hashed_11900000001"
          ? participaRanking
          : false,
    ])),
  ),
}));

vi.mock("@/lib/rankingPrivacidade", () => ({
  projetarIdentidadesPublicasRanking: vi.fn(async (ids: string[]) =>
    new Map(ids.map((id) => [
      id,
      identidadesPublicas.get(id) ?? {
        participaCampanha: id === "hashed_11900000001" ? participaRanking : false,
        nomePublico: null,
        telefoneMascarado: null,
        fotoPerfilUrl: null,
      },
    ])),
  ),
}));

let posicaoAnteriorMock: { geral: number; participantes: number | null } | null = null;

const { registrarFatoMock, marcarLiderancaMock } = vi.hoisted(() => ({
  registrarFatoMock: vi.fn(async (_tipo: string, _eventoId: string) => true),
  marcarLiderancaMock: vi.fn(async (_tenantId: string, _temporadaId: string, _clienteId: string) => false),
}));

vi.mock("@/lib/rankingGamificacaoFatos", () => ({
  registrarFatoRankingGamificacao: registrarFatoMock,
  marcarLiderancaEVerificarSeJaFoiLider: marcarLiderancaMock,
}));

vi.mock("@/lib/rankingHistorico", async () => {
  const actual = await vi.importActual<typeof import("@/lib/rankingHistorico")>("@/lib/rankingHistorico");
  return {
    ...actual,
    garantirSnapshotDiario: vi.fn(async () => {}),
    obterPosicaoAnterior: vi.fn(async () => posicaoAnteriorMock),
  };
});

let configGamificacaoMock: Record<string, unknown> = {
  missaoSemanalAtiva: false,
  missaoIndicacaoAtiva: false,
  impulsoPodioAtivo: false,
  carryoverAtivo: false,
  nivelChefAtivo: false,
  nivelChefLimiares: [],
};

const {
  obterConfigGamificacaoMock,
  obterBonusMock,
  obterMovimentosBonusMock,
  aplicarCarryoverMock,
  sincronizarStatusSocialMock,
  reconciliarTransicaoMock,
  sincronizarMissaoSemanalMock,
  obterEstadoMissaoIndicacaoMock,
  aplicarImpulsoPodioMock,
  sincronizarNivelChefMock,
  obterStatusSocialVigenteMock,
  sincronizarMovimentoRecenteMock,
  obterReferenciaCoroaDinamicaMock,
} = vi.hoisted(() => ({
  obterConfigGamificacaoMock: vi.fn(),
  obterBonusMock: vi.fn(async () => 0),
  obterMovimentosBonusMock: vi.fn(async () => [] as Array<{
    movimentoId: string;
    eventoId: string;
    tipo: string;
    pontos: number;
    motivo: string;
    createdAt: string;
  }>),
  aplicarCarryoverMock: vi.fn(async () => undefined),
  sincronizarStatusSocialMock: vi.fn(async () => null as { status: string | null; temporadaOrigemId: string; atribuidoEm: string } | null),
  reconciliarTransicaoMock: vi.fn(async () => undefined),
  sincronizarMissaoSemanalMock: vi.fn(async () => ({
    status: "inativa" as "inativa" | "desbloqueada" | "consumida",
    desbloqueadaEm: null as string | null,
    consumidaEm: null as string | null,
    consumidaPedidoId: null as string | null,
  })),
  obterEstadoMissaoIndicacaoMock: vi.fn(async () => ({
    concluida: false,
    concluidaEm: null as string | null,
    pedidoId: null as string | null,
  })),
  aplicarImpulsoPodioMock: vi.fn(async () => undefined),
  sincronizarNivelChefMock: vi.fn(async () => undefined),
  obterStatusSocialVigenteMock: vi.fn(async (_tenantId: string, _clienteId: string) => null as { status: string | null; temporadaOrigemId: string; atribuidoEm: string } | null),
  sincronizarMovimentoRecenteMock: vi.fn(async () => null as { variacao: { direcao: string; casas: number }; desde: string } | null),
  obterReferenciaCoroaDinamicaMock: vi.fn(async () => null as { maxGapEstrelas: number } | null),
}));

vi.mock("@/lib/rankingGamificacaoConfig", () => ({ obterConfigGamificacao: obterConfigGamificacaoMock }));
vi.mock("@/lib/rankingBonusTemporada", () => ({
  obterBonusCompeticaoDaTemporada: obterBonusMock,
  obterMovimentosBonusTemporada: obterMovimentosBonusMock,
}));
vi.mock("@/lib/rankingTransicaoTemporada", () => ({
  aplicarCarryoverClienteSeNecessario: aplicarCarryoverMock,
  sincronizarStatusSocialCliente: sincronizarStatusSocialMock,
  reconciliarTransicaoTemporada: reconciliarTransicaoMock,
  obterStatusSocialVigente: obterStatusSocialVigenteMock,
}));
vi.mock("@/lib/rankingMissaoSemanalEstado", () => ({ sincronizarMissaoSemanalCliente: sincronizarMissaoSemanalMock }));
vi.mock("@/lib/rankingMissaoIndicacaoEstado", () => ({ obterEstadoMissaoIndicacao: obterEstadoMissaoIndicacaoMock }));
vi.mock("@/lib/rankingImpulsoPodioEstado", () => ({ aplicarImpulsoPodioSeElegivel: aplicarImpulsoPodioMock }));
vi.mock("@/lib/rankingNivelChefEstado", () => ({ sincronizarNivelChefCliente: sincronizarNivelChefMock }));
vi.mock("@/lib/rankingMovimentoRecenteEstado", () => ({ sincronizarMovimentoRecente: sincronizarMovimentoRecenteMock }));
vi.mock("@/lib/rankingCoroaDinamica", () => ({ obterReferenciaCoroaDinamica: obterReferenciaCoroaDinamicaMock }));

import { GET } from "./route";
import { obterExtratoPontos, type MovimentoPontos } from "@/lib/fidelidade";

function req(token?: string) {
  const url = "http://localhost/api/cliente/fidelidade/painel";
  const init = token ? { headers: { cookie: `cliente-token=${token}` } } : undefined;
  return new NextRequest(url, init);
}

beforeEach(() => {
  temporadaAtiva = null;
  posicaoPorCliente = new Map();
  topRanking = [];
  rankingCompleto = [];
  identidadesPublicas = new Map();
  participaRanking = true;
  posicaoAnteriorMock = null;
  configFidelidadeMock = { ativo: true, regraVersao: "estrelas-faixas-v1" };
  registrarFatoMock.mockClear();
  marcarLiderancaMock.mockClear().mockResolvedValue(false);
  configGamificacaoMock = {
    missaoSemanalAtiva: false,
    missaoIndicacaoAtiva: false,
    missaoFotoPerfilAtiva: false,
    missaoFotoPerfilBonus: 0,
    missaoDivulgacaoAtiva: false,
    missaoDivulgacaoBonus: 0,
    impulsoPodioAtivo: false,
    carryoverAtivo: false,
    nivelChefAtivo: false,
    nivelChefLimiares: [],
  };
  obterConfigGamificacaoMock.mockReset().mockImplementation(async () => configGamificacaoMock);
  obterBonusMock.mockReset().mockResolvedValue(0);
  obterMovimentosBonusMock.mockReset().mockResolvedValue([]);
  aplicarCarryoverMock.mockReset().mockResolvedValue(undefined);
  reconciliarTransicaoMock.mockReset().mockResolvedValue(undefined);
  sincronizarStatusSocialMock.mockReset().mockResolvedValue(null);
  sincronizarMissaoSemanalMock.mockReset().mockResolvedValue({ status: "inativa", desbloqueadaEm: null, consumidaEm: null, consumidaPedidoId: null });
  obterEstadoMissaoIndicacaoMock.mockReset().mockResolvedValue({ concluida: false, concluidaEm: null, pedidoId: null });
  aplicarImpulsoPodioMock.mockReset().mockResolvedValue(undefined);
  sincronizarNivelChefMock.mockReset().mockResolvedValue(undefined);
  obterStatusSocialVigenteMock.mockReset().mockResolvedValue(null);
  sincronizarMovimentoRecenteMock.mockReset().mockResolvedValue(null);
  obterReferenciaCoroaDinamicaMock.mockReset().mockResolvedValue(null);
});

describe("GET /api/cliente/fidelidade/painel", () => {
  test("401 sem autenticação", async () => {
    const res = await GET(req());
    expect(res.status).toBe(401);
  });

  test("retorna temporada null quando não há temporada ativa", async () => {
    const res = await GET(req("token-cli-a"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.temporada).toBeNull();
    expect(body.ranking).toBeNull();
  });

  test("não participante recebe temporada, mas nenhum dado do ranking antes de clicar Participar", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: "Temporada", fimEm: new Date(Date.now() + 5 * 86400000).toISOString(), estado: "ativa" };
    participaRanking = false;
    posicaoPorCliente.set("hashed_11900000001", { posicao: 2, score: 999 });
    topRanking = [{ clienteId: "hashed_11900000001", posicao: 2, score: 999 }];

    const res = await GET(req("token-cli-a"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.temporada?.nome).toBe("Temporada");
    expect(body.ranking).toBeNull();
    expect(JSON.stringify(body)).not.toContain('"score":999');
    // Fechar a visualização não pode parar a manutenção global da temporada.
    expect(reconciliarTransicaoMock).toHaveBeenCalled();
    expect(aplicarCarryoverMock).toHaveBeenCalled();
  });

  test("expõe missão de foto apenas quando ativa, com temporada e participação", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    configGamificacaoMock.missaoFotoPerfilAtiva = true;
    configGamificacaoMock.missaoFotoPerfilBonus = 6;
    const res = await GET(req("token-cli-a"));
    const body = await res.json();
    expect(body.gamificacao.missaoFotoPerfil).toEqual({ concluida: false, bonus: 6 });
  });

  test("expõe Story do Dia com limite diário confirmado no ledger", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    configGamificacaoMock.missaoDivulgacaoAtiva = true;
    configGamificacaoMock.missaoDivulgacaoBonus = 3;
    vi.mocked(obterExtratoPontos).mockResolvedValueOnce([{
      movimentoId: "m1",
      clienteId: "hashed_11900000001",
      tipo: "confirmado",
      pontos: 10,
      motivo: "pedido",
      pedidoId: "p1",
      eventoId: "confirmado:p1",
      createdAt: new Date().toISOString(),
    }] satisfies MovimentoPontos[]);
    // Usa o expediente real para produzir o mesmo evento diário do servidor.
    obterMovimentosBonusMock.mockImplementationOnce(async () => {
      const { chaveExpedienteOperacional } = await import("@/lib/expedienteOperacional");
      return [{
        movimentoId: "b1",
        eventoId: `missao_divulgacao_diaria:${chaveExpedienteOperacional()}`,
        tipo: "missao_divulgacao_diaria" as const,
        pontos: 3,
        motivo: "Missão diária de divulgação",
        createdAt: new Date().toISOString(),
      }];
    });

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.gamificacao.missaoDivulgacao).toEqual({
      concluidaHoje: true,
      bonus: 3,
      elegivel: true,
    });
  });

  test("retorna dados de temporada quando há temporada ativa", async () => {
    const fimEm = new Date(Date.now() + 5 * 86400000).toISOString();
    temporadaAtiva = { temporadaId: "temp_1", nome: "Temporada Outono", fimEm, estado: "ativa" };
    const res = await GET(req("token-cli-a"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.temporada?.nome).toBe("Temporada Outono");
    expect(body.temporada?.diasRestantes).toBeGreaterThanOrEqual(4);
    expect(body.temporada?.diasRestantes).toBeLessThanOrEqual(5);
    expect(body.temporada?.estado).toBe("ativa");
  });

  test("diasRestantes = 0 quando fimEm já passou", async () => {
    const fimEm = new Date(Date.now() - 1000).toISOString();
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm, estado: "encerrada" };
    const res = await GET(req("token-cli-a"));
    const body = await res.json();
    expect(body.temporada?.diasRestantes).toBe(0);
  });

  test("ranking retorna posicao do cliente quando ranqueado", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 3, score: 150 });
    topRanking = [
      { clienteId: "outro_1", score: 200, posicao: 2 },
      { clienteId, score: 150, posicao: 3 },
      { clienteId: "outro_2", score: 100, posicao: 4 },
    ];
    const res = await GET(req("token-cli-a"));
    const body = await res.json();
    expect(body.ranking?.posicao).toBe(3);
    expect(body.ranking?.score).toBe(150);
  });

  test("entorno nunca expõe clienteId — só posicao e eVoce", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 3, score: 150 });
    topRanking = [
      { clienteId: "outro_1", score: 200, posicao: 2 },
      { clienteId, score: 150, posicao: 3 },
      { clienteId: "outro_2", score: 100, posicao: 4 },
    ];
    const res = await GET(req("token-cli-a"));
    const body = await res.json();
    const entorno: unknown[] = body.ranking?.entorno ?? [];
    expect(entorno.length).toBeGreaterThan(0);
    for (const entrada of entorno) {
      expect(entrada).not.toHaveProperty("clienteId");
      expect(entrada).toHaveProperty("posicao");
      expect(entrada).toHaveProperty("eVoce");
    }
    const lista = body.ranking?.lista ?? [];
    expect(lista.length).toBeGreaterThan(0);
    for (const entrada of lista) {
      expect(entrada).not.toHaveProperty("clienteId");
      expect(entrada).toHaveProperty("posicao");
      expect(entrada).toHaveProperty("score");
      expect(entrada).toHaveProperty("eVoce");
    }
    const voce = entorno.find((e) => (e as { eVoce: boolean }).eVoce === true);
    expect(voce).toBeDefined();
    expect((voce as { posicao: number }).posicao).toBe(3);
  });

  test("temporada ativa mostra nome autorizado e nunca expõe telefone do rival", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 2, score: 150 });
    topRanking = [
      { clienteId: "outro_1", score: 200, posicao: 1 },
      { clienteId, score: 150, posicao: 2 },
    ];
    rankingCompleto = topRanking;
    identidadesPublicas.set("outro_1", {
      participaCampanha: true,
      nomePublico: "Ana",
      telefoneMascarado: "(11) 9••••-1234",
      fotoPerfilUrl: null,
    });

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.lista[0]).toMatchObject({
      posicao: 1,
      score: 200,
      eVoce: false,
      participaCampanha: true,
      codinomeSecreto: expect.any(String),
    });
    expect(body.ranking.lista[0].nomePublico).toBe("Ana");
    const serializado = JSON.stringify(body.ranking);
    expect(serializado).not.toContain("1234");
    expect(serializado).not.toContain("outro_1");
  });

  test("posição entre participantes é recalculada, nunca herda a posição geral", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    // Geral: 1º e 2º não participam; o cliente autenticado é o 3º geral mas
    // o 1º colocado ENTRE PARTICIPANTES (únicos dois que autorizaram).
    posicaoPorCliente.set(clienteId, { posicao: 3, score: 100 });
    topRanking = [
      { clienteId: "nao_participa_1", score: 300, posicao: 1 },
      { clienteId: "nao_participa_2", score: 200, posicao: 2 },
      { clienteId, score: 100, posicao: 3 },
      { clienteId: "participa_2", score: 50, posicao: 4 },
    ];
    rankingCompleto = topRanking;
    identidadesPublicas = new Map([
      ["nao_participa_1", { participaCampanha: false, nomePublico: null, telefoneMascarado: null, fotoPerfilUrl: null }],
      ["nao_participa_2", { participaCampanha: false, nomePublico: null, telefoneMascarado: null, fotoPerfilUrl: null }],
      [clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: "(11) 9••••-0001", fotoPerfilUrl: null }],
      ["participa_2", { participaCampanha: true, nomePublico: "Bia", telefoneMascarado: "(21) 9••••-0002", fotoPerfilUrl: null }],
    ]);

    const body = await (await GET(req("token-cli-a"))).json();
    // Posição geral continua 3 (não é sobrescrita).
    expect(body.ranking.posicao).toBe(3);
    // Entre participantes, o cliente é o 1º colocado — pódio real, não geral.
    expect(body.ranking.participantes.posicao).toBe(1);
    expect(body.ranking.participantes.total).toBe(2);
    expect(body.ranking.participantes.lista).toEqual([
      expect.objectContaining({ posicao: 1, score: 100, eVoce: true, participaCampanha: true, codinomeSecreto: expect.any(String) }),
      expect.objectContaining({ posicao: 2, score: 50, eVoce: false, participaCampanha: true, codinomeSecreto: expect.any(String) }),
    ]);
    expect(JSON.stringify(body.ranking.participantes.lista)).toContain("Bia");
    expect(JSON.stringify(body.ranking.participantes.lista)).not.toContain("0002");
    // Ninguém que não autorizou aparece na lista de participantes.
    expect(JSON.stringify(body.ranking.participantes)).not.toContain("nao_participa");
  });

  test("participante fora do Top 50 geral ainda aparece com a própria posição entre participantes", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 60, score: 5 });
    topRanking = []; // fora do Top 50 geral
    // Ranking completo: 59 não-participantes à frente, depois o cliente.
    rankingCompleto = [
      ...Array.from({ length: 59 }, (_, i) => ({ clienteId: `outro_${i}`, score: 100 - i, posicao: i + 1 })),
      { clienteId, score: 5, posicao: 60 },
    ];
    identidadesPublicas = new Map([
      [clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: "(11) 9••••-0001", fotoPerfilUrl: null }],
    ]);

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.participantes.posicao).toBe(1);
    expect(body.ranking.participantes.total).toBe(1);
    const proprio = body.ranking.participantes.lista.find((e: { eVoce: boolean }) => e.eVoce);
    expect(proprio).toMatchObject({ posicao: 1, score: 5 });
  });

  test("variacaoPosicao null quando não há snapshot anterior — nunca inventa 'manteve'", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 3, score: 100 });
    topRanking = [{ clienteId, score: 100, posicao: 3 }];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: false, nomePublico: null, telefoneMascarado: null, fotoPerfilUrl: null });
    posicaoAnteriorMock = null;

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.variacaoPosicao).toBeNull();
    expect(body.ranking.participantes.variacaoPosicao).toBeNull();
  });

  test("variacaoPosicao reflete subida real contra o snapshot anterior", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 2, score: 150 });
    topRanking = [
      { clienteId: "outro", score: 200, posicao: 1 },
      { clienteId, score: 150, posicao: 2 },
    ];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: null, fotoPerfilUrl: null });
    identidadesPublicas.set("outro", { participaCampanha: false, nomePublico: null, telefoneMascarado: null, fotoPerfilUrl: null });
    posicaoAnteriorMock = { geral: 5, participantes: 3 };

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.variacaoPosicao).toEqual({ direcao: "subiu", casas: 3 });
    // Único participante hoje → 1º entre participantes; ontem era 3º.
    expect(body.ranking.participantes.variacaoPosicao).toEqual({ direcao: "subiu", casas: 2 });
    // Fatos de negócio registrados no SERVIDOR (nunca pelo navegador,
    // correção do #445). Ontem já era #3 entre participantes (dentro do
    // Top 10 e do Top 3), então só "subiu" e "chegou ao #1" são fatos reais
    // — "entrou_top10"/"entrou_top3" corretamente NÃO disparam de novo.
    const tiposRegistrados = registrarFatoMock.mock.calls.map((c) => c[0]);
    expect(tiposRegistrados).toEqual(expect.arrayContaining(["subiu_posicao", "chegou_top1"]));
    expect(tiposRegistrados).not.toContain("entrou_top10");
    expect(tiposRegistrados).not.toContain("entrou_top3");
    // Todas as chamadas usam o MESMO eventoId do dia — idempotente mesmo
    // que a rota seja chamada várias vezes no mesmo dia.
    const eventoIds = new Set(registrarFatoMock.mock.calls.map((c) => c[1]));
    expect(eventoIds.size).toBe(1);
  });

  test("sem variação (sem snapshot anterior) nunca registra fato nenhum", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 1, score: 10 });
    topRanking = [{ clienteId, score: 10, posicao: 1 }];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: null, fotoPerfilUrl: null });
    posicaoAnteriorMock = null;

    await GET(req("token-cli-a"));
    expect(registrarFatoMock).not.toHaveBeenCalled();
  });

  test("manteve a posição não registra fato nenhum", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 4, score: 10 });
    topRanking = [{ clienteId, score: 10, posicao: 4 }];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: null, fotoPerfilUrl: null });
    posicaoAnteriorMock = { geral: 4, participantes: 1 };

    await GET(req("token-cli-a"));
    expect(registrarFatoMock).not.toHaveBeenCalled();
  });

  test("desceu do #1 registra perdeu_lideranca", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 2, score: 10 });
    topRanking = [
      { clienteId: "outro", score: 20, posicao: 1 },
      { clienteId, score: 10, posicao: 2 },
    ];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: null, fotoPerfilUrl: null });
    identidadesPublicas.set("outro", { participaCampanha: true, nomePublico: "Outro", telefoneMascarado: null, fotoPerfilUrl: null });
    posicaoAnteriorMock = { geral: 1, participantes: 1 };

    await GET(req("token-cli-a"));
    expect(registrarFatoMock).toHaveBeenCalledWith("perdeu_lideranca", expect.any(String));
  });

  test("variacaoPosicao entre participantes fica null quando o cliente não participa hoje", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 1, score: 10 });
    topRanking = [{ clienteId, score: 10, posicao: 1 }];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: false, nomePublico: null, telefoneMascarado: null, fotoPerfilUrl: null });
    posicaoAnteriorMock = { geral: 4, participantes: 2 };

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.variacaoPosicao).toEqual({ direcao: "subiu", casas: 3 });
    expect(body.ranking.participantes.posicao).toBeNull();
    expect(body.ranking.participantes.variacaoPosicao).toBeNull();
  });

  test("ranking null quando cliente não está no ranking", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    // posicaoPorCliente vazio → posicaoClienteRanking retorna null
    const res = await GET(req("token-cli-a"));
    const body = await res.json();
    expect(body.ranking).toBeNull();
  });

  test("alvo e disputa calculados entre participantes com o vizinho real acima/abaixo", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 2, score: 20 });
    topRanking = [
      { clienteId: "ana", score: 30, posicao: 1 },
      { clienteId, score: 20, posicao: 2 },
      { clienteId: "carlos", score: 10, posicao: 3 },
    ];
    rankingCompleto = topRanking;
    identidadesPublicas = new Map([
      ["ana", { participaCampanha: true, nomePublico: "Ana", telefoneMascarado: null, fotoPerfilUrl: null }],
      [clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: null, fotoPerfilUrl: null }],
      ["carlos", { participaCampanha: true, nomePublico: "Carlos", telefoneMascarado: null, fotoPerfilUrl: null }],
    ]);

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.participantes.alvo).toEqual({
      estado: "alcancar",
      alvoPosicao: 1,
      necessario: 11,
      scoreAlvo: 30,
    });
    expect(body.ranking.participantes.disputa).toEqual({
      acima: { posicao: 1, score: 30, eVoce: false, nomePublico: expect.any(String), telefoneMascarado: null },
      voce: { posicao: 2, score: 20, eVoce: true, nomePublico: expect.any(String), telefoneMascarado: null },
      abaixo: { posicao: 3, score: 10, eVoce: false, nomePublico: expect.any(String), telefoneMascarado: null },
      sozinho: false,
    });
    const disputaSerializada = JSON.stringify(body.ranking.participantes.disputa);
    expect(disputaSerializada).toContain("Ana");
    expect(disputaSerializada).toContain("Carlos");
    expect(disputaSerializada).not.toContain("••••");
  });

  test("único participante: alvo sozinho e disputa sem vizinhos", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 1, score: 5 });
    topRanking = [{ clienteId, score: 5, posicao: 1 }];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Você", telefoneMascarado: null, fotoPerfilUrl: null });

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.participantes.alvo).toEqual({ estado: "sozinho" });
    expect(body.ranking.participantes.disputa).toEqual({
      acima: null,
      voce: { posicao: 1, score: 5, eVoce: true, nomePublico: expect.any(String), telefoneMascarado: null },
      abaixo: null,
      sozinho: true,
    });
  });

  test("alvo e disputa ficam null quando o cliente não participa (sem posição entre participantes)", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    posicaoPorCliente.set(clienteId, { posicao: 1, score: 5 });
    topRanking = [{ clienteId, score: 5, posicao: 1 }];
    rankingCompleto = topRanking;
    identidadesPublicas.set(clienteId, { participaCampanha: false, nomePublico: null, telefoneMascarado: null, fotoPerfilUrl: null });

    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.ranking.participantes.alvo).toBeNull();
    expect(body.ranking.participantes.disputa).toBeNull();
  });

  test("premio da temporada é fail-closed: null sem aprovação explícita do admin", async () => {
    temporadaAtiva = {
      temporadaId: "temp_1",
      nome: "Temporada",
      fimEm: null,
      estado: "ativa",
      premioDescricao: "1 pizza família",
      // premioAprovado ausente — não deve declarar prêmio.
      premioQuantidadePremiados: 3,
    };
    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.temporada.premio).toBeNull();
  });

  test("premio aparece só quando aprovado e com quantidade > 0", async () => {
    temporadaAtiva = {
      temporadaId: "temp_1",
      nome: "Temporada",
      fimEm: null,
      estado: "ativa",
      premioDescricao: "1 pizza família",
      premioAprovado: true,
      premioQuantidadePremiados: 3,
    };
    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.temporada.premio).toEqual({ descricao: "1 pizza família", quantidadePremiados: 3 });
  });

  test("indicacao expõe a regra oficial (nunca hardcoded no frontend) quando Estrelas V1 está ativa", async () => {
    configFidelidadeMock = { ativo: true, regraVersao: "estrelas-faixas-v1" };
    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.indicacao).toEqual({ ativa: true, estrelasPrimeiraCompra: 6, compartilhamentoLiberado: false });
  });

  test("indicacao libera compartilhamento somente com pedido confirmado ainda válido", async () => {
    vi.mocked(obterExtratoPontos).mockResolvedValueOnce([
      { movimentoId: "m-pedido", clienteId: "hashed_11900000001", tipo: "confirmado", pontos: 10, pedidoId: "ped_1", motivo: "Pedido entregue", createdAt: "2026-09-27T10:00:00.000Z", eventoId: "confirmado:ped_1" },
    ] satisfies MovimentoPontos[]);
    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.indicacao.compartilhamentoLiberado).toBe(true);
  });

  test("estorno do único pedido confirmado bloqueia novamente os convites", async () => {
    vi.mocked(obterExtratoPontos).mockResolvedValueOnce([
      { movimentoId: "m-pedido", clienteId: "hashed_11900000001", tipo: "confirmado", pontos: 10, pedidoId: "ped_1", motivo: "Pedido entregue", createdAt: "2026-09-27T10:00:00.000Z", eventoId: "confirmado:ped_1" },
      { movimentoId: "m-estorno", clienteId: "hashed_11900000001", tipo: "estornado", pontos: -10, pedidoId: "ped_1", motivo: "Pedido cancelado", createdAt: "2026-09-27T11:00:00.000Z", eventoId: "estornado:ped_1" },
    ] satisfies MovimentoPontos[]);
    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.indicacao.compartilhamentoLiberado).toBe(false);
  });

  test("indicacao fica inativa quando as Estrelas V1 não estão ativas — nunca inventa o valor", async () => {
    configFidelidadeMock = { ativo: false, regraVersao: "estrelas-faixas-v1" };
    const body = await (await GET(req("token-cli-a"))).json();
    expect(body.indicacao).toEqual({ ativa: false, estrelasPrimeiraCompra: null, compartilhamentoLiberado: false });
  });

  test("consentimento revogado: cliente some do ranking de participantes (sem alvo/disputa fictícios)", async () => {
    temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
    const clienteId = "hashed_11900000001";
    // O cliente TEM posição no ranking geral (continua acumulando estrelas),
    // mas revogou a autorização — não pode aparecer entre participantes.
    posicaoPorCliente.set(clienteId, { posicao: 2, score: 100 });
    topRanking = [
      { clienteId: "ana", score: 200, posicao: 1 },
      { clienteId, score: 100, posicao: 2 },
    ];
    rankingCompleto = topRanking;
    identidadesPublicas = new Map([
      ["ana", { participaCampanha: true, nomePublico: "Ana", telefoneMascarado: null, fotoPerfilUrl: null }],
      [clienteId, { participaCampanha: false, nomePublico: null, telefoneMascarado: null, fotoPerfilUrl: null }],
    ]);

    const body = await (await GET(req("token-cli-a"))).json();
    // Posição geral continua real — revogar não apaga estrelas nem histórico.
    expect(body.ranking.posicao).toBe(2);
    expect(body.ranking.participaCampanha).toBe(false);
    // Entre participantes, o cliente simplesmente não existe mais.
    expect(body.ranking.participantes.posicao).toBeNull();
    expect(body.ranking.participantes.alvo).toBeNull();
    expect(body.ranking.participantes.disputa).toBeNull();
  });

  test("temporada encerrada/expirada (obterTemporadaAtiva retorna null): sem ranking, sem alvo/disputa, sem quebrar", async () => {
    temporadaAtiva = null; // obterTemporadaAtiva já resolve para null quando a temporada ativa encerrou/expirou
    const res = await GET(req("token-cli-a"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.temporada).toBeNull();
    expect(body.ranking).toBeNull();
    // indicacao é independente de temporada — continua respondendo normalmente.
    expect(body.indicacao).toEqual({ ativa: true, estrelasPrimeiraCompra: 6, compartilhamentoLiberado: false });
  });

  describe("gamificacao (V2)", () => {
    test("sem temporada, gamificacao vem toda fail-closed (null/0) e nunca quebra", async () => {
      temporadaAtiva = null;
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao).toEqual({
        statusSocial: null,
        bonusCompeticao: 0,
        missaoSemanal: null,
        missaoIndicacao: null,
        missaoFotoPerfil: null,
        missaoDivulgacao: null,
        movimentoRecente: null,
        coroaAmeacada: false,
        nivelChef: null,
      });
    });

    test("com temporada mas sem nenhuma config de gamificação ligada, tudo fica fail-closed", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      const clienteId = "hashed_11900000001";
      posicaoPorCliente.set(clienteId, { posicao: 5, score: 100 });
      topRanking = [{ clienteId, score: 100, posicao: 5 }];
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.missaoSemanal).toBeNull();
      expect(body.gamificacao.missaoIndicacao).toBeNull();
      expect(body.gamificacao.nivelChef).toBeNull();
      expect(aplicarCarryoverMock).toHaveBeenCalledWith("default", temporadaAtiva, clienteId);
    });

    test("com temporada ativa, reconcilia a transição em lote ANTES da chamada por cliente (nunca depende só do próprio login)", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      await GET(req("token-cli-a"));
      expect(reconciliarTransicaoMock).toHaveBeenCalledWith("default", temporadaAtiva);
    });

    test("sem temporada, nunca chama a reconciliação em lote", async () => {
      temporadaAtiva = null;
      await GET(req("token-cli-a"));
      expect(reconciliarTransicaoMock).not.toHaveBeenCalled();
    });

    test("expõe o status social vigente quando a transição já foi sincronizada", async () => {
      temporadaAtiva = { temporadaId: "temp_2", nome: null, fimEm: null, estado: "ativa" };
      sincronizarStatusSocialMock.mockResolvedValue({ status: "campeao", temporadaOrigemId: "temp_1", atribuidoEm: "x" });
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.statusSocial).toBe("campeao");
    });

    test("expõe o bônus de competição já acumulado na temporada", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      obterBonusMock.mockResolvedValue(75);
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.bonusCompeticao).toBe(75);
    });

    test("missão semanal ativa por config expõe o status atual", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      configGamificacaoMock.missaoSemanalAtiva = true;
      sincronizarMissaoSemanalMock.mockResolvedValue({ status: "desbloqueada", desbloqueadaEm: "x", consumidaEm: null, consumidaPedidoId: null });
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.missaoSemanal).toEqual({ status: "desbloqueada" });
    });

    test("missão de indicação ativa por config expõe o progresso 0/1", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      configGamificacaoMock.missaoIndicacaoAtiva = true;
      obterEstadoMissaoIndicacaoMock.mockResolvedValue({ concluida: true, concluidaEm: "x", pedidoId: "p1" });
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.missaoIndicacao).toEqual({ concluida: true });
    });

    test("nível de chef ativo por config expõe o nível calculado a partir do extrato", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      configGamificacaoMock.nivelChefAtivo = true;
      configGamificacaoMock.nivelChefLimiares = [{ nivel: 1, nome: "Aprendiz", xpMinimo: 0 }];
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.nivelChef).toEqual({ nivel: 1, nome: "Aprendiz", xpAtual: 0, xpProximoNivel: null });
      expect(sincronizarNivelChefMock).toHaveBeenCalledWith("default", "hashed_11900000001", 1);
    });

    test("nível de chef ativo mas nível calculado é 0 (abaixo do primeiro limiar): fica null, nunca mostra Nível 0", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      configGamificacaoMock.nivelChefAtivo = true;
      configGamificacaoMock.nivelChefLimiares = [{ nivel: 1, nome: "Aprendiz", xpMinimo: 1000 }];
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.nivelChef).toBeNull();
      expect(sincronizarNivelChefMock).not.toHaveBeenCalled();
    });

    test("missão semanal ativa: batiza ultimoPedidoConfirmadoConhecido com o último pedido confirmado real do extrato", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      configGamificacaoMock.missaoSemanalAtiva = true;
      vi.mocked(obterExtratoPontos).mockResolvedValueOnce([
        { movimentoId: "m1", clienteId: "hashed_11900000001", tipo: "confirmado", pontos: 10, motivo: "x", createdAt: "2026-01-05T00:00:00.000Z" },
        { movimentoId: "m2", clienteId: "hashed_11900000001", tipo: "confirmado", pontos: 10, motivo: "x", createdAt: "2026-02-10T00:00:00.000Z" },
      ] satisfies MovimentoPontos[]);
      await GET(req("token-cli-a"));
      expect(sincronizarMissaoSemanalMock).toHaveBeenCalledWith(
        expect.objectContaining({ ultimoPedidoConfirmadoConhecido: "2026-02-10T00:00:00.000Z" }),
      );
    });

    test("missão semanal ativa mas sem nenhum pedido confirmado no extrato: batizado fica null (nunca inventa data)", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      configGamificacaoMock.missaoSemanalAtiva = true;
      vi.mocked(obterExtratoPontos).mockResolvedValueOnce([]);
      await GET(req("token-cli-a"));
      expect(sincronizarMissaoSemanalMock).toHaveBeenCalledWith(
        expect.objectContaining({ ultimoPedidoConfirmadoConhecido: null }),
      );
    });

    test("movimento recente: repassa o resultado real de sincronizarMovimentoRecente (nunca inventa 'desde ontem')", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      const clienteId = "hashed_11900000001";
      posicaoPorCliente.set(clienteId, { posicao: 5, score: 100 });
      topRanking = [{ clienteId, score: 100, posicao: 5 }];
      rankingCompleto = topRanking;
      identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Eu", telefoneMascarado: null, fotoPerfilUrl: null });
      sincronizarMovimentoRecenteMock.mockResolvedValue({ variacao: { direcao: "subiu", casas: 2 }, desde: "2026-01-01T00:00:00.000Z" });
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.movimentoRecente).toEqual({ variacao: { direcao: "subiu", casas: 2 }, desde: "2026-01-01T00:00:00.000Z" });
      // Único participante autorizado: reindexado para posicao 1 (nunca reaproveita a posicao 5 do ranking geral).
      expect(sincronizarMovimentoRecenteMock).toHaveBeenCalledWith("default", "temp_1", clienteId, 1);
    });

    test("sem posição entre participantes, nunca chama sincronizarMovimentoRecente", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      await GET(req("token-cli-a"));
      expect(sincronizarMovimentoRecenteMock).not.toHaveBeenCalled();
    });

    test("coroa ameaçada usa a distância dinâmica derivada do ticket médio da semana anterior", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      obterReferenciaCoroaDinamicaMock.mockResolvedValue({ maxGapEstrelas: 5 });
      const clienteId = "hashed_11900000001";
      posicaoPorCliente.set(clienteId, { posicao: 1, score: 100 });
      topRanking = [
        { clienteId, score: 100, posicao: 1 },
        { clienteId: "outro_2", score: 97, posicao: 2 },
      ];
      rankingCompleto = topRanking;
      identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Eu", telefoneMascarado: null, fotoPerfilUrl: null });
      identidadesPublicas.set("outro_2", { participaCampanha: true, nomePublico: "Outro", telefoneMascarado: null, fotoPerfilUrl: null });
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(obterReferenciaCoroaDinamicaMock).toHaveBeenCalledWith("default");
      expect(body.gamificacao.coroaAmeacada).toBe(true);
    });

    test("coroa dinâmica fica neutra quando não existe referência semanal válida", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      obterReferenciaCoroaDinamicaMock.mockResolvedValue(null);
      const clienteId = "hashed_11900000001";
      posicaoPorCliente.set(clienteId, { posicao: 1, score: 100 });
      topRanking = [
        { clienteId, score: 100, posicao: 1 },
        { clienteId: "outro_2", score: 97, posicao: 2 },
      ];
      rankingCompleto = topRanking;
      identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Eu", telefoneMascarado: null, fotoPerfilUrl: null });
      identidadesPublicas.set("outro_2", { participaCampanha: true, nomePublico: "Outro", telefoneMascarado: null, fotoPerfilUrl: null });
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(body.gamificacao.coroaAmeacada).toBe(false);
    });

    test("coroa dinâmica falha fechada sem derrubar o painel se a leitura analítica falhar", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      obterReferenciaCoroaDinamicaMock.mockRejectedValue(new Error("redis indisponível"));
      const clienteId = "hashed_11900000001";
      posicaoPorCliente.set(clienteId, { posicao: 1, score: 100 });
      topRanking = [
        { clienteId, score: 100, posicao: 1 },
        { clienteId: "outro_2", score: 99, posicao: 2 },
      ];
      rankingCompleto = topRanking;
      identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Eu", telefoneMascarado: null, fotoPerfilUrl: null });
      identidadesPublicas.set("outro_2", { participaCampanha: true, nomePublico: "Outro", telefoneMascarado: null, fotoPerfilUrl: null });
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body.gamificacao.coroaAmeacada).toBe(false);
    });

    test("status social de OUTROS membros do Top 10 aparece na lista de participantes, não só do próprio cliente", async () => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      const clienteId = "hashed_11900000001";
      posicaoPorCliente.set(clienteId, { posicao: 5, score: 100 });
      topRanking = [
        { clienteId: "outro_1", score: 500, posicao: 1 },
        { clienteId, score: 100, posicao: 5 },
      ];
      rankingCompleto = topRanking;
      identidadesPublicas.set("outro_1", { participaCampanha: true, nomePublico: "Campeão Antigo", telefoneMascarado: null, fotoPerfilUrl: null });
      identidadesPublicas.set(clienteId, { participaCampanha: true, nomePublico: "Eu", telefoneMascarado: null, fotoPerfilUrl: null });
      obterStatusSocialVigenteMock.mockImplementation(async (_tenantId: string, id: string) =>
        id === "outro_1" ? { status: "campeao", temporadaOrigemId: "temp_0", atribuidoEm: "x" } : null,
      );
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      // Só 2 participantes autorizados: reindexado 1..2 entre eles (nunca reaproveita a posicao 5 do ranking geral).
      const entradaOutro = body.ranking.participantes.lista.find((e: { posicao: number }) => e.posicao === 1);
      expect(entradaOutro.statusSocial).toBe("campeao");
      const entradaPropria = body.ranking.participantes.lista.find((e: { posicao: number }) => e.posicao === 2);
      expect(entradaPropria.statusSocial).toBeUndefined();
    });
  });

  describe("ranking desligado no painel", () => {
    beforeEach(() => {
      temporadaAtiva = { temporadaId: "temp_1", nome: null, fimEm: null, estado: "ativa" };
      posicaoPorCliente.set("hashed_11900000001", { posicao: 1, score: 100 });
      topRanking = rankingCompleto = [{ clienteId: "hashed_11900000001", score: 100, posicao: 1 }];
    });
    afterEach(() => { rankingLigado = true; });

    test("some o ranking inteiro, mas indicação e pizza já ganha continuam", async () => {
      rankingLigado = false;
      const res = await GET(req("token-cli-a"));
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body).toMatchObject({ rankingDesligado: true, ranking: null, ranking3: null, temporada: null, indicacao: { ativa: true } });
      expect(body.premiosRanking).toEqual([{ id: "p1", estado: "disponivel" }]);
      expect(body.gamificacao).toMatchObject({ statusSocial: null, missaoSemanal: null });
    });
    test("ligado, a resposta não ganha nenhum campo novo", async () => {
      const body = await (await GET(req("token-cli-a"))).json();
      expect(body).not.toHaveProperty("rankingDesligado");
      expect(body).not.toHaveProperty("premiosRanking");
      expect(body.ranking).not.toBeNull();
    });
  });
});
