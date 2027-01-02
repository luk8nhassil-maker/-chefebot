import { describe, expect, it, vi } from "vitest";
import { decidirPacote, type ContextoPacote, type PortasPacote } from "./orquestrador";
import { processarEntradaPacote, type DependenciasPacote } from "./servidor";
import { criarSessao } from "../mensagens-link";
import { ESTADO_SILENCIO_INICIAL } from "../desistencia-silencio";
import type { RedisPacote } from "./persistencia";

const AGORA = new Date("2026-12-31T19:00:00-03:00").getTime();
const PHONE = "5586999990000";

function ctx(parcial: Partial<ContextoPacote> = {}): ContextoPacote {
  return {
    telefone: PHONE,
    agoraMs: AGORA,
    mensagemId: "msg-1",
    configLoja: {
      horario: { horaAbertura: 18, horaFechamento: 23 },
      nomeLoja: "Chefe da Pizza",
      enderecoLoja: "Rua Exemplo, 123",
      linkCardapio: "chefedapizza.com.br/cardapio",
    },
    controles: { fecharAgora: { ativo: false }, excecoes: [], bloqueados: [] },
    atendenteAssumiu: false,
    botPausadoGlobal: false,
    sessao: criarSessao(PHONE),
    silencio: { ...ESTADO_SILENCIO_INICIAL },
    pedidos: [],
    configTempos: { tempoEntregaDelivery: "40-60 minutos", tempoEntregaRetirada: "20-30 minutos" },
    sessaoBotNoMeioDoPedido: false,
    temItensSacola: false,
    chaveAvisoFechadoGuardada: null,
    ...parcial,
  };
}

const portas: PortasPacote = {
  responderMapa: async () => ({
    acao: "responder",
    mensagem: "Entregamos aí! Taxa de R$ 5,00. chefedapizza.com.br/cardapio?c=abcd2345",
    linkIncluido: true,
  }),
  processarMidia: async () => ({
    classificacao: {} as never,
    decisao: "sem_leitura",
    campos: null,
    comparacao: null,
    usouCache: false,
    usouIaPaga: false,
    custoUsd: 0,
    mensagemCliente: "Recebido! 😊",
    avisoAtendente: null,
    eventos: [],
  }),
  transcrever: async () => ({ texto: "quero pedir uma pizza", confianca: 0.95, modelo: "base" }),
};

describe("frases ensinadas pela loja", () => {
  const dizer = (texto: string, parcial: Partial<ContextoPacote> = {}) => decidirPacote({ tipo: "texto", texto }, ctx(parcial), portas);
  const comPedido = { pedidos: [{ id: "p1", telefone: PHONE, status: "em_preparo", criadoEm: new Date(AGORA - 10 * 60_000).toISOString() }] };

  it("sem ensino manda o cardápio e separa a frase limpa", async () => {
    const r = await dizer("Oi, Cadê o motoboy?? por favor");
    expect(r).toMatchObject({ motivo: "sequencia-link", fraseNova: "cade o motoboy" });
    expect((await dizer("quero uma pizza grande")).fraseNova).toBeUndefined();
  }, 30000);
  it.each([
    ["horario", /endereco-horario$/], ["entrega", /mapa-responder$/], ["atendente", /urgente-pedir-atendente$/],
    ["desistencia", /desistencia-certeza$/], ["demora", /reclamacao$/], ["cardapio", /^sequencia-link$/],
  ] as const)("ensinada como %s usa a resposta que já existe", async (ensino, motivo) => {
    const r = await dizer("qual e a boa ai", { ensinos: { "qual e a boa ai": ensino } });
    expect(r.motivo).toMatch(motivo);
    expect(r.mensagens).toHaveLength(1);
    expect(r.fraseNova).toBe("qual e a boa ai");
  });
  it("com pedido, 'demora' responde o tempo", async () => {
    const r = await dizer("qual e a boa ai", { ...comPedido, ensinos: { "qual e a boa ai": "demora" } });
    expect(r.motivo).toMatch(/^ensinado:demora-/);
  });
  it("nunca passa na frente de cancelar, atendente no comando ou pedido em montagem", async () => {
    const ensinos = { "quero cancelar meu pedido": "horario", "cade o motoboy": "horario" } as const;
    expect((await dizer("quero cancelar meu pedido", { ensinos })).motivo).toMatch(/^urgente-/);
    expect((await dizer("cade o motoboy", { ensinos, atendenteAssumiu: true })).mensagens).toEqual([]);
    expect((await dizer("cade o motoboy", { ensinos, sessaoBotNoMeioDoPedido: true })).tratado).toBe(false);
  });
});

describe("orquestrador — ordem de prioridade", () => {
  it.each([
    ["em_preparo", "cozinha"],
    ["saiu_entrega", "saiu"],
  ] as const)("áudio de quem tem pedido %s nunca fica sem resposta", async (status, statusPedido) => {
    const r = await decidirPacote(
      { tipo: "audio", duracaoSeg: 8, messageId: "a9" },
      ctx({
        sessao: { ...criarSessao(PHONE), statusPedido },
        pedidos: [{ id: "p1", telefone: PHONE, status, criadoEm: new Date(AGORA - 10 * 60_000).toISOString() }],
      }),
      portas,
    );
    expect(r.motivo).toBe("audio-responder_status");
    expect(r.mensagens).toHaveLength(1);
    expect(r.mensagens[0]).not.toContain("cardapio");
    if (status === "saiu_entrega") expect(r.mensagens[0]).toMatch(/Nossa equipe vai ouvir/);
    else expect(r.mensagens[0]).not.toMatch(/Nossa equipe vai ouvir/);
    expect(r.avisos.length).toBeGreaterThan(0);
  });

  it("bloqueado vence tudo, silêncio total", async () => {
    const r = await decidirPacote(
      { tipo: "texto", texto: "quero falar com atendente" },
      ctx({ controles: { fecharAgora: { ativo: false }, excecoes: [], bloqueados: [{ telefone: PHONE, bloqueadoEm: AGORA }] } }),
      portas,
    );
    expect(r.tratado).toBe(true);
    expect(r.mensagens).toEqual([]);
    expect(r.avisos).toEqual([]);
  });

  it("atendente assumiu: robô quieto", async () => {
    const r = await decidirPacote({ tipo: "texto", texto: "oi" }, ctx({ atendenteAssumiu: true }), portas);
    expect(r.motivo).toBe("atendente-assumiu");
    expect(r.mensagens).toEqual([]);
  });

  it("urgente passa na frente de loja fechada e cozinha, sem link", async () => {
    const fechado = new Date("2026-12-31T15:00:00-03:00").getTime();
    const r = await decidirPacote(
      { tipo: "texto", texto: "quero cancelar meu pedido" },
      ctx({
        agoraMs: fechado,
        sessao: { ...criarSessao(PHONE), statusPedido: "cozinha" },
        pedidos: [{ id: "p1", telefone: PHONE, status: "em_preparo" }],
      }),
      portas,
    );
    expect(r.motivo).toContain("urgente");
    expect(r.assumirManual).toBe(true);
    expect(r.avisos.length).toBeGreaterThan(0);
    expect(r.mensagens.join(" ")).not.toContain("cardapio");
  });

  it("reclamação para o link e avisa urgente", async () => {
    const r = await decidirPacote(
      { tipo: "texto", texto: "minha pizza chegou fria, que absurdo" },
      ctx(),
      portas,
    );
    expect(r.motivo).toBe("reclamacao");
    expect(r.avisos[0]?.tipo).toBe("reclamacao");
    expect(r.mensagens.join(" ")).not.toContain("cardapio");
  });

  it("loja fechada avisa uma vez sem link; insistência quieta", async () => {
    const fechado = new Date("2026-12-31T15:00:00-03:00").getTime();
    const r1 = await decidirPacote({ tipo: "texto", texto: "oi, quero pedir" }, ctx({ agoraMs: fechado }), portas);
    expect(r1.motivo).toBe("loja-loja-fechada");
    expect(r1.mensagens[0]).not.toContain("cardapio");
    expect(r1.chaveFechadoParaGuardar?.chave).toBeTruthy();
    const r2 = await decidirPacote(
      { tipo: "texto", texto: "oi de novo" },
      ctx({ agoraMs: fechado, chaveAvisoFechadoGuardada: r1.chaveFechadoParaGuardar!.chave }),
      portas,
    );
    expect(r2.mensagens).toEqual([]);
  });

  it("desistência certeza despede sem link; dúvida acolhe com link de código", async () => {
    const certeza = await decidirPacote({ tipo: "texto", texto: "desisti, obrigado" }, ctx(), portas);
    expect(certeza.motivo).toBe("desistencia-certeza");
    expect(certeza.mensagens.join(" ")).not.toContain("?c=");
    const duvida = await decidirPacote({ tipo: "texto", texto: "esquece" }, ctx(), portas);
    expect(duvida.motivo).toBe("desistencia-duvida");
    expect(duvida.mensagens.join(" ")).toMatch(/chefedapizza\.com\.br\/cardapio\?c=[a-z2-9]{8}/);
  });

  it("demora só se perguntar; agendado não envia texto sem aprovação", async () => {
    const pedido = {
      id: "p1", telefone: PHONE, status: "novo", tipoEntrega: "delivery",
      criadoEm: new Date(AGORA - 5 * 60_000).toISOString(),
      agendadoPara: new Date(AGORA + 3600_000).toISOString(),
    };
    const r = await decidirPacote(
      { tipo: "texto", texto: "cadê meu pedido? tá demorando" },
      ctx({ pedidos: [pedido] }),
      portas,
    );
    expect(r.motivo).toBe("demora-agendado");
    expect(r.mensagens).toEqual([]);
    expect(r.avisos.length).toBe(1);
    expect(r.contouPerguntaDemora).toBe(true);
  });

  it("emprego responde sem link de pedido", async () => {
    const r = await decidirPacote(
      { tipo: "texto", texto: "vocês têm vaga de pizzaiolo? quero trabalhar aí" },
      ctx({ vagasAbertas: 1 }),
      portas,
    );
    expect(r.motivo).toBe("emprego");
    expect(r.mensagens.join(" ")).toContain("trabalhe-conosco");
  });

  it("mapa responde com taxa e link de código", async () => {
    const r = await decidirPacote(
      { tipo: "texto", texto: "vocês entregam no bairro Matinha? qual a taxa?" },
      ctx(),
      portas,
    );
    expect(r.motivo).toContain("mapa");
    expect(r.mensagens.join(" ")).toContain("Taxa");
  });

  it("preços desligados: pergunta de preço cai na sequência, nunca responde preço", async () => {
    const r = await decidirPacote(
      { tipo: "texto", texto: "quanto custa a pizza grande de calabresa?" },
      ctx(),
      portas,
    );
    expect(r.motivo).toBe("sequencia-link");
    expect(r.mensagens.join(" ")).not.toMatch(/R\$\s?\d/);
  });

  it("sequência: primeira mensagem com link oficial e código irmão", async () => {
    const r = await decidirPacote({ tipo: "texto", texto: "oi, quero pedir uma pizza" }, ctx(), portas);
    expect(r.motivo).toBe("sequencia-link");
    expect(r.mensagens.join(" ")).toMatch(/chefedapizza\.com\.br\/cardapio\?c=[a-z2-9]{8}/);
    expect(r.mensagens.join(" ")).not.toMatch(/bit\.ly|tinyurl/);
  });

  it("sessão do bot no meio do pedido não é atropelada", async () => {
    const r = await decidirPacote(
      { tipo: "texto", texto: "grande" },
      ctx({ sessaoBotNoMeioDoPedido: true }),
      portas,
    );
    expect(r.tratado).toBe(false);
  });

  it("áudio transcrito volta pro fluxo de texto", async () => {
    const r = await decidirPacote({ tipo: "audio", duracaoSeg: 8, messageId: "a1" }, ctx(), portas);
    expect(r.motivo).toContain("audio-transcrito");
    expect(r.mensagens.join(" ")).toContain("cardapio?c=");
  });

  it("áudio não entendido pede texto com link e conta insistência", async () => {
    const r = await decidirPacote(
      { tipo: "audio", duracaoSeg: 8, messageId: "a2" },
      ctx(),
      { ...portas, transcrever: async () => null },
    );
    expect(r.mensagens.join(" ")).toContain("cardapio?c=");
    expect(r.audioNaoEntendeuSeguidos).toBe(1);
  });
});

// ---- Servidor com Redis falso ------------------------------------------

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

function depsServidor(redis: RedisPacote, enviadas: string[]): DependenciasPacote {
  const relogio = { agora: AGORA };
  return {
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
    registrarCliente: async () => {},
    baixarMidia: async () => null,
    transcrever: async () => null,
    iaPagaComprovante: async () => ({ campos: {}, tokensEntrada: 0, tokensSaida: 0 }),
    fonteMapa: {
      lerMapaPublicado: async () => ({ versao: 1, areas: [] }) as never,
      lerCatalogoVigente: async () => [],
    },
    agora: () => relogio.agora,
    dormir: async (ms) => {
      relogio.agora += ms;
    },
  };
}

const payloadTexto = (texto: string, id: string) => ({
  key: { id, remoteJid: `${PHONE}@s.whatsapp.net`, fromMe: false },
  message: { conversation: texto },
});

describe("servidor — execução sem duplicar", () => {
  it("texto completo responde uma vez com link de código", async () => {
    const { redis } = redisFalso();
    const enviadas: string[] = [];
    const r = await processarEntradaPacote(depsServidor(redis, enviadas), PHONE, "m1", payloadTexto("oi, quero pedir uma pizza", "m1"));
    expect(r.tratado).toBe(true);
    expect(enviadas.length).toBe(1);
    expect(enviadas[0]).toContain("cardapio?c=");
  });

  it("picadas juntas viram uma resposta só", async () => {
    const { redis } = redisFalso();
    const enviadas: string[] = [];
    const deps = depsServidor(redis, enviadas);
    const [r1, r2] = await Promise.all([
      processarEntradaPacote(deps, PHONE, "p1", payloadTexto("oi", "p1")),
      processarEntradaPacote(deps, PHONE, "p2", payloadTexto("quero pedir", "p2")),
    ]);
    expect(r1.tratado && r2.tratado).toBe(true);
    expect(enviadas.length).toBe(1);
  });

  it("loja fechada: duas mensagens juntas, um aviso só", async () => {
    const { redis, store } = redisFalso();
    store.set("config:pizzaria", { horaAbertura: 18, horaFechamento: 23 });
    const enviadas: string[] = [];
    const deps = depsServidor(redis, enviadas);
    const fechadoMs = new Date("2026-12-31T15:00:00-03:00").getTime();
    let relogioFechado = fechadoMs;
    deps.agora = () => relogioFechado;
    deps.dormir = async (ms) => { relogioFechado += ms; };
    await processarEntradaPacote(deps, PHONE, "f1", payloadTexto("oi, quero pedir uma pizza", "f1"));
    await processarEntradaPacote(deps, PHONE, "f2", payloadTexto("oi, quero pedir uma pizza", "f2"));
    expect(enviadas.length).toBe(1);
    expect(enviadas[0]).not.toContain("cardapio");
  });

  it("urgente assume manual e grava aviso agrupado", async () => {
    const { redis, store } = redisFalso();
    const enviadas: string[] = [];
    const r = await processarEntradaPacote(
      depsServidor(redis, enviadas), PHONE, "u1",
      payloadTexto("quero falar com o dono agora", "u1"),
    );
    expect(r.tratado).toBe(true);
    expect(store.get(`manual:${PHONE}`)).toBe(true);
    const avisos = store.get("pacote:avisos") as { avisos: unknown[] };
    expect(avisos.avisos.length).toBeGreaterThan(0);
  });

  it("vi.fn sanity", () => {
    expect(vi.fn()).toBeDefined();
  });
});
