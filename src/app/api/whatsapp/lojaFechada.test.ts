import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { store, redisMock, enviar } = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  return {
    store,
    redisMock: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean }) => {
        if (opts?.nx && store.has(key)) return null;
        store.set(key, value);
        return "OK";
      }),
      del: vi.fn(async (key: string) => Number(store.delete(key))),
      keys: vi.fn(async () => []),
    },
    enviar: vi.fn(async (telefone: string, texto: string) => ({ ok: true, latenciaMs: telefone.length + texto.length, tentativas: 1 })),
  };
});
vi.mock("@/lib/redis", () => ({ redis: redisMock }));
vi.mock("@/lib/conversa", () => ({ registrarMensagem: vi.fn(async () => {}), ultimasMensagensRelevantes: vi.fn(async () => []) }));
vi.mock("@/lib/whatsappMensagem", () => ({ enviarTextoWhatsApp: enviar }));

import { POST } from "./route";

const PHONE = "5599888880009";
const historico = { nome: "Ana", ultimoPedido: ["Pizza G"], totalPedidos: 3, ultimaVisita: Date.now() };
const horario = (fecha: [number, number]) => store.set("config:pizzaria", {
  nomePizzaria: "Chefe da Pizza", horaAbertura: 17, minutoAbertura: 31, horaFechamento: fecha[0], minutoFechamento: fecha[1],
  chavePix: "", nomeTitularPix: "", limitePico: 0,
});
async function mensagem(texto: string, hora: string) {
  vi.setSystemTime(new Date(`2026-12-24T${hora}-03:00`));
  enviar.mockClear();
  await POST({
    json: async () => ({
      event: "messages.upsert",
      data: {
        messageTimestamp: Math.floor(Date.now() / 1000),
        key: { remoteJid: `${PHONE}@s.whatsapp.net`, id: `id-${Math.random()}`, fromMe: false },
        message: { conversation: texto },
      },
    }),
  } as never);
  return enviar.mock.calls.map(([, t]) => t).join("\n");
}

beforeEach(() => { store.clear(); store.set("robo_novo_ativo", true); store.set("bot_ativo", true); vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => vi.useRealTimers());

describe("robô com a loja fechada", () => {
  it.each([["novo", false], ["que já comprou", true]])("avisa cliente %s com o horário exato e não abre pedido", async (_nome, recorrente) => {
    horario([21, 7]);
    if (recorrente) store.set(`cliente:${PHONE}`, historico);
    const resposta = await mensagem("oi", "21:07:00");
    expect(resposta).toContain("encerramos");
    expect(resposta).toContain("das 17h31 às 21h07");
    expect(store.has(`session:${PHONE}`)).toBe(false);
  });
  it("antes de abrir avisa que ainda não abriu; no minuto certo atende", { timeout: 15000 }, async () => {
    horario([21, 7]);
    expect(await mensagem("oi", "17:30:59")).toContain("Ainda não abrimos");
    expect(await mensagem("oi", "17:31:00")).not.toContain("Ainda não abrimos");
    expect(store.has(`pacote:sessao:${PHONE}`)).toBe(true);
  });
  it("conversa sem itens é encerrada ao fechar, e o horário novo vale na mensagem seguinte", async () => {
    horario([23, 0]);
    store.set(`cliente:${PHONE}`, historico);
    expect(await mensagem("oi", "21:00:00")).toContain("cardapio?c=");
    horario([21, 7]);
    expect(await mensagem("2", "21:10:00")).toContain("encerramos");
    horario([23, 0]);
    expect(await mensagem("oi", "21:11:00")).toContain("cardapio?c=");
  });
  it("quem já tinha itens antes de fechar não é interrompido", async () => {
    horario([21, 7]);
    store.set(`session:${PHONE}`, { step: "category", cart: [{ name: "Pizza", qty: 1, price: 50 }], deliveryFee: 0, tentativasInvalidas: 0 });
    expect(await mensagem("1", "21:08:00")).not.toContain("encerramos");
  });
});
