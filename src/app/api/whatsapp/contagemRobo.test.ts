import { vi, describe, test, expect, beforeEach } from "vitest";

// O webhook conta a decisão do robô depois de responder, e uma falha ao
// contar (ou o robô travando) nunca muda a resposta ao WhatsApp.

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    eval: vi.fn(async (_script: string, keys: string[], args: string[]) => {
      if (keys?.[0] === "pedidos:mutex:global" && keys[1] === "pedidos") {
        if (store.get(keys[0]) !== args[0]) return 0;
        store.set(keys[2], Number(store.get(keys[2]) ?? 0) + 1);
        store.set(keys[1], JSON.parse(String(args[1])));
        return 1;
      }
      if (store.get(keys?.[0]) === args?.[0]) return store.delete(keys[0]) ? 1 : 0;
      return 0;
    }),
    get: vi.fn(async (key: string) => (store.has(key) ? store.get(key) : null)),
    set: vi.fn(async (key: string, value: unknown) => {
      store.set(key, value);
      return "OK";
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    keys: vi.fn(async () => []),
    hincrby: vi.fn(async (..._a: unknown[]) => { void _a; return 1; }),
    expire: vi.fn(async () => 1),
  };
  return { store, redisMock };
});
vi.mock("@/lib/redis", () => ({ redis: redisMock }));

const { registrarMensagemMock } = vi.hoisted(() => ({
  registrarMensagemMock: vi.fn<
    (telefone: string, autor: string, texto: string) => Promise<void>
  >(async () => {}),
}));
vi.mock("@/lib/conversa", () => ({
  registrarMensagem: registrarMensagemMock,
  registrarMensagemOutbox: registrarMensagemMock,
  ultimasMensagensRelevantes: vi.fn(async () => []),
}));

const { processar, tarefas } = vi.hoisted(() => ({ processar: vi.fn(), tarefas: [] as Array<() => Promise<void>> }));
vi.mock("@/lib/chefbot-pacote/integracao/servidor", () => ({ processarEntradaPacote: processar }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (t: () => Promise<void>) => { tarefas.push(t); } }));

import { POST } from "./route";

const enviar = () => POST({ json: async () => ({
  event: "messages.upsert",
  data: { messageTimestamp: Math.floor(Date.now() / 1000), key: { remoteJid: "5586999990001@s.whatsapp.net", id: `id-${Math.random()}`, fromMe: false }, message: { conversation: "Oi, tudo bem" } },
}) } as never);
const rodarTarefas = async () => { for (const t of tarefas) await t(); };

beforeEach(() => {
  store.clear(); store.set("robo_novo_ativo", true); tarefas.length = 0;
  vi.clearAllMocks();
  vi.stubEnv("EVOLUTION_API_URL", "https://evolution.exemplo.com");
  vi.stubEnv("EVOLUTION_API_KEY", "chave-teste");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({}), text: async () => "" }));
});

describe("contagem do robô no webhook", () => {
  test("conta a decisão só depois da resposta, sem telefone nem texto", async () => {
    processar.mockResolvedValue({ tratado: true, motivo: "endereco-horario" });
    expect((await enviar()).status).toBe(200);
    expect(redisMock.hincrby).not.toHaveBeenCalled();
    await rodarTarefas();
    expect(redisMock.hincrby).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^robo:decisoes:\d{4}-\d{2}-\d{2}$/), "endereco-horario", 1);
  });
  test("falha ao contar não aparece para ninguém", async () => {
    processar.mockResolvedValue({ tratado: true, motivo: "emprego" });
    redisMock.hincrby.mockRejectedValueOnce(new Error("fora"));
    expect((await enviar()).status).toBe(200);
    await expect(rodarTarefas()).resolves.toBeUndefined();
  });
  test("robô travado conta como erro e entra na lista de erros do sistema", async () => {
    processar.mockRejectedValue(new TypeError("x"));
    expect((await enviar()).status).toBe(200);
    await rodarTarefas();
    expect(redisMock.hincrby).toHaveBeenCalledWith(expect.any(String), "erro", 1);
    expect(store.get("system:logs")).toMatchObject([{ nivel: "erro", mensagem: "Robô novo travou ao responder", detalhe: "TypeError" }]);
  });
});
