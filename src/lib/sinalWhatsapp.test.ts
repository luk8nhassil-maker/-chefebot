import { beforeEach, describe, expect, test, vi } from "vitest";

const { kv, entrega, status } = vi.hoisted(() => ({ kv: new Map<string, unknown>(), entrega: vi.fn(), status: vi.fn() }));
vi.mock("./redis", () => ({
  redis: {
    get: async (k: string) => kv.get(k) ?? null,
    set: async (k: string, v: unknown) => { kv.set(k, v); },
    del: async (k: string) => { kv.delete(k); },
  },
}));
vi.mock("./conexaoWhatsapp", () => ({ lerStatusConexao: status }));
vi.mock("./evolutionApi", () => ({ obterConfigEvolution: () => ({ baseUrl: "https://evo.test", apiKey: "k", instanceName: "i", webhookUrl: "https://loja.test/w" }) }));
vi.mock("./entregaWhatsapp", () => ({ APARELHOS: ["android", "iphone", "outro", "desconhecido"], lerEntregaDesde: entrega }));

import { aprovarVersaoEvolution, conferirWhatsapp, lerSinalWhatsapp } from "./sinalWhatsapp";

const T = Date.parse("2027-01-02T22:00:00Z");
const MIN = 60_000;
type Evo = { estado?: string | null; url?: string; versao?: string | null };
function evolution({ estado = "open", url = "https://loja.test/w", versao = "2.4.0" }: Evo = {}) {
  const resp = (ok: boolean, corpo: unknown) => ({ ok, json: async () => corpo });
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    expect(init?.method ?? "GET").toBe("GET");
    if (u.includes("connectionState")) return resp(estado !== null, { instance: { state: estado } });
    if (u.includes("webhook/find")) return resp(estado !== null, { enabled: true, url, events: ["MESSAGES_UPSERT"] });
    return resp(versao !== null, { version: versao });
  }));
}
const l = (chegaram = 0, total = 0) => ({ chegaram, total });
const entregas = (android = l(), iphone = l()) => entrega.mockResolvedValue({ android, iphone, outro: l(), desconhecido: l() });

beforeEach(async () => {
  kv.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  status.mockResolvedValue({ status: "connected", atualizadoEm: new Date(T - 60 * MIN).toISOString() });
  entregas(l(9, 10), l(5, 5));
  evolution();
  await conferirWhatsapp(T);
});

describe("sinal do WhatsApp", () => {
  test("tudo certo fica verde, e loja parada não é problema", async () => {
    expect(await lerSinalWhatsapp(T + MIN)).toMatchObject({ nivel: "ok", titulo: "WhatsApp funcionando", acao: null, conferidoEm: T });
    entregas();
    kv.set("whatsapp:diag:inboundLastSeenAt", T - 20 * 60 * MIN);
    expect((await lerSinalWhatsapp(T + MIN)).nivel).toBe("ok");
  });

  test("conferência velha, ausente ou incompleta nunca fica verde", async () => {
    expect((await lerSinalWhatsapp(T + 13 * MIN)).nivel).toBe("atencao");
    evolution({ versao: null });
    await conferirWhatsapp(T);
    expect((await lerSinalWhatsapp(T)).nivel).toBe("atencao");
    kv.clear();
    expect((await lerSinalWhatsapp(T)).nivel).toBe("atencao");
  });

  test("desconectou: vermelho pelo aviso na hora ou pela conferência; some quando reconecta", async () => {
    status.mockResolvedValue({ status: "disconnected", atualizadoEm: new Date(T + MIN).toISOString() });
    expect(await lerSinalWhatsapp(T + 2 * MIN)).toMatchObject({ nivel: "problema", precisaConectar: true });
    evolution({ estado: "connecting" });
    await conferirWhatsapp(T + 5 * MIN);
    expect(await lerSinalWhatsapp(T + 6 * MIN)).toMatchObject({ nivel: "problema", precisaConectar: true });
    status.mockResolvedValue({ status: "connected", atualizadoEm: new Date(T + 7 * MIN).toISOString() });
    expect((await lerSinalWhatsapp(T + 8 * MIN)).nivel).toBe("ok");
  });

  test("servidor fora: atenção na primeira falha, vermelho na segunda", async () => {
    evolution({ estado: null, versao: null });
    await conferirWhatsapp(T + 5 * MIN);
    expect((await lerSinalWhatsapp(T + 5 * MIN)).nivel).toBe("atencao");
    await conferirWhatsapp(T + 10 * MIN);
    expect((await lerSinalWhatsapp(T + 10 * MIN)).titulo).toContain("não responde");
  });

  test("mensagens não entram ou não chegam: vermelho", async () => {
    evolution({ url: "https://outro.test" });
    await conferirWhatsapp(T);
    expect((await lerSinalWhatsapp(T)).titulo).toContain("não estão entrando");
    evolution();
    await conferirWhatsapp(T);
    entregas(l(0, 6), l(20, 20));
    expect((await lerSinalWhatsapp(T)).titulo).toBe("As mensagens não estão chegando nos clientes");
  });

  test("trocou de versão: confere, prova ou acusa, medindo desde a troca", async () => {
    evolution({ versao: "2.5.0" });
    await conferirWhatsapp(T + 5 * MIN);
    await conferirWhatsapp(T + 10 * MIN);
    entregas();
    expect(await lerSinalWhatsapp(T + 11 * MIN)).toMatchObject({ nivel: "atencao", versaoParaAprovar: null });
    expect(entrega).toHaveBeenLastCalledWith(T + 5 * MIN, T + 11 * MIN);
    entregas(l(0, 0), l(8, 8));
    expect((await lerSinalWhatsapp(T + 11 * MIN)).versaoParaAprovar).toBeNull();
    entregas(l(0, 6), l(4, 4));
    expect((await lerSinalWhatsapp(T + 11 * MIN)).titulo).toBe("O WhatsApp mudou de versão e as mensagens pararam de chegar");
    entregas(l(6, 6), l(4, 4));
    expect(await lerSinalWhatsapp(T + 11 * MIN)).toMatchObject({ nivel: "atencao", versaoParaAprovar: "2.5.0" });
    expect(await aprovarVersaoEvolution("2.6.0")).toBe(false);
    expect(await aprovarVersaoEvolution("2.5.0")).toBe(true);
    expect((await lerSinalWhatsapp(T + 11 * MIN)).nivel).toBe("ok");
  });

  test("voltou para a versão certa: o aviso sai sozinho", async () => {
    evolution({ versao: "2.5.0" });
    await conferirWhatsapp(T);
    evolution();
    await conferirWhatsapp(T);
    expect((await lerSinalWhatsapp(T)).nivel).toBe("ok");
  });
});
