import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { store, redisMock, authMock, pontosMock, legadoMock, jornadaMock, enviarMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  return {
    store,
    redisMock: {
      zscore: vi.fn(async (key: string, id: string) => (store.get(key) as Record<string, number> | undefined)?.[id] ?? null),
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (opts?.nx && store.has(key)) return null;
        store.set(key, value);
        return "OK";
      }),
      // Dispatch por keys.length: 1 chave = compare-and-delete atômico do
      // lock GLOBAL de "pedidos" (ver src/lib/pedidosConcorrencia.ts); 4
      // chaves = conclusão de entrega (pedidos + fila + revisão), tudo
      // atômico na mesma chamada Lua.
      eval: vi.fn(async (script: string, keys: string[], args: string[]) => {
        if (keys.length === 1 && !script.includes("ZSCORE")) {
          if (store.get(keys[0]) === args[0]) {
            store.delete(keys[0]);
            return 1;
          }
          return 0;
        }
        if (script.includes('EXISTS", KEYS[6]')) {
          if (store.get(keys[0]) !== args[0] || store.get(keys[1]) !== args[1] || (args[4] !== "sem_pino" && !store.has(keys[5]))) return 0;
          store.set(keys[2], JSON.parse(args[2]));
          store.set(keys[3], JSON.parse(args[3]));
          store.set(keys[4], Number(store.get(keys[4]) || 0) + 1);
          return 1;
        }
        if (script.includes('ARGV[2] ~= ""')) {
          if (store.get(keys[0]) !== args[0]) return 0;
          if (keys[3] && !store.has(keys[3])) return -1;
          if (keys[6] && store.get(keys[6]) !== args[4]) return 0;
          if (args[1]) store.set(keys[1], JSON.parse(args[1]));
          if (args[3]) {
            store.set(keys[4], JSON.parse(args[3]));
            store.set(keys[5], Number(store.get(keys[5]) || 0) + 1);
          }
          store.set(keys[2], JSON.parse(args[2]));
          return 1;
        }
        if (script.includes("ZSCORE")) {
          const pendencias = (store.get(keys[0]) ?? {}) as Record<string, number>;
          if (pendencias[args[0]] <= Number(args[1])) delete pendencias[args[0]];
          return 1;
        }
        if (store.get(keys[0]) !== args[0]) return 0;
        store.set(keys[1], JSON.parse(args[1]));
        store.set(keys[2], JSON.parse(args[2]));
        store.set(keys[3], Number(store.get(keys[3]) ?? 0) + 1);
        if (keys.length === 6) {
          const pendencias = (store.get(keys[4]) ?? {}) as Record<string, number>;
          if (args[4]) pendencias[args[3]] = Number(args[4]);
          else delete pendencias[args[3]];
          store.set(keys[4], pendencias);
          if ((store.get(keys[5]) as { pedidoId?: string })?.pedidoId === args[3]) store.delete(keys[5]);
        }
        return 1;
      }),
    },
    authMock: vi.fn(),
    pontosMock: vi.fn(async () => undefined),
    legadoMock: vi.fn(async () => undefined),
    jornadaMock: vi.fn(async () => null),
    enviarMock: vi.fn(async (..._args: unknown[]) => ({ ok: true, motivo: "ok" })),
  };
});

vi.mock("@/lib/whatsappMensagem", () => ({
  executarJobWhatsapp: (job: { phone: string; text: string }) => enviarMock(job.phone, job.text),
}));
vi.mock("@/lib/whatsappOutbox", () => ({
  enfileirarMensagemWhatsapp: vi.fn(async (job: { idempotencyKey: string }) => {
    const key = job.idempotencyKey;
    if (!store.has(key)) store.set(key, { ...job, state: "pending" });
    return { jobId: key };
  }),
  agendarDrenoWhatsapp: vi.fn(),
  processarFilaWhatsapp: vi.fn(async (executar, _concorrencia, _limite, jobId) => {
    const job = store.get(jobId) as { state: string };
    if (job.state !== "pending") return;
    job.state = "leased";
    const result = await executar(job);
    job.state = result.ok ? "delivered" : "ambiguous";
  }),
  obterJobWhatsapp: vi.fn(async (jobId) => store.get(jobId)),
}));
vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/entregadorAuth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/entregadorAuth")>();
  return { ...actual, autenticarEntregador: authMock };
});
vi.mock("@/lib/fidelidade", () => ({
  derivarClienteIdPorTelefone: () => null,
  creditarFidelidadePedido: legadoMock,
  creditarPontosPedidoEntregue: pontosMock,
}));
vi.mock("@/lib/jornadaChef", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/jornadaChef")>();
  return { ...actual, processarConclusaoPedidoJornada: jornadaMock };
});

import { validarAcessoGpsPedido } from "@/lib/acessoGpsPedido.server";
import { gravarDestinoConfirmado } from "@/lib/destinoEntrega.server";
import { GET, POST } from "./route";

const entregadorA = { id: "ent-a", nome: "A", telefone: "86999990000", ativo: true };
async function gravarPino(pedido: Parameters<typeof gravarDestinoConfirmado>[0]) {
  await gravarDestinoConfirmado(pedido, { lat: -4.211, lng: -44.45 });
}
const authA = {
  entregador: entregadorA,
  sessao: { entregadorId: "ent-a", nome: "A", tipo: "entregador", issuedAt: 1, expiresAt: 2 },
};

function getRequest(query = "") {
  return new NextRequest(`https://x.test/api/entregador-pedidos${query}`);
}

function postRequest(body: unknown) {
  return new NextRequest("https://x.test/api/entregador-pedidos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function pedidoFila(status: "pendente" | "em_rota" | "entregue" = "pendente") {
  return {
    pedidoId: "ped-1",
    entregadorId: "ent-a",
    entregadorNome: "A",
    entregadorTelefone: entregadorA.telefone,
    clienteNome: "Cliente",
    clienteTelefone: "86988880000",
    endereco: "Rua 1",
    total: 50,
    itens: ["Pizza"],
    status,
    horarioSaida: "12:00",
  };
}

function pedidoMain(entregadorId = "ent-a", status = "saiu_entrega") {
  return { id: "ped-1", status, tipoEntrega: "delivery", endereco: "Rua 1", entregador: { id: entregadorId, nome: entregadorId, telefone: "86999990000" }, total: 50 };
}

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "segredo-ficticio-apenas-teste-de-rastreio");
  store.clear();
  vi.clearAllMocks();
  authMock.mockResolvedValue(authA);
  enviarMock.mockResolvedValue({ ok: true, motivo: "ok" });
});

describe("GET /api/entregador-pedidos", () => {
  it("sem sessão retorna 401", async () => {
    authMock.mockResolvedValue(null);
    expect((await GET(getRequest())).status).toBe(401);
  });

  it("ignora entregadorId da query e lê somente a fila da sessão", async () => {
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    store.set("entregador:pedidos:ent-b", [{ ...pedidoFila(), pedidoId: "ped-b", entregadorId: "ent-b" }]);
    store.set("pedidos", [pedidoMain("ent-a")]);
    await gravarPino(pedidoMain("ent-a"));
    const res = await GET(getRequest("?entregadorId=ent-b"));
    const data = await res.json();
    expect(data).toHaveLength(1);
    expect(data[0].pedidoId).toBe("ped-1");
  });

  it("faz chegar rua, bairro e horário somente da entrega atribuída", async () => {
    const principal = { ...pedidoMain(), rua: "Rua 1", bairro: "Centro", enderecoNumero: "10", horario: "19:32", numero: 22, referencia: "Portão verde", statusToken: "nao-deve-sair" };
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    store.set("pedidos", [principal]);
    await gravarPino(principal);
    const res = await GET(getRequest());
    const lista = await res.json();
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ ruaEntrega: "Rua 1, 10", bairroEntrega: "Centro", horarioPedido: "19:32", numeroPedido: 22, referenciaEntrega: "Portão verde" });
    expect(lista[0]).not.toHaveProperty("statusToken");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("reconhece confirmação pelo painel e ignora fila de pedido cancelado", async () => {
    store.set("entregador:pedidos:ent-a", [pedidoFila("em_rota"), { ...pedidoFila("em_rota"), pedidoId: "cancelado" }]);
    store.set("pedidos", [pedidoMain("ent-a", "entregue"), { ...pedidoMain("ent-a", "cancelado"), id: "cancelado" }]);
    await gravarPino(pedidoMain());
    expect(await (await GET(getRequest())).json()).toEqual([{ ...pedidoFila("em_rota"), status: "entregue", podeDesfazerEntrega: false }]);
  });

  it("preserva a fila atribuída sem pino válido e não altera nenhum pedido", async () => {
    const principal = pedidoMain();
    const sem = { ...principal, id: "sem-pino" };
    const alterado = { ...principal, id: "alterado" };
    const fila = [pedidoFila(), { ...pedidoFila("em_rota"), pedidoId: sem.id }, { ...pedidoFila(), pedidoId: alterado.id }];
    const principais = [principal, sem, { ...alterado, endereco: "Outro endereço" }];
    store.set("pedidos", principais);
    store.set("entregador:pedidos:ent-a", fila);
    await gravarPino(principal);
    await gravarPino(alterado);
    redisMock.set.mockClear();
    const resposta = await GET(getRequest());
    expect(resposta.headers.get("Cache-Control")).toContain("no-store");
    expect(resposta.headers.get("X-Chefe-Rota-Sem-Pino")).toBe("1");
    expect(await resposta.json()).toEqual([pedidoFila(),
      expect.objectContaining({ pedidoId: "sem-pino", status: "em_rota", pinoRotaIndisponivel: true, versaoConclusao: expect.any(String) }),
      expect.objectContaining({ pedidoId: "alterado", status: "pendente", pinoRotaIndisponivel: true, endereco: "Outro endereço" }),
    ]);
    expect(store.get("pedidos")).toEqual(principais);
    expect(store.get("entregador:pedidos:ent-a")).toEqual(fila);
    expect(redisMock.set).not.toHaveBeenCalled();
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("retorna erro temporário se não conseguir conferir os pinos", async () => {
    store.set("pedidos", [pedidoMain()]);
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    redisMock.get.mockRejectedValueOnce(new Error("Indisponível"));
    expect((await GET(getRequest())).status).toBe(503);
  });

  it("filtra defensivamente dados que sobraram na fila após reatribuição", async () => {
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    store.set("pedidos", [pedidoMain("ent-b")]);

    const res = await GET(getRequest());
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data).toEqual([]);
    expect(JSON.stringify(data)).not.toContain("Cliente");
    expect(JSON.stringify(data)).not.toContain("86988880000");
    expect(JSON.stringify(data)).not.toContain("Rua 1");
    expect(JSON.stringify(data)).not.toContain("Pizza");
  });
});

describe("POST /api/entregador-pedidos", () => {
  it("entregadorId do body é ignorado; identidade continua sendo a sessão", async () => {
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    store.set("pedidos", [pedidoMain()]);
    await gravarPino(pedidoMain());
    const res = await POST(postRequest({ pedidoId: "ped-1", acao: "iniciar", entregadorId: "ent-b" }));
    expect(res.status).toBe(200);
    expect((store.get("entregador:pedidos:ent-a") as Array<{ status: string }>)[0].status).toBe("em_rota");
    expect(store.has("entregador:pedidos:ent-b")).toBe(false);
  });

  it("A não altera pedido atribuído a B e nenhuma escrita ocorre", async () => {
    store.set("entregador:pedidos:ent-a", []);
    store.set("pedidos", [pedidoMain("ent-b")]);
    const res = await POST(postRequest({ pedidoId: "ped-1", acao: "iniciar" }));
    expect(res.status).toBe(403);
    expect(redisMock.set.mock.calls.every(([key]) => key === "pedidos:mutex:global" || key === "pedido:edit:mutex:ped-1")).toBe(true);
    expect(redisMock.eval.mock.calls.every(([, keys]) => keys.length === 1)).toBe(true);
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("ação desconhecida é rejeitada antes de qualquer escrita", async () => {
    const res = await POST(postRequest({ pedidoId: "ped-1", acao: "apagar" }));
    expect(res.status).toBe(400);
    expect(redisMock.set).not.toHaveBeenCalled();
  });

  it("entregar antes de iniciar retorna 409", async () => {
    store.set("entregador:pedidos:ent-a", [pedidoFila("pendente")]);
    store.set("pedidos", [pedidoMain()]);
    expect((await POST(postRequest({ pedidoId: "ped-1", acao: "entregar" }))).status).toBe(409);
    // O único EVAL possível aqui é a liberação (best-effort) do lock GLOBAL
    // de "pedidos" (1 chave) — a operação atômica de conclusão de entrega
    // (4 chaves) nunca chega a ser chamada para uma transição inválida.
    expect(redisMock.eval.mock.calls.every(([, keys]) => keys.length === 1)).toBe(true);
    expect((store.get("pedidos") as Array<{ status: string }>)[0].status).toBe("saiu_entrega");
    expect((store.get("entregador:pedidos:ent-a") as Array<{ status: string }>)[0].status).toBe("pendente");
  });

  it("iniciar e entregar preservam o fluxo e a conclusão é atômica", async () => {
    store.set("entregador:pedidos:ent-a", [pedidoFila("em_rota")]);
    store.set("pedidos", [pedidoMain()]);
    const chamadasDeConclusao = () =>
      redisMock.eval.mock.calls.filter(([, keys]) => keys.length === 6);

    const res = await POST(postRequest({ pedidoId: "ped-1", acao: "entregar" }));
    expect(res.status).toBe(200);
    expect(chamadasDeConclusao()).toHaveLength(1);
    expect((store.get("pedidos") as Array<{ status: string }>)[0].status).toBe("entregue");
    expect((store.get("entregador:pedidos:ent-a") as Array<{ status: string }>)[0].status).toBe("entregue");
    expect(store.get("pedidos:revision")).toBe(1);
    expect(pontosMock).not.toHaveBeenCalled();

    const repetida = await POST(postRequest({ pedidoId: "ped-1", acao: "entregar" }));
    expect(repetida.status).toBe(200);
    // Idempotente: a segunda chamada (pedido já entregue) não repete a
    // operação atômica de conclusão — só adquire/libera o lock global à toa.
    expect(chamadasDeConclusao()).toHaveLength(1);
    expect(store.get("pedidos:revision")).toBe(1);
  });
});

describe("rastreio após a escolha do entregador", () => {
  async function doisPedidos() {
    const filaKey = "entregador:pedidos:ent-a";
    store.set(filaKey, [
      { ...pedidoFila(), avisarAoIniciarRota: true },
      { ...pedidoFila(), pedidoId: "ped-2", clienteTelefone: "86977770000", avisarAoIniciarRota: true },
    ]);
    store.set("pedidos", [
      { ...pedidoMain(), telefone: "86988880000", tipoEntrega: "delivery" },
      { ...pedidoMain(), id: "ped-2", telefone: "86977770000", tipoEntrega: "delivery" },
    ]);
    for (const p of store.get("pedidos") as Array<ReturnType<typeof pedidoMain>>) await gravarPino(p);
    return filaKey;
  }
  const acao = (pedidoId: string, comando = "iniciar") => POST(postRequest({ pedidoId, acao: comando, telefone: "5500000000000" }));

  it("avisa só o escolhido, bloqueia a próxima até concluir e não repete ao retomar", async () => {
    await doisPedidos();
    expect(enviarMock).not.toHaveBeenCalled();
    expect((await acao("ped-2")).status).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
    expect(enviarMock.mock.calls[0][0]).toBe("5586977770000");
    expect(enviarMock.mock.calls[0][1]).not.toContain("Entregador:");
    expect(enviarMock.mock.calls[0][1]).toMatch(/\/rastrear\/ped-2#rota=/);
    const link = String(enviarMock.mock.calls[0][1]).split("Acompanhe: ")[1];
    const token = new URLSearchParams(new URL(link).hash.slice(1)).get("rota");
    expect(validarAcessoGpsPedido(token, "ped-2", "ent-a")).toBe(true);
    expect(validarAcessoGpsPedido(token, "ped-1", "ent-a")).toBe(false);
    expect((await acao("ped-1")).status).toBe(409);
    expect((await acao("ped-2")).status).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
    expect((await acao("ped-2", "entregar")).status).toBe(200);
    expect((await acao("ped-1")).status).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(2);
    expect(enviarMock.mock.calls[1][0]).toBe("5586988880000");
    expect(enviarMock.mock.calls[1][1]).toMatch(/\/rastrear\/ped-1#rota=/);
  });

  it("dois inícios concorrentes não avisam dois clientes", async () => {
    await doisPedidos();
    const respostas = await Promise.all([acao("ped-1"), acao("ped-2")]);
    expect(respostas.map(r => r.status).sort()).toEqual([200, 409]);
    expect(enviarMock).toHaveBeenCalledTimes(1);
  });

  it("falha de envio não cancela o GPS nem duplica num segundo toque", async () => {
    await doisPedidos();
    enviarMock.mockResolvedValueOnce({ ok: false, motivo: "timeout" });
    const r = await acao("ped-1");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ sessaoGpsId: expect.any(String), aviso: expect.stringContaining("não foi confirmado") });
    expect((await acao("ped-1")).status).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
  });

  it("retomar rota aberta antes da migração não reenvia notificação antiga", async () => {
    store.set("entregador:pedidos:ent-a", [{ ...pedidoFila("em_rota"), avisarAoIniciarRota: true }]);
    store.set("pedidos", [{ ...pedidoMain(), telefone: "86988880000" }]);
    await gravarPino({ ...pedidoMain(), telefone: "86988880000" });
    expect((await acao("ped-1")).status).toBe(200);
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("não avisa novamente pedidos que já estavam atribuídos na versão anterior", async () => {
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    store.set("pedidos", [{ ...pedidoMain(), telefone: "86988880000" }]);
    await gravarPino({ ...pedidoMain(), telefone: "86988880000" });
    expect((await acao("ped-1")).status).toBe(200);
    expect(enviarMock).not.toHaveBeenCalled();
  });
});

describe("desfazer uma entrega", () => {
  const k = "entregador:pedidos:ent-a";
  const request = (acao: string, sessaoGpsId?: string) => POST(postRequest({ pedidoId: "ped-1", acao, sessaoGpsId }));
  it("recupera confirmação reversível, só uma vez, preservando pagamento e sem reaviso", async () => {
    const valores = { total: 50, pagamento: "Pix", pixConfirmado: true, premioRankingEntregueEm: "preservar" };
    store.set(k, [{ ...pedidoFila("em_rota"), avisarAoIniciarRota: true }]);
    store.set("pedidos", [{ ...pedidoMain("ent-a", "entregue"), ...valores, telefone: "86988880000", entregaEfetivarDepoisDe: Date.now() + 60_000 }]);
    await gravarPino({ ...pedidoMain(), telefone: "86988880000" });
    const anteriores = await Promise.all([request("desfazer"),request("desfazer")]);
    expect(anteriores.map(r => r.status).sort()).toEqual([200,409]);
    expect(store.get("pedidos")).toEqual([expect.objectContaining({ ...valores, status: "saiu_entrega", entregaDesfeitaEm: expect.any(String) })]);
    expect(store.get(k)).toEqual([expect.objectContaining({ status: "pendente", avisarAoIniciarRota: false })]);
    expect(pontosMock).not.toHaveBeenCalled();
    const inicio = await request("iniciar");
    expect(inicio.status).toBe(200);
    const { sessaoGpsId } = await inicio.json();
    expect((await request("entregar","antiga")).status).toBe(409);
    expect((await request("entregar",sessaoGpsId)).status).toBe(200);
    expect((await request("desfazer")).status).toBe(409);
    expect(enviarMock).not.toHaveBeenCalled();
    expect(store.get("pedidos:revision")).toBe(2);
  });
  it("não reabre pedido de outro entregador, arquivado ou cancelado", async () => {
    store.set(k, [pedidoFila("entregue")]);
    for (const entry of [pedidoMain("ent-b","entregue"),{...pedidoMain("ent-a","entregue"),isArchived:true},pedidoMain("ent-a","cancelado")]) {
      store.set("pedidos", [entry]);
      expect([403,409]).toContain((await request("desfazer")).status);
      expect(store.get("pedidos")).toEqual([entry]);
    }
  });
});

describe("recuperação de rota", () => {
  it("não inicia, cria sessão nem avisa se o pino expirou", async () => {
    store.set("pedidos", [pedidoMain()]);
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    expect((await POST(postRequest({ pedidoId: "ped-1", acao: "iniciar" }))).status).toBe(409);
    expect(await (await GET(getRequest())).json()).toEqual([{ ...pedidoFila(), pinoRotaIndisponivel: true }]);
    expect(store.get("entregador:pedidos:ent-a")).toEqual([pedidoFila()]);
    expect(enviarMock).not.toHaveBeenCalled();
  });

  it("retoma o último pino confirmado sem pedir nova ação ao cliente", async () => {
    const principal = pedidoMain();
    const outro = { ...principal, id: "ped-2" };
    store.set("pedidos", [principal, outro]);
    store.set("entregador:pedidos:ent-a", [pedidoFila(), { ...pedidoFila(), pedidoId: "ped-2" }]);
    await gravarPino(principal);
    await gravarPino(outro);
    const iniciar = (pedidoId: string) => POST(postRequest({ pedidoId, acao: "iniciar" }));
    const saida = await iniciar(principal.id);
    expect(saida.status).toBe(200);
    const { sessaoGpsId } = await saida.json();
    store.delete("destino-gps:pedido:ped-1");

    const lista = await (await GET(getRequest())).json();
    expect(lista[0]).toMatchObject({ pedidoId: principal.id, status: "em_rota", endereco: "Rua 1", destino: { lat: -4.211, lng: -44.45 } });
    expect(lista[0]).not.toHaveProperty("pinoRotaIndisponivel");
    expect(lista[0].destino).not.toHaveProperty("vinculo");
    expect(lista[0]).not.toHaveProperty("sessaoGpsId");
    expect((await iniciar(outro.id)).status).toBe(409);
    const retomada = await iniciar(principal.id);
    expect(retomada.status).toBe(200);
    expect(await retomada.json()).toMatchObject({ sessaoGpsId, destino: { lat: -4.211, lng: -44.45 } });
    expect(enviarMock).not.toHaveBeenCalled();
    // Atualizar o endereço invalida o histórico, sem ocultar o bilhete ativo.
    store.set("pedidos", [{ ...principal, endereco: "Rua 2" }, outro]);
    const editada = (await (await GET(getRequest())).json())[0];
    expect(editada).toMatchObject({ pedidoId: principal.id, pinoRotaIndisponivel: true, rotaGpsAtivaSemPino: true });
    expect(editada).not.toHaveProperty("destino");
    expect((await POST(postRequest({ pedidoId: principal.id, acao: "entregar", sessaoGpsId }))).status).toBe(200);
  });

  it("confirma uma única vez pelo bilhete ativo após expiração do pino e da sessão GPS", async () => {
    const principal = pedidoMain();
    store.set("pedidos", [principal]);
    store.set("entregador:pedidos:ent-a", [pedidoFila()]);
    await gravarPino(principal);
    const saida = await POST(postRequest({ pedidoId: "ped-1", acao: "iniciar" }));
    const { pedido } = await saida.json();
    expect(pedido.versaoConclusao).toMatch(/^[a-f0-9]{64}$/);
    store.delete("destino-gps:pedido:ped-1");
    const { chaveRotaGpsAtiva } = await import("@/lib/acessoGpsPedido.server");
    store.delete(chaveRotaGpsAtiva("ent-a"));
    expect(await (await GET(getRequest())).json()).toEqual([expect.objectContaining({
      pedidoId: "ped-1", status: "em_rota", pinoRotaIndisponivel: true, versaoConclusao: pedido.versaoConclusao,
    })]);
    const concluir = (versaoConclusao: string) => POST(postRequest({ pedidoId: "ped-1", acao: "entregar", versaoConclusao }));
    expect((await concluir("antiga")).status).toBe(409);
    expect((await concluir(pedido.versaoConclusao)).status).toBe(200);
    const revisao = store.get("pedidos:revision");
    expect((await concluir(pedido.versaoConclusao)).status).toBe(200);
    expect(store.get("pedidos:revision")).toBe(revisao);
    expect((await POST(postRequest({ pedidoId: "ped-1", acao: "desfazer" }))).status).toBe(200);
    await gravarPino(principal);
    const novaSaida = await POST(postRequest({ pedidoId: "ped-1", acao: "iniciar" }));
    expect(novaSaida.status).toBe(200);
    expect((await concluir(pedido.versaoConclusao)).status).toBe(409);
  });

  it("preserva rota sem pino em andamento ao iniciar a próxima", async () => {
    const outro = { ...pedidoMain(), id: "ped-2" };
    store.set("pedidos", [pedidoMain(), outro]);
    store.set("entregador:pedidos:ent-a", [pedidoFila("em_rota"), { ...pedidoFila(), pedidoId: "ped-2" }]);
    await gravarPino(outro);
    expect((await POST(postRequest({ pedidoId: "ped-2", acao: "iniciar" }))).status).toBe(200);
    expect(store.get("entregador:pedidos:ent-a")).toEqual([
      expect.objectContaining({ pedidoId: "ped-1", status: "em_rota" }),
      expect.objectContaining({ pedidoId: "ped-2", status: "em_rota" }),
    ]);
  });
});

describe("fidelidade da confirmação reversível", () => {
  const k = "entregador:pedidos:ent-a";
  const acao = (acao: string, sessaoGpsId?: string) => POST(postRequest({ pedidoId: "ped-1", acao, sessaoGpsId }));
  const filaEfeitos = "entregador:entregas:efetivar";

  it("não concede no primeiro minuto; crédito único mesmo se o reconciliador repetir", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    store.set("pedidos", [pedidoMain()]);
    store.set(k, [pedidoFila("em_rota")]);
    expect((await acao("entregar")).status).toBe(200);
    expect(store.get(filaEfeitos)).toEqual({ "ped-1": Date.now() + 60_000 });
    expect(await (await GET(getRequest())).json()).toMatchObject([{ podeDesfazerEntrega: true }]);
    expect(pontosMock).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 60_000);
    expect((await acao("desfazer")).status).toBe(409);
    expect(await (await GET(getRequest())).json()).toMatchObject([{ podeDesfazerEntrega: false }]);
    expect(pontosMock).toHaveBeenCalledTimes(1);
    await GET(getRequest());
    expect(pontosMock).toHaveBeenCalledTimes(1);
    expect(store.get(filaEfeitos)).toEqual({});
  });

  it("desfaz sem creditar; uma nova entrega válida concede apenas uma vez", async () => {
    store.set("pedidos", [pedidoMain()]);
    store.set(k, [pedidoFila("em_rota")]);
    await gravarPino(pedidoMain());
    expect((await acao("entregar")).status).toBe(200);
    expect((await acao("desfazer")).status).toBe(200);
    expect(store.get(filaEfeitos)).toEqual({});
    expect(pontosMock).not.toHaveBeenCalled();
    const inicio = await acao("iniciar");
    expect(inicio.status).toBe(200);
    const { sessaoGpsId } = await inicio.json();
    expect((await acao("entregar", sessaoGpsId)).status).toBe(200);
    expect(pontosMock).toHaveBeenCalledTimes(1);
    expect((await acao("entregar", sessaoGpsId)).status).toBe(200);
    expect(pontosMock).toHaveBeenCalledTimes(1);
  });

  it("não concede se houve cancelamento antes do worker ou chamada do cron", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    store.set("pedidos", [pedidoMain()]);
    store.set(k, [pedidoFila("em_rota")]);
    expect((await acao("entregar")).status).toBe(200);
    store.set("pedidos", (store.get("pedidos") as Array<ReturnType<typeof pedidoMain>>).map(p => ({ ...p, status: "cancelado" })));
    vi.setSystemTime(Date.now() + 60_001);
    const { efetivarEntregaPendente } = await import("@/lib/efetivarEntrega.server");
    await efetivarEntregaPendente("ped-1");
    expect(pontosMock).not.toHaveBeenCalled();
    expect(store.get(filaEfeitos)).toEqual({});
  });
});

describe("reserva da cozinha com duas sessões fictícias", () => {
  const authB = { ...authA, entregador: { ...entregadorA, id: "ent-b" } };
  async function cozinha() {
    const pedido = { ...pedidoMain("ent-a", "em_preparo"), entregador: undefined, numero: 102,
      cliente: "Cliente de Teste", telefone: "86988880000", itens: ["Pizza"], taxaEntrega: 4 };
    const salao = { ...pedido, id: "ped-salao", numero: 103, tipoEntrega: "dine_in" };
    const semPino = { ...pedido, id: "ped-sem-pino", numero: 104 };
    const pixPendente = { ...pedido, id: "ped-pix", numero: 105, pagamento: "Pix" };
    store.set("pedidos", [pedido, salao, semPino, pixPendente]);
    await gravarPino(pedido);
    await gravarPino(pixPendente);
    return pedido;
  }

  it("bloqueia desabilitados e sessões fora da lista, e limita metadados antes de pegar", async () => {
    await cozinha();
    expect((await GET(getRequest("?cozinha=1"))).status).toBe(404);
    vi.stubEnv("CHEFE_COZINHA_RESERVA", "1");
    vi.stubEnv("CHEFE_COZINHA_RESERVA_ENTREGADORES", "ent-b");
    expect((await GET(getRequest("?cozinha=1"))).status).toBe(404);
    expect((await GET(getRequest("?cozinha=1&pedidoId=ped-sem-pino"))).status).toBe(404);
    vi.stubEnv("CHEFE_COZINHA_RESERVA_ENTREGADORES", "ent-a, ent-b");
    expect((await GET(getRequest())).headers.get("X-Chefe-Cozinha-Reserva")).toBe("1");
    const lista = await GET(getRequest("?cozinha=1"));
    expect(lista.headers.get("cache-control")).toContain("no-store");
    expect(await lista.json()).toEqual({ ok: true, bilhetes: [
      { pedidoId: "ped-1", numeroPedido: 102 },
      { pedidoId: "ped-sem-pino", numeroPedido: 104, pinoConfirmado: false },
    ] });
    const detalhe = await (await GET(getRequest("?cozinha=1&pedidoId=ped-1"))).json();
    expect(detalhe.bilhete).toMatchObject({ clienteNome: "Cliente de Teste", endereco: "Rua 1", itens: ["Pizza"] });
    expect(detalhe.bilhete).not.toHaveProperty("clienteTelefone");
    expect(detalhe.bilhete).not.toHaveProperty("destino");
    const detalheSemPino = await GET(getRequest("?cozinha=1&pedidoId=ped-sem-pino"));
    expect(detalheSemPino.headers.get("cache-control")).toContain("no-store");
    expect(await detalheSemPino.json()).toEqual({ ok: true, bilhete: {
      pedidoId: "ped-sem-pino", numeroPedido: 104, clienteNome: "Cliente de Teste",
      endereco: "Rua 1", itens: ["Pizza"], pinoConfirmado: false,
    } });
    expect(enviarMock).not.toHaveBeenCalled();
    expect((await GET(getRequest("?cozinha=1&pedidoId=ped-salao"))).status).toBe(404);
  });

  it("só uma sessão reserva, a cozinha mantém o status e só a partida dispara o aviso", async () => {
    const original = await cozinha();
    vi.stubEnv("CHEFE_COZINHA_RESERVA", "1");
    vi.stubEnv("CHEFE_COZINHA_RESERVA_ENTREGADORES", "ent-a,ent-b");
    authMock.mockResolvedValueOnce(authA).mockResolvedValueOnce(authB);
    const post = (acao: string) => POST(postRequest({ acao, pedidoId: original.id }));
    const respostas = await Promise.all([post("reservar"), post("reservar")]);
    expect(respostas.map(r => r.status).sort()).toEqual([200, 409]);
    const aceito = await respostas.find(r => r.status === 200)!.json();
    const vencedor = aceito.pedido.entregadorId === "ent-a" ? authA : authB;
    const perdedor = vencedor === authA ? authB : authA;
    expect(store.get("pedidos")).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: original.id, status: "em_preparo", entregador: vencedor.entregador }),
    ]));
    expect(enviarMock).not.toHaveBeenCalled();
    authMock.mockResolvedValueOnce(perdedor);
    expect((await GET(getRequest("?cozinha=1&pedidoId=ped-1"))).status).toBe(404);
    authMock.mockResolvedValueOnce(perdedor);
    expect((await post("iniciar")).status).toBe(403);
    authMock.mockResolvedValueOnce(vencedor);
    expect(await (await GET(getRequest())).json()).toMatchObject([{ reservaCozinha: true, destino: { lat: -4.211, lng: -44.45 } }]);
    authMock.mockResolvedValue(vencedor);
    expect((await post("iniciar")).status).toBe(200);
    expect(store.get("pedidos")).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: original.id, status: "saiu_entrega" }),
    ]));
    expect(enviarMock).toHaveBeenCalledTimes(1);
    expect((await post("iniciar")).status).toBe(200);
    expect(enviarMock).toHaveBeenCalledTimes(1);
  });
});

it("saída sem pino é restrita, avisa só uma vez e não abre nem desmonta outro GPS", async () => {
  const id = "sem-pino-manual";
  const p = { ...pedidoMain("ent-a","em_preparo"), id, entregador: undefined, numero:110, telefone:"86988880000" };
  store.set("pedidos", [p]);
  const rota = {pedidoId:"outro",sessaoId:"gps-outro"};
  const chave = "entregador:rota-gps-ativa:ent-a";
  store.set(chave,rota);
  const sair = () => POST(postRequest({pedidoId:id,acao:"sair_sem_pino"}));
  vi.stubEnv("CHEFE_COZINHA_RESERVA", "1");
  vi.stubEnv("CHEFE_COZINHA_RESERVA_ENTREGADORES", "ent-b");
  expect((await sair()).status).toBe(404);
  vi.stubEnv("CHEFE_COZINHA_RESERVA_ENTREGADORES", "ent-a");
  const resposta = await sair();
  expect(resposta.status).toBe(200);
  const body = await resposta.json();
  expect(body).not.toHaveProperty("sessaoGpsId");
  expect(body.pedido).toMatchObject({pedidoId:id,status:"em_rota"});
  const nonce = body.pedido.saidaSemPinoId;
  expect(typeof nonce).toBe("string");
  expect(store.get("pedidos")).toMatchObject([{id,status:"saiu_entrega",saidaSemPino:true}]);
  expect(store.get(chave)).toEqual(rota);
  expect(enviarMock).toHaveBeenCalledTimes(1);
  expect(enviarMock.mock.calls[0][1]).toBe("Seu pedido saiu para entrega! 🛵");
  const { autorizarAvisoInicioRota } = await import("@/lib/avisoInicioRota.server");
  const job = {phone:"5586988880000",inicioRota:{pedidoId:id,entregadorId:"ent-a",modo:"sem_pino" as const}};
  expect(await autorizarAvisoInicioRota(job)).toBe(true);
  expect(await autorizarAvisoInicioRota({...job,phone:"5586977770000"})).toBe(false);
  expect(await autorizarAvisoInicioRota({...job,inicioRota:{pedidoId:id,entregadorId:"ent-a"}})).toBe(false);
  expect((await sair()).status).toBe(200);
  expect(enviarMock).toHaveBeenCalledTimes(1);
  expect(await (await GET(getRequest())).json()).toMatchObject([{pedidoId:id,status:"em_rota",saidaSemPinoId:nonce}]);
  expect((await POST(postRequest({pedidoId:id,acao:"iniciar"}))).status).toBe(409);
  expect((await POST(postRequest({pedidoId:id,acao:"entregar",saidaSemPinoId:"antigo"}))).status).toBe(409);
  expect((await POST(postRequest({pedidoId:id,acao:"entregar",saidaSemPinoId:nonce}))).status).toBe(200);
  expect(store.get(chave)).toEqual(rota);
  const undo = await (await POST(postRequest({pedidoId:id,acao:"desfazer"}))).json();
  expect(undo.pedido.status).toBe("em_rota");
  expect(undo.pedido.saidaSemPinoId).not.toBe(nonce);
  expect((await POST(postRequest({pedidoId:id,acao:"entregar",saidaSemPinoId:nonce}))).status).toBe(409);
  expect((await POST(postRequest({pedidoId:id,acao:"entregar",saidaSemPinoId:undo.pedido.saidaSemPinoId}))).status).toBe(200);
  expect(await autorizarAvisoInicioRota(job)).toBe(false);
});

it("não usa saída sem pino quando o cliente acabou de confirmar o destino", async()=>{
  const p = { ...pedidoMain("ent-a","em_preparo"), entregador:undefined, numero:111 };
  store.set("pedidos",[p]);await gravarPino(p);
  vi.stubEnv("CHEFE_COZINHA_RESERVA","1");vi.stubEnv("CHEFE_COZINHA_RESERVA_ENTREGADORES","ent-a");
  expect((await POST(postRequest({pedidoId:p.id,acao:"sair_sem_pino"}))).status).toBe(409);
  expect(enviarMock).not.toHaveBeenCalled();
  expect(store.get("pedidos")).toEqual([p]);
});
