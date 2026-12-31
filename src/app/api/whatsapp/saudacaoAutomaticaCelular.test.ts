import { beforeEach, describe, expect, it, vi } from "vitest";

// Reproduz a falha real de 2026-12-31: a saudação automática do WhatsApp
// Business chega como fromMe segundos depois do "Oi" e calava o robô por 2h.
const { store, redisMock } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const redisMock = {
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: unknown, o?: { nx?: boolean }) => {
      if (o?.nx && store.has(k)) return null;
      store.set(k, v);
      return "OK";
    }),
    del: vi.fn(async (k: string) => Number(store.delete(k))),
    keys: vi.fn(async () => []),
  };
  return { store, redisMock };
});
vi.mock("@/lib/redis", () => ({ redis: redisMock }));

const { processarMock } = vi.hoisted(() => ({ processarMock: vi.fn(async () => ({ tratado: true, motivo: "teste" })) }));
vi.mock("@/lib/chefbot-pacote/integracao/servidor", () => ({ processarEntradaPacote: processarMock }));

import { POST } from "./route";
import { classificarFromMe } from "@/lib/mensagemAutomaticaLoja";

const PHONE = "5586999990001";
const AGORA_SEG = () => Math.floor(Date.now() / 1000);
const SAUDACAO =
  "Oi! 👋 Bem-vindo à *Chefe da Pizza*! 🍕\n\nSe demorar aqui, peça pelo cardápio digital — é mais rápido:\nhttps://chefedapizza.com.br/cardapio";
const evento = (texto: string, fromMe: boolean, messageTimestamp = AGORA_SEG()) => ({
  json: async () => ({
    event: "messages.upsert",
    data: {
      messageTimestamp, source: "android",
      key: { remoteJid: `${PHONE}@s.whatsapp.net`, id: `id-${Math.random()}`, fromMe },
      message: { conversation: texto },
    },
  }),
}) as never;

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  store.set("robo_novo_ativo", true);
  store.set("bot_ativo", true);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}), text: async () => "" }));
});

describe("saudação automática do celular da loja (fromMe)", () => {
  it("não vira atendente nem pausa o link", async () => {
    await POST(evento(SAUDACAO, true));
    expect(store.get(`manual:${PHONE}`)).toBeUndefined();
    expect(store.get(`link_auto_pausado:${PHONE}`)).toBeUndefined();
  });

  it("texto novo de saudação, instantâneo após o cliente, também não vira atendente", async () => {
    const t = AGORA_SEG();
    await POST(evento("Oi", false, t));
    await POST(evento("Recebemos sua mensagem! Em instantes alguém da equipe responde você.", true, t + 1));
    expect(store.get(`manual:${PHONE}`)).toBeUndefined();
  });

  it("atendente de verdade continua pausando o robô", async () => {
    const t = AGORA_SEG() - 20;
    await POST(evento("Oi", false, t));
    await POST(evento("Boa noite! Me diga o sabor e o tamanho da pizza, por favor.", true, t + 15));
    expect(store.get(`manual:${PHONE}`)).toBe(true);
    expect(store.get(`manual_origem:${PHONE}`)).toBe("atendente");
  });

  it("resposta curta e rápida da atendente é humana; conversa já assumida também", async () => {
    const t = AGORA_SEG();
    store.set(`wa:cliente_ts:${PHONE}`, t);
    expect(await classificarFromMe(PHONE, "Oi, tudo bem?", t + 1)).toBe("humana");
    store.set(`manual:${PHONE}`, true);
    expect(await classificarFromMe(PHONE, "x".repeat(60), t + 1)).toBe("humana");
  });
});
