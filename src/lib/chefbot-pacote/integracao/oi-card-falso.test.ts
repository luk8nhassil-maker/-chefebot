// Regressão 2026-12-31 19:23: "Oi" virou faixa urgente + card falso R$0
// e o robô novo calou. Card falso/manual de escalonamento não é pedido
// nem atendente assumindo; saudação responde com link oficial.
import { describe, expect, it } from "vitest";
import { processarEntradaPacote, type DependenciasPacote } from "./servidor";
import type { RedisPacote } from "./persistencia";

const AGORA = new Date("2026-12-31T19:23:00-03:00").getTime();
const PHONE = "5586999990000";
const FAKE = {
  id: "fake1", telefone: PHONE, status: "novo", total: 0,
  itens: ["Cliente precisa de atendimento humano"], escalonado: true,
};

function montar() {
  const store = new Map<string, unknown>();
  const redis: RedisPacote = {
    get: async (k) => (store.get(k) as never) ?? null,
    set: async (k, v, o) => { if (o?.nx && store.has(k)) return null; store.set(k, v); return "OK"; },
    del: async (k) => Number(store.delete(k)),
    incr: async (k) => { const v = ((store.get(k) as number) ?? 0) + 1; store.set(k, v); return v; },
    expire: async () => 1,
    rpush: async () => 1, lrange: async () => [], ltrim: async () => "OK",
    sadd: async () => 1, smembers: async () => [], srem: async () => 1,
  };
  const enviadas: string[] = [];
  let relogio = AGORA;
  const deps: DependenciasPacote = {
    redis,
    config: {
      nomePizzaria: "Chefe da Pizza", endereco: "Rua Exemplo, 123",
      horaAbertura: 18, horaFechamento: 23, chavePix: "pix@exemplo",
      nomeTitularPix: "Chefe da Pizza",
      tempoEntregaDelivery: "40-60 minutos", tempoEntregaRetirada: "20-30 minutos",
    },
    enviar: async (_p: string, t: string) => { enviadas.push(t); return true; },
    registrarCliente: async () => {},
    baixarMidia: async () => null,
    transcrever: async () => null,
    iaPagaComprovante: async () => null,
    fonteMapa: {
      lerMapaPublicado: async () => ({ versao: 1, areas: [] }) as never,
      lerCatalogoVigente: async () => [],
    },
    agora: () => relogio,
    dormir: async (ms: number) => { relogio += ms; },
  } as unknown as DependenciasPacote;
  return { deps, store, enviadas };
}

const oi = (id: string) => ({
  key: { id, remoteJid: `${PHONE}@s.whatsapp.net`, fromMe: false },
  message: { conversation: "Oi" },
});

describe("Oi com card falso/manual preso (robô novo)", () => {
  it("manual de escalonamento + card falso: responde link e limpa manual", async () => {
    const m = montar();
    m.store.set("pedidos", [FAKE]);
    m.store.set(`manual:${PHONE}`, true);
    m.store.set(`manual_origem:${PHONE}`, "escalonamento");
    m.store.set(`session:${PHONE}`, { step: "returning", cart: [] });
    const r = await processarEntradaPacote(m.deps, PHONE, "m1", oi("m1"));
    expect(r.tratado).toBe(true);
    expect(m.enviadas.join(" ")).toContain("chefedapizza.com.br/cardapio");
    expect(m.store.has(`manual:${PHONE}`)).toBe(false);
  });

  it("legado sem origem + card falso: responde link", async () => {
    const m = montar();
    m.store.set("pedidos", [FAKE]);
    m.store.set(`manual:${PHONE}`, true);
    const r = await processarEntradaPacote(m.deps, PHONE, "m2", oi("m2"));
    expect(r.tratado).toBe(true);
    expect(m.enviadas.join(" ")).toContain("chefedapizza.com.br/cardapio");
  });

  it("clicou Assumir no card falso: saudação destrava e manda link", async () => {
    const m = montar();
    m.store.set("pedidos", [FAKE]);
    m.store.set(`manual:${PHONE}`, true);
    m.store.set(`manual_origem:${PHONE}`, "atendente");
    const r = await processarEntradaPacote(m.deps, PHONE, "m3", oi("m3"));
    expect(r.tratado).toBe(true);
    expect(m.enviadas.join(" ")).toContain("chefedapizza.com.br/cardapio");
  });

  it("atendente real assumiu sem card falso: robô continua quieto", async () => {
    const m = montar();
    m.store.set("pedidos", []);
    m.store.set(`manual:${PHONE}`, true);
    m.store.set(`manual_origem:${PHONE}`, "atendente");
    const r = await processarEntradaPacote(m.deps, PHONE, "m3b", oi("m3b"));
    expect(r.motivo).toBe("atendente-assumiu");
    expect(m.enviadas).toEqual([]);
  });

  it("só card falso, sem manual: Oi não vira cozinha, manda link", async () => {
    const m = montar();
    m.store.set("pedidos", [FAKE]);
    m.store.set(`session:${PHONE}`, { step: "welcome", cart: [] });
    const r = await processarEntradaPacote(m.deps, PHONE, "m4", oi("m4"));
    expect(r.tratado).toBe(true);
    expect(m.enviadas.join(" ")).toContain("chefedapizza.com.br/cardapio");
  });

  const SAUDACAO_CELULAR =
    "Oi! 👋 Bem-vindo à *Chefe da Pizza*! 🍕\n\nSe demorar aqui, peça pelo cardápio digital — é mais rápido:\nhttps://chefedapizza.com.br/cardapio";
  const prender = (m: ReturnType<typeof montar>, extra: object[] = [], origem = "atendente") => {
    m.store.set(`manual:${PHONE}`, true);
    m.store.set(`manual_origem:${PHONE}`, origem);
    m.store.set(`conversa_full:${PHONE}`, [
      { autor: "atendente", texto: SAUDACAO_CELULAR, ts: AGORA - 60_000 }, ...extra,
    ]);
  };

  it("presa só pela saudação automática do celular: Oi e texto comum recebem o link", async () => {
    for (const texto of ["Oi", "Boa noite, quero uma pizza"]) {
      const m = montar();
      prender(m);
      const r = await processarEntradaPacote(m.deps, PHONE, "m5", { ...oi("m5"), message: { conversation: texto } });
      expect(r.motivo).toBe("sequencia-link");
      expect(m.enviadas.join(" ")).toContain("chefedapizza.com.br/cardapio");
      expect(m.store.has(`manual:${PHONE}`)).toBe(false);
    }
  });

  it("marca antiga na sessão deixada pela saudação automática não cala depois das 2h", async () => {
    const m = montar();
    m.store.set(`pacote:sessao:${PHONE}`, { numero: PHONE, atendenteAssumiu: true });
    m.store.set(`conversa_full:${PHONE}`, [{ autor: "atendente", texto: SAUDACAO_CELULAR, ts: AGORA - 86_400_000 }]);
    await processarEntradaPacote(m.deps, PHONE, "m6", { ...oi("m6"), message: { conversation: "quero uma pizza" } });
    expect(m.enviadas.join(" ")).toContain("chefedapizza.com.br/cardapio");
  });

  it("pessoa escreveu depois da saudação: robô continua quieto, mesmo com card falso", async () => {
    for (const pedidos of [[], [FAKE]]) {
      const m = montar();
      m.store.set("pedidos", pedidos);
      prender(m, [{ autor: "atendente", texto: "Já vou te atender", ts: AGORA - 30_000 }]);
      const r = await processarEntradaPacote(m.deps, PHONE, "m7", oi("m7"));
      expect(r.motivo).toBe("atendente-assumiu");
      expect(m.enviadas).toEqual([]);
    }
  });

  it("clicou Assumir em conversa de verdade: saudação automática no histórico não solta", async () => {
    const m = montar();
    prender(m, [], "assumiu");
    const r = await processarEntradaPacote(m.deps, PHONE, "m8", oi("m8"));
    expect(r.motivo).toBe("atendente-assumiu");
  });
});
