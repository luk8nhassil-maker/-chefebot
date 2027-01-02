import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Áudio de ponta a ponta no robô novo de verdade: webhook, download na
// Evolution, transcrição e resposta. Só a rede e o banco são de mentira.

const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    eval: vi.fn(async () => 1),
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: unknown, o?: { nx?: boolean }) => {
      if (o?.nx && store.has(k)) return null;
      store.set(k, v); return "OK";
    }),
    del: vi.fn(async (k: string) => (store.delete(k) ? 1 : 0)),
    keys: vi.fn(async () => []), lrange: vi.fn(async () => []), rpush: vi.fn(async () => 1), ltrim: vi.fn(async () => "OK"),
    hincrby: vi.fn(async (..._a: unknown[]) => { void _a; return 1; }), expire: vi.fn(async () => 1), incr: vi.fn(async () => 1),
  };
  return { store, redisMock };
});
vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/conversa", () => ({ registrarMensagem: vi.fn(async () => {}), registrarMensagemOutbox: vi.fn(async () => {}), ultimasMensagensRelevantes: vi.fn(async () => []) }));
const { tarefas } = vi.hoisted(() => ({ tarefas: [] as Array<() => Promise<void>> }));
vi.mock("next/server", async (o) => ({ ...(await o<typeof import("next/server")>()), after: (t: () => Promise<void>) => { tarefas.push(t); } }));
import { POST } from "./route";

let enviadas: string[]; let statusOpenai: number; let base64: string;
const enviarAudio = () => POST({ json: async () => ({
  event: "messages.upsert",
  data: {
    messageTimestamp: Math.floor(Date.now() / 1000),
    key: { remoteJid: "5586999990001@s.whatsapp.net", id: `id-${Math.random()}`, fromMe: false },
    message: { audioMessage: { seconds: 5, mimetype: "audio/ogg; codecs=opus" } },
  },
}) } as never);

beforeEach(() => {
  // Sábado, 20h em Fortaleza: loja aberta, seja qual for a hora do teste.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T23:00:00Z") });
  store.clear(); tarefas.length = 0; enviadas = []; statusOpenai = 200; vi.clearAllMocks();
  base64 = Buffer.from(`audio-${Math.random()}`).toString("base64");
  store.set("robo_novo_ativo", true);
  vi.stubEnv("EVOLUTION_API_URL", "https://evolution.exemplo.com");
  vi.stubEnv("EVOLUTION_API_KEY", "chave-teste");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("getBase64FromMediaMessage")) {
      const m = JSON.parse(String(init?.body)).message;
      return m?.message || m?.key
        ? new Response(JSON.stringify({ base64, mimetype: "audio/ogg; codecs=opus" }))
        : new Response("{}", { status: 400 });
    }
    if (url.includes("openai")) return new Response(JSON.stringify({ text: "quero falar com atendente" }), { status: statusOpenai });
    if (url.includes("sendText")) enviadas.push(String(JSON.parse(String(init?.body)).text));
    return new Response("{}");
  }));
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const motivoContado = async () => { for (const t of tarefas) await t(); return redisMock.hincrby.mock.calls.map((c) => c[1]); };

test("o áudio é baixado, vira texto e é respondido pelo que a pessoa disse", async () => {
  expect((await enviarAudio()).status).toBe(200);
  expect(await motivoContado()).toEqual(["audio-transcrito:urgente-pedir-atendente"]);
  expect(enviadas.length).toBeGreaterThan(0);
  expect(store.get("system:logs")).toBeUndefined();
}, 20_000);

test("sem crédito no serviço de áudio, o motivo aparece nos erros do sistema", async () => {
  statusOpenai = 429;
  expect((await enviarAudio()).status).toBe(200);
  expect(await motivoContado()).toEqual(["audio-transcrever"]);
  expect(store.get("system:logs")).toMatchObject([{ nivel: "aviso", mensagem: "Serviço que ouve áudio falhou", detalhe: "http_429" }]);
}, 20_000);
