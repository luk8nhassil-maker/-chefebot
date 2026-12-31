// Testes permanentes da correção da integração final (2026-12-31):
// bloqueado/atendente assumiu silenciam ANTES de qualquer pass-through
// legado; foto/PDF e comprovante em texto nunca aprovam sozinhos
// (pronto_para_atendente; Mercado Pago/atendente decidem); bot pausado
// silencia foto/PDF/comprovante/chave sem aprovar nem enviar. Matriz
// gates × entradas sensíveis + caminho normal + pass-through legítimo
// (avaliação sem gate).

import { describe, expect, it, vi } from "vitest";
import { processarEntradaPacote, type DependenciasPacote } from "./servidor";
import { decidirPacote, type ContextoPacote, type PortasPacote } from "./orquestrador";
import { ehComprovantePixTexto, ehPedidoChavePixTexto } from "./pixTexto";
import { criarSessao } from "../mensagens-link";
import { ESTADO_SILENCIO_INICIAL } from "../desistencia-silencio";
import type { RedisPacote } from "./persistencia";

const AGORA = new Date("2026-12-31T19:00:00-03:00").getTime();
const PHONE = "5586999990000";
const TEXTO_COMPROVANTE =
  "comprovante pix valor R$ 50,00 nome Fulano transferencia pagamento confirmado";
const TEXTO_CHAVE = "manda a chave pix";

function redisFalso() {
  const store = new Map<string, unknown>();
  const listas = new Map<string, string[]>();
  const conjuntos = new Map<string, Set<string>>();
  const redis: RedisPacote = {
    get: async (key) => (store.get(key) as never) ?? null,
    set: async (key, value, opts) => {
      if (opts?.nx && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    },
    del: async (key) => Number(store.delete(key)),
    incr: async (key) => {
      const v = ((store.get(key) as number) ?? 0) + 1;
      store.set(key, v);
      return v;
    },
    expire: async () => 1,
    rpush: async (key, ...values) => {
      const lista = listas.get(key) ?? [];
      lista.push(...values.map(String));
      listas.set(key, lista);
      return lista.length;
    },
    lrange: async (key) => listas.get(key) ?? [],
    ltrim: async () => "OK",
    sadd: async (key, ...members) => {
      const conjunto = conjuntos.get(key) ?? new Set();
      members.forEach((m) => conjunto.add(m));
      conjuntos.set(key, conjunto);
      return conjunto.size;
    },
    smembers: async (key) => [...(conjuntos.get(key) ?? [])],
    srem: async (key, ...members) => {
      const conjunto = conjuntos.get(key);
      members.forEach((m) => conjunto?.delete(m));
      return 1;
    },
  };
  return { redis, store };
}

function pedidoPix() {
  return {
    id: "p1",
    telefone: PHONE,
    status: "novo",
    pagamento: "Pix",
    total: 50,
    criadoEm: new Date(AGORA - 10 * 60_000).toISOString(),
  };
}

function montar() {
  const { redis, store } = redisFalso();
  const enviadas: string[] = [];
  const registradas: string[] = [];
  const relogio = { agora: AGORA };
  const baixarMidia = vi.fn(async () => ({
    base64: Buffer.from("bytes-do-comprovante").toString("base64"),
    mimetype: "image/jpeg",
  }));
  const iaPagaComprovante = vi.fn(async () => ({
    campos: {
      valor: 50,
      chavePix: "pix@exemplo",
      recebedor: "Chefe da Pizza",
      dataPagamento: "2026-12-31",
      horaPagamento: "18:55",
      e2eId: "E12345678901234567890",
      codigoAutenticacao: null,
      status: "concluido" as const,
    },
    tokensEntrada: 0,
    tokensSaida: 0,
  }));
  const salvarPedidoAguardandoPix = vi.fn(async () => {
    store.set("pedidos", [pedidoPix()]);
  });
  const deps: DependenciasPacote = {
    redis,
    config: {
      nomePizzaria: "Chefe da Pizza",
      endereco: "Rua Exemplo, 123",
      horaAbertura: 18,
      horaFechamento: 23,
      chavePix: "pix@exemplo",
      nomeTitularPix: "Chefe da Pizza",
      tempoEntregaDelivery: "40-60 minutos",
      tempoEntregaRetirada: "20-30 minutos",
    },
    enviar: async (_phone, texto) => {
      enviadas.push(texto);
      return true;
    },
    registrarCliente: async (_phone, marcador) => {
      registradas.push(marcador);
    },
    baixarMidia,
    transcrever: async () => null,
    iaPagaComprovante,
    salvarPedidoAguardandoPix,
    fonteMapa: {
      lerMapaPublicado: async () => ({ versao: 1, areas: [] }) as never,
      lerCatalogoVigente: async () => [],
    },
    agora: () => relogio.agora,
    dormir: async (ms) => {
      relogio.agora += ms;
    },
  };
  return { deps, store, enviadas, registradas, baixarMidia, iaPagaComprovante, salvarPedidoAguardandoPix };
}

const payloadTexto = (texto: string, id: string) => ({
  key: { id, remoteJid: `${PHONE}@s.whatsapp.net`, fromMe: false },
  message: { conversation: texto },
});
const payloadFoto = (id: string) => ({
  key: { id, remoteJid: `${PHONE}@s.whatsapp.net`, fromMe: false },
  message: { imageMessage: { mimetype: "image/jpeg", caption: "comprovante" } },
});
const payloadPdf = (id: string) => ({
  key: { id, remoteJid: `${PHONE}@s.whatsapp.net`, fromMe: false },
  message: {
    documentMessage: {
      mimetype: "application/pdf",
      fileName: "comprovante.pdf",
      caption: "comprovante",
    },
  },
});

type Gate = "bloqueado" | "manual" | "bot-pausado";
function aplicarGate(store: Map<string, unknown>, gate: Gate) {
  if (gate === "bloqueado") {
    store.set("pacote:controles-loja", {
      fecharAgora: { ativo: false },
      excecoes: [],
      bloqueados: [{ telefone: PHONE, bloqueadoEm: AGORA }],
    });
  } else if (gate === "manual") {
    store.set(`manual:${PHONE}`, true);
  } else {
    store.set("bot_ativo", false);
  }
}
const MOTIVO_GATE: Record<Gate, string> = {
  bloqueado: "numero-bloqueado",
  manual: "atendente-assumiu",
  "bot-pausado": "bot-pausado-silencio",
};

describe("matriz gates × Pix sensível (aguardando_pix, pior caso)", () => {
  const entradas = [
    ["texto comprovante", (id: string) => payloadTexto(TEXTO_COMPROVANTE, id)],
    ["texto chave pix", (id: string) => payloadTexto(TEXTO_CHAVE, id)],
    ["foto", payloadFoto],
    ["PDF", payloadPdf],
  ] as const;
  const gates: Gate[] = ["bloqueado", "manual", "bot-pausado"];

  for (const gate of gates) {
    for (const [nome, payload] of entradas) {
      it(`${gate} × ${nome}: silêncio, sem aprovar, sem enviar, sem salvar pedido`, async () => {
        const m = montar();
        aplicarGate(m.store, gate);
        m.store.set(`session:${PHONE}`, { step: "aguardando_pix", cart: [{ name: "Pizza" }] });
        const r = await processarEntradaPacote(m.deps, PHONE, "g1", payload("g1"));
        expect(r.tratado).toBe(true);
        expect(r.motivo).toBe(MOTIVO_GATE[gate]);
        expect(m.enviadas).toEqual([]);
        expect(m.salvarPedidoAguardandoPix).not.toHaveBeenCalled();
        expect(m.baixarMidia).not.toHaveBeenCalled();
        expect(m.iaPagaComprovante).not.toHaveBeenCalled();
        const pedidos = (m.store.get("pedidos") as Array<{ pixConfirmado?: boolean }> | undefined) ?? [];
        expect(pedidos.some((p) => p.pixConfirmado)).toBe(false);
        if (gate === "bloqueado") {
          // Silêncio total: nem registra, nem avisa.
          expect(m.registradas).toEqual([]);
          expect(m.store.get("pacote:avisos")).toBeUndefined();
        } else {
          // Manual/bot pausado: registra p/ o painel, sem responder.
          expect(m.registradas.length).toBe(1);
        }
        if (gate === "manual") expect(m.store.get(`nova_msg_manual:${PHONE}`)).toBe(true);
      });
    }
  }

  it("manual + bloqueado juntos (sonda da auditoria): comprovante e chave silenciam", async () => {
    for (const texto of [TEXTO_COMPROVANTE, TEXTO_CHAVE]) {
      const m = montar();
      aplicarGate(m.store, "bloqueado");
      aplicarGate(m.store, "manual");
      const r = await processarEntradaPacote(m.deps, PHONE, "g2", payloadTexto(texto, "g2"));
      expect(r).toEqual({ tratado: true, motivo: "numero-bloqueado" });
      expect(m.enviadas).toEqual([]);
    }
  });

  it("bloqueado/manual vencem avaliação e sessão do bot (sem pass-through)", async () => {
    for (const gate of ["bloqueado", "manual"] as Gate[]) {
      const m = montar();
      aplicarGate(m.store, gate);
      m.store.set(`avaliacao:${PHONE}`, true);
      m.store.set(`session:${PHONE}`, { step: "size", cart: [{ name: "Pizza" }] });
      const r = await processarEntradaPacote(m.deps, PHONE, "g3", payloadTexto("5", "g3"));
      expect(r.tratado).toBe(true);
      expect(r.motivo).toBe(MOTIVO_GATE[gate]);
      expect(m.enviadas).toEqual([]);
    }
  });
});

describe("caminho normal — comprovante nunca aprova sozinho", () => {
  it("foto em aguardando_pix: pedido nasce pendente, pronto_para_atendente, sem confirmar", async () => {
    const m = montar();
    m.store.set(`session:${PHONE}`, { step: "aguardando_pix", cart: [{ name: "Pizza" }] });
    const r = await processarEntradaPacote(m.deps, PHONE, "n1", payloadFoto("n1"));
    expect(r.tratado).toBe(true);
    expect(r.motivo).toBe("comprovante-pronto_para_atendente");
    expect(m.salvarPedidoAguardandoPix).toHaveBeenCalledTimes(1);
    expect(m.enviadas).toEqual(["Comprovante recebido! ✅ Estamos conferindo seu pagamento."]);
    expect(m.enviadas.join(" ")).not.toMatch(/confirmado|cozinha/i);
    const pedidos = m.store.get("pedidos") as Array<{ pixConfirmado?: boolean }>;
    expect(pedidos[0].pixConfirmado).toBeFalsy();
    const avisos = m.store.get("pacote:avisos") as { avisos: Array<{ tipo: string; pedidoId?: string }> };
    expect(avisos.avisos[0].tipo).toBe("comprovante-conferencia");
    expect(avisos.avisos[0].pedidoId).toBe("p1");
  });

  it("PDF em aguardando_pix: idem, pronto_para_atendente", async () => {
    const m = montar();
    m.store.set(`session:${PHONE}`, { step: "aguardando_pix", cart: [{ name: "Pizza" }] });
    const r = await processarEntradaPacote(m.deps, PHONE, "n2", payloadPdf("n2"));
    expect(r.motivo).toBe("comprovante-pronto_para_atendente");
    expect(m.salvarPedidoAguardandoPix).toHaveBeenCalledTimes(1);
    expect(m.enviadas.join(" ")).not.toMatch(/confirmado|cozinha/i);
    const pedidos = m.store.get("pedidos") as Array<{ pixConfirmado?: boolean }>;
    expect(pedidos[0].pixConfirmado).toBeFalsy();
  });

  it("comprovante em texto com pedido Pix pendente: pronto_para_atendente, sem confirmar", async () => {
    const m = montar();
    m.store.set("pedidos", [pedidoPix()]);
    const r = await processarEntradaPacote(m.deps, PHONE, "n3", payloadTexto(TEXTO_COMPROVANTE, "n3"));
    expect(r).toEqual({ tratado: true, motivo: "comprovante-texto-pronto_para_atendente" });
    expect(m.salvarPedidoAguardandoPix).not.toHaveBeenCalled();
    expect(m.enviadas).toEqual(["Comprovante recebido! ✅ Estamos conferindo seu pagamento."]);
    const pedidos = m.store.get("pedidos") as Array<{ pixConfirmado?: boolean }>;
    expect(pedidos[0].pixConfirmado).toBeFalsy();
    const avisos = m.store.get("pacote:avisos") as { avisos: Array<{ tipo: string; pedidoId?: string }> };
    expect(avisos.avisos[0]).toMatchObject({ tipo: "comprovante-conferencia", pedidoId: "p1" });
  });

  it("comprovante em texto em aguardando_pix sem pedido: nasce pendente e confere", async () => {
    const m = montar();
    m.store.set(`session:${PHONE}`, { step: "aguardando_pix", cart: [{ name: "Pizza" }] });
    const r = await processarEntradaPacote(m.deps, PHONE, "n4", payloadTexto(TEXTO_COMPROVANTE, "n4"));
    expect(r.motivo).toBe("comprovante-texto-pronto_para_atendente");
    expect(m.salvarPedidoAguardandoPix).toHaveBeenCalledTimes(1);
    const pedidos = m.store.get("pedidos") as Array<{ pixConfirmado?: boolean }>;
    expect(pedidos[0].pixConfirmado).toBeFalsy();
  });

  it("comprovante em texto sem vínculo: aviso p/ conferência, sem aprovar", async () => {
    const m = montar();
    const r = await processarEntradaPacote(m.deps, PHONE, "n5", payloadTexto(TEXTO_COMPROVANTE, "n5"));
    expect(r.motivo).toBe("comprovante-texto-pronto_para_atendente");
    expect(m.enviadas).toEqual(["Comprovante recebido! Nossa equipe vai conferir seu pagamento. ✅"]);
    expect(m.store.get("pedidos")).toBeUndefined();
    const avisos = m.store.get("pacote:avisos") as { avisos: unknown[] };
    expect(avisos.avisos.length).toBe(1);
  });

  it("chave Pix só com contexto permitido", async () => {
    const comContexto = montar();
    comContexto.store.set(`session:${PHONE}`, { step: "aguardando_pix", cart: [{ name: "Pizza" }] });
    const r1 = await processarEntradaPacote(comContexto.deps, PHONE, "n6", payloadTexto(TEXTO_CHAVE, "n6"));
    expect(r1).toEqual({ tratado: true, motivo: "chave-pix-manual" });
    expect(comContexto.enviadas).toContain("Chave Pix: pix@exemplo");

    const semContexto = montar();
    const r2 = await processarEntradaPacote(semContexto.deps, PHONE, "n7", payloadTexto(TEXTO_CHAVE, "n7"));
    expect(r2.motivo).not.toBe("chave-pix-manual");
    expect(semContexto.enviadas.join(" ")).not.toContain("pix@exemplo");
  });
});

describe("pass-through legítimo preservado", () => {
  it("avaliação sem gate segue pro legado; bot pausado também (legado não consome avaliação)", async () => {
    const semGate = montar();
    semGate.store.set(`avaliacao:${PHONE}`, true);
    const r1 = await processarEntradaPacote(semGate.deps, PHONE, "p-1", payloadTexto("5", "p-1"));
    expect(r1).toEqual({ tratado: false, motivo: "avaliacao-ou-resolvendo-legado" });

    const pausado = montar();
    aplicarGate(pausado.store, "bot-pausado");
    pausado.store.set(`avaliacao:${PHONE}`, true);
    const r2 = await processarEntradaPacote(pausado.deps, PHONE, "p-2", payloadTexto("5", "p-2"));
    expect(r2).toEqual({ tratado: false, motivo: "bot-pausado-legado" });
    expect(pausado.enviadas).toEqual([]);
  });
});

describe("orquestrador direto — bot pausado silencia o sensível de Pix", () => {
  function ctxPausado(): ContextoPacote {
    return {
      telefone: PHONE,
      agoraMs: AGORA,
      mensagemId: "o1",
      configLoja: {
        horario: { horaAbertura: 18, horaFechamento: 23 },
        nomeLoja: "Chefe da Pizza",
        linkCardapio: "chefedapizza.com.br/cardapio",
      },
      controles: { fecharAgora: { ativo: false }, excecoes: [], bloqueados: [] },
      atendenteAssumiu: false,
      botPausadoGlobal: true,
      sessao: criarSessao(PHONE),
      silencio: { ...ESTADO_SILENCIO_INICIAL },
      pedidos: [],
      sessaoBotNoMeioDoPedido: false,
      temItensSacola: false,
      chaveAvisoFechadoGuardada: null,
    };
  }
  it("mídia, comprovante em texto e chave: tratado, silêncio, sem processar mídia", async () => {
    const processarMidia = vi.fn(async () => {
      throw new Error("não deveria processar");
    });
    const portas: PortasPacote = {
      responderMapa: async () => ({ acao: "silencio" }) as never,
      processarMidia: processarMidia as never,
      transcrever: async () => null,
    };
    for (const entrada of [
      { tipo: "midia", midia: { tipoMidia: "image", mimetype: "image/jpeg", legenda: "comprovante" }, legenda: "comprovante" },
      { tipo: "texto", texto: TEXTO_COMPROVANTE },
      { tipo: "texto", texto: TEXTO_CHAVE },
    ] as const) {
      const r = await decidirPacote(entrada as never, ctxPausado(), portas);
      expect(r.tratado).toBe(true);
      expect(r.motivo).toBe("bot-pausado-silencio");
      expect(r.mensagens).toEqual([]);
    }
    expect(processarMidia).not.toHaveBeenCalled();
  });
});

describe("classificadores Pix em texto", () => {
  it("reconhece comprovante/chave e ignora texto comum", () => {
    expect(ehComprovantePixTexto(TEXTO_COMPROVANTE)).toBe(true);
    expect(ehComprovantePixTexto("segue o comprovante")).toBe(true);
    expect(ehComprovantePixTexto("quero uma pizza de calabresa")).toBe(false);
    expect(ehPedidoChavePixTexto(TEXTO_CHAVE)).toBe(true);
    expect(ehPedidoChavePixTexto("qual a chave do pix?")).toBe(true);
    expect(ehPedidoChavePixTexto("manda uma pizza pix")).toBe(false);
  });
});
