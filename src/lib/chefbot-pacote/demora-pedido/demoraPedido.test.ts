import { describe, expect, test } from "vitest";

import {
  TEXTO_DEMORA_AGENDADO_PENDENTE_APROVACAO,
  TEXTO_DEMORA_ATRASADO,
  TEXTO_DEMORA_NORMAL,
  TEXTO_DEMORA_PERTO,
  classificarFaixaDemora,
  decidirDemoraPedido,
  detectarPerguntaDemora,
  parseTempoPrometido,
  selecionarPedidoDemora,
  type PedidoDemoraFonte,
} from "./demoraPedido";

// 2026-12-30 22:00 em Fortaleza (UTC-3).
const AGORA = Date.UTC(2026, 11, 31, 1, 0, 0);
const FONE = "5586999990001";

const isoMinutosAtras = (min: number) =>
  new Date(AGORA - min * 60_000).toISOString();
const isoMinutosFrente = (min: number) =>
  new Date(AGORA + min * 60_000).toISOString();

function pedido(parcial: Partial<PedidoDemoraFonte>): PedidoDemoraFonte {
  return {
    id: String(AGORA - 20 * 60_000),
    numero: 42,
    telefone: FONE,
    status: "em_preparo",
    tipoEntrega: "delivery",
    criadoEm: isoMinutosAtras(20),
    preparoIniciadoEm: isoMinutosAtras(20),
    ...parcial,
  };
}

const CONFIG = {
  tempoEntregaDelivery: "40-60 minutos",
  tempoEntregaRetirada: "20-30 minutos",
};

describe("detector de pergunta de demora", () => {
  test.each([
    "vai demorar?",
    "tá demorando muito",
    "ta demorandooo",
    "demora quanto?",
    "que hora sai meu pedido?",
    "que horas chega?",
    "quando vai sair?",
    "quando fica pronto?",
    "cadê meu pedido?",
    "cade a pizza",
    "já saiu?",
    "saiu pra entrega?",
    "já tá pronto?",
    "falta muito?",
    "quanto tempo falta?",
    "tá atrasado meu pedido",
    "tô esperando meu pedido faz tempo",
    "onde tá meu pedido?",
    "meu pedido tá onde?",
  ])("reconhece: %s", (msg) => {
    expect(detectarPerguntaDemora(msg)).toBe(true);
  });

  test.each([
    "oi, boa noite",
    "quero uma pizza grande",
    "que horas vocês fecham?",
    "que horas abre?",
    "quando vocês abrem?",
    "manda sem demora por favor",
    "obrigado!",
    "",
  ])("não confunde: %s", (msg) => {
    expect(detectarPerguntaDemora(msg)).toBe(false);
  });
});

describe("tempo prometido configurado", () => {
  test("faixa, valor único, hora e inválido", () => {
    expect(parseTempoPrometido("40-60 minutos")).toEqual({
      minMinutos: 40,
      maxMinutos: 60,
    });
    expect(parseTempoPrometido("50 minutos")).toEqual({
      minMinutos: 50,
      maxMinutos: 50,
    });
    expect(parseTempoPrometido("1 hora")).toEqual({
      minMinutos: 60,
      maxMinutos: 60,
    });
    expect(parseTempoPrometido("1h30")).toEqual({
      minMinutos: 90,
      maxMinutos: 90,
    });
    expect(parseTempoPrometido("")).toBeNull();
    expect(parseTempoPrometido(undefined)).toBeNull();
    expect(parseTempoPrometido("em breve")).toBeNull();
  });

  test("faixas: normal / perto / atrasado com tempos injetáveis", () => {
    const faixa = { minMinutos: 40, maxMinutos: 60 };
    expect(classificarFaixaDemora(39, faixa)).toBe("normal");
    expect(classificarFaixaDemora(40, faixa)).toBe("perto");
    expect(classificarFaixaDemora(60, faixa)).toBe("perto");
    expect(classificarFaixaDemora(61, faixa)).toBe("atrasado");
    const unico = { minMinutos: 50, maxMinutos: 50 };
    expect(classificarFaixaDemora(39, unico)).toBe("normal");
    expect(classificarFaixaDemora(45, unico)).toBe("perto");
    expect(classificarFaixaDemora(51, unico)).toBe("atrasado");
  });
});

describe("seleção do pedido daquele número", () => {
  test("casa telefone com/sem 55 e manual com número da atendente", () => {
    const manual = pedido({
      id: "manual-1",
      telefone: "",
      telefoneContato: "(86) 99999-0001",
      status: "novo",
    });
    expect(selecionarPedidoDemora([manual], FONE, AGORA)?.id).toBe("manual-1");
    const outro = pedido({ id: "outro", telefone: "5586988887777" });
    expect(selecionarPedidoDemora([outro], FONE, AGORA)).toBeNull();
    const semFone = pedido({ id: "sem", semTelefone: true });
    expect(selecionarPedidoDemora([semFone], FONE, AGORA)).toBeNull();
  });

  test("pedido andando manda sobre entregue; entre ativos, o mais novo", () => {
    const entregue = pedido({
      id: "entregue",
      status: "entregue",
      criadoEm: isoMinutosAtras(30),
    });
    const cozinha = pedido({
      id: "cozinha",
      status: "em_preparo",
      criadoEm: isoMinutosAtras(90),
    });
    expect(
      selecionarPedidoDemora([entregue, cozinha], FONE, AGORA)?.id,
    ).toBe("cozinha");

    const antigo = pedido({ id: "antigo", criadoEm: isoMinutosAtras(80) });
    const novo = pedido({ id: "novo", criadoEm: isoMinutosAtras(10) });
    expect(selecionarPedidoDemora([antigo, novo], FONE, AGORA)?.id).toBe(
      "novo",
    );
  });

  test("finalizado velho não é o assunto; arquivado é ignorado", () => {
    const entregueOntem = pedido({
      id: "velho",
      status: "entregue",
      criadoEm: isoMinutosAtras(60 * 20),
    });
    expect(selecionarPedidoDemora([entregueOntem], FONE, AGORA)).toBeNull();
    const arquivado = pedido({ id: "arq", isArchived: true });
    expect(selecionarPedidoDemora([arquivado], FONE, AGORA)).toBeNull();
  });
});

describe("decisão completa", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("sem pergunta: silêncio (nada sozinho)", () => {
    const d = decidirDemoraPedido({
      ...base,
      mensagem: "oi",
      pedidos: [pedido({})],
    });
    expect(d).toMatchObject({ acao: "silencio", faixa: "nao_e_pergunta" });
  });

  test("atendente assumiu: silêncio total, sem aviso novo", () => {
    const d = decidirDemoraPedido({
      ...base,
      atendenteAssumiu: true,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
    });
    expect(d).toMatchObject({
      acao: "silencio",
      faixa: "atendente_assumiu",
      avisarAtendente: false,
    });
  });

  test("sem pedido do número: silêncio, fluxo normal segue", () => {
    const d = decidirDemoraPedido({ ...base, pedidos: [] });
    expect(d).toMatchObject({ acao: "silencio", faixa: "sem_pedido" });
  });

  test("normal: dentro do tempo, texto aprovado, sem aviso, sem link", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(20) })],
    });
    expect(d.acao).toBe("responder");
    expect(d.faixa).toBe("normal");
    expect(d.texto).toBe(TEXTO_DEMORA_NORMAL);
    expect(d.avisarAtendente).toBe(false);
    expect(d.decorridoMinutos).toBe(20);
    expect(d.texto).not.toMatch(/http|\.com\.br|cardapio/i);
  });

  test("perto: sem 'quase'/'logo' (nada de falsa resposta)", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })],
    });
    expect(d.faixa).toBe("perto");
    expect(d.texto).toBe(TEXTO_DEMORA_PERTO);
    expect(d.texto?.toLowerCase()).not.toContain("quase");
    expect(d.texto?.toLowerCase()).not.toContain("logo");
    expect(d.avisarAtendente).toBe(false);
  });

  test("atrasado: reconhece a demora e avisa a atendente", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(75) })],
    });
    expect(d.faixa).toBe("atrasado");
    expect(d.texto).toBe(TEXTO_DEMORA_ATRASADO);
    expect(d.avisarAtendente).toBe(true);
    expect(d.motivoAviso).toBe("atrasado");
  });

  test("insistência no normal/perto: responde e avisa", () => {
    const d = decidirDemoraPedido({
      ...base,
      perguntasDemoraAnteriores: 1,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(20) })],
    });
    expect(d.acao).toBe("responder");
    expect(d.avisarAtendente).toBe(true);
    expect(d.motivoAviso).toBe("insistencia");
  });

  test("novo (ainda não entrou na cozinha): cronômetro desde a criação", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          status: "novo",
          preparoIniciadoEm: undefined,
          criadoEm: isoMinutosAtras(70),
        }),
      ],
    });
    expect(d.faixa).toBe("atrasado");
    expect(d.decorridoMinutos).toBe(70);
  });

  test("retirada usa o tempo de retirada configurado", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          tipoEntrega: "pickup",
          preparoIniciadoEm: isoMinutosAtras(25),
        }),
      ],
    });
    expect(d.prometido).toEqual({ minMinutos: 20, maxMinutos: 30 });
    expect(d.faixa).toBe("perto");
  });

  test("config inválida cai no padrão da base, sem inventar promessa", () => {
    const d = decidirDemoraPedido({
      ...base,
      configTempos: { tempoEntregaDelivery: "em breve" },
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(20) })],
    });
    expect(d.prometido).toEqual({ minMinutos: 40, maxMinutos: 60 });
    expect(d.faixa).toBe("normal");
  });

  test("cronômetro por horarioInicio HH:mm quando não há ISO", () => {
    // Agora 22:00 Fortaleza; preparo começou 21:10 -> 50 min -> perto.
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          id: "sem-iso",
          criadoEm: undefined,
          preparoIniciadoEm: undefined,
          statusAtualizadoEm: undefined,
          horario: "21:05",
          horarioInicio: "21:10",
        }),
      ],
    });
    expect(d.decorridoMinutos).toBe(50);
    expect(d.faixa).toBe("perto");
  });

  test("já saiu: robô não repete; insistiu, avisa em silêncio", () => {
    const saiu = pedido({ status: "saiu_entrega" });
    const d1 = decidirDemoraPedido({ ...base, pedidos: [saiu] });
    expect(d1).toMatchObject({
      acao: "silencio",
      faixa: "saiu",
      texto: null,
      avisarAtendente: false,
    });
    const d2 = decidirDemoraPedido({
      ...base,
      perguntasDemoraAnteriores: 2,
      pedidos: [saiu],
    });
    expect(d2).toMatchObject({
      acao: "silencio",
      faixa: "saiu",
      avisarAtendente: true,
      motivoAviso: "insistencia_apos_saida",
    });
  });

  test("entregue: silêncio; insistência vira aviso", () => {
    const entregue = pedido({ status: "entregue" });
    expect(
      decidirDemoraPedido({ ...base, pedidos: [entregue] }),
    ).toMatchObject({ acao: "silencio", faixa: "entregue" });
    expect(
      decidirDemoraPedido({
        ...base,
        perguntasDemoraAnteriores: 1,
        pedidos: [entregue],
      }),
    ).toMatchObject({
      acao: "silencio",
      avisarAtendente: true,
      motivoAviso: "insistencia_apos_entrega",
    });
  });

  test("cancelado: silêncio com aviso pra atendente olhar", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [pedido({ status: "cancelado" })],
    });
    expect(d).toMatchObject({
      acao: "silencio",
      faixa: "cancelado",
      avisarAtendente: true,
      motivoAviso: "pedido_cancelado",
    });
  });

  test("agendado pra daqui a pouco: não diz que tá preparando", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          status: "agendado",
          preparoIniciadoEm: undefined,
          agendadoPara: isoMinutosFrente(120),
        }),
      ],
    });
    expect(d.acao).toBe("responder");
    expect(d.faixa).toBe("agendado");
    expect(d.texto).toBe(TEXTO_DEMORA_AGENDADO_PENDENTE_APROVACAO);
    expect(d.texto).not.toContain("sendo preparado");
  });

  test("agendado cuja hora passou e não entrou: atraso real avisa", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          status: "agendado",
          preparoIniciadoEm: undefined,
          agendadoPara: isoMinutosAtras(80),
        }),
      ],
    });
    expect(d.faixa).toBe("atrasado");
    expect(d.texto).toBe(TEXTO_DEMORA_ATRASADO);
    expect(d.avisarAtendente).toBe(true);
  });

  test("nenhum texto aprovado tem link", () => {
    for (const texto of [
      TEXTO_DEMORA_NORMAL,
      TEXTO_DEMORA_PERTO,
      TEXTO_DEMORA_ATRASADO,
      TEXTO_DEMORA_AGENDADO_PENDENTE_APROVACAO,
    ]) {
      expect(texto).not.toMatch(/http|www\.|\.com\.br|cardapio/i);
    }
  });
});

describe("correções da auditoria (7 furos)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("1. finalizado: janela conta da saída/entrega, não da criação", () => {
    // Criado há 13h, saiu há 10 min: continua sendo o pedido dele
    // (silêncio "saiu", nunca sem_pedido -> fluxo com link).
    const saiu = pedido({
      id: "saiu-velho-criacao",
      status: "saiu_entrega",
      criadoEm: isoMinutosAtras(13 * 60),
      preparoIniciadoEm: undefined,
      statusAtualizadoEm: isoMinutosAtras(10),
    });
    expect(decidirDemoraPedido({ ...base, pedidos: [saiu] })).toMatchObject({
      acao: "silencio",
      faixa: "saiu",
      pedidoId: "saiu-velho-criacao",
    });
    const entregue = pedido({
      id: "entregue-velho-criacao",
      status: "entregue",
      criadoEm: isoMinutosAtras(13 * 60),
      preparoIniciadoEm: undefined,
      entregueEm: isoMinutosAtras(15),
      statusAtualizadoEm: isoMinutosAtras(15),
    });
    expect(
      decidirDemoraPedido({ ...base, pedidos: [entregue] }),
    ).toMatchObject({ faixa: "entregue" });
    // E o contrário: criado recente, mas saiu há mais que a janela (12h)
    // não é mais o assunto.
    const saiuFazTempo = pedido({
      id: "saiu-faz-tempo",
      status: "saiu_entrega",
      criadoEm: isoMinutosAtras(30),
      preparoIniciadoEm: undefined,
      statusAtualizadoEm: isoMinutosAtras(13 * 60),
    });
    expect(selecionarPedidoDemora([saiuFazTempo], FONE, AGORA)).toBeNull();
  });

  test("2a. ativo esquecido (3 dias) não mascara o que saiu hoje", () => {
    const esquecido = pedido({
      id: "esquecido",
      status: "novo",
      criadoEm: isoMinutosAtras(3 * 24 * 60),
      preparoIniciadoEm: undefined,
      statusAtualizadoEm: isoMinutosAtras(3 * 24 * 60),
    });
    const saiu = pedido({
      id: "saiu-hoje",
      status: "saiu_entrega",
      criadoEm: isoMinutosAtras(50),
      preparoIniciadoEm: undefined,
      statusAtualizadoEm: isoMinutosAtras(10),
    });
    const d = decidirDemoraPedido({ ...base, pedidos: [esquecido, saiu] });
    expect(d).toMatchObject({ faixa: "saiu", pedidoId: "saiu-hoje" });
    // Sozinho, o esquecido ainda responde atrasado + aviso (não cai no link).
    expect(
      decidirDemoraPedido({ ...base, pedidos: [esquecido] }),
    ).toMatchObject({ faixa: "atrasado", avisarAtendente: true });
  });

  test("2b. agendado pra amanhã não mascara o que tá na cozinha agora", () => {
    const cozinha = pedido({
      id: "cozinha-agora",
      status: "em_preparo",
      criadoEm: isoMinutosAtras(50),
      preparoIniciadoEm: isoMinutosAtras(50),
    });
    const agendado = pedido({
      id: "agendado-amanha",
      status: "agendado",
      criadoEm: isoMinutosAtras(5),
      preparoIniciadoEm: undefined,
      agendadoPara: isoMinutosFrente(24 * 60),
    });
    const d = decidirDemoraPedido({ ...base, pedidos: [agendado, cozinha] });
    expect(d).toMatchObject({ faixa: "perto", pedidoId: "cozinha-agora" });
  });

  test("3. detector: horário da loja e instrução não são demora; frases novas são", () => {
    for (const msg of [
      "falta muito pra fechar?",
      "quanto tempo pra fechar?",
      "vocês demoram pra abrir?",
      "não demora pra mandar, por favor",
      "nao demorem pra entregar por favor",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    for (const msg of [
      "saiu?",
      "e aí, saiu?",
      "alguma previsão do meu pedido?",
      "vem que horas?",
      "entrega que horas?",
      // guarda da loja não engole quem fala do pedido
      "falta muito pro meu pedido? vocês fecham que horas?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });

  test("4. parse: '1-2 horas' é 60-120, 'e meia' e '/' como faixa", () => {
    expect(parseTempoPrometido("1-2 horas")).toEqual({
      minMinutos: 60,
      maxMinutos: 120,
    });
    expect(parseTempoPrometido("1 a 2 horas")).toEqual({
      minMinutos: 60,
      maxMinutos: 120,
    });
    expect(parseTempoPrometido("1 hora e meia")).toEqual({
      minMinutos: 90,
      maxMinutos: 90,
    });
    expect(parseTempoPrometido("40/60 minutos")).toEqual({
      minMinutos: 40,
      maxMinutos: 60,
    });
    expect(parseTempoPrometido("meia hora")).toEqual({
      minMinutos: 30,
      maxMinutos: 30,
    });
    // 30 min decorridos com prometido 1-2h: normal, sem aviso falso.
    const d = decidirDemoraPedido({
      ...base,
      configTempos: { tempoEntregaDelivery: "1-2 horas" },
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(30) })],
    });
    expect(d).toMatchObject({ faixa: "normal", avisarAtendente: false });
  });

  test("5. sem tipoEntrega = retirada (convenção da base); endereco também", () => {
    // 35 min: delivery 40-60 seria normal; retirada 20-30 já é atrasado.
    const semTipo = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({ tipoEntrega: undefined, preparoIniciadoEm: isoMinutosAtras(35) }),
      ],
    });
    expect(semTipo.prometido).toEqual({ minMinutos: 20, maxMinutos: 30 });
    expect(semTipo.faixa).toBe("atrasado");
    for (const endereco of ["Retirada na loja", "Consumo no local"]) {
      const d = decidirDemoraPedido({
        ...base,
        pedidos: [
          pedido({
            tipoEntrega: "delivery",
            endereco,
            preparoIniciadoEm: isoMinutosAtras(35),
          }),
        ],
      });
      expect(d.faixa, endereco).toBe("atrasado");
    }
  });

  test("6a. sem cronômetro: silêncio + aviso, nunca 'dentro do tempo'", () => {
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          id: "sem-data",
          criadoEm: undefined,
          preparoIniciadoEm: undefined,
          statusAtualizadoEm: undefined,
          horario: undefined,
          horarioInicio: undefined,
        }),
      ],
    });
    expect(d).toMatchObject({
      acao: "silencio",
      faixa: "sem_cronometro",
      texto: null,
      avisarAtendente: true,
      motivoAviso: "sem_cronometro",
    });
  });

  test("6b. cronômetro no futuro não esconde atrasado", () => {
    // preparo 2h no futuro (relógio torto), criação há 90 min: usa a
    // criação válida -> atrasado + aviso, não decorrido 0 normal.
    const d = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          criadoEm: isoMinutosAtras(90),
          preparoIniciadoEm: isoMinutosFrente(120),
        }),
      ],
    });
    expect(d).toMatchObject({
      faixa: "atrasado",
      decorridoMinutos: 90,
      avisarAtendente: true,
    });
    // Só timestamp futuro, sem reserva válida: sem cronômetro.
    const soFuturo = decidirDemoraPedido({
      ...base,
      pedidos: [
        pedido({
          id: "so-futuro",
          criadoEm: isoMinutosFrente(120),
          preparoIniciadoEm: isoMinutosFrente(120),
          statusAtualizadoEm: undefined,
          horario: undefined,
          horarioInicio: undefined,
        }),
      ],
    });
    expect(soFuturo).toMatchObject({
      acao: "silencio",
      faixa: "sem_cronometro",
      avisarAtendente: true,
    });
  });

  test("7. agendado sem horário legível: silêncio + aviso", () => {
    for (const agendadoPara of [undefined, "nao-e-data"]) {
      const d = decidirDemoraPedido({
        ...base,
        pedidos: [
          pedido({
            status: "agendado",
            criadoEm: isoMinutosAtras(80),
            preparoIniciadoEm: undefined,
            agendadoPara,
          }),
        ],
      });
      expect(d).toMatchObject({
        acao: "silencio",
        faixa: "agendado",
        texto: null,
        avisarAtendente: true,
        motivoAviso: "agendado_sem_horario",
      });
    }
  });

  test("menor: semTelefone com número gravado depois casa pelo contato", () => {
    const manual = pedido({
      id: "manual-depois",
      semTelefone: true,
      telefone: "",
      telefoneContato: "(86) 99999-0001",
      status: "novo",
    });
    expect(selecionarPedidoDemora([manual], FONE, AGORA)?.id).toBe(
      "manual-depois",
    );
  });
});

describe("correções da reauditoria (furos A-B)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("A. parse: minutos colados/meia hora nos dois lados da faixa", () => {
    const casos: Array<[string, { minMinutos: number; maxMinutos: number }]> = [
      ["1h30 a 2h", { minMinutos: 90, maxMinutos: 120 }],
      ["1h30-2h", { minMinutos: 90, maxMinutos: 120 }],
      ["1h30 a 2 horas", { minMinutos: 90, maxMinutos: 120 }],
      ["1h15 a 1h45", { minMinutos: 75, maxMinutos: 105 }],
      ["1h30min a 2h", { minMinutos: 90, maxMinutos: 120 }],
      ["meia hora a 1 hora", { minMinutos: 30, maxMinutos: 60 }],
      ["meia hora a 40 minutos", { minMinutos: 30, maxMinutos: 40 }],
      ["30 minutos a meia hora", { minMinutos: 30, maxMinutos: 30 }],
      // formatos que já funcionavam não podem quebrar
      ["1h a 1h30", { minMinutos: 60, maxMinutos: 90 }],
      ["1-2 horas", { minMinutos: 60, maxMinutos: 120 }],
      ["40-60 minutos", { minMinutos: 40, maxMinutos: 60 }],
      ["45min-1h", { minMinutos: 45, maxMinutos: 60 }],
      ["1 hora e meia", { minMinutos: 90, maxMinutos: 90 }],
      ["meia hora", { minMinutos: 30, maxMinutos: 30 }],
    ];
    for (const [texto, esperado] of casos) {
      expect(parseTempoPrometido(texto), texto).toEqual(esperado);
    }
  });

  test("A. decisão: config '1h30 a 2h' com 150 min é atrasado + aviso", () => {
    const config = { tempoEntregaDelivery: "1h30 a 2h" };
    // 100 min: entrou na faixa prometida (90-120) -> perto, sem aviso.
    const perto = decidirDemoraPedido({
      ...base,
      configTempos: config,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(100) })],
    });
    expect(perto).toMatchObject({
      faixa: "perto",
      avisarAtendente: false,
      prometido: { minMinutos: 90, maxMinutos: 120 },
    });
    // 150 min: passou do prometido (120) -> atrasado + aviso pra atendente.
    const atrasado = decidirDemoraPedido({
      ...base,
      configTempos: config,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(150) })],
    });
    expect(atrasado).toMatchObject({
      faixa: "atrasado",
      avisarAtendente: true,
      motivoAviso: "atrasado",
      decorridoMinutos: 150,
    });
  });

  test("B. detector: fechar/abrir conjugado e 'não demora' não são pergunta", () => {
    for (const msg of [
      "quanto tempo falta pra vocês fecharem?",
      "falta muito pra vocês abrirem?",
      "não demora, tá?",
      "por favor não demora",
      "não demora muito",
      // conjugações vizinhas da mesma guarda
      "vocês já fecharam?",
      "que horas vocês vão abrir?",
      "não demore, por favor",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // com pedido na cozinha há 50 min, instrução não recebe texto de perto
    const d = decidirDemoraPedido({
      ...base,
      mensagem: "por favor não demora",
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })],
    });
    expect(d).toMatchObject({ acao: "silencio", faixa: "nao_e_pergunta" });
  });

  test("B. detector: quanto falta / quando chega / tem previsão são pergunta", () => {
    for (const msg of [
      "quanto falta?",
      "quanto falta pra chegar?",
      "quando meu pedido chega?",
      "quando meu pedido vai chegar?",
      "meu pedido chega quando?",
      "tem previsão?",
      "previsão?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // pergunta real com pedido na cozinha há 50 min responde a faixa certa
    const d = decidirDemoraPedido({
      ...base,
      mensagem: "quanto falta?",
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })],
    });
    expect(d).toMatchObject({ acao: "responder", faixa: "perto" });
  });
});

describe("correções da segunda reauditoria (furos C-D)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("C. parse: faixa mista número solto + hora é minutos, não milhares", () => {
    const casos: Array<[string, { minMinutos: number; maxMinutos: number }]> = [
      ["45 a 1h", { minMinutos: 45, maxMinutos: 60 }],
      ["40-1h", { minMinutos: 40, maxMinutos: 60 }],
      ["30 a 1 hora", { minMinutos: 30, maxMinutos: 60 }],
      ["1h a 90", { minMinutos: 60, maxMinutos: 90 }],
      ["1h30 a 120", { minMinutos: 90, maxMinutos: 120 }],
      ["90 a 2h", { minMinutos: 90, maxMinutos: 120 }],
      // espelho: número pequeno ao lado de minutos grandes é hora
      ["1 a 90 minutos", { minMinutos: 60, maxMinutos: 90 }],
      // limiar preserva número pequeno/decimal como hora
      ["1-2 horas", { minMinutos: 60, maxMinutos: 120 }],
      ["1,5 a 2 horas", { minMinutos: 90, maxMinutos: 120 }],
      ["2 a 3 horas", { minMinutos: 120, maxMinutos: 180 }],
      ["40-60 minutos", { minMinutos: 40, maxMinutos: 60 }],
      ["10 a 20 minutos", { minMinutos: 10, maxMinutos: 20 }],
      // variantes boas da sonda da reauditoria2, sem regredir
      ["90min a 2h", { minMinutos: 90, maxMinutos: 120 }],
      ["1h30 até 2h", { minMinutos: 90, maxMinutos: 120 }],
      ["1h30-2h30", { minMinutos: 90, maxMinutos: 150 }],
      ["2h a 1h30", { minMinutos: 90, maxMinutos: 120 }],
      ["1 hora e meia a 2 horas", { minMinutos: 90, maxMinutos: 120 }],
      ["1h e 30 a 2h", { minMinutos: 90, maxMinutos: 120 }],
      ["1 h 30 a 2 h", { minMinutos: 90, maxMinutos: 120 }],
      ["0h30 a 1h", { minMinutos: 30, maxMinutos: 60 }],
      ["meia hora a 1h30", { minMinutos: 30, maxMinutos: 90 }],
    ];
    for (const [texto, esperado] of casos) {
      expect(parseTempoPrometido(texto), texto).toEqual(esperado);
    }
  });

  test("C. decisão: config mista não esconde o atrasado", () => {
    // "45 a 1h" = 45-60: aos 70 e aos 100 min já passou do prometido.
    for (const min of [70, 100]) {
      const d = decidirDemoraPedido({
        ...base,
        configTempos: { tempoEntregaDelivery: "45 a 1h" },
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
      });
      expect(d, `45 a 1h / ${min}min`).toMatchObject({
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
        prometido: { minMinutos: 45, maxMinutos: 60 },
      });
    }
    for (const config of ["1h a 90", "30 a 1 hora"]) {
      const d = decidirDemoraPedido({
        ...base,
        configTempos: { tempoEntregaDelivery: config },
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(100) })],
      });
      expect(d, config).toMatchObject({
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
  });

  test("D. detector: 'sem demorar/demore' é instrução, não pergunta", () => {
    for (const msg of [
      "manda sem demorar, por favor",
      "sem demorar tá?",
      "sem demore, por favor",
      "sem demora?",
      // A/B não podem quebrar
      "não demora, tá?",
      "por favor não demora",
      "tomara que não demore",
      "espero que não demore muito",
      "quanto tempo falta pra vocês fecharem?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // instrução com reclamação separada na mesma frase segue pergunta
    for (const msg of [
      "não demora, mas tá demorando",
      "sem demorar, quanto falta?",
      "sem demorar, ainda não chegou",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // com pedido na cozinha há 50 min, instrução não recebe texto de perto
    const d = decidirDemoraPedido({
      ...base,
      mensagem: "manda sem demorar, por favor",
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })],
    });
    expect(d).toMatchObject({ acao: "silencio", faixa: "nao_e_pergunta" });
  });

  test("D. detector: reclamações naturais de demora são pergunta", () => {
    for (const msg of [
      "ainda não chegou",
      "não chegou ainda meu pedido",
      "ainda não veio",
      "não veio ainda",
      "que horas meu pedido chega?",
      "previsão de chegada?",
      "já tá a caminho?",
      "meu pedido tá a caminho?",
      "tô esperando há 40 minutos",
      "faz 1 hora que pedi",
      // vizinhas naturais da mesma classe
      "meu pedido ainda não chegou",
      "não chegou meu pedido",
      "que hora meu pedido vai chegar?",
      "faz 40 minutos que pedi",
      "já faz uma hora que fiz o pedido",
      // A/B não podem quebrar
      "quanto falta?",
      "quando meu pedido chega?",
      "tem previsão?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // reclamação real com pedido na cozinha há 50 min responde a faixa
    const perto = decidirDemoraPedido({
      ...base,
      mensagem: "ainda não chegou",
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })],
    });
    expect(perto).toMatchObject({ acao: "responder", faixa: "perto" });
    // e há 70 min (prometido 40-60) reconhece o atraso e avisa
    const atrasado = decidirDemoraPedido({
      ...base,
      mensagem: "faz 1 hora que pedi",
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(70) })],
    });
    expect(atrasado).toMatchObject({
      faixa: "atrasado",
      avisarAtendente: true,
      motivoAviso: "atrasado",
    });
  });
});

describe("correções da terceira reauditoria (furos E-F)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("E. detector: pronta/quanto tempo invertido/há/vindo são pergunta", () => {
    for (const msg of [
      // feminino de "pronto" (pizza é feminina)
      "já tá pronta?",
      "tá pronta minha pizza?",
      "minha pizza tá pronta?",
      "minha pizza já tá pronta pra retirar?",
      "quando fica pronta?",
      "que horas fica pronta?",
      "fica pronta quando?",
      "a pizza fica pronta que horas?",
      // "quanto tempo" invertido / no fim, "quantos minutos"
      "chega em quanto tempo?",
      "em quanto tempo chega?",
      "vai levar quanto tempo?",
      "leva quanto tempo?",
      "em quantos minutos chega?",
      // "há" em vez de "faz"
      "pedi há 40 minutos",
      "pedi há uma hora",
      "fiz o pedido há 1 hora",
      // vindo/chegando
      "tá vindo?",
      "o motoboy tá vindo?",
      "já tá chegando?",
      "tá chegando?",
      // vizinhas naturais da mesma classe
      "tá pronta pra retirar?",
      "em quanto tempo fica pronta?",
      "quantos minutos faltam?",
      "fiz pedido há 40 min",
      "o motoboy já tá chegando?",
      // C/D não podem quebrar
      "já tá pronto?",
      "quando fica pronto?",
      "quanto tempo demora pra chegar?",
      "ainda não chegou",
      "já tá a caminho?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // cliente vindo retirar não é pergunta de demora
    for (const msg of [
      "tô a caminho da loja pra retirar",
      "estou a caminho",
      "tô chegando",
      "estou chegando pra retirar",
      "vou chegar em quanto tempo?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // cada frase de E com cozinha há 90 min (prometido 40-60) reconhece
    // o atraso e avisa — antes caía em silencio/nao_e_pergunta sem aviso
    for (const msg of [
      "já tá pronta?",
      "quando fica pronta?",
      "chega em quanto tempo?",
      "em quantos minutos chega?",
      "pedi há uma hora",
      "tá vindo?",
      "já tá chegando?",
    ]) {
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
  });

  test("F. detector: instrução e loja abrindo/fechando não são demora", () => {
    for (const msg of [
      // instrução fora do "sem/não demora"
      "não quero demora",
      "não quero demorar",
      "nada de demora",
      "zero demora",
      "odeio demora",
      "evita demora, por favor",
      // reclamação da abertura/fechamento da loja, não do pedido
      "a loja tá demorando pra abrir?",
      "tá demorando pra abrir?",
      "tá demorando pra fechar?",
      "tá atrasado pra abrir?",
      "ainda não chegou ninguém pra abrir a loja",
      // vizinhas naturais da mesma classe
      "não quero que demore",
      "sem nenhuma demora, por favor",
      "evitem demora",
      "pra abrir tá demorando?",
      "a abertura tá atrasada?",
      "a loja tá atrasada?",
      "não chegou ninguém pra fechar a loja",
      // C/D não podem quebrar
      "manda sem demorar, por favor",
      "não demora, tá?",
      "quanto tempo falta pra vocês fecharem?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // instrução/reclamação separada na mesma frase segue pergunta, e
    // demora pra chegar/sair o pedido não é guarda da loja
    for (const msg of [
      "não quero demora, mas tá demorando",
      "odeio demora, quanto falta?",
      "tá demorando, vocês fecham que horas?",
      "tá demorando pra chegar meu pedido",
      "tá demorando pra sair meu pedido",
      "tá demorando pra chegar?",
      "demorando pra abrir, cadê meu pedido?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // cada frase de F com cozinha há 50 min não recebe texto de perto
    // (nem, aos 90, atrasado + aviso pra quem não perguntou de demora)
    for (const msg of [
      "não quero demora",
      "nada de demora",
      "evita demora, por favor",
      "a loja tá demorando pra abrir?",
      "tá demorando pra fechar?",
      "ainda não chegou ninguém pra abrir a loja",
    ]) {
      for (const min of [50, 90]) {
        const d = decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
        });
        expect(d, `${msg} / ${min}min`).toMatchObject({
          acao: "silencio",
          faixa: "nao_e_pergunta",
          avisarAtendente: false,
        });
      }
    }
  });
});

describe("correções da quarta reauditoria (furos G-H, padrões generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("G. detector: vai/daqui a/a por há/saindo são pergunta", () => {
    const frasesG = [
      // "vai" inserido no padrão de pronta
      "quando vai ficar pronta?",
      "que horas vai ficar pronta?",
      "vai ficar pronta quando?",
      "fica pronta em quanto tempo?",
      "minha pizza pronta?",
      "pronta já?",
      "quando vai estar pronta?",
      "que horas vai estar pronta?",
      "vai estar pronta quando?",
      // "quanto tempo/minutos" com vai/daqui a/invertido
      "quanto tempo vai levar?",
      "faltam quantos minutos?",
      "falta quantos minutos?",
      "quantos minutos até chegar?",
      "daqui a quanto tempo chega?",
      "chega daqui a quantos minutos?",
      "quanto tempo até chegar?",
      "daqui a quantos minutos chega?",
      // "a" no lugar de "há" e forma passiva
      "pedi a 40 minutos",
      "pedi a uma hora",
      "fiz o pedido a 1 hora",
      "pedido feito há 40 minutos",
      "meu pedido foi há 40 minutos",
      // "saindo" paralelo a vindo/chegando
      "já tá saindo?",
      "tá saindo?",
      "meu pedido tá saindo?",
      "o motoboy tá saindo?",
    ];
    for (const msg of frasesG) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      // cada frase de G com cozinha há 90 min reconhece o atraso e
      // avisa — antes caía em silencio/nao_e_pergunta sem aviso
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
    // vizinhos da mesma classe (padrão generalizado, não lista): auxiliar/
    // sujeito inseridos, ordens trocadas, sinônimo de verbo
    for (const msg of [
      "quando que vai ficar pronta?",
      "vai ficar pronta que horas?",
      "em quanto tempo vai ficar pronta?",
      "vai ficar pronta em quantos minutos?",
      "daqui a quanto tempo fica pronta?",
      "quanto tempo pra ficar pronta?",
      "minha pizza vai ficar pronta quando?",
      "o pedido vai estar pronto quando?",
      "quando deve ficar pronta?",
      "meu pedido pronto?",
      "prontinha já?",
      "já tá prontinha?",
      "quanto tempo ainda vai levar?",
      "quantos minutos vai levar?",
      "em quanto tempo vai chegar?",
      "vai chegar em quantos minutos?",
      "faltam quantos minutos pra chegar?",
      "quantos minutos ainda faltam?",
      "sai daqui a quanto tempo?",
      "leva quantos minutos?",
      "pedimos há 40 minutos",
      "a gente pediu a uma hora",
      "pedido foi feito há 40 minutos",
      "foi pedido há 40 minutos",
      "pedi há 1h30",
      "tô esperando a 40 minutos",
      "o motoboy já tá saindo?",
      "saindo já?",
      "já vem?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // cliente saindo/chegando pra retirar segue não sendo pergunta, e
    // "a" que não é "há" não vira reclamação
    for (const msg of [
      "tô saindo",
      "estou saindo pra retirar",
      "tô chegando",
      "estou chegando pra retirar",
      "tô a caminho da loja",
      "vou chegar em quanto tempo?",
      "esperando a uma pizza",
      "pedi a tempo de chegar",
      "daqui a quanto tempo vocês fecham?",
      "faltam quantos minutos pra fechar?",
      "quanto tempo vai levar pra loja abrir?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });

  test("H. detector: sinônimo de instrução e loja com sujeito não são demora", () => {
    const frasesH = [
      // instrução fora do "não quero/nada de/zero/odeio/evita demora"
      "não aceito demora",
      "demora não, tá?",
      "demora zero",
      "dispenso demora",
      "não gosto de demora",
      "detesto demora",
      "não aceito demorar",
      // guarda da loja com "a loja/pizzaria" entre pra/para e abrir/fechar
      "tá demorando para a loja abrir",
      "demorando pra loja abrir",
      "tá demorando para a loja fechar",
      "demorando pra loja fechar",
      "tá atrasado para a loja abrir",
      "ainda não chegou ninguém pra loja abrir",
      "tá demorando pra pizzaria abrir",
      "demorando para a pizzaria fechar",
    ];
    for (const msg of frasesH) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      // nem perto aos 50, nem atrasado + aviso aos 90 pra quem não
      // perguntou de demora
      for (const min of [50, 90]) {
        const d = decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
        });
        expect(d, `${msg} / ${min}min`).toMatchObject({
          acao: "silencio",
          faixa: "nao_e_pergunta",
          avisarAtendente: false,
        });
      }
    }
    // vizinhos da mesma classe: outro verbo de rejeição, outro sujeito
    // da loja, ordem trocada
    for (const msg of [
      "não admito demora",
      "não tolero demorar",
      "não suporto demora",
      "dispensa a demora, por favor",
      "detesto demorar",
      "não aceito que demore",
      "demora eu não aceito",
      "não quero saber de demora",
      "demora nenhuma, tá?",
      "tá demorando pra vocês abrirem?",
      "demorando para o restaurante fechar",
      "a pizzaria tá demorando",
      "tá atrasado pra pizzaria fechar",
      "ainda não chegou ninguém para a pizzaria abrir",
      "pra loja abrir tá demorando",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // escapes: instrução/reclamação separada na mesma frase segue
    // pergunta, e demora pra chegar/sair o pedido não é guarda da loja
    for (const msg of [
      "não aceito demora, mas tá demorando",
      "demora não, quanto falta?",
      "demora zero, cadê meu pedido?",
      "detesto demora, quanto falta?",
      "não tolero demora, ainda não chegou meu pedido",
      "tá demorando para a loja abrir, cadê meu pedido?",
      "tá demorando, vocês fecham que horas?",
      "tá demorando pra chegar meu pedido",
      "tá demorando pra sair meu pedido",
      "tá pronta? vocês fecham que horas?",
      "pedi a 40 minutos, vocês fecham que horas?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });
});

describe("correções da quinta reauditoria (furos I-J, inversão/elipse e quantificador)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("I. detector: inversão/elipse de saiu/chegou/quanto é pergunta", () => {
    const frasesI = [
      // saiu + sujeito/complemento, nas duas ordens
      "saiu meu pedido?",
      "saiu a pizza?",
      "saiu o motoboy?",
      "saiu da loja?",
      "saiu daí?",
      "meu pedido saiu da loja?",
      "a pizza saiu da loja?",
      // chegou (3ª pessoa) com/sem sujeito
      "já chegou?",
      "chegou meu pedido?",
      "meu pedido já chegou?",
      "a pizza já chegou?",
      "o motoboy já chegou?",
      // "quanto" elíptico e inserção de "mais/já"
      "quanto tempo mais?",
      "mais quanto tempo?",
      "chega em quanto?",
      "sai em quanto?",
      "fica pronta em quanto?",
      "em quanto chega?",
      "em quanto sai?",
      "quanto tempo mais vai levar?",
      "pedi já faz uma hora",
      // verbo + "já" no fim
      "vai sair já?",
      "vem já?",
      "chega já?",
      "sai já?",
    ];
    for (const msg of frasesI) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      // cada frase de I com cozinha há 90 min reconhece o atraso e
      // avisa — antes caía em silencio/nao_e_pergunta sem aviso
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
    // no estado saiu, a pergunta não cai no fluxo/link: silêncio "saiu"
    // e, insistindo, aviso insistencia_apos_saida
    for (const msg of ["já chegou?", "saiu da loja?"]) {
      const saiu = pedido({
        status: "saiu_entrega",
        statusAtualizadoEm: isoMinutosAtras(10),
      });
      expect(
        decidirDemoraPedido({ ...base, mensagem: msg, pedidos: [saiu] }),
        msg,
      ).toMatchObject({
        acao: "silencio",
        faixa: "saiu",
        avisarAtendente: false,
      });
      expect(
        decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [saiu],
          perguntasDemoraAnteriores: 1,
        }),
        msg,
      ).toMatchObject({
        acao: "silencio",
        faixa: "saiu",
        avisarAtendente: true,
        motivoAviso: "insistencia_apos_saida",
      });
    }
    // vizinhos da mesma classe (padrão generalizado, não lista): outro
    // sujeito/complemento, outra ordem, outro verbo no "em quanto"/"já"
    for (const msg of [
      "o motoboy saiu?",
      "saiu o entregador?",
      "o entregador já saiu?",
      "saiu a entrega?",
      "já saiu meu pedido?",
      "meu pedido já saiu da loja?",
      "a pizza já saiu?",
      "saiu da pizzaria?",
      "chegou a pizza?",
      "chegou o motoboy?",
      "já chegou o motoboy?",
      "meu pedido chegou?",
      "o entregador já chegou?",
      "chegou já?",
      "quantos minutos mais?",
      "mais quantos minutos?",
      "quanto tempo mais vai demorar?",
      "mais quanto tempo vai levar?",
      "vem em quanto?",
      "fica pronto em quanto?",
      "em quanto vem?",
      "em quanto fica pronta?",
      "vai chegar em quanto?",
      "pedi já faz 40 minutos",
      "fiz o pedido já faz uma hora",
      "vai chegar já?",
      "vai vir já?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // cliente em 1ª pessoa e horário da loja seguem não sendo demora
    for (const msg of [
      "tô saindo",
      "estou saindo pra retirar",
      "tô chegando",
      "estou chegando pra retirar",
      "já cheguei pra retirar",
      "já saí de casa",
      "tô a caminho da loja",
      "vou chegar em quanto tempo?",
      "quanto tempo mais pra fechar?",
      "mais quanto tempo pra loja abrir?",
      "chega em quanto tempo vocês fecham?",
      "já chegou a hora de fechar?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });

  test("J. detector: quantificador na instrução não é demora", () => {
    const frasesJ = [
      "não quero nenhuma demora",
      "não aceito nenhuma demora",
      "não tolero nenhuma demora",
      "não quero qualquer demora",
      "nenhuma demora, por favor",
      "dispenso qualquer demora",
      "odeio qualquer demora",
      "evita qualquer demora",
      "demora alguma não",
    ];
    for (const msg of frasesJ) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      // nem perto aos 50, nem atrasado + aviso aos 90 pra quem só deu
      // instrução
      for (const min of [50, 90]) {
        const d = decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
        });
        expect(d, `${msg} / ${min}min`).toMatchObject({
          acao: "silencio",
          faixa: "nao_e_pergunta",
          avisarAtendente: false,
        });
      }
    }
    // vizinhos da mesma classe: outro verbo de rejeição, quantificador
    // em outra posição da instrução
    for (const msg of [
      "não admito nenhuma demora",
      "não suporto qualquer demora",
      "não gosto de nenhuma demora",
      "não quero saber de nenhuma demora",
      "sem qualquer demora",
      "qualquer demora eu dispenso",
      "evitem qualquer demora",
      "dispensa qualquer demora",
      "detesto qualquer demora",
      "nada de qualquer demora",
      "qualquer demora, por favor",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // escapes: reclamação/pergunta separada na mesma frase segue
    // pergunta; "não quero mais demora" segue true de propósito
    // (ambíguo, pode ser reclamação do atraso atual)
    for (const msg of [
      "não quero nenhuma demora, mas tá demorando",
      "nenhuma demora, quanto falta?",
      "não aceito demora, mas tá demorando",
      "sem qualquer demora, mas tá demorando",
      "qualquer demora, cadê meu pedido?",
      "não quero mais demora",
      "não aguento mais essa demora",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });
});

describe("correções da sexta reauditoria (furos K-M, slots de saiu/quanto e quantificador expandido)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("K. detector: negação e slots de saiu/chegou são pergunta", () => {
    const frasesK = [
      // negação de saiu, sujeito antes/depois (paralelo a chegou/veio)
      "ainda não saiu",
      "não saiu ainda",
      "meu pedido ainda não saiu",
      "não saiu ainda meu pedido",
      "meu pedido não saiu ainda",
      "a pizza ainda não saiu",
      "o motoboy ainda não saiu",
      // artigo + possessivo juntos no sujeito
      "saiu o meu pedido?",
      "saiu a minha pizza?",
      "chegou o meu pedido?",
      "chegou a minha pizza?",
      // complemento de origem/destino
      "saiu de lá?",
      "saiu da cozinha?",
      "chegou na minha casa?",
      "chegou no meu endereço?",
      "chegou na loja?",
      // advérbio/elipse do futuro
      "saiu ainda?",
      "chegou ainda?",
      "saiu ou não?",
      "chegou ou não?",
      "vai sair?",
      "vai chegar?",
      "tá pra sair?",
      "tá pra chegar?",
    ];
    for (const msg of frasesK) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      // cada frase de K com cozinha há 90 min reconhece o atraso e
      // avisa — antes caía em silencio/nao_e_pergunta sem aviso
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
    // no estado saiu, a negação não cai no fluxo/link: silêncio "saiu"
    // e, insistindo, aviso insistencia_apos_saida
    for (const msg of ["ainda não saiu", "não saiu ainda"]) {
      const saiu = pedido({
        status: "saiu_entrega",
        statusAtualizadoEm: isoMinutosAtras(10),
      });
      expect(
        decidirDemoraPedido({ ...base, mensagem: msg, pedidos: [saiu] }),
        msg,
      ).toMatchObject({
        acao: "silencio",
        faixa: "saiu",
        avisarAtendente: false,
      });
      expect(
        decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [saiu],
          perguntasDemoraAnteriores: 1,
        }),
        msg,
      ).toMatchObject({
        acao: "silencio",
        faixa: "saiu",
        avisarAtendente: true,
        motivoAviso: "insistencia_apos_saida",
      });
    }
    // vizinhos da mesma classe (slot generalizado, não lista): outro
    // sujeito/complemento, outra ordem
    for (const msg of [
      "ainda não saiu da loja",
      "não saiu ainda da loja",
      "ainda não saiu da cozinha",
      "a entrega ainda não saiu",
      "o entregador ainda não saiu",
      "não saiu ainda a pizza",
      "saiu o entregador?",
      "cadê o meu pedido?",
      "onde tá o meu pedido?",
      "tô esperando o meu pedido",
      "chegou em casa?",
      "chegou aqui em casa?",
      "meu pedido saiu ou não?",
      "vai sair da loja?",
      "tá pra sair da loja?",
      "está pra chegar?",
      "meu pedido tá pra sair?",
      "o motoboy tá pra chegar?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // cliente em 1ª pessoa e loja abrindo/fechando seguem não sendo
    // demora (a guarda da loja cobre a negação nova de saiu)
    for (const msg of [
      "já saí de casa",
      "já cheguei pra retirar",
      "tô pra sair de casa",
      "vou sair agora",
      "estou pra sair",
      "tô saindo",
      "tô chegando",
      "ainda não saiu ninguém pra abrir a loja",
      "não saiu ainda ninguém pra fechar a loja",
      "ainda não saiu ninguém pra abrir",
      "não saiu ainda ninguém pra fechar",
      "vai sair alguém pra abrir a loja?",
      "chegou ainda ninguém pra abrir a loja",
      "já chegou a hora de fechar?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });

  test("L. detector: sujeito entre quanto e o verbo, elipse de quanto leva", () => {
    const frasesL = [
      // sujeito no meio
      "em quanto tempo meu pedido sai?",
      "em quanto tempo meu pedido chega?",
      "em quanto meu pedido chega?",
      "em quanto tempo a pizza fica pronta?",
      "quanto tempo meu pedido leva?",
      "quantos minutos meu pedido leva?",
      "quanto tempo a pizza leva pra ficar pronta?",
      // elipse/inserção
      "quanto vai levar?",
      "quanto leva?",
      "quanto leva pra chegar?",
      "quanto ainda vai levar?",
      "daqui a quanto chega?",
      "chega daqui a quanto?",
      "daqui a quanto sai?",
    ];
    for (const msg of frasesL) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
    // vizinhos da mesma classe: outro sujeito/verbo no slot
    for (const msg of [
      "em quanto tempo o motoboy chega?",
      "quanto tempo minha pizza leva?",
      "quantos minutos o entregador leva?",
      "em quanto a pizza fica pronta?",
      "em quantos minutos meu pedido chega?",
      "quanto tempo o meu pedido leva?",
      "quanto ainda leva?",
      "quanto leva pra sair?",
      "daqui a quanto vem?",
      "vem daqui a quanto?",
      "daqui a quanto fica pronta?",
      "daqui a quanto meu pedido chega?",
      "meu pedido chega daqui a quanto?",
      "daqui a quanto sai da loja?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // loja e preço seguem não sendo demora (sujeito do slot é só o
    // pedido, não "vocês"; verbo fechado não casa "custa")
    for (const msg of [
      "em quanto tempo vocês fecham?",
      "quanto tempo vocês levam pra fechar?",
      "daqui a quanto vocês fecham?",
      "quanto meu pedido custa?",
      "quanto custa a pizza?",
      "em quanto tempo vocês abrem?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });

  test("M. detector: quantificador expandido na instrução não é demora", () => {
    const frasesM = [
      "não quero nenhum tipo de demora",
      "não aceito qualquer tipo de demora",
      "dispenso qualquer tipo de demora",
      "odeio qualquer tipo de demora",
      "evita qualquer tipo de demora",
      "nenhum tipo de demora, por favor",
      "sem qualquer tipo de demora",
      "sem nenhum tipo de demora",
      "não quero nem demora",
      "nem demora, por favor",
      "zero de demora",
      "dispenso toda demora",
      "odeio toda demora",
      "não quero nenhuma espécie de demora",
    ];
    for (const msg of frasesM) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      // nem perto aos 50, nem atrasado + aviso aos 90 pra quem só deu
      // instrução
      for (const min of [50, 90]) {
        const d = decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
        });
        expect(d, `${msg} / ${min}min`).toMatchObject({
          acao: "silencio",
          faixa: "nao_e_pergunta",
          avisarAtendente: false,
        });
      }
    }
    // vizinhos da mesma classe: outro verbo de rejeição, quantificador
    // expandido em outra posição da instrução
    for (const msg of [
      "não tolero nenhum tipo de demora",
      "não admito qualquer espécie de demora",
      "detesto qualquer tipo de demora",
      "evitem qualquer tipo de demora",
      "sem nenhuma espécie de demora",
      "nada de nenhum tipo de demora",
      "qualquer tipo de demora, por favor",
      "nenhuma espécie de demora, por favor",
      "não quero saber de nenhum tipo de demora",
      "evita toda demora",
      "não aceito nem demora",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // escapes: reclamação/pergunta separada na mesma frase segue
    // pergunta (inclusive o escape de K); "não quero mais demora" segue
    // true de propósito (ambíguo, fora de M como fora de J)
    for (const msg of [
      "não quero nenhum tipo de demora, mas tá demorando",
      "nenhum tipo de demora, quanto falta?",
      "não quero nenhuma demora, mas ainda não saiu",
      "nem demora, quanto falta?",
      "zero de demora, cadê meu pedido?",
      "dispenso toda demora, mas tá demorando",
      "sem nenhum tipo de demora, mas tá demorando",
      "não quero mais demora",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });
});

describe("correções da sétima reauditoria (furos N-P, verbo sem sujeito, todo tipo de e ou ainda não)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("N. detector: quanto tempo/minutos + verbo do núcleo sem sujeito é pergunta", () => {
    const frasesN = [
      "quanto tempo sai?",
      "quanto tempo chega?",
      "quanto tempo vem?",
      "quanto tempo entrega?",
      "quanto tempo fica pronta?",
      "quanto tempo fica pronto?",
      "quantos minutos sai?",
      "quantos minutos chega?",
      "quantos minutos vem?",
      "quantos minutos entrega?",
      "quantos minutos fica pronta?",
      "quantos minutos fica pronto?",
      "quanto fica pronta?",
      "quanto fica pronto?",
      "quanto tempo sai pra entrega?",
      "quanto tempo chega aqui?",
      "quanto tempo ainda sai?",
      "quanto tempo ainda chega?",
      "quantos minutos ainda chega?",
    ];
    for (const msg of frasesN) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      // cada frase de N com cozinha há 90 min reconhece o atraso e
      // avisa — antes caía em silencio/nao_e_pergunta sem aviso
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
    // vizinhos da mesma classe (slot generalizado, não lista): outro
    // verbo com "ainda", prontinha, complemento de origem/destino
    for (const msg of [
      "quanto tempo ainda vem?",
      "quanto tempo ainda entrega?",
      "quanto tempo ainda fica pronta?",
      "quantos minutos ainda sai?",
      "quantos minutos ainda fica pronta?",
      "quanto tempo sai ainda?",
      "quanto ainda fica pronta?",
      "quanto fica prontinha?",
      "quanto tempo fica prontinha?",
      "quanto tempo chega na minha casa?",
      "quanto tempo sai da loja?",
      "quanto tempo chega na loja?",
      "em quanto tempo sai da loja?",
      "quanto tempo sai? vocês fecham que horas?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // loja e preço seguem não sendo demora ("quanto sai/vem" solto é
    // ambíguo de preço e fica fora de N de propósito)
    for (const msg of [
      "quanto tempo vocês fecham?",
      "quanto tempo sai alguém pra abrir a loja?",
      "quanto tempo chega alguém pra abrir a loja?",
      "quantos minutos vocês levam pra fechar?",
      "quanto tempo ainda sai alguém pra fechar a loja?",
      "quanto tempo sai pra fechar?",
      "quanto tempo chega pra abrir a loja?",
      "quanto sai a pizza?",
      "quanto vem a conta?",
      "quanto fica a pizza?",
      "quanto meu pedido custa?",
      "quanto sai?",
      "quanto vem?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });

  test("O. detector: todo tipo de / nem um pouco de na instrução não é demora", () => {
    const frasesO = [
      "não quero todo tipo de demora",
      "dispenso todo tipo de demora",
      "odeio todo tipo de demora",
      "sem todo tipo de demora",
      "não aceito todo tipo de demora",
      "evita todo tipo de demora",
      "todo tipo de demora, por favor",
      "não quero nem um pouco de demora",
      "nem um pouco de demora, por favor",
      "não quero nem um minuto de demora",
      "sem nem um pouco de demora",
    ];
    for (const msg of frasesO) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      // nem perto aos 50, nem atrasado + aviso aos 90 pra quem só deu
      // instrução
      for (const min of [50, 90]) {
        const d = decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
        });
        expect(d, `${msg} / ${min}min`).toMatchObject({
          acao: "silencio",
          faixa: "nao_e_pergunta",
          avisarAtendente: false,
        });
      }
    }
    // vizinhos da mesma classe: outro verbo de rejeição, concordância
    // com espécie, nem um minuto/segundo em outra posição
    for (const msg of [
      "não tolero todo tipo de demora",
      "não admito toda espécie de demora",
      "detesto todo tipo de demora",
      "evitem todo tipo de demora",
      "sem toda espécie de demora",
      "nada de todo tipo de demora",
      "toda espécie de demora, por favor",
      "não aceito nem um pouco de demora",
      "dispenso nem um minuto de demora",
      "odeio nem um pouco de demora",
      "evita nem um pouco de demora",
      "nem um minuto de demora, por favor",
      "sem nem um minuto de demora",
      "não quero nem um segundo de demora",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // escapes: reclamação/pergunta separada na mesma frase segue
    // pergunta; "não quero mais demora" segue true de propósito
    // (ambíguo, fora de O como fora de J/M)
    for (const msg of [
      "não quero todo tipo de demora, mas tá demorando",
      "todo tipo de demora, quanto falta?",
      "não quero nem um pouco de demora, mas ainda não saiu",
      "nem um pouco de demora, quanto falta?",
      "sem todo tipo de demora, mas tá demorando",
      "não quero nem um minuto de demora, cadê meu pedido?",
      "não quero mais demora",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });

  test("P. detector: saiu/chegou ou ainda não é pergunta", () => {
    for (const msg of ["saiu ou ainda não?", "chegou ou ainda não?"]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
    // no estado saiu, não cai no fluxo/link: silêncio "saiu" e,
    // insistindo, aviso insistencia_apos_saida
    const saiu = pedido({
      status: "saiu_entrega",
      statusAtualizadoEm: isoMinutosAtras(10),
    });
    expect(
      decidirDemoraPedido({
        ...base,
        mensagem: "saiu ou ainda não?",
        pedidos: [saiu],
      }),
    ).toMatchObject({
      acao: "silencio",
      faixa: "saiu",
      avisarAtendente: false,
    });
    expect(
      decidirDemoraPedido({
        ...base,
        mensagem: "saiu ou ainda não?",
        pedidos: [saiu],
        perguntasDemoraAnteriores: 1,
      }),
    ).toMatchObject({
      acao: "silencio",
      faixa: "saiu",
      avisarAtendente: true,
      motivoAviso: "insistencia_apos_saida",
    });
    // vizinhos da mesma classe: complemento/sujeito, ordem trocada
    for (const msg of [
      "saiu ou ainda não pra entrega?",
      "chegou ou ainda não meu pedido?",
      "meu pedido saiu ou ainda não?",
      "saiu ainda ou não?",
      "saiu ou não ainda?",
      "saiu ou ainda não da loja?",
      "saiu ou ainda não? vocês fecham que horas?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    // guarda da loja cobre a forma nova como cobre as de K
    for (const msg of [
      "saiu ou ainda não pra abrir a loja?",
      "chegou ou ainda não pra fechar a loja?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });
});

describe("nona correção pós-reauditoria8 (preço no slot elíptico em quanto + objeto)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };

  test("preço: em quanto sai/vem/chega + objeto nomeado (e invertido) não é demora", () => {
    const frasesPreco = [
      "em quanto sai a pizza?",
      "em quanto sai tudo?",
      "em quanto vem a conta?",
      "em quanto vem o pedido?",
      "sai em quanto a pizza?",
      "sai em quanto tudo?",
      "vem em quanto a conta?",
      "vem em quanto tudo?",
      "chega em quanto a conta?",
      "em quanto chega a conta?",
      "chega em quanto tudo?",
    ];
    for (const msg of frasesPreco) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      // nem perto aos 50, nem atrasado + aviso aos 90 pra quem só
      // perguntou o preço
      for (const min of [50, 90]) {
        const d = decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
        });
        expect(d, `${msg} / ${min}min`).toMatchObject({
          acao: "silencio",
          faixa: "nao_e_pergunta",
          avisarAtendente: false,
        });
      }
    }
    // variantes da mesma construção (objeto nomeado sem tempo/minutos
    // = preço): outro determinante/objeto, auxiliar, possessivo com
    // sai/vem (preço do meu pedido; só chega + meu pedido é demora)
    for (const msg of [
      "em quanto sai uma pizza grande?",
      "em quanto sai esse pedido?",
      "em quanto sai o total?",
      "em quanto vem tudo isso?",
      "em quanto vem a entrega?",
      "sai em quanto a entrega?",
      "vem em quanto o total?",
      "em quanto chega o total?",
      "vai sair em quanto a pizza?",
      "em quanto vai sair a pizza?",
      "em quanto vai vir a conta?",
      "vai chegar em quanto a conta?",
      "em quanto sai meu pedido?",
      "em quanto vem meu pedido?",
      "sai em quanto meu pedido?",
      "vem em quanto meu pedido?",
      "em quanto sai o lanche?",
      "em quanto vem esse combo?",
      "sai em quanto pizza?",
      "em quanto sai 2 pizzas?",
      "em quanto sai a conta toda?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
    // escapes: reclamação/pergunta separada na mesma frase segue
    // pergunta (tira o preço e julga o resto)
    for (const msg of [
      "em quanto sai a pizza, mas tá demorando",
      "em quanto vem a conta, quanto falta?",
      "em quanto sai tudo, cadê meu pedido?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });

  test("preservado: elipse sem objeto, chega + meu pedido e tempo/minutos seguem demora", () => {
    const frasesDemora = [
      "em quanto sai?",
      "em quanto chega?",
      "em quanto vem?",
      "sai em quanto?",
      "vem em quanto?",
      "chega em quanto?",
      "em quanto chega meu pedido?",
      "chega em quanto meu pedido?",
      "em quanto tempo sai a pizza?",
      "sai em quanto tempo?",
      "vem em quanto tempo?",
      "chega em quanto tempo?",
      "em quantos minutos sai a pizza?",
    ];
    for (const msg of frasesDemora) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      });
      expect(d, msg).toMatchObject({
        acao: "responder",
        faixa: "atrasado",
        avisarAtendente: true,
        motivoAviso: "atrasado",
      });
    }
    // vizinhos preservados: possessivo com chega, complemento de
    // origem/destino (não é objeto de preço), quem vem é pessoa,
    // tempo/minutos com objeto nomeado
    for (const msg of [
      "em quanto chega minha pizza?",
      "em quanto chega o meu pedido?",
      "vai chegar em quanto meu pedido?",
      "em quanto sai daí?",
      "em quanto chega aqui?",
      "em quanto chega na minha casa?",
      "sai em quanto pra entrega?",
      "em quanto vem o motoboy?",
      "em quanto chega o entregador?",
      "sai em quanto tempo a pizza?",
      "em quanto tempo vem a conta?",
      "em quantos minutos vem a conta?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });

  test("opcional: nunca/de jeito nenhum quero demora é instrução, não pergunta", () => {
    for (const msg of [
      "nunca quero demora",
      "de jeito nenhum quero demora",
      "nunca aceito nenhuma demora",
      "de jeito nenhum quero nenhuma demora",
      "demora de jeito nenhum",
      "nunca mais quero demora",
      "jamais quero demora",
      "de jeito nenhum demora",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      for (const min of [50, 90]) {
        const d = decidirDemoraPedido({
          ...base,
          mensagem: msg,
          pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
        });
        expect(d, `${msg} / ${min}min`).toMatchObject({
          acao: "silencio",
          faixa: "nao_e_pergunta",
          avisarAtendente: false,
        });
      }
    }
    for (const msg of [
      "nunca quero demora, mas tá demorando",
      "de jeito nenhum quero demora, quanto falta?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
  });
});

describe("décima correção pós-reauditoria9 (possessivo de preço, inserção/gerúndio, nunca demora, deve em quanto)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const silencioSemAviso = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    for (const min of [50, 90]) {
      const d = decidirDemoraPedido({
        ...base,
        mensagem: msg,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(min) })],
      });
      expect(d, `${msg} / ${min}min`).toMatchObject({
        acao: "silencio",
        faixa: "nao_e_pergunta",
        avisarAtendente: false,
      });
    }
  };
  const atrasadoComAviso = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    const d = decidirDemoraPedido({
      ...base,
      mensagem: msg,
      pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
    });
    expect(d, msg).toMatchObject({
      acao: "responder",
      faixa: "atrasado",
      avisarAtendente: true,
      motivoAviso: "atrasado",
    });
  };

  test("1. chega + possessivo: nome de preço é preço, nome de pedido é demora", () => {
    for (const msg of [
      "em quanto chega minha conta?",
      "em quanto chega nosso total?",
      "em quanto chega minha fatura?",
      "em quanto chega meu valor?",
      "chega em quanto minha conta?",
      "chega em quanto nosso total?",
      "chega em quanto minha fatura?",
      "chega em quanto meu valor?",
      "vai chegar em quanto minha conta?",
      "em quanto vai chegar minha conta?",
      "deve chegar em quanto minha conta?",
      // variantes do mesmo slot: outro possessivo/nome de preço
      "em quanto chega nossa conta?",
      "em quanto chega meu total?",
      "em quanto chega nosso valor?",
      "em quanto chega minha nota?",
      "em quanto chega meu preço?",
      "chega em quanto nossa fatura?",
    ]) {
      silencioSemAviso(msg);
    }
    // escape só pra nome de pedido
    for (const msg of [
      "em quanto chega meu pedido?",
      "em quanto chega minha pizza?",
      "em quanto chega minha encomenda?",
      "em quanto chega meu lanche?",
      "chega em quanto meu pedido?",
      "chega em quanto minha pizza?",
      "vai chegar em quanto meu pedido?",
      "em quanto chega nosso pedido?",
      "em quanto chega o meu pedido?",
      "em quanto chega meu combo?",
      "em quanto chega minha comida?",
    ]) {
      atrasadoComAviso(msg);
    }
    // escape com reclamação separada segue pergunta
    expect(
      detectarPerguntaDemora("em quanto chega minha conta, mas tá demorando"),
    ).toBe(true);
  });

  test("2. preço com inserção pra mim/gente/nós, no total e gerúndio não é demora", () => {
    for (const msg of [
      "em quanto sai pra mim a pizza?",
      "em quanto sai pra gente a pizza?",
      "em quanto vem pra mim a conta?",
      "em quanto vem pra nós a conta?",
      "em quanto chega pra mim a conta?",
      "sai em quanto pra mim a pizza?",
      "vem em quanto pra nós a conta?",
      "chega em quanto pra mim a conta?",
      "em quanto sai no total a pizza?",
      "sai em quanto no total a pizza?",
      "tá saindo em quanto a pizza?",
      "tá vindo em quanto a conta?",
      "tá chegando em quanto a conta?",
      // variantes do mesmo slot
      "em quanto sai para mim a pizza?",
      "em quanto sai pra a gente a pizza?",
      "em quanto vem pra gente o total?",
      "em quanto chega pra gente minha conta?",
      "em quanto sai pra mim tudo?",
      "vai sair pra mim em quanto a pizza?",
      "em quanto vai sair pra mim a pizza?",
      "em quanto vem no total a conta?",
      "tá saindo em quanto tudo?",
      "tá saindo em quanto meu pedido?",
      "tá vindo em quanto o pedido?",
      "tá chegando em quanto tudo?",
      "tá chegando em quanto minha conta?",
      "em quanto tá saindo a pizza?",
      "em quanto tá chegando a conta?",
      "em quanto pra mim sai a pizza?",
      "sai pra mim em quanto a pizza?",
      "em quanto chega pra mim minha conta?",
    ]) {
      silencioSemAviso(msg);
    }
    // inserção/gerúndio com nome de pedido ou pessoa segue demora
    for (const msg of [
      "em quanto chega pra mim meu pedido?",
      "chega em quanto pra mim meu pedido?",
      "em quanto chega pra gente minha pizza?",
      "tá chegando em quanto meu pedido?",
      "tá chegando em quanto minha pizza?",
      "tá vindo em quanto o motoboy?",
      "em quanto vem pra mim o motoboy?",
      "tá chegando em quanto tempo?",
      "tá saindo em quanto tempo a pizza?",
      "em quanto pra mim chega meu pedido?",
      "chega pra mim em quanto meu pedido?",
    ]) {
      atrasadoComAviso(msg);
    }
    expect(
      detectarPerguntaDemora("em quanto sai pra mim a pizza, mas tá demorando"),
    ).toBe(true);
    expect(
      detectarPerguntaDemora("tá saindo em quanto a pizza, quanto falta?"),
    ).toBe(true);
  });

  test("3. nunca/jamais demora é instrução, não pergunta", () => {
    for (const msg of [
      "nunca demora",
      "nunca mais demora",
      "nunca demora pra mandar",
      "jamais demora",
      "nunca demore",
      "jamais demore",
      "nunca mais demore pra mandar, por favor",
    ]) {
      silencioSemAviso(msg);
    }
    // escapes verdadeiros seguem pergunta
    for (const msg of [
      "nunca demora, mas tá demorando",
      "nunca mais demora, quanto falta?",
      "jamais demora, cadê meu pedido?",
      "nunca demora tanto, ainda não chegou",
    ]) {
      atrasadoComAviso(msg);
    }
  });

  test("4. deve + infinitivo em quanto é pergunta de demora", () => {
    for (const msg of [
      "deve sair em quanto?",
      "deve chegar em quanto?",
      "deve vir em quanto?",
      "deve chegar em quanto meu pedido?",
      "deve chegar em quanto minha pizza?",
      "em quanto deve sair?",
      "em quanto deve chegar?",
      "em quanto deve vir?",
      "deve entregar em quanto?",
      "vai chegar em quanto?",
    ]) {
      atrasadoComAviso(msg);
    }
    // deve + objeto de preço segue preço
    for (const msg of [
      "deve sair em quanto a pizza?",
      "deve vir em quanto a conta?",
      "deve chegar em quanto minha fatura?",
    ]) {
      silencioSemAviso(msg);
    }
  });
});

describe("bordas finais (sem pedido, estados, limite exato, insistência)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const isoSegundosAtras = (seg: number) =>
    new Date(AGORA - seg * 1_000).toISOString();

  test("limite exato em segundos: passou do máximo é atrasado, novo e cozinha", () => {
    // Prometido delivery 40-60: 39:59 normal, 40:00 perto, 60:00 ainda
    // perto (não passou), 60:01 já passou -> atrasado + aviso, mesmo com
    // decorridoMinutos truncado em 60.
    const casos: Array<[number, string, boolean]> = [
      [39 * 60 + 59, "normal", false],
      [40 * 60, "perto", false],
      [59 * 60 + 59, "perto", false],
      [60 * 60, "perto", false],
      [60 * 60 + 1, "atrasado", true],
      [60 * 60 + 59, "atrasado", true],
      [61 * 60, "atrasado", true],
    ];
    for (const status of ["novo", "em_preparo"]) {
      for (const [seg, faixa, aviso] of casos) {
        const d = decidirDemoraPedido({
          ...base,
          pedidos: [
            pedido({
              status,
              criadoEm: isoSegundosAtras(seg),
              preparoIniciadoEm:
                status === "em_preparo" ? isoSegundosAtras(seg) : undefined,
            }),
          ],
        });
        expect(d.faixa, `${status} ${seg}s`).toBe(faixa);
        expect(d.avisarAtendente, `${status} ${seg}s`).toBe(aviso);
        expect(d.motivoAviso).toBe(aviso ? "atrasado" : null);
        expect(d.decorridoMinutos).toBe(Math.floor(seg / 60));
        if (faixa === "perto") {
          expect(d.texto).toBe(TEXTO_DEMORA_PERTO);
          expect(d.texto?.toLowerCase()).not.toContain("quase");
          expect(d.texto?.toLowerCase()).not.toContain("logo");
        }
        if (faixa === "atrasado") expect(d.texto).toBe(TEXTO_DEMORA_ATRASADO);
      }
    }
  });

  test("limite exato: valor único e retirada", () => {
    const unico = { ...base, configTempos: { tempoEntregaDelivery: "50 minutos" } };
    const casosUnico: Array<[number, string]> = [
      [39 * 60 + 59, "normal"],
      [40 * 60, "perto"],
      [50 * 60, "perto"],
      [50 * 60 + 1, "atrasado"],
    ];
    for (const [seg, faixa] of casosUnico) {
      const d = decidirDemoraPedido({
        ...unico,
        pedidos: [pedido({ preparoIniciadoEm: isoSegundosAtras(seg) })],
      });
      expect(d.faixa, `único ${seg}s`).toBe(faixa);
    }
    // Retirada 20-30: 30:00 perto, 30:01 atrasado + aviso.
    for (const [seg, faixa, aviso] of [
      [19 * 60 + 59, "normal", false],
      [20 * 60, "perto", false],
      [30 * 60, "perto", false],
      [30 * 60 + 1, "atrasado", true],
    ] as Array<[number, string, boolean]>) {
      const d = decidirDemoraPedido({
        ...base,
        pedidos: [
          pedido({ tipoEntrega: "pickup", preparoIniciadoEm: isoSegundosAtras(seg) }),
        ],
      });
      expect(d.faixa, `retirada ${seg}s`).toBe(faixa);
      expect(d.avisarAtendente).toBe(aviso);
    }
  });

  test("agendado nas bordas: futuro, hora exata e vencido no limite", () => {
    const agendado = (paraMs: number, extra = {}) =>
      decidirDemoraPedido({
        ...base,
        ...extra,
        pedidos: [
          pedido({
            status: "agendado",
            preparoIniciadoEm: undefined,
            agendadoPara: new Date(paraMs).toISOString(),
          }),
        ],
      });
    // 1s antes da hora: ainda agendado, sem dizer que tá preparando.
    expect(agendado(AGORA + 1_000)).toMatchObject({
      acao: "responder",
      faixa: "agendado",
      texto: TEXTO_DEMORA_AGENDADO_PENDENTE_APROVACAO,
      avisarAtendente: false,
    });
    // Na hora exata entra no cálculo normal com decorrido 0.
    expect(agendado(AGORA)).toMatchObject({
      acao: "responder",
      faixa: "normal",
      decorridoMinutos: 0,
      avisarAtendente: false,
    });
    // Vencido: 60:00 perto sem aviso, 60:01 atrasado com aviso.
    expect(agendado(AGORA - 60 * 60_000)).toMatchObject({
      faixa: "perto",
      avisarAtendente: false,
    });
    expect(agendado(AGORA - (60 * 60 + 1) * 1_000)).toMatchObject({
      faixa: "atrasado",
      texto: TEXTO_DEMORA_ATRASADO,
      avisarAtendente: true,
      motivoAviso: "atrasado",
      decorridoMinutos: 60,
    });
    // Insistência em agendado futuro e em vencido ainda normal: avisa.
    expect(
      agendado(AGORA + 60 * 60_000, { perguntasDemoraAnteriores: 1 }),
    ).toMatchObject({ faixa: "agendado", avisarAtendente: true, motivoAviso: "insistencia" });
    expect(
      agendado(AGORA - 10 * 60_000, { perguntasDemoraAnteriores: 1 }),
    ).toMatchObject({ faixa: "normal", avisarAtendente: true, motivoAviso: "insistencia" });
  });

  test("sem pedido: silêncio sem aviso, mesmo insistindo", () => {
    const semPedido: Array<PedidoDemoraFonte[]> = [
      [],
      [pedido({ telefone: "5586988887777" })],
      [pedido({ isArchived: true })],
      [pedido({ status: "pronto" })],
      [pedido({ telefone: "", semTelefone: true })],
      // Entregue fora da janela de 12h (12h + 1s da entrega).
      [
        pedido({
          status: "entregue",
          criadoEm: isoSegundosAtras(12 * 3600 + 1),
          statusAtualizadoEm: isoSegundosAtras(12 * 3600 + 1),
          entregueEm: isoSegundosAtras(12 * 3600 + 1),
        }),
      ],
    ];
    for (const pedidos of semPedido) {
      for (const ant of [0, 3]) {
        expect(
          decidirDemoraPedido({ ...base, perguntasDemoraAnteriores: ant, pedidos }),
        ).toMatchObject({
          acao: "silencio",
          faixa: "sem_pedido",
          texto: null,
          avisarAtendente: false,
          motivoAviso: null,
          pedidoId: null,
        });
      }
    }
  });

  test("saiu/entregue na janela exata de 12h; 1s depois é sem pedido", () => {
    for (const [status, faixa, motivo] of [
      ["saiu_entrega", "saiu", "insistencia_apos_saida"],
      ["entregue", "entregue", "insistencia_apos_entrega"],
    ] as const) {
      const naJanela = pedido({
        status,
        criadoEm: isoSegundosAtras(12 * 3600),
        statusAtualizadoEm: isoSegundosAtras(12 * 3600),
        entregueEm: status === "entregue" ? isoSegundosAtras(12 * 3600) : undefined,
      });
      // Robô não repete saída/entrega; só avisa se insistir.
      expect(decidirDemoraPedido({ ...base, pedidos: [naJanela] })).toMatchObject({
        acao: "silencio",
        faixa,
        texto: null,
        avisarAtendente: false,
      });
      expect(
        decidirDemoraPedido({ ...base, perguntasDemoraAnteriores: 1, pedidos: [naJanela] }),
      ).toMatchObject({ acao: "silencio", faixa, avisarAtendente: true, motivoAviso: motivo });

      const fora = pedido({
        status,
        criadoEm: isoSegundosAtras(12 * 3600 + 1),
        statusAtualizadoEm: isoSegundosAtras(12 * 3600 + 1),
        entregueEm: status === "entregue" ? isoSegundosAtras(12 * 3600 + 1) : undefined,
      });
      expect(decidirDemoraPedido({ ...base, pedidos: [fora] })).toMatchObject({
        acao: "silencio",
        faixa: "sem_pedido",
        avisarAtendente: false,
      });
    }
  });

  test("insistência por estado: quem avisa, quem fica quieto", () => {
    const casos: Array<{
      nome: string;
      pedidos: PedidoDemoraFonte[];
      ant0: object;
      ant1: object;
    }> = [
      {
        nome: "novo normal",
        pedidos: [pedido({ status: "novo", preparoIniciadoEm: undefined })],
        ant0: { acao: "responder", faixa: "normal", avisarAtendente: false },
        ant1: { acao: "responder", faixa: "normal", avisarAtendente: true, motivoAviso: "insistencia" },
      },
      {
        nome: "cozinha perto",
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })],
        ant0: { acao: "responder", faixa: "perto", avisarAtendente: false },
        ant1: { acao: "responder", faixa: "perto", avisarAtendente: true, motivoAviso: "insistencia" },
      },
      {
        nome: "cozinha atrasado",
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
        ant0: { acao: "responder", faixa: "atrasado", avisarAtendente: true, motivoAviso: "atrasado" },
        ant1: { acao: "responder", faixa: "atrasado", avisarAtendente: true, motivoAviso: "atrasado" },
      },
      {
        nome: "cancelado",
        pedidos: [pedido({ status: "cancelado" })],
        ant0: { acao: "silencio", faixa: "cancelado", avisarAtendente: true, motivoAviso: "pedido_cancelado" },
        ant1: { acao: "silencio", faixa: "cancelado", avisarAtendente: true, motivoAviso: "pedido_cancelado" },
      },
    ];
    for (const c of casos) {
      expect(decidirDemoraPedido({ ...base, pedidos: c.pedidos }), c.nome).toMatchObject(c.ant0);
      expect(
        decidirDemoraPedido({ ...base, perguntasDemoraAnteriores: 1, pedidos: c.pedidos }),
        `${c.nome} insistindo`,
      ).toMatchObject(c.ant1);
    }
    // Atendente assumiu e não-pergunta vencem até atrasado + insistência.
    expect(
      decidirDemoraPedido({
        ...base,
        atendenteAssumiu: true,
        perguntasDemoraAnteriores: 5,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      }),
    ).toMatchObject({ acao: "silencio", faixa: "atendente_assumiu", avisarAtendente: false });
    expect(
      decidirDemoraPedido({
        ...base,
        mensagem: "oi, boa noite",
        perguntasDemoraAnteriores: 5,
        pedidos: [pedido({ preparoIniciadoEm: isoMinutosAtras(90) })],
      }),
    ).toMatchObject({ acao: "silencio", faixa: "nao_e_pergunta", avisarAtendente: false });
  });

  test("relógio/margem inválidos nunca viram 'dentro do tempo' sem medir", () => {
    // agoraMs NaN cai no relógio real: pedido criado agora é normal com
    // decorrido finito (antes: decorrido NaN classificado normal).
    const agoraReal = Date.now();
    const d = decidirDemoraPedido({
      ...base,
      agoraMs: Number.NaN,
      pedidos: [
        pedido({
          id: String(agoraReal),
          criadoEm: new Date(agoraReal).toISOString(),
          preparoIniciadoEm: new Date(agoraReal).toISOString(),
        }),
      ],
    });
    expect(Number.isFinite(d.decorridoMinutos)).toBe(true);
    expect(d.faixa).toBe("normal");
    // Classificação direta sem medida não acalma: é atrasado (avisa).
    expect(classificarFaixaDemora(Number.NaN, { minMinutos: 40, maxMinutos: 60 })).toBe("atrasado");
    // Margem NaN usa o padrão (10); margem negativa é margem zero.
    expect(classificarFaixaDemora(45, { minMinutos: 50, maxMinutos: 50 }, Number.NaN)).toBe("perto");
    expect(classificarFaixaDemora(49, { minMinutos: 50, maxMinutos: 50 }, -10)).toBe("normal");
    expect(classificarFaixaDemora(50, { minMinutos: 50, maxMinutos: 50 }, -10)).toBe("perto");
    // Fração de minuto classifica pelo valor real, não truncado.
    expect(classificarFaixaDemora(60 + 1 / 60, { minMinutos: 40, maxMinutos: 60 })).toBe("atrasado");
    expect(classificarFaixaDemora(40 - 1 / 60, { minMinutos: 40, maxMinutos: 60 })).toBe("normal");
  });
});

describe("correções da reauditoria final (A-E, negação/condicional e slots)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  // Referência da sonda: em_preparo há 50 min, prometido 40-60 (perto).
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];

  test("A. negação do núcleo sem pergunta não responde (elogio)", () => {
    for (const msg of [
      "não tá demorando",
      "não está demorando não",
      "não demorou",
      "não demorou nada",
      "não tá atrasado",
      "não está atrasada",
      "não foi demorado",
      "nem demorou",
      "tá demorando não",
      "não demorou, chegou rapidinho",
      "não tá demorando não, tá ótimo",
      // variantes da mesma construção
      "demorou nada",
      "não demorou muito",
      "nem tá demorando",
      "meu pedido não tá atrasado",
      "não está nada atrasada",
      "atrasado não tá",
      "nunca demorou",
      "não atrasou nada",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      expect(
        decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
        msg,
      ).toMatchObject({
        acao: "silencio",
        faixa: "nao_e_pergunta",
        avisarAtendente: false,
      });
    }
    // escapes que têm que seguir pergunta/reclamação
    for (const msg of [
      "não chegou ainda",
      "ainda não saiu",
      "não quero demora, mas tá demorando",
      "não tá demorando, mas cadê meu pedido?",
      "nem demorou, mas quanto falta?",
      "não demorou, mas ainda não chegou",
      "tá atrasado meu pedido",
      "por que tá demorando?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    expect(
      decidirDemoraPedido({
        ...base,
        mensagem: "não chegou ainda",
        pedidos: perto50(),
      }),
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  });

  test("B. condicional 'se demorar' sem pergunta não responde", () => {
    for (const msg of [
      "se demorar eu cancelo",
      "se demorar muito me avisa",
      "se demorar mais eu desisto",
      "se for demorar me fala",
      "se atrasar me chama",
      "caso demore, me avisa",
      // variantes da mesma construção
      "se demorar mais um pouco eu desisto",
      "se estiver demorando me avisa",
      "se tiver atrasado me avisa",
      "me avisa se demorar",
      "se demorar demais eu cancelo",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
      expect(
        decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
        msg,
      ).toMatchObject({
        acao: "silencio",
        faixa: "nao_e_pergunta",
        avisarAtendente: false,
      });
    }
    // escape separado e pergunta indireta seguem pergunta
    for (const msg of [
      "se demorar eu cancelo, tá demorando já",
      "se demorar muito me avisa, quanto falta?",
      "sabe se vai demorar?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
    }
    expect(
      decidirDemoraPedido({
        ...base,
        mensagem: "se demorar eu cancelo, tá demorando já",
        pedidos: perto50(),
      }),
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  });

  test("C. 'quanto tempo ainda pra…' responde", () => {
    for (const msg of [
      "quanto tempo ainda pra chegar?",
      "quanto tempo ainda pra sair?",
      "quanto tempo ainda pra ficar pronta?",
      "quanto tempo ainda até chegar?",
      "quanto tempo ainda pra minha pizza ficar pronta?",
      // variantes/paralelos que já valiam
      "quanto tempo ainda para sair?",
      "quanto tempo ainda até ficar pronta?",
      "quantos minutos ainda pra chegar?",
      "quanto ainda falta pra chegar?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      expect(
        decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
        msg,
      ).toMatchObject({ acao: "responder", faixa: "perto" });
    }
    // horário da loja com o mesmo slot segue não sendo demora
    for (const msg of [
      "quanto tempo ainda pra fechar?",
      "quanto tempo ainda pra loja abrir?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });

  test("D. 'vocês entregam/mandam' conjugado responde", () => {
    for (const msg of [
      "quando vocês entregam?",
      "que horas vocês entregam?",
      "quando vocês mandam?",
      "que horas vocês mandam meu pedido?",
      "vocês entregam quando?",
      "vocês mandam que horas?",
      "quando vcs entregam meu pedido?",
      "quando vocês mandam meu pedido?",
      // variantes da mesma construção
      "quando vocês vão entregar?",
      "vocês vão mandar quando?",
      "quando entregam meu pedido?",
      "mandam que horas?",
      "vocês entregam meu pedido quando?",
      "vocês entregam na loja quando?",
    ]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(true);
      expect(
        decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
        msg,
      ).toMatchObject({ acao: "responder", faixa: "perto" });
    }
    for (const msg of ["quando vocês fecham?", "que horas vocês abrem?"]) {
      expect(detectarPerguntaDemora(msg), msg).toBe(false);
    }
  });

  test("E. janela NaN cai no padrão 12h; fuso NaN só com horarioInicio é sem cronômetro", () => {
    const entregue48h = pedido({
      id: "entregue-48h",
      status: "entregue",
      criadoEm: isoMinutosAtras(48 * 60),
      preparoIniciadoEm: undefined,
      statusAtualizadoEm: isoMinutosAtras(48 * 60),
      entregueEm: isoMinutosAtras(48 * 60),
    });
    for (const janela of [Number.NaN, Number.POSITIVE_INFINITY]) {
      // Não ressuscita entregue de 48h, nem com insistência.
      expect(
        decidirDemoraPedido({
          ...base,
          pedidos: [entregue48h],
          perguntasDemoraAnteriores: 1,
          janelaPedidoFinalizadoHoras: janela,
        }),
        `janela ${janela}`,
      ).toMatchObject({
        acao: "silencio",
        faixa: "sem_pedido",
        avisarAtendente: false,
        motivoAviso: null,
        pedidoId: null,
      });
      expect(
        selecionarPedidoDemora([entregue48h], FONE, AGORA, {
          janelaPedidoFinalizadoHoras: janela,
        }),
      ).toBeNull();
    }
    // Dentro do padrão 12h, janela NaN ainda reconhece o entregue recente.
    const entregue1h = pedido({
      id: "entregue-1h",
      status: "entregue",
      criadoEm: isoMinutosAtras(90),
      preparoIniciadoEm: undefined,
      statusAtualizadoEm: isoMinutosAtras(60),
      entregueEm: isoMinutosAtras(60),
    });
    expect(
      decidirDemoraPedido({
        ...base,
        pedidos: [entregue1h],
        perguntasDemoraAnteriores: 1,
        janelaPedidoFinalizadoHoras: Number.NaN,
      }),
    ).toMatchObject({
      acao: "silencio",
      faixa: "entregue",
      avisarAtendente: true,
      motivoAviso: "insistencia_apos_entrega",
    });

    // Só horarioInicio "21:00" (agora 22:00 Fortaleza) e fuso ilegível:
    // sem medir, silêncio + aviso, nunca responder/atrasado.
    const soHorarioInicio = pedido({
      id: "so-horario-inicio",
      criadoEm: undefined,
      preparoIniciadoEm: undefined,
      statusAtualizadoEm: undefined,
      horario: undefined,
      horarioInicio: "21:00",
    });
    for (const fuso of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(
        decidirDemoraPedido({
          ...base,
          pedidos: [soHorarioInicio],
          deslocamentoFusoMinutos: fuso,
        }),
        `fuso ${fuso}`,
      ).toMatchObject({
        acao: "silencio",
        faixa: "sem_cronometro",
        texto: null,
        avisarAtendente: true,
        motivoAviso: "sem_cronometro",
      });
    }
    // Mesmo pedido com fuso padrão mede 60 min (perto); fonte ISO com
    // fuso NaN também mede, pois não depende do fuso.
    expect(
      decidirDemoraPedido({ ...base, pedidos: [soHorarioInicio] }),
    ).toMatchObject({ acao: "responder", faixa: "perto", decorridoMinutos: 60 });
    expect(
      decidirDemoraPedido({
        ...base,
        pedidos: perto50(),
        deslocamentoFusoMinutos: Number.NaN,
      }),
    ).toMatchObject({ acao: "responder", faixa: "perto", decorridoMinutos: 50 });
  });
});

describe("correções da reauditoria final 2 (A-D, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  // Referência da sonda: em_preparo há 50 min, prometido 40-60 (perto).
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A. negação com substantivo/intensificador não responde; escape segue", () => {
    for (const msg of [
      // frases da reauditoria final 2 + controles que já valiam
      "não houve demora",
      "não teve demora",
      "não tá nem um pouco demorando",
      "não houve demora nenhuma",
      "não teve atraso nenhum",
      "não tá demorando nem um pouco",
      // variantes da mesma construção (slot generalizado)
      "não houve atraso",
      "nem houve demora",
      "nunca teve demora",
      "não teve nenhuma demora",
      "não houve nenhuma demora",
      "não está nem um pouco demorando",
      "não tá nem um pouquinho atrasado",
      "não estava nem um pouco demorando",
      "tá nem um pouco demorando",
      "demorando nem um pouco",
      "não vai demorar",
      "não vai demorar muito",
    ]) {
      silencio(msg);
    }
    // escapes separados seguem pergunta/reclamação
    for (const msg of [
      "não, tá demorando demais",
      "não tá atrasado, mas ainda não chegou",
      "não houve demora, mas tá demorando",
      "não tá nem um pouco demorando, mas cadê meu pedido?",
      "não vai demorar, mas cadê meu pedido?",
      "não houve demora nenhuma, mas ainda não chegou",
      "houve demora?",
      "teve demora?",
    ]) {
      responde(msg);
    }
  });

  test("B. condicional com sujeito não responde; indireta responde", () => {
    for (const msg of [
      // frases da reauditoria final 2 + controle que já valia
      "se meu pedido demorar eu cancelo",
      "se a pizza demorar me avisa",
      "se o motoboy demorar me avisa",
      "se minha pizza for demorar eu cancelo",
      "quando demorar me avisa",
      "se meu pedido estiver atrasado me avisa",
      "se a pizza estiver demorando me avisa",
      "se demorar meu pedido eu cancelo",
      // variantes da mesma construção (slot do sujeito)
      "se a entrega atrasar me avisa",
      "se o entregador demorar me avisa",
      "se vocês demorarem eu cancelo",
      "se ele demorar me avisa",
      "caso meu pedido demore me avisa",
      "se minha entrega estiver atrasada me avisa",
      "quando meu pedido demorar me avisa",
      "quando a pizza demorar eu cancelo",
      "quando demorar, me avisa",
      "quando demorar muito eu desisto",
      "me avisa se meu pedido demorar",
      // subjuntivo de hipótese com verbo de informar segue condicional
      "me avisa se demorar",
      "me fala se demorar",
      "me conta se demorar",
      "não queria saber se vai demorar",
      "queria saber o preço, se demorar eu cancelo",
    ]) {
      silencio(msg);
    }
    // indireta e escape separado seguem pergunta
    for (const msg of [
      "queria saber se vai demorar",
      "me diz se vai demorar",
      "consegue ver se tá demorando?",
      "queria saber se tá demorando",
      "me conta se vai demorar",
      "sabe se vai demorar?",
      "se demorar eu cancelo, tá demorando já",
      // variantes da indireta (sujeito/auxiliar no slot)
      "queria saber se meu pedido vai demorar",
      "me diz se a pizza tá demorando",
      "consegue ver se o motoboy tá demorando?",
      "quero saber se vai demorar",
      "pode ver se tá demorando?",
      "me fala se vai demorar",
      "me avisa se vai demorar",
      "sabe se meu pedido vai demorar?",
      "queria saber se não tá demorando",
      "quando vai demorar?",
      "se meu pedido demorar, tá demorando já",
      "quando demorar me avisa, mas tá demorando já",
    ]) {
      responde(msg);
    }
  });

  test("C. 'quanto tempo ainda até + sujeito' responde; guarda da loja segue", () => {
    for (const msg of [
      // frases da reauditoria final 2 + paralelos que já valiam
      "quanto tempo ainda até vocês entregarem?",
      "quanto tempo ainda até o motoboy chegar?",
      "quanto tempo ainda até minha pizza ficar pronta?",
      "quanto tempo ainda, pra chegar?",
      "quanto tempo até minha pizza ficar pronta?",
      "quanto tempo ainda até ela chegar?",
      "quanto tempo ainda pra minha pizza ficar pronta?",
      "quanto tempo ainda até sair meu pedido?",
      // variantes da mesma construção
      "quanto tempo ainda até vocês mandarem?",
      "quanto tempo ainda até meu pedido sair?",
      "quanto tempo ainda até a entrega chegar?",
      "quantos minutos ainda até minha pizza ficar pronta?",
      "quantos minutos até o motoboy chegar?",
      "quanto tempo ainda, pra sair?",
      "quanto tempo, ainda pra chegar?",
      "quanto tempo ainda até ele chegar?",
      "quanto tempo até vocês entregarem?",
      "quanto tempo ainda até vocês entregarem? a loja fecha que horas?",
    ]) {
      responde(msg);
    }
    // horário da loja com o mesmo slot segue não sendo demora
    for (const msg of [
      "quanto tempo ainda pra fechar?",
      "quanto tempo ainda até fechar?",
      "quanto tempo ainda até vocês fecharem?",
      "quanto tempo ainda até a loja fechar?",
      "quanto tempo ainda pra loja fechar?",
      "quanto tempo ainda, pra fechar?",
      "quantos minutos ainda até fechar?",
    ]) {
      silencio(msg);
    }
  });

  test("D. 'quando vão entregar'/'quando é que vocês entregam' responde; loja segue", () => {
    for (const msg of [
      // frases da reauditoria final 2 + paralelos que já valiam
      "quando vão entregar?",
      "que horas vão mandar?",
      "quando é que vocês entregam?",
      "que horas é que vocês mandam?",
      "vocês entregam pra mim meu pedido quando?",
      "quando vão mandar meu pedido?",
      "quando é que entregam?",
      "quando entregam?",
      "vocês vão entregar quando?",
      "vão mandar que horas?",
      "vocês entregam meu pedido pra mim quando?",
      // variantes da mesma construção
      "quando vão trazer?",
      "que horas vão enviar meu pedido?",
      "quando é que vocês mandam?",
      "que horas é que entregam?",
      "quando é que vão entregar?",
      "vocês mandam pra mim meu pedido que horas?",
      "vão entregar pra mim meu pedido quando?",
      "entregam pra gente a pizza quando?",
      "vocês entregam aqui meu pedido quando?",
      "quando vão entregar? vocês fecham que horas?",
      "quando é que vocês entregam? a loja fecha que horas?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      "quando vocês fecham?",
      "quando é que vocês fecham?",
      "que horas é que vocês abrem?",
      "quando vão fechar?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 3 (A-D, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  // Referência da sonda: em_preparo há 50 min, prometido 40-60 (perto).
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A. ordem invertida não responde; 'houve atraso?' responde", () => {
    for (const msg of [
      // frase da reauditoria final 3 + controle que já valia
      "demora não houve",
      "não houve atraso",
      // variantes da mesma construção (ordem invertida)
      "atraso não houve",
      "demora não teve",
      "atraso não teve",
      "muita demora não houve",
      "demora nenhuma não houve",
      "atraso nenhum não teve",
      // negação/instrução de atrasar, paralelo a demorar
      "não vai atrasar",
      "nem vai atrasar",
      "não tá atrasando",
      "sem atrasar por favor",
      "não atrasa pra mandar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // frase da reauditoria final 3 + paralelos que já valiam
      "houve atraso?",
      "houve demora?",
      "teve demora?",
      // variantes da mesma construção
      "teve atraso?",
      "houve muito atraso?",
      "teve algum atraso?",
      "tem atraso?",
      "há atraso?",
      "vai atrasar?",
      "tá atrasando",
      "atrasou muito",
      // escapes separados seguem pergunta/reclamação
      "demora não houve, mas tá demorando",
      "atraso não houve, mas cadê meu pedido?",
      "houve atraso? vocês fecham que horas?",
    ]) {
      responde(msg);
    }
  });

  test("B. condicional com demonstrativo/nome de pedido não responde; indireta responde", () => {
    for (const msg of [
      // frases da reauditoria final 3 + controles que já valiam
      "se esse pedido demorar eu cancelo",
      "se meu lanche demorar eu cancelo",
      "quando esse pedido demorar me avisa",
      "nem queria saber se vai demorar",
      "não quero saber se vai demorar",
      "me avisa se demorar",
      "me fala se atrasar",
      // variantes da mesma construção (sujeito/indireta negada)
      "se essa pizza demorar me avisa",
      "se minha encomenda demorar eu cancelo",
      "se esse lanche atrasar me avisa",
      "quando meu lanche demorar me avisa",
      "se as pizzas demorarem eu cancelo",
      "quando as pizzas demorarem me avisa",
      "se a comida demorar eu cancelo",
      "nem quero saber se vai demorar",
      "nem queria saber se vai atrasar",
      "não queria saber se vai atrasar",
      "não dá pra saber se vai demorar",
      "nem dá pra saber se vai demorar",
      "não sei se vai demorar",
      // subjuntivo de hipótese com verbo de informar segue condicional
      "me confirma se atrasar",
      "me responde se demorar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // frases da reauditoria final 3 (indireta)
      "dá pra saber se vai demorar?",
      "tem como saber se vai demorar?",
      "me confirma se vai demorar",
      "me responde se vai demorar",
      "pode me confirmar se tá demorando?",
      "queria saber se vai atrasar",
      "me diz se vai atrasar",
      "sabe se vai atrasar?",
      "queria saber se meu pedido vai atrasar",
      // variantes da indireta (prefixo/verbo/sujeito no slot)
      "dá pra saber se tá demorando?",
      "tem como saber se vai atrasar?",
      "me confirma se tá demorando",
      "me responde se tá atrasado",
      "pode me confirmar se vai atrasar?",
      "queria saber se esse pedido vai atrasar",
      "me diz se meu lanche vai demorar",
      "sabe se esse pedido vai demorar?",
      "consegue me confirmar se vai demorar?",
      "pode me responder se vai demorar?",
      "queria confirmar se vai demorar",
      "dá pra me dizer se vai demorar?",
      "tem como me confirmar se tá demorando?",
      "queria saber se as pizzas vão atrasar",
      // escapes separados seguem pergunta (inclusive guarda da loja)
      "se esse pedido demorar eu cancelo, tá demorando já",
      "nem queria saber se vai demorar, mas tá demorando já",
      "me confirma se vai demorar, vocês fecham que horas?",
    ]) {
      responde(msg);
    }
    // indireta ligada a abrir/fechar a loja segue não sendo demora
    silencio("me confirma se vai demorar pra fechar");
    silencio("queria saber se a loja vai demorar pra abrir");
  });

  test("C. 'quanto tempo ainda até + sujeito' com demonstrativo/infinitivo pessoal responde; guarda segue", () => {
    for (const msg of [
      // frases da reauditoria final 3
      "quanto tempo ainda até esse pedido sair?",
      "quanto tempo ainda até meu lanche ficar pronto?",
      "quanto tempo ainda até eles saírem pra entrega?",
      "quanto tempo ainda até eles chegarem aqui?",
      "quanto tempo ainda até as pizzas ficarem prontas?",
      // variantes da mesma construção
      "quantos minutos ainda até esse pedido sair?",
      "quanto tempo até eles chegarem aqui?",
      "quanto tempo ainda até essa pizza ficar pronta?",
      "quanto tempo ainda até eles virem?",
      "quanto tempo ainda até as pizzas estarem prontas?",
      "quanto tempo ainda até meus lanches ficarem prontos?",
      "quanto tempo ainda até vocês chegarem?",
      "quantos minutos ainda até eles saírem pra entrega?",
      // escape com palavra da loja segue pergunta
      "quanto tempo ainda até esse pedido sair da loja?",
      "quanto tempo ainda até meu lanche ficar pronto na loja?",
      "quanto tempo ainda até eles chegarem na loja?",
    ]) {
      responde(msg);
    }
    // horário da loja com o mesmo slot segue não sendo demora
    for (const msg of [
      "quanto tempo ainda até vocês fecharem?",
      "quanto tempo ainda até vocês abrirem?",
      "quanto tempo ainda pra vocês fecharem?",
      "quanto tempo ainda até a loja fechar?",
      "quantos minutos ainda até vocês fecharem?",
    ]) {
      silencio(msg);
    }
  });

  test("D. 'quando mesmo vocês entregam'/'quando irão entregar' responde; loja segue", () => {
    for (const msg of [
      // frases da reauditoria final 3
      "quando mesmo vocês entregam?",
      "quando mesmo vão entregar?",
      "que horas mesmo vocês mandam?",
      "vocês entregam mesmo quando?",
      "quando irão entregar?",
      "vocês irão entregar quando?",
      // variantes da mesma construção (mesmo/irão nas duas ordens)
      "que horas mesmo vão mandar?",
      "quando mesmo vocês vão entregar?",
      "vocês mandam mesmo que horas?",
      "mandam mesmo quando?",
      "quando irão mandar?",
      "que horas irão entregar?",
      "vocês irão mandar meu pedido quando?",
      "irão entregar quando?",
      "quando vocês irão entregar?",
      "quando vocês mesmo entregam?",
      "vocês mesmo entregam quando?",
      "vocês entregam mesmo meu pedido quando?",
      "vocês entregam meu pedido mesmo quando?",
      "quando mesmo sai meu pedido?",
      "que horas mesmo chega?",
      "sai mesmo quando?",
      "chega mesmo que horas?",
      "quando vão sair pra entrega?",
      "quando irão sair pra entrega?",
      "quando meu pedido irá chegar?",
      // escapes separados seguem pergunta (guarda da loja)
      "quando mesmo vocês entregam? vocês fecham que horas?",
      "quando irão entregar? a loja fecha que horas?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // frases da reauditoria final 3 + controle que já valia
      "quando mesmo vocês fecham?",
      "quando irão fechar?",
      "que horas mesmo vocês abrem?",
      "quando vocês fecham?",
      "que horas mesmo vocês fecham?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 4 (A-D, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  // Referência da sonda: em_preparo há 50 min, prometido 40-60 (perto).
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A. auxiliar plural na negação não responde; 'houve atrasos?' responde", () => {
    for (const msg of [
      // frases da reauditoria final 4
      "não estão demorando",
      "não estão atrasando",
      "não estavam demorando",
      "não estavam atrasando",
      "eles não estão demorando",
      "vocês não estão atrasando",
      // variantes da mesma construção (auxiliar/particípio/substantivo plural)
      "não estão atrasados",
      "não estavam atrasadas",
      "nem estão demorando",
      "vocês não estavam demorando nada",
      "eles não estavam atrasando",
      "não estão nem um pouco demorando",
      "estão demorando não",
      "não houve atrasos",
      "não teve demoras",
      "atrasos não houve",
      "demoras não teve",
      "muitos atrasos não houve",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // frases da reauditoria final 4 + controle que já valia
      "houve atrasos?",
      "teve atrasos na entrega?",
      "houve atraso?",
      // variantes da mesma construção (plural)
      "houve demoras?",
      "teve muitos atrasos?",
      "há atrasos?",
      "tem demoras?",
      // escapes separados seguem pergunta/reclamação
      "não estão demorando, mas cadê meu pedido?",
      "não estão demorando, mas tá atrasando",
      "não estavam atrasando, mas tá demorando já",
      "não houve atrasos, mas tá demorando",
      "houve atrasos? vocês fecham que horas?",
    ]) {
      responde(msg);
    }
  });

  test("B. 'ainda' na condicional e indireta negada plural não respondem; indireta vizinha responde", () => {
    for (const msg of [
      // frases da reauditoria final 4 (condicional com "ainda")
      "se esse pedido ainda demorar eu cancelo",
      "se ainda demorar eu cancelo",
      "quando esse pedido ainda demorar me avisa",
      "me avisa se esse pedido ainda demorar",
      // frases da reauditoria final 4 (indireta negada com "estão")
      "nem queria saber se vocês estão demorando",
      "não quero saber se estão demorando",
      // variantes da mesma construção
      "se meu lanche ainda atrasar eu cancelo",
      "caso ainda demore me avisa",
      "se ainda vai demorar eu cancelo",
      "se esse pedido aí demorar eu cancelo",
      "quando ainda demorar me avisa",
      "me avisa se ainda demorar",
      "me confirma se esse pedido ainda demorar",
      "me diz aí se demorar",
      "me confirma aí se atrasar",
      "nem queria saber se estão atrasando",
      "não quero saber se vocês estavam demorando",
      "nem queria só saber se vai demorar",
      "não dá pra confirmar se vai demorar",
      "nem tem como responder se vai atrasar",
      // controles que já valiam
      "me avisa se demorar",
      "me fala se atrasar",
      "me confirma se demorar",
      "nem queria saber se vai demorar",
      "não queria saber se vai demorar",
      // indireta ligada a abrir/fechar a loja segue não sendo demora
      "me diz aí se vai demorar pra fechar",
      "queria só saber se vai demorar pra fechar",
      "dá pra confirmar se vai demorar pra fechar?",
      "tem como confirmar se vai demorar pra fechar?",
      "me confirma aí se vai atrasar pra fechar",
      "quero só saber se vai atrasar pra fechar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // frases da reauditoria final 4 (indireta vizinha)
      "dá pra confirmar se vai demorar?",
      "tem como confirmar se vai atrasar?",
      "dá pra responder se vai demorar?",
      "queria só saber se vai demorar",
      "quero só saber se vai atrasar",
      "me diz aí se vai demorar",
      "me confirma aí se vai atrasar",
      "me diz aí se vai demorar, vocês fecham que horas?",
      // controle que já valia
      "queria saber se vocês estão demorando",
      // variantes da mesma construção (só/aí/confirmar/responder/plural)
      "tem como responder se vai demorar?",
      "dá pra confirmar se tá demorando?",
      "tem como confirmar se estão demorando?",
      "dá pra responder aí se vai demorar?",
      "quer só saber se vai demorar",
      "preciso só saber se vai atrasar",
      "gostaria só de saber se vai demorar",
      "queria só confirmar se vai demorar",
      "me responde aí se vai demorar",
      "me fala aí se vai atrasar",
      "me diz só se vai demorar",
      "me diz aí se estão demorando",
      "queria saber se ainda vai demorar",
      "queria saber se esse pedido ainda vai demorar",
      "me diz se ainda vai demorar",
      "queria só saber se vocês estão demorando",
      // escapes separados seguem pergunta (inclusive guarda da loja)
      "se ainda demorar eu cancelo, cadê meu pedido?",
      "se esse pedido ainda demorar eu cancelo, tá demorando já",
      "nem queria saber se estão demorando, mas tá demorando já",
      "não quero saber se estão demorando, mas cadê meu pedido?",
      "dá pra confirmar se vai demorar, vocês fecham que horas?",
      "queria só saber se vai demorar, vocês fecham que horas?",
    ]) {
      responde(msg);
    }
  });

  test("C. 'quanto tempo ainda até + sujeito' com passiva/'aí' responde; guarda segue", () => {
    for (const msg of [
      // frases da reauditoria final 4
      "quanto tempo ainda até meu pedido ser entregue?",
      "quanto tempo ainda até a pizza ser entregue?",
      "quanto tempo ainda até esse pedido aí sair?",
      // escape com palavra da loja segue pergunta
      "quanto tempo ainda até meu pedido ser entregue na loja?",
      // variantes da mesma construção (passiva/aí/quantos minutos)
      "quantos minutos ainda até meu pedido ser entregue?",
      "quanto tempo ainda até meu lanche ser entregue?",
      "quanto tempo ainda até as pizzas serem entregues?",
      "quanto tempo ainda até a pizza aí ser entregue?",
      "quanto tempo ainda até meu pedido aí ficar pronto?",
      "quanto tempo ainda até eles aí saírem?",
      "quanto tempo ainda até ser entregue na loja?",
      "quanto tempo ainda até esse pedido aí sair da loja?",
      "quanto tempo ainda até vocês levarem meu pedido?",
    ]) {
      responde(msg);
    }
    // horário da loja com o mesmo slot segue não sendo demora
    for (const msg of [
      "quanto tempo ainda até eles fecharem?",
      "quanto tempo ainda até a pizzaria abrir?",
      "quanto tempo ainda até vocês fecharem a loja?",
      "quantos minutos ainda até vocês abrirem?",
      "quanto tempo ainda até vocês levarem pra fechar?",
    ]) {
      silencio(msg);
    }
  });

  test("D. 'vão mesmo entregar'/'mesmo é que'/'levam' responde; loja segue", () => {
    for (const msg of [
      // frases da reauditoria final 4
      "quando vocês vão mesmo entregar?",
      "vocês vão mesmo entregar quando?",
      "quando irão mesmo mandar?",
      "quando mesmo é que vocês entregam?",
      "quando vocês levam meu pedido?",
      "quando vão levar meu pedido?",
      "quando mesmo vocês levam?",
      // escape separado segue pergunta (guarda da loja)
      "quando vão mesmo entregar? vocês fecham que horas?",
      // variantes da mesma construção (mesmo/é que/levar nas duas ordens)
      "que horas vocês vão mesmo mandar?",
      "quando irão mesmo entregar?",
      "vocês irão mesmo mandar quando?",
      "que horas mesmo é que vocês mandam?",
      "quando mesmo é que vão entregar?",
      "quando mesmo é que vocês levam?",
      "vocês levam meu pedido quando?",
      "levam quando?",
      "que horas vocês levam?",
      "quando vão mesmo levar meu pedido?",
      "vocês vão mesmo levar quando?",
      "quando vocês levam? vocês fecham que horas?",
      "quando mesmo é que vocês entregam? vocês fecham que horas?",
      "quando vão mesmo sair pra entrega?",
      "quando mesmo é que sai meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // frases da reauditoria final 4 (guarda da loja)
      "quando irão abrir?",
      "vocês irão fechar quando?",
      "vocês mesmo fecham quando?",
      "quando mesmo vocês vão fechar?",
      "quanto tempo vocês levam pra fechar?",
      // variantes da guarda no mesmo slot
      "quando vocês vão mesmo fechar?",
      "quando mesmo é que vocês fecham?",
      "que horas mesmo é que vocês abrem?",
      "quando vocês levam pra fechar?",
      "vocês levam pra fechar quando?",
      "quando vão mesmo levar pra fechar?",
      "quando mesmo vocês levam pra fechar?",
      "quanto tempo vocês levam pra abrir?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 5 (A'-C', slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  // Referência da sonda: em_preparo há 50 min, prometido 40-60 (perto).
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A'. existencial houveram/tiveram/havendo/vai haver/haverá/havia responde; negado não", () => {
    for (const msg of [
      // frases da reauditoria final 5
      "houveram atrasos?",
      "houveram demoras?",
      "houveram atrasos na entrega?",
      "tiveram atrasos?",
      "tiveram demoras?",
      "está havendo atraso?",
      "tá havendo atraso?",
      "estava havendo atraso?",
      "estão havendo atrasos?",
      "vai haver atraso?",
      "haverá atraso?",
      "havia atraso?",
      // controle que já valia
      "tá havendo demora?",
      // variantes da mesma construção (plural/futuro/gerúndio/quantificador)
      "houveram muitos atrasos?",
      "tiveram muitas demoras?",
      "tá havendo atrasos?",
      "estão havendo demoras?",
      "tavam havendo atrasos?",
      "estavam havendo demoras?",
      "vai haver demoras?",
      "vão haver atrasos?",
      "irá haver atraso?",
      "haverá demoras?",
      "havia demoras?",
      "haviam atrasos?",
      "tá tendo atraso?",
      "estão tendo atrasos?",
      "vai ter atraso?",
      "terá atraso?",
      "tinha atraso?",
      "vai haver ainda atraso?",
      "está ainda havendo atraso?",
      "houveram ainda atrasos?",
      // escapes separados seguem pergunta (inclusive guarda da loja)
      "houveram atrasos? vocês fecham que horas?",
      "vai haver atraso? vocês fecham que horas?",
      "não houveram atrasos, mas tá demorando",
      "não está havendo atraso, mas cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // negado da reauditoria final 5 (já passava, tem que seguir)
      "não houveram atrasos",
      "atrasos não houveram",
      "atrasos não tiveram",
      "não está havendo atraso",
      "não estão havendo atrasos",
      // variantes negadas da mesma construção
      "não tiveram demoras",
      "demoras não tiveram",
      "nem houveram atrasos",
      "não tá havendo atraso",
      "não estava havendo atraso",
      "não vai haver atraso",
      "atrasos não vão haver",
      "não haverá atraso",
      "não havia atraso",
      "atraso não havia",
      "não tá tendo atraso",
      "não vai ter atraso",
      "não haverá nenhuma demora",
      "não houveram nenhuma demora",
      "não vai haver ainda atraso",
      "não está ainda havendo atraso",
    ]) {
      silencio(msg);
    }
  });

  test("B'. condicional com 'forem' não responde; escape segue", () => {
    for (const msg of [
      // frases da reauditoria final 5
      "se forem demorar eu cancelo",
      "se forem atrasar eu cancelo",
      "se ainda forem demorar eu cancelo",
      "se ainda forem atrasar eu cancelo",
      "quando ainda forem demorar me avisa",
      "me avisa se ainda forem demorar",
      "caso ainda forem demorar me avisa",
      // variantes da mesma construção (sujeito/caso/quando/me avisa)
      "se vocês forem demorar eu cancelo",
      "se vocês ainda forem atrasar eu cancelo",
      "caso forem atrasar me avisa",
      "quando forem demorar me avisa",
      "quando forem atrasar me avisa",
      "me avisa se forem demorar",
      "me avisa se forem atrasar",
      "me fala se ainda forem atrasar",
      "se esse pedido forem demorar eu cancelo",
      // indireta negada com o mesmo auxiliar plural
      "nem queria saber se forem demorar",
      "não quero saber se forem atrasar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // escapes separados da reauditoria final 5 seguem pergunta
      "se forem demorar eu cancelo, cadê meu pedido?",
      "se forem demorar eu cancelo, tá demorando já",
      "se ainda forem atrasar eu cancelo, mas tá atrasando",
      // indireta positiva com o mesmo auxiliar plural responde
      "queria saber se forem demorar",
      "queria saber se vocês forem atrasar",
      "dá pra confirmar se forem demorar?",
    ]) {
      responde(msg);
    }
  });

  test("C'. passiva dos verbos fechados no 'até' responde; guarda da loja segue", () => {
    for (const msg of [
      // frases da reauditoria final 5
      "quanto tempo ainda até meu pedido ser enviado?",
      "quanto tempo ainda até meu pedido ser mandado?",
      "quanto tempo ainda até meu pedido ser levado?",
      "quanto tempo ainda até meu pedido ser trazido?",
      "quanto tempo ainda até minha pizza ser enviada?",
      "quanto tempo ainda até as pizzas serem enviadas?",
      "quantos minutos ainda até meu pedido ser enviado?",
      // escape com palavra da loja segue pergunta
      "quanto tempo ainda até meu pedido ser enviado na loja?",
      // variantes da mesma construção (particípio/gênero/plural/aí)
      "quanto tempo ainda até minha pizza ser mandada?",
      "quanto tempo ainda até minha pizza ser levada?",
      "quanto tempo ainda até minha pizza ser trazida?",
      "quanto tempo ainda até as pizzas serem mandadas?",
      "quanto tempo ainda até as pizzas serem levadas?",
      "quanto tempo ainda até as pizzas serem trazidas?",
      "quanto tempo ainda até os pedidos serem enviados?",
      "quanto tempo ainda até meu lanche ser enviado?",
      "quanto tempo ainda até esse pedido aí ser mandado?",
      "quantos minutos ainda até minha pizza ser enviada?",
      "quanto tempo até meu pedido ser enviado?",
      "quanto tempo ainda até ser enviado na loja?",
      "quanto tempo ainda até serem enviadas na loja?",
      "quanto tempo ainda até meu pedido ainda ser enviado?",
      "quanto tempo ainda até meu pedido ser ainda enviado?",
      "quanto tempo ainda até esse pedido aí ainda ser mandado?",
    ]) {
      responde(msg);
    }
    // guarda da loja com o mesmo slot segue não sendo demora
    for (const msg of [
      "quanto tempo ainda até a loja fechar?",
      "quanto tempo ainda até vocês abrirem a loja?",
      "quantos minutos ainda até a loja fechar?",
      "quanto tempo ainda até eles fecharem?",
      "quanto tempo ainda até a pizzaria abrir?",
      "quanto tempo ainda até vocês fecharem a loja?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 6 (A''-C'', slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A''. existencial unifica atraso/demora (inserção/modal/quantificador/advérbio/invertido); guarda da loja no mesmo slot", () => {
    for (const msg of [
      // frases da reauditoria final 6 (inserção mesmo/aí/só)
      "houve mesmo atraso?",
      "houveram mesmo atrasos?",
      "tiveram mesmo atrasos?",
      "tá havendo mesmo atraso?",
      "está havendo mesmo atraso?",
      "vai haver mesmo atraso?",
      "haverá mesmo atraso?",
      "havia mesmo atraso?",
      "houve aí atraso?",
      "tá havendo aí atraso?",
      "vai haver só atraso?",
      // quantificador/advérbio inserido
      "houveram vários atrasos?",
      "tiveram vários atrasos?",
      "houveram poucos atrasos?",
      "houveram vários demoras?",
      "houve hoje atraso?",
      "houveram hoje atrasos?",
      "tá havendo hoje atraso?",
      "vai haver hoje atraso?",
      "haverá hoje atraso?",
      "houveram ontem atrasos?",
      // modal pode haver/ter (+ escape com horário da loja)
      "pode haver atraso?",
      "pode ter atraso?",
      "pode haver atrasos?",
      "pode ter atrasos?",
      "pode haver atraso? vocês abrem que horas?",
      // ordem invertida positiva
      "atrasos houveram?",
      "atraso vai haver?",
      "atrasos vão haver?",
      "atraso haverá?",
      "atrasos haverão?",
      "atraso houve?",
      // controles que já valiam / têm que seguir
      "houve mesmo demora?",
      "pode haver demora?",
      "pode demorar?",
      "houveram muitos atrasos?",
      "houveram alguns atrasos?",
      "há atraso?",
      "haverão atrasos?",
      "tem atrasos hoje?",
      "houve atraso pra entregar?",
      "vai haver atraso pra entregar?",
      // variantes da mesma construção (slot unificado)
      "pode haver mesmo atraso?",
      "pode ter hoje atraso?",
      "pode mesmo haver atrasos?",
      "vai mesmo haver atraso?",
      "tá mesmo havendo atraso?",
      "houveram várias demoras?",
      "tiveram poucas demoras?",
      "atraso mesmo houve?",
      "atrasos hoje houveram?",
      "deve haver atraso?",
      "existe atraso?",
      "existem atrasos?",
      "ocorreram atrasos?",
      "anda havendo atraso?",
      // escapes separados seguem pergunta (inclusive guarda da loja)
      "houve atraso pra fechar? cadê meu pedido?",
      "houve demora pra fechar? cadê meu pedido?",
      "não houve mesmo atraso, mas cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // ligado à loja (frases da reauditoria final 6)
      "houve atraso pra fechar?",
      "houveram atrasos pra fechar?",
      "tá havendo atraso pra fechar?",
      "vai haver atraso pra fechar?",
      "haverá atraso pra fechar?",
      "tem atraso pra fechar?",
      "há atraso pra fechar?",
      "houve atraso pra abrir a loja?",
      "vai haver atraso pra abrir a loja?",
      "tiveram atrasos pra abrir a loja?",
      // controles com demora que já barravam
      "houve demora pra fechar?",
      "vai haver demora pra fechar?",
      // variantes da guarda no mesmo slot unificado
      "pode haver atraso pra fechar?",
      "houve mesmo atraso pra fechar?",
      "atrasos houveram pra fechar?",
      "houve atraso pra abrir?",
      // negado no mesmo slot unificado (não pode virar pergunta)
      "não houve mesmo atraso",
      "nunca houveram atrasos",
      "atrasos não houveram",
      "não pode haver atraso",
      "não pode ter atrasos",
      "não houveram vários atrasos",
      "não houve hoje atraso",
      "não tá havendo mesmo atraso",
      "não existe atraso",
    ]) {
      silencio(msg);
    }
  });

  test("B''. condicional com mesmo/aí/só + não + fosse/fossem não responde; indireta positiva e escapes seguem", () => {
    for (const msg of [
      // frases da reauditoria final 6 (inserção)
      "se forem mesmo demorar eu cancelo",
      "se forem mesmo atrasar eu cancelo",
      "se vocês forem mesmo demorar eu cancelo",
      "caso forem mesmo demorar me avisa",
      "quando forem mesmo demorar me avisa",
      "me avisa se forem mesmo demorar",
      "se ainda forem mesmo demorar eu cancelo",
      "se for mesmo demorar eu cancelo",
      "se estiverem mesmo demorando eu cancelo",
      "se forem aí demorar eu cancelo",
      "se forem só demorar eu cancelo",
      // negação/paradigma do mesmo auxiliar
      "se não forem demorar eu espero",
      "se não forem atrasar eu espero",
      "caso não forem demorar eu espero",
      "quando não forem demorar me avisa",
      "se não for demorar eu espero",
      "se fosse demorar eu cancelava",
      "se fossem demorar eu cancelava",
      "se fossem atrasar eu cancelava",
      "caso fossem atrasar eu cancelava",
      "quando fosse demorar me avisa",
      "me avisa se fossem demorar",
      // indireta negada idem
      "não queria saber se forem mesmo demorar",
      "nem queria saber se forem mesmo atrasar",
      "não queria saber se fosse demorar",
      "não queria saber se fossem demorar",
      // variantes da mesma construção
      "se forem logo demorar eu cancelo",
      "se forem já demorar eu cancelo",
      "se vocês não forem demorar eu espero",
      "se meu pedido não for demorar eu espero",
      "se não demorar eu espero",
      "se demorasse eu cancelava",
      "se demorassem eu cancelava",
      "caso fosse atrasar eu cancelava",
      "me fala se fossem demorar",
      "quando fossem demorar me avisa",
      "não queria saber se não forem demorar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva com as mesmas formas (controles da reauditoria)
      "queria saber se forem mesmo demorar",
      "queria saber se fosse demorar",
      "queria saber se não forem demorar",
      "dá pra confirmar se forem mesmo atrasar?",
      // escapes separados seguem pergunta
      "se forem mesmo demorar eu cancelo, cadê meu pedido?",
      "se fossem demorar eu cancelava, cadê meu pedido?",
      // variantes positivas/escapes da mesma construção
      "queria saber se vocês não forem demorar",
      "queria saber se fossem mesmo demorar",
      "queria saber se fosse mesmo atrasar",
      "se não forem demorar eu espero, cadê meu pedido?",
      "não queria saber se forem mesmo demorar, mas tá demorando já",
    ]) {
      responde(msg);
    }
  });

  test("C''. passiva do 'até' com inserção entre ser/serem e particípio responde; guarda da loja segue", () => {
    for (const msg of [
      // frases da reauditoria final 6
      "quanto tempo ainda até meu pedido ser mesmo enviado?",
      "quanto tempo ainda até meu pedido ser mesmo mandado?",
      "quanto tempo ainda até meu pedido ser mesmo levado?",
      "quanto tempo ainda até meu pedido ser mesmo trazido?",
      "quanto tempo ainda até meu pedido ser mesmo entregue?",
      "quantos minutos ainda até as pizzas serem mesmo enviadas?",
      "quanto tempo ainda até as pizzas serem mesmo entregues?",
      "quanto tempo ainda até minha pizza ser mesmo enviada?",
      "quanto tempo ainda até meu pedido ser logo enviado?",
      "quanto tempo ainda até meu pedido ser já enviado?",
      "quanto tempo ainda até meu pedido ser aí enviado?",
      "quanto tempo ainda até meu pedido ser só enviado?",
      // escape com palavra da loja segue pergunta
      "quanto tempo ainda até meu pedido ser mesmo enviado na loja?",
      // variantes da mesma construção
      "quanto tempo ainda até minha pizza ser logo mandada?",
      "quantos minutos ainda até os pedidos serem já enviados?",
      "quanto tempo ainda até meu pedido ser mesmo despachado?",
      "quanto tempo ainda até meu pedido ser mesmo preparado?",
      "quanto tempo ainda até meu pedido ter sido enviado?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // guarda da loja tem que seguir barrando
      "quanto tempo ainda até a loja ser fechada?",
      "quanto tempo ainda até a loja ser aberta?",
      "quanto tempo ainda até a loja ser mesmo fechada?",
      "quanto tempo ainda até a pizzaria ser fechada?",
      "quanto tempo ainda até vocês fecharem a loja?",
      "quanto tempo ainda até meu pedido ser cancelado?",
      "quanto tempo ainda até meu pedido ser mesmo cancelado?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 7 (A'''-C''', slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A'''. existencial haveria/teria/poderá haver + realmente responde; guarda do substantivo da loja barra, escape/entrega seguem", () => {
    for (const msg of [
      // paradigma do mesmo verbo existencial (frases da reauditoria final 7)
      "haveria atraso?",
      "teria atraso?",
      "teriam atrasos?",
      "haveria atraso se eu pedir agora?",
      "teria atraso se eu pedir agora?",
      "atraso haveria?",
      "poderá haver atraso?",
      "poderão haver atrasos?",
      "poderá haver atraso hoje?",
      // controles que já valiam
      "haverá mesmo atraso?",
      "pode haver atraso?",
      "poderia haver atraso?",
      "podem haver atraso?",
      "houve mesmo atraso?",
      // inserção "realmente" no mesmo slot
      "houve realmente atraso?",
      "tá realmente havendo atraso?",
      // variantes da mesma construção
      "haveriam atrasos?",
      "poderá ter atraso?",
      "houve realmente demora?",
      "tá realmente tendo atraso?",
      "vai realmente haver atraso?",
      "haveria realmente atraso?",
      "poderá realmente haver atraso?",
      "teria demora?",
      "atrasos teriam?",
      // ligado à entrega/pedido segue pergunta
      "houve atraso na entrega?",
      "houve atraso no meu pedido?",
      "houve demora na entrega?",
      "houve atraso pra entregar?",
      // escape separado segue pergunta (inclusive guarda da loja)
      "houve atraso no fechamento? cadê meu pedido?",
      "houve atraso na abertura, mas cadê meu pedido?",
      "não haveria atraso, mas cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // guarda da loja com substantivo (frases da reauditoria final 7)
      "houve atraso no fechamento da loja?",
      "houve atraso na abertura da loja?",
      "houve demora no fechamento?",
      "tá havendo atraso no fechamento?",
      "pode haver atraso no fechamento?",
      // controle que já barrava
      "houve atraso pra fechar?",
      // variantes da guarda no mesmo slot
      "houve atraso no fechamento da pizzaria?",
      "houve atraso na abertura do restaurante?",
      "houve demora na abertura?",
      "haveria atraso no fechamento?",
      "poderá haver atraso na abertura da loja?",
      "tá havendo demora no fechamento?",
      "houve realmente atraso no fechamento?",
      "atraso no fechamento houve?",
      "no fechamento da loja houve atraso?",
      "houve atraso com o fechamento da loja?",
      // negado no mesmo slot segue tirado
      "não haveria atraso",
      "não teria atraso",
      "não poderá haver atraso",
      "não houve realmente atraso",
      "atrasos não haveriam",
    ]) {
      silencio(msg);
    }
  });

  test("B'''. condicional for pra/começar a/estivesse/sujeito+inserção+não/realmente não responde; indireta positiva e escapes seguem", () => {
    for (const msg of [
      // "for pra + infinitivo" nos três ramos e na indireta negada
      "se for pra demorar eu cancelo",
      "se for pra atrasar eu cancelo",
      "se forem pra demorar eu cancelo",
      "se fosse pra demorar eu cancelava",
      "caso for pra demorar me avisa",
      "quando for pra demorar me avisa",
      "me avisa se for pra demorar",
      "não queria saber se for pra demorar",
      // "começar a" uniforme (quando/indireta/inserção/vai na frente)
      "quando começar a demorar me avisa",
      "quando começar a atrasar me avisa",
      "se começar mesmo a demorar eu cancelo",
      "se vai começar a demorar eu cancelo",
      "quando vai começar a demorar me avisa",
      "não queria saber se vai começar a demorar",
      "se começar a demorar eu cancelo",
      // paradigma estivesse/estivessem
      "se estivesse demorando eu cancelava",
      "se estivessem atrasando eu cancelava",
      "caso estivesse demorando me avisa",
      "quando estivesse demorando me avisa",
      "me avisa se estivesse demorando",
      "não queria saber se estivesse demorando",
      // sujeito + mesmo/ainda/já + não
      "se vocês mesmo não forem demorar eu espero",
      "se meu pedido mesmo não for demorar eu espero",
      "se vocês ainda não forem demorar eu espero",
      "se vocês já não forem demorar eu espero",
      "quando vocês mesmo não forem demorar me avisa",
      "não queria saber se vocês mesmo não forem demorar",
      // "realmente" no slot de inserção
      "se forem realmente demorar eu cancelo",
      "se realmente forem demorar eu cancelo",
      "se vocês realmente forem demorar eu cancelo",
      "não queria saber se forem realmente demorar",
      // variantes das mesmas construções
      "se fossem pra demorar eu cancelava",
      "se for para demorar eu cancelo",
      "caso fosse pra atrasar me avisa",
      "quando forem pra demorar me avisa",
      "me fala se for pra demorar",
      "não queria saber se fosse pra demorar",
      "caso começar a demorar me avisa",
      "quando começar mesmo a demorar me avisa",
      "se começar realmente a atrasar eu cancelo",
      "se vai mesmo começar a demorar eu cancelo",
      "quando vão começar a demorar me avisa",
      "se vocês começarem a demorar eu cancelo",
      "quando meu pedido começar a demorar me avisa",
      "não queria saber se começar a demorar",
      "se estivessem demorando eu cancelava",
      "se estivesse atrasando eu cancelava",
      "caso estivessem demorando me avisa",
      "quando estivessem demorando me avisa",
      "me fala se estivessem demorando",
      "não queria saber se estivessem demorando",
      "se vocês aí não forem demorar eu espero",
      "se vocês só não forem demorar eu espero",
      "se vocês realmente não forem demorar eu espero",
      "caso vocês mesmo não forem demorar me avisa",
      "me avisa se vocês mesmo não forem demorar",
      "caso forem realmente demorar me avisa",
      "quando realmente forem demorar me avisa",
      "me avisa se forem realmente demorar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva com as mesmas formas (controles da reauditoria)
      "queria saber se for pra demorar",
      "queria saber se começar a demorar",
      // reauditoria final 12: instrução positiva responde
      "me avisa se começar a demorar",
      "queria saber se vai começar a demorar",
      "queria saber se estivesse demorando",
      "queria saber se vocês mesmo não forem demorar",
      // escapes separados seguem pergunta
      "se for pra demorar eu cancelo, cadê meu pedido?",
      "quando começar a demorar me avisa, cadê meu pedido?",
      "se vocês mesmo não forem demorar eu espero, cadê meu pedido?",
      // variantes positivas/escapes das mesmas construções
      "queria saber se forem pra demorar",
      "queria saber se fosse pra demorar",
      "queria saber se começar a atrasar",
      "queria saber se vai mesmo começar a demorar",
      "me diz se vai começar a demorar",
      "queria saber se estivessem atrasando",
      "queria saber se meu pedido mesmo não for demorar",
      "queria saber se forem realmente demorar",
      "queria saber se realmente forem demorar",
      "se for pra demorar eu cancelo, tá demorando já",
      "não queria saber se for pra demorar, mas tá demorando já",
    ]) {
      responde(msg);
    }
  });

  test("C'''. passiva do 'até' com ter mesmo sido/realmente/seja-forem responde; guarda da loja segue", () => {
    for (const msg of [
      // inserção entre ter/terem e "sido" (frases da reauditoria final 7)
      "quanto tempo ainda até meu pedido ter mesmo sido enviado?",
      "quantos minutos ainda até as pizzas terem mesmo sido enviadas?",
      // "realmente" entre ser/serem e particípio
      "quanto tempo ainda até meu pedido ser realmente enviado?",
      "quantos minutos ainda até as pizzas serem realmente entregues?",
      // paradigma seja/sejam/for/forem + particípio, com e sem "que"
      "quanto tempo ainda até que meu pedido seja enviado?",
      "quantos minutos ainda até que as pizzas sejam entregues?",
      "quanto tempo ainda até meu pedido seja enviado?",
      "quanto tempo ainda até meu pedido for mesmo enviado?",
      "quanto tempo ainda até as pizzas forem enviadas?",
      // controles que já valiam
      "quanto tempo ainda até meu pedido ter sido mesmo enviado?",
      "quanto tempo ainda até as pizzas terem sido mesmo enviadas?",
      // variantes da mesma construção
      "quanto tempo ainda até meu pedido ter realmente sido enviado?",
      "quantos minutos ainda até as pizzas terem logo sido enviadas?",
      "quanto tempo ainda até meu pedido seja realmente enviado?",
      "quantos minutos ainda até as pizzas sejam mesmo entregues?",
      "quanto tempo ainda até meu pedido for enviado?",
      "quanto tempo ainda até as pizzas forem realmente enviadas?",
      "quanto tempo ainda até que meu pedido for mesmo enviado?",
      "quanto tempo ainda até que as pizzas forem enviadas?",
      "quantos minutos até meu pedido seja entregue?",
      "quanto tempo até as pizzas sejam enviadas?",
      // escape separado segue pergunta
      "quanto tempo ainda até a loja ser fechada, cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // guarda da loja tem que seguir barrando nas mesmas formas
      "quanto tempo ainda até a loja ter mesmo sido fechada?",
      "quanto tempo ainda até que a loja seja fechada?",
      "quanto tempo ainda até que a pizzaria seja aberta?",
      "quanto tempo ainda até meu pedido seja cancelado?",
      "quanto tempo ainda até as pizzas forem canceladas?",
      "quanto tempo ainda até meu pedido ter mesmo sido cancelado?",
      "quanto tempo ainda até que meu pedido seja mesmo cancelado?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 8 (A''''-C'''', slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A''''. hipótese houver/tiver + demora/atraso uniforme: condicional/indireta negada silencia, indireta positiva e escape respondem", () => {
    for (const msg of [
      // condicional com substantivo existencial (frases da reauditoria final 8)
      "se houver demora eu cancelo",
      "se tiver demora eu cancelo",
      "caso houver demora me avisa",
      "caso tiver demora me avisa",
      "quando houver demora me avisa",
      "quando tiver demora me avisa",
      "me avisa se houver demora",
      "não queria saber se houver demora",
      "se não houver demora eu espero",
      "caso não houver demora me avisa",
      // controles com "atraso" que já silenciavam
      "se houver atraso eu cancelo",
      "caso houver atraso me avisa",
      // variantes da mesma construção, demora e atraso no mesmo slot
      "se houver atraso eu cancelo",
      "se tiver atraso eu cancelo",
      "caso tiver atraso me avisa",
      "quando houver atraso me avisa",
      "quando tiver atraso me avisa",
      "me avisa se tiver demora",
      "não queria saber se tiver demora",
      "não queria saber se houver atraso",
      "nem queria saber se houver demora",
      "se não tiver demora eu espero",
      "se não houver atraso eu espero",
      "quando não houver demora me avisa",
      "caso não tiver atraso me avisa",
      "me avisa se não houver demora",
      "se houver mesmo demora eu cancelo",
      "se tiver realmente atraso eu cancelo",
      "se houver muitos atrasos eu cancelo",
      "se tiverem demoras eu cancelo",
      "se meu pedido tiver atraso eu cancelo",
      "não queria saber se não houver demora",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva com substantivo existencial (frases da reauditoria)
      "me fala se houver demora",
      "me fala se tiver atraso",
      "queria saber se houver atraso",
      "queria saber se tiver atraso",
      "me diz se houver atraso",
      "queria saber se não houver atraso",
      // controles que já respondiam
      "queria saber se houver demora",
      "caso houver demora me avisa, cadê meu pedido?",
      // variantes positivas/escapes da mesma construção
      "queria saber se tiver demora",
      "me diz se tiver demora",
      "me diz se não houver atraso",
      "queria saber se não tiver demora",
      "sabe se houver atraso?",
      "dá pra saber se tiver atraso?",
      "pode me dizer se houver atraso?",
      "queria saber se houver mesmo atraso",
      "queria saber se meu pedido tiver atraso",
      "se houver demora eu cancelo, cadê meu pedido?",
      "não queria saber se houver demora, mas tá demorando já",
      "me avisa se houver demora, cadê meu pedido?",
    ]) {
      responde(msg);
    }
  });

  test("B''''. condicional for+inserção+pra / for começar a / estiver-tiver pra / for estar não responde; indireta positiva e escapes seguem", () => {
    for (const msg of [
      // inserção entre "for" e o "pra" (frases da reauditoria final 8)
      "se for mesmo pra demorar eu cancelo",
      "se for realmente pra demorar eu cancelo",
      "se for aí pra demorar eu cancelo",
      "se for só pra demorar eu cancelo",
      "se for ainda pra demorar eu cancelo",
      "se for já pra demorar eu cancelo",
      "se forem mesmo pra demorar eu cancelo",
      "se fosse mesmo pra demorar eu cancelava",
      "caso for mesmo pra demorar me avisa",
      "quando for realmente pra demorar me avisa",
      "me avisa se for mesmo pra demorar",
      "não queria saber se for mesmo pra demorar",
      // controles que já silenciavam
      "se for pra realmente demorar eu cancelo",
      "se realmente for pra demorar eu cancelo",
      // composição "for começar a" (frases da reauditoria)
      "se for começar a demorar eu cancelo",
      "quando for começar a demorar me avisa",
      "se forem começar a demorar eu cancelo",
      "se fosse começar a demorar eu cancelava",
      "caso for começar a demorar me avisa",
      "me avisa se for começar a demorar",
      "se for mesmo começar a demorar eu cancelo",
      "não queria saber se for começar a demorar",
      // "estiver/tiver pra + infinitivo" (frases da reauditoria)
      "se estiver pra demorar eu cancelo",
      "quando estiver pra demorar me avisa",
      "me avisa se estiver pra demorar",
      "se estiverem pra demorar eu cancelo",
      "se estivesse pra demorar eu cancelava",
      "caso estiver pra atrasar me avisa",
      "se meu pedido estiver pra demorar eu cancelo",
      "se não estiver pra demorar eu espero",
      "não queria saber se estiver pra demorar",
      "se tiver pra demorar eu cancelo",
      // "for estar + gerúndio" (frases da reauditoria)
      "se for estar demorando eu cancelo",
      "quando for estar atrasando me avisa",
      "se forem estar demorando eu cancelo",
      "caso for estar demorando me avisa",
      "me avisa se for estar demorando",
      "não queria saber se for estar demorando",
      // variantes das mesmas construções, todos os ramos
      "se fossem mesmo pra demorar eu cancelava",
      "se for mesmo para atrasar eu cancelo",
      "caso forem realmente pra demorar me avisa",
      "quando forem aí pra demorar me avisa",
      "me fala se for realmente pra demorar",
      "não queria saber se forem mesmo pra demorar",
      "se vocês forem mesmo pra demorar eu cancelo",
      "se for realmente começar a atrasar eu cancelo",
      "caso forem começar a demorar me avisa",
      "quando forem começar a atrasar me avisa",
      "me fala se forem começar a demorar",
      "não queria saber se forem começar a demorar",
      "se estiver mesmo pra demorar eu cancelo",
      "se estiver para atrasar eu cancelo",
      "quando estiverem pra demorar me avisa",
      "me fala se estiver pra atrasar",
      "não queria saber se tiver pra demorar",
      "se tiverem pra demorar eu cancelo",
      "se fosse estar demorando eu cancelava",
      "se for mesmo estar demorando eu cancelo",
      "caso forem estar atrasando me avisa",
      "me fala se for estar atrasando",
      "não queria saber se forem estar demorando",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva com as mesmas formas (controles da reauditoria)
      "queria saber se for mesmo pra demorar",
      "queria saber se for começar a demorar",
      "me diz se estiver pra demorar",
      "queria saber se estiver pra demorar",
      "queria saber se for estar demorando",
      // escapes separados seguem pergunta
      "se for mesmo pra demorar eu cancelo, cadê meu pedido?",
      "se for começar a demorar eu cancelo, cadê meu pedido?",
      "se estiver pra demorar eu cancelo, cadê meu pedido?",
      "se for estar demorando eu cancelo, cadê meu pedido?",
      // variantes positivas/escapes das mesmas construções
      "queria saber se forem mesmo pra demorar",
      "me diz se for mesmo pra demorar",
      "queria saber se forem começar a demorar",
      "me diz se for começar a demorar",
      "queria saber se tiver pra demorar",
      "queria saber se não estiver pra demorar",
      "queria saber se forem estar demorando",
      "me diz se for estar demorando",
      "não queria saber se for começar a demorar, mas tá demorando já",
      "me avisa se vai estar demorando",
    ]) {
      responde(msg);
    }
  });

  test("C''''. passiva do 'até' com tenha/tenham sido e fosse/fossem responde; guarda da loja segue", () => {
    for (const msg of [
      // paradigma tenha/tenham sido (frases da reauditoria final 8)
      "quanto tempo ainda até que meu pedido tenha sido enviado?",
      "quantos minutos ainda até que as pizzas tenham sido entregues?",
      "quanto tempo ainda até meu pedido tenha sido enviado?",
      "quanto tempo ainda até que meu pedido tenha mesmo sido enviado?",
      "quanto tempo ainda até que meu pedido tenha sido realmente enviado?",
      "quanto tempo ainda até que meu pedido tenha realmente sido enviado?",
      "quantos minutos ainda até que as pizzas tenham mesmo sido entregues?",
      "quanto tempo ainda até que meu lanche tenha sido mandado?",
      "quanto tempo ainda até meu pedido tenha sido trazido?",
      // paradigma fosse/fossem do mesmo ser da passiva
      "quanto tempo ainda até que meu pedido fosse enviado?",
      "quantos minutos ainda até que as pizzas fossem entregues?",
      "quanto tempo ainda até que minha pizza fosse levada?",
      // variantes da mesma construção
      "quantos minutos até meu pedido tenha sido entregue?",
      "quanto tempo até as pizzas tenham sido enviadas?",
      "quanto tempo ainda até meu pedido fosse mesmo enviado?",
      "quantos minutos ainda até as pizzas fossem realmente entregues?",
      "quanto tempo ainda até que meu pedido tenha sido despachado?",
      // escape separado segue pergunta
      "quanto tempo ainda até que a loja tenha sido fechada, cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // guarda da loja tem que seguir barrando nas mesmas formas
      "quanto tempo ainda até que a loja tenha sido fechada?",
      "quanto tempo ainda até que a pizzaria tenha sido aberta?",
      "quanto tempo ainda até que meu pedido tenha sido cancelado?",
      "quantos minutos ainda até que as pizzas tenham sido canceladas?",
      "quanto tempo ainda até que a loja fosse fechada?",
      "quanto tempo ainda até que a loja tenha mesmo sido fechada?",
      "quantos minutos ainda até que as pizzas fossem canceladas?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 9 (A5-C5, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A5. quantificador mais/uma, havendo/em caso de e der: condicional/indireta negada silencia, positiva e escape respondem", () => {
    for (const msg of [
      // quantificador "mais/uma" (frases da reauditoria final 9)
      "se houver mais demora eu cancelo",
      "se tiver mais demora eu cancelo",
      "se houver uma demora eu cancelo",
      "se houver uma demora grande eu cancelo",
      "caso houver mais demora me avisa",
      "quando houver mais demora me avisa",
      "me avisa se houver mais demora",
      "não queria saber se houver mais demora",
      "se não houver mais demora eu espero",
      // controles que já silenciavam
      "se houver mais atraso eu cancelo",
      "se houver demora grande eu cancelo",
      "se houver muita demora grande eu cancelo",
      "se houver atraso grande eu cancelo",
      // condicional nominal da mesma hipótese
      "havendo demora eu cancelo",
      "havendo demora me avisa",
      "em caso de demora eu cancelo",
      "em caso de demora me avisa",
      "em caso de demora na entrega eu cancelo",
      "no caso de demora me avisa",
      "em caso de atraso eu cancelo",
      "no caso de atraso me avisa",
      "havendo atraso eu cancelo",
      // existencial falado "der"
      "se der demora eu cancelo",
      "caso der demora me avisa",
      "quando der demora me avisa",
      "me avisa se der demora",
      "se der atraso eu cancelo",
      "me avisa se der atraso",
      // variantes das mesmas construções, todos os ramos
      "se houver um atraso eu cancelo",
      "se tiver uma demora eu cancelo",
      "caso tiver mais atraso me avisa",
      "quando houver uma demora me avisa",
      "não queria saber se houver uma demora",
      "não queria saber se der demora",
      "não queria saber se der atraso",
      "se não der demora eu espero",
      "se não houver uma demora eu espero",
      "havendo mais demora eu cancelo",
      "havendo uma demora grande me avisa",
      "em caso de mais demora eu cancelo",
      "em caso de uma demora me avisa",
      "no caso de atraso na entrega me avisa",
      "em caso de haver demora eu cancelo",
      "não havendo demora eu espero",
      "me avisa em caso de demora",
      "se der uma demora grande eu cancelo",
      "não quero uma demora",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva e escapes (controles da reauditoria)
      "queria saber se houver mais demora",
      "me fala se houver uma demora grande",
      "me fala se tiver mais demora",
      "me fala se der mais demora",
      "queria saber se houver uma demora grande",
      "queria saber se der atraso",
      "queria saber se der demora",
      "se houver mais demora eu cancelo, cadê meu pedido?",
      "em caso de demora eu cancelo, cadê meu pedido?",
      "em caso de atraso eu cancelo, cadê meu pedido?",
      "havendo demora eu cancelo, cadê meu pedido?",
      // variantes positivas/escapes das mesmas construções
      "queria saber se houver mais atraso",
      "me diz se houver uma demora",
      "queria saber se não houver mais demora",
      "me diz se der atraso",
      "queria saber se der mais demora",
      "se der demora eu cancelo, cadê meu pedido?",
      "havendo atraso eu cancelo, quanto falta?",
      "no caso de demora me avisa, tá demorando já",
      // existencial positivo com o mesmo quantificador/"havendo"
      "houve mais atraso?",
      "tem um atraso?",
      "tá havendo demora?",
      "tá mesmo havendo atraso?",
      "estão havendo demoras?",
    ]) {
      responde(msg);
    }
  });

  test("B5. for pra estar e vai/vão pra silencia na condicional; me avisa/fala se estiver demorando responde", () => {
    for (const msg of [
      // composição "for pra estar + gerúndio" (frases da reauditoria)
      "se for pra estar demorando eu cancelo",
      "se for pra estar atrasando eu cancelo",
      "se forem pra estar demorando eu cancelo",
      "se forem pra estar atrasando eu cancelo",
      "se fosse pra estar demorando eu cancelava",
      "caso for pra estar demorando me avisa",
      "quando for pra estar demorando me avisa",
      "me avisa se for pra estar demorando",
      "me fala se for pra estar demorando",
      "não queria saber se for pra estar demorando",
      "se não for pra estar demorando eu espero",
      // "vai/vão pra + infinitivo"
      "se vai pra demorar eu cancelo",
      "se vai pra atrasar eu cancelo",
      "se vão pra demorar eu cancelo",
      "caso vai pra demorar me avisa",
      "quando vai pra demorar me avisa",
      "não queria saber se vai pra demorar",
      // variantes das mesmas construções, todos os ramos
      "se fossem pra estar demorando eu cancelava",
      "se for mesmo pra estar demorando eu cancelo",
      "se for pra mesmo estar demorando eu cancelo",
      "se for pra estar mesmo demorando eu cancelo",
      "caso forem pra estar atrasando me avisa",
      "quando forem pra estar demorando me avisa",
      "me fala se forem pra estar demorando",
      "não queria saber se forem pra estar demorando",
      "se estiver pra estar demorando eu cancelo",
      "se vão pra atrasar eu cancelo",
      "se vai mesmo pra demorar eu cancelo",
      "se vai pra mesmo demorar eu cancelo",
      "caso vão pra demorar me avisa",
      "quando vão pra atrasar me avisa",
      "não queria saber se vão pra demorar",
      "se não vai pra demorar eu espero",
      "se vai pra estar demorando eu cancelo",
      // hipótese vizinha que segue silenciando
      "me avisa se estiver pra demorar",
      "me avisa se demorar",
      "se estiver demorando me avisa",
      "não me avisa se estiver mesmo demorando",
      "não me avisa se vai demorar",
      "não me avisa se vai pra demorar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva e escapes (controles da reauditoria)
      "queria saber se for pra estar demorando",
      "me diz se for pra estar demorando",
      "queria saber se vai pra demorar",
      "me avisa se vai pra demorar",
      "se for pra estar demorando eu cancelo, cadê meu pedido?",
      "se vai pra demorar eu cancelo, cadê meu pedido?",
      // indireta positiva "me avisa/fala se estiver + gerúndio"
      "me avisa se estiver mesmo demorando",
      "me avisa se estiver realmente demorando",
      "me fala se estiver mesmo demorando",
      "me avisa se estiver mesmo atrasando",
      "me avisa se estiver demorando muito",
      "me avisa se estiver demorando",
      "queria saber se estiver mesmo demorando",
      // variantes positivas/escapes das mesmas construções
      "queria saber se forem pra estar demorando",
      "me diz se vai pra demorar",
      "queria saber se vão pra atrasar",
      "me fala se vai pra demorar",
      "me avisa se vai pra estar demorando",
      "me avisa se estiver demorando demais",
      "me fala se estiver realmente atrasando",
      "me avisa se meu pedido estiver mesmo demorando",
      "me avisa se as pizzas estiverem demorando muito",
      "me avisa se estiver atrasado",
      "não queria saber se vai pra demorar, mas tá demorando já",
    ]) {
      responde(msg);
    }
  });

  test("C5. passiva do 'até' com tivesse/tivessem sido e esteja/fique pronto responde; guarda da loja segue", () => {
    for (const msg of [
      // paradigma tivesse/tivessem sido (frases da reauditoria)
      "quanto tempo ainda até que meu pedido tivesse sido enviado?",
      "quantos minutos ainda até que as pizzas tivessem sido entregues?",
      "quanto tempo ainda até meu pedido tivesse sido enviado?",
      "quanto tempo ainda até que meu lanche tivesse sido mandado?",
      "quanto tempo ainda até que minha pizza tivesse sido levada?",
      // subjuntivo esteja/fique pronto e tenha ficado pronto
      "quanto tempo ainda até que meu pedido esteja pronto?",
      "quantos minutos ainda até que as pizzas estejam prontas?",
      "quanto tempo ainda até que meu pedido fique pronto?",
      "quantos minutos ainda até que as pizzas fiquem prontas?",
      "quanto tempo ainda até que fique pronto?",
      "quanto tempo ainda até que esteja pronto meu pedido?",
      "quanto tempo ainda até que meu pedido tenha ficado pronto?",
      "quanto tempo ainda até que meu pedido esteja entregue?",
      // variantes da mesma construção
      "quanto tempo até que minha pizza esteja pronta?",
      "quantos minutos até que fique pronta minha pizza?",
      "quanto tempo ainda até que as pizzas tenham ficado prontas?",
      "quanto tempo ainda até que meu pedido tivesse ficado pronto?",
      "quantos minutos ainda até que as pizzas estejam entregues?",
      "quanto tempo ainda até que meu pedido tivesse mesmo sido enviado?",
      "quanto tempo ainda até que meu pedido chegue?",
      "quanto tempo ainda até que vocês entreguem meu pedido?",
      // escape separado segue pergunta
      "quanto tempo ainda até que a loja tivesse sido fechada, cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // guarda da loja tem que seguir barrando nas mesmas formas
      "quanto tempo ainda até que a loja tivesse sido fechada?",
      "quantos minutos ainda até que as pizzas tivessem sido canceladas?",
      "quanto tempo ainda até que a loja esteja aberta?",
      "quanto tempo ainda até que a loja fique aberta?",
      "quanto tempo ainda até que a loja tenha ficado fechada?",
      "quanto tempo ainda até que meu pedido tenha ficado cancelado?",
      "quanto tempo ainda até que a loja feche?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 10 (A6-C6, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A6. quantificador mais uma/outra/tanta/pouca uniforme demora/atraso, nominal/der/negado silencia; positiva e escape respondem", () => {
    for (const msg of [
      // composto "mais uma" (frases da reauditoria final 10)
      "se houver mais uma demora eu cancelo",
      "se tiver mais uma demora eu cancelo",
      "caso houver mais uma demora me avisa",
      "quando houver mais uma demora me avisa",
      "me avisa se houver mais uma demora",
      "não queria saber se houver mais uma demora",
      "se não houver mais uma demora eu espero",
      "se der mais uma demora eu cancelo",
      // quantificador vizinho outra/tanta/pouca
      "se houver outra demora eu cancelo",
      "se houver tanta demora eu cancelo",
      "se houver pouca demora eu espero",
      "caso houver outra demora me avisa",
      "me avisa se houver outra demora",
      "não queria saber se houver outra demora",
      "em caso de outra demora eu cancelo",
      "havendo outra demora eu cancelo",
      "se der outra demora eu cancelo",
      "não houve outra demora",
      // controles atraso que já silenciavam
      "se houver outro atraso eu cancelo",
      "se houver tanto atraso eu cancelo",
      "se houver pouco atraso eu cancelo",
      // variantes uniformes, todos os ramos
      "se houver mais um atraso eu cancelo",
      "me avisa se houver mais um atraso",
      "em caso de mais uma demora eu cancelo",
      "havendo mais uma demora eu cancelo",
      "caso der mais uma demora me avisa",
      "não houve mais uma demora",
      "não quero mais uma demora",
      "quando houver tanta demora me avisa",
      "no caso de tanta demora me avisa",
      "havendo pouca demora eu espero",
      "caso der tanta demora me avisa",
      "me avisa se der outra demora",
      "outra demora não houve",
      "não quero outra demora",
      "se houver outras demoras eu cancelo",
      "se houver tantas demoras eu cancelo",
      "se houver poucas demoras eu espero",
      "se houver outros atrasos eu cancelo",
      "em caso de outro atraso eu cancelo",
      "havendo tanto atraso eu cancelo",
      "se der pouco atraso eu cancelo",
      "não houve outro atraso",
      "se não houver outra demora eu espero",
      "não havendo outra demora eu espero",
      "em caso de haver outra demora eu cancelo",
      "manda sem outra demora",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva e escapes (controles da reauditoria)
      "queria saber se houver mais uma demora",
      "me fala se houver mais uma demora",
      "me fala se houver tanta demora",
      "queria saber se houver outra demora",
      "houve outra demora?",
      "se houver mais uma demora eu cancelo, cadê meu pedido?",
      "em caso de outra demora eu cancelo, cadê meu pedido?",
      // variantes positivas/escapes das mesmas construções
      "queria saber se houver tanta demora",
      "queria saber se houver mais um atraso",
      "queria saber se houver outro atraso",
      "me diz se houver outra demora",
      "houve mais uma demora?",
      "tá havendo outra demora?",
      "havendo outra demora eu cancelo, quanto falta?",
      "se der outra demora eu cancelo, cadê meu pedido?",
      "não houve outra demora, mas tá demorando",
    ]) {
      responde(msg);
    }
  });

  test("B6. me avisa/fala se tiver demorando/atrasado responde; for pra ficar/vai ficar silencia na condicional e na negada", () => {
    for (const msg of [
      // composição "ficar" (frases da reauditoria final 10)
      "se for pra ficar demorando eu cancelo",
      "caso for pra ficar demorando me avisa",
      "me avisa se for pra ficar demorando",
      "não queria saber se for pra ficar demorando",
      "se vai ficar demorando eu cancelo",
      "caso vai ficar demorando me avisa",
      "não queria saber se vai ficar demorando",
      "se for ficar demorando eu cancelo",
      // hipótese vizinha e pedido negado que têm que seguir
      "se tiver demorando me avisa",
      "não me avisa se tiver demorando",
      // variantes das mesmas construções, todos os ramos
      "se for pra ficar atrasando eu cancelo",
      "quando for pra ficar demorando me avisa",
      "me fala se for pra ficar demorando",
      "se vai ficar atrasando eu cancelo",
      "se vai ficar atrasado eu cancelo",
      "quando vai ficar demorando me avisa",
      "se forem pra ficar demorando eu cancelo",
      "se vão ficar demorando eu cancelo",
      "caso vão ficar demorando me avisa",
      "não queria saber se vão ficar demorando",
      "se não vai ficar demorando eu espero",
      "se vai pra ficar demorando eu cancelo",
      "me avisa se for ficar demorando",
      "não me avisa se tiver atrasado",
      "não me avisa se vai ficar demorando",
      "não me avisa se vai pra ficar demorando",
      "me avisa se tiver pra demorar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta "me avisa/fala se tiver + gerúndio/atrasado"
      "me avisa se tiver demorando",
      "me fala se tiver demorando",
      "me avisa se tiver mesmo demorando",
      "me avisa se tiver atrasando",
      "me avisa se meu pedido tiver demorando",
      "me avisa se tiver demorando muito",
      "me avisa se tiver atrasado",
      // controles que já respondiam
      "queria saber se tiver demorando",
      "me diz se tiver demorando",
      "me avisa se tiver muito atrasado",
      "queria saber se for pra ficar demorando",
      "queria saber se vai ficar demorando",
      "me avisa se vai ficar demorando",
      // variantes positivas/escapes das mesmas construções
      "me avisa se as pizzas tiverem atrasando",
      "me avisa se minha pizza tiver atrasada",
      "me fala se tiver realmente atrasando",
      "me avisa se vai pra ficar demorando",
      "se for pra ficar demorando eu cancelo, cadê meu pedido?",
      "se vai ficar demorando eu cancelo, cadê meu pedido?",
      "não me avisa se tiver demorando, mas cadê meu pedido?",
    ]) {
      responde(msg);
    }
  });

  test("C6. 'até' com esteja/fique + particípio fechado e perfeito ativo responde; guarda da loja segue", () => {
    for (const msg of [
      // esteja/fique + particípio fechado (frases da reauditoria)
      "quanto tempo ainda até que meu pedido esteja enviado?",
      "quanto tempo ainda até que meu pedido esteja preparado?",
      "quanto tempo ainda até que meu pedido esteja despachado?",
      "quanto tempo ainda até que meu pedido fique enviado?",
      "quanto tempo ainda até que meu pedido fique preparado?",
      "quanto tempo ainda até que as pizzas estejam enviadas?",
      // perfeito ativo tenha/tivesse + particípio
      "quanto tempo ainda até que vocês tenham entregado meu pedido?",
      "quanto tempo ainda até que vocês tenham enviado meu pedido?",
      "quanto tempo ainda até que vocês tenham preparado meu pedido?",
      "quanto tempo ainda até que meu pedido tenha saído?",
      "quanto tempo ainda até que meu pedido tenha chegado?",
      "quanto tempo ainda até que minha pizza tenha chegado?",
      "quanto tempo ainda até que meu pedido tivesse saído?",
      "quanto tempo ainda até que meu pedido tivesse chegado?",
      "quanto tempo ainda até que vocês tivessem entregado meu pedido?",
      // controles que já respondiam
      "quanto tempo ainda até que meu pedido esteja entregue?",
      "quanto tempo ainda até que meu pedido esteja pronto?",
      // variantes da mesma construção
      "quantos minutos ainda até que meu pedido esteja enviado?",
      "quanto tempo ainda até que as pizzas fiquem preparadas?",
      "quanto tempo ainda até que minha pizza esteja despachada?",
      "quanto tempo ainda até que vocês tenham despachado meu pedido?",
      "quanto tempo ainda até que vocês tenham mandado meu pedido?",
      "quanto tempo ainda até que o motoboy tenha chegado?",
      "quanto tempo ainda até que as pizzas tenham chegado?",
      // escape separado segue pergunta
      "quanto tempo ainda até que a loja tenha fechado, cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // guarda da loja tem que seguir barrando nas mesmas formas
      "quanto tempo ainda até que a loja esteja fechada?",
      "quanto tempo ainda até que a loja fique fechada?",
      "quanto tempo ainda até que a loja tenha fechado?",
      "quanto tempo ainda até que a loja tenha aberto?",
      "quanto tempo ainda até que meu pedido tenha sido cancelado?",
      "quanto tempo ainda até que meu pedido esteja cancelado?",
      "quanto tempo ainda até que meu pedido fique cancelado?",
      "quanto tempo ainda até que vocês tenham cancelado meu pedido?",
      "quanto tempo ainda até que a loja esteja aberta?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 11 (A7-C7, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A7. um pouco de/ordinal/qualquer no existencial silencia na hipótese e responde na positiva", () => {
    for (const msg of [
      // locução "um pouco de" (frases da reauditoria final 11)
      "se houver um pouco de demora eu espero",
      "caso houver um pouco de demora me avisa",
      "me avisa se houver um pouco de demora",
      "não queria saber se houver um pouco de demora",
      "em caso de um pouco de demora eu espero",
      "havendo um pouco de demora eu espero",
      "se der um pouco de demora eu espero",
      "não houve um pouco de demora",
      "se houver mais um pouco de demora eu espero",
      "se houver só um pouco de demora eu espero",
      "se houver um pouco mais de demora eu espero",
      // controles uniforme atraso que têm que seguir
      "se houver um pouco de atraso eu espero",
      "em caso de um pouco de atraso eu espero",
      // ordinal vizinho do "outra"
      "se houver uma segunda demora eu cancelo",
      "caso houver uma segunda demora me avisa",
      "me avisa se houver uma segunda demora",
      "em caso de uma segunda demora eu cancelo",
      "havendo uma segunda demora eu cancelo",
      "se der uma segunda demora eu cancelo",
      "não houve uma segunda demora",
      "se houver uma terceira demora eu cancelo",
      "se houver um segundo atraso eu cancelo",
      // "qualquer" na hipótese/nominal/der/negado que têm que seguir
      "se houver qualquer demora eu cancelo",
      "em caso de qualquer demora eu cancelo",
      "havendo qualquer demora eu cancelo",
      "se der qualquer demora eu cancelo",
      "não houve qualquer demora",
      "não queria saber se houver qualquer demora",
      "me avisa se houver qualquer atraso",
      // variantes das mesmas construções
      "se tiver um pouco de demora eu espero",
      "se tiver uma segunda demora eu cancelo",
      "se houver um pouquinho de demora eu espero",
      "se houver um tanto de demora eu espero",
      "se houver toda essa demora eu cancelo",
      "se houver essa demora toda eu cancelo",
      "se houver quaisquer demoras eu cancelo",
      "não quero um pouco de demora",
      "manda sem uma segunda demora",
      "não quero uma segunda demora",
      "qualquer demora, por favor",
      "se houver qualquer tipo de demora eu cancelo",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta/existencial positiva e escapes (controles)
      "queria saber se houver um pouco de demora",
      "houve um pouco de demora?",
      "tá havendo um pouco de demora?",
      "se houver um pouco de demora eu espero, cadê meu pedido?",
      "queria saber se houver um pouco de atraso",
      "queria saber se houver uma segunda demora",
      "me diz se houver uma segunda demora",
      "houve uma segunda demora?",
      "se houver uma segunda demora eu cancelo, cadê meu pedido?",
      // "qualquer" na indireta/existencial positiva
      "queria saber se houver qualquer demora",
      "queria saber se houver qualquer atraso",
      "houve qualquer demora?",
      "houve qualquer atraso?",
      "tá havendo qualquer demora?",
      "se houver qualquer demora eu cancelo, cadê meu pedido?",
      // variantes positivas das mesmas construções
      "houve um pouco de atraso?",
      "houve um segundo atraso?",
      "houve quaisquer atrasos?",
      "tá havendo qualquer atraso?",
    ]) {
      responde(msg);
    }
  });

  test("B7. ficar sozinho e continuar em todas as composições silenciam na condicional/negada; positiva responde", () => {
    for (const msg of [
      // "ficar" sozinho (frases da reauditoria final 11)
      "se ficar demorando eu cancelo",
      "se ficar atrasando eu cancelo",
      "se ficar atrasado eu cancelo",
      "se meu pedido ficar demorando eu cancelo",
      "se as pizzas ficarem demorando eu cancelo",
      "se fique demorando eu cancelo",
      "se ficarem demorando eu cancelo",
      "se meu pedido fique demorando eu cancelo",
      "caso fique demorando me avisa",
      "quando ficar demorando me avisa",
      "me avisa se ficar pra demorar",
      "não queria saber se ficar demorando",
      "não me avisa se ficar demorando",
      "se não ficar demorando eu espero",
      // "continuar" no mesmo slot, todas as composições
      "se vai continuar demorando eu cancelo",
      "caso vai continuar demorando me avisa",
      "não queria saber se vai continuar demorando",
      "se for continuar demorando eu cancelo",
      "se for pra continuar demorando eu cancelo",
      "se continuar demorando eu cancelo",
      "caso continuar demorando me avisa",
      "não queria saber se continuar demorando",
      "se continuar atrasando eu cancelo",
      "se vai continuar atrasado eu cancelo",
      "se for pra continuar atrasando eu cancelo",
      "me avisa se continuar pra demorar",
      "não me avisa se vai continuar demorando",
      "se não continuar demorando eu espero",
      // variantes das mesmas construções, todos os ramos
      "me avisa se for continuar demorando",
      "me avisa se for pra continuar demorando",
      "não me avisa se continuar demorando",
      "não me avisa se ficar atrasado",
      "se continuar pra demorar eu cancelo",
      "se ficasse demorando eu cancelava",
      "se continue demorando eu cancelo",
      "se permanecer demorando eu cancelo",
      "se vai permanecer demorando eu cancelo",
      "não me avisa se permanecer demorando",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva e escapes (controles)
      "me avisa se ficar demorando",
      "me avisa se ficar atrasando",
      "me avisa se ficar atrasado",
      "queria saber se ficar demorando",
      "me diz se ficar demorando",
      "me avisa se meu pedido ficar demorando",
      "se ficar demorando eu cancelo, cadê meu pedido?",
      "me avisa se vai continuar demorando",
      "queria saber se vai continuar demorando",
      "me avisa se continuar demorando",
      "queria saber se continuar demorando",
      "se vai continuar demorando eu cancelo, cadê meu pedido?",
      // variantes positivas das mesmas construções
      "queria saber se continuar pra demorar",
      "me avisa se permanecer demorando",
    ]) {
      responde(msg);
    }
  });

  test("C7. 'até' com ter/terem + particípio responde; estar/ficar cancelado/fechado silencia, enviado/pronto responde", () => {
    for (const msg of [
      // perfeito infinitivo ter/terem + particípio (frases da reauditoria)
      "quanto tempo ainda até vocês terem entregado meu pedido?",
      "quanto tempo ainda até vocês terem enviado meu pedido?",
      "quanto tempo ainda até vocês terem preparado meu pedido?",
      "quanto tempo ainda até meu pedido ter saído?",
      "quanto tempo ainda até meu pedido ter chegado?",
      "quanto tempo ainda até minha pizza ter chegado?",
      "quanto tempo ainda até as pizzas terem chegado?",
      "quanto tempo ainda até o motoboy ter chegado?",
      // controles que já respondiam
      "quanto tempo ainda até meu pedido ter sido entregue?",
      "quanto tempo ainda até meu pedido estar enviado?",
      "quanto tempo ainda até meu pedido ficar pronto?",
      "quanto tempo ainda até meu pedido estar pronto?",
      "quanto tempo ainda até meu pedido ficar enviado?",
      // variantes da mesma construção e escape
      "quanto tempo ainda até vocês terem mesmo entregado meu pedido?",
      "quanto tempo ainda até meu pedido ter ficado pronto?",
      "quanto tempo ainda até que meu pedido esteja ficando pronto?",
      "quanto tempo ainda até meu pedido estar cancelado, cadê meu pedido?",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // guarda que tem que seguir barrando nas formas novas
      "quanto tempo ainda até a loja ter fechado?",
      "quanto tempo ainda até a loja ter aberto?",
      "quanto tempo ainda até meu pedido ter sido cancelado?",
      "quanto tempo ainda até vocês terem cancelado meu pedido?",
      // estar/ficar pelado com particípio barrado
      "quanto tempo ainda até meu pedido estar cancelado?",
      "quanto tempo ainda até meu pedido ficar cancelado?",
      "quanto tempo ainda até meu pedido estar fechado?",
      "quanto tempo ainda até meu pedido ficar fechado?",
      // guarda da loja que tem que seguir
      "quanto tempo ainda até a loja estar fechada?",
      "quanto tempo ainda até a loja ficar fechada?",
      "quanto tempo ainda até a loja estar pronta?",
      // variante com inserção
      "quanto tempo ainda até meu pedido estar mesmo cancelado?",
    ]) {
      silencio(msg);
    }
  });
});

describe("correções da reauditoria final 12 (A8-B8, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A8. 'tenha' no existencial hipotético silencia; positiva e escape respondem", () => {
    for (const msg of [
      // frases da reauditoria final 12
      "caso tenha um pouco de demora me avisa",
      "caso tenha demora me avisa",
      "caso tenha uma segunda demora me avisa",
      "se tenha demora eu cancelo",
      "me avisa se tenha demora",
      "não queria saber se tenha demora",
      // controles uniforme atraso/qualquer e houver/tiver que seguem
      "caso tenha atraso me avisa",
      "caso tenha qualquer demora me avisa",
      "caso tenha um pouco de atraso me avisa",
      "caso houver demora me avisa",
      "caso tiver demora me avisa",
      "se tiver demora eu cancelo",
      // variantes do mesmo slot
      "caso tenham demoras me avisa",
      "se tenham atrasos eu cancelo",
      "caso tenha qualquer atraso me avisa",
      "não queria saber se tenha atraso",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva e escape (controles)
      "queria saber se tenha demora",
      "caso tenha demora me avisa, cadê meu pedido?",
      // variantes positivas do mesmo slot
      "queria saber se tenha atraso",
      "queria saber se tenha qualquer demora",
      "queria saber se tenham demoras",
      "me diz se tenha demora",
    ]) {
      responde(msg);
    }
  });

  test("B8. 'seguir' e 'voltar a' silenciam na condicional/negada; 'me avisa se começar/voltar a' responde", () => {
    for (const msg of [
      // "seguir" em todas as composições (frases da reauditoria)
      "se seguir demorando eu cancelo",
      "se vai seguir demorando eu cancelo",
      "caso seguir demorando me avisa",
      "não queria saber se seguir demorando",
      "se for seguir demorando eu cancelo",
      "se for pra seguir demorando eu cancelo",
      "se seguir atrasando eu cancelo",
      "se vai seguir atrasado eu cancelo",
      "me avisa se seguir pra demorar",
      "não me avisa se vai seguir demorando",
      "se não seguir demorando eu espero",
      "se meu pedido seguir demorando eu cancelo",
      "quando seguir demorando me avisa",
      "se siga demorando eu cancelo",
      "se seguirem demorando eu cancelo",
      "se as pizzas seguirem demorando eu cancelo",
      // "voltar a" no mesmo desenho
      "se voltar a demorar eu cancelo",
      "caso voltar a demorar me avisa",
      "não queria saber se voltar a demorar",
      "se voltar a atrasar eu cancelo",
      "se vai voltar a demorar eu cancelo",
      // "começar a" na hipótese/negada que têm que seguir
      "se começar a demorar eu cancelo",
      "se começar a atrasar eu cancelo",
      "caso começar a demorar me avisa",
      "não queria saber se começar a demorar",
      // variantes das mesmas construções, todos os ramos
      "se seguir pra atrasar eu cancelo",
      "não me avisa se seguir demorando",
      "se seguisse demorando eu cancelava",
      "quando seguir atrasando me avisa",
      "se voltar mesmo a demorar eu cancelo",
      "se vai mesmo voltar a demorar eu cancelo",
      "quando voltar a demorar me avisa",
      "se for voltar a demorar eu cancelo",
      "me avisa se for voltar a demorar",
      "se for pra voltar a demorar eu cancelo",
      "me avisa se for começar a demorar",
      "não me avisa se começar a demorar",
      "não me avisa se voltar a demorar",
      "não me avisa se vai voltar a demorar",
      "não me avisa se vai pra voltar a demorar",
      "não me avisa se vai pra começar a demorar",
      "não me avisa se começar a atrasar",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // positiva que já respondia (controles)
      "me avisa se seguir demorando",
      "queria saber se seguir demorando",
      "se seguir demorando eu cancelo, cadê meu pedido?",
      "me avisa se voltar a demorar",
      "queria saber se voltar a demorar",
      "queria saber se começar a demorar",
      // "começar a" no ramo de instrução positiva (furo da reauditoria)
      "me avisa se começar a demorar",
      "me avisa se começar a atrasar",
      // variantes positivas das mesmas construções
      "me avisa se seguir atrasando",
      "me avisa se vai seguir demorando",
      "me avisa se vai voltar a demorar",
      "me avisa se voltar a atrasar",
      "me avisa se vai pra começar a demorar",
      "me avisa se meu pedido começar a demorar",
      "me avisa se começarem a demorar",
      "se voltar a demorar eu cancelo, cadê meu pedido?",
    ]) {
      responde(msg);
    }
  });
});

describe("correções da reauditoria final 13 (A9-B9, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A9. 'haja/exista/ocorra/aconteça' no existencial hipotético silencia; positiva e escape respondem", () => {
    for (const msg of [
      // frases da reauditoria final 13
      "caso haja demora me avisa",
      "caso haja um pouco de demora me avisa",
      "caso haja uma segunda demora me avisa",
      "se haja demora eu cancelo",
      "me avisa se haja demora",
      "não queria saber se haja demora",
      "caso exista demora me avisa",
      "se exista demora eu cancelo",
      "me avisa se exista demora",
      "não queria saber se exista demora",
      "caso ocorra demora me avisa",
      "se ocorra demora eu cancelo",
      "não queria saber se ocorra demora",
      "caso aconteça demora me avisa",
      "se aconteça demora eu cancelo",
      // controles uniforme atraso/qualquer/plural que têm que seguir
      "caso haja atraso me avisa",
      "caso exista atraso me avisa",
      "caso ocorra atraso me avisa",
      "caso aconteça atraso me avisa",
      "caso haja qualquer demora me avisa",
      "caso hajam atrasos me avisa",
      "caso existam atrasos me avisa",
      "caso ocorram atrasos me avisa",
      "me avisa se haja atraso",
      "não queria saber se haja atraso",
      // variantes do mesmo slot
      "me avisa se aconteça demora",
      "não queria saber se aconteça demora",
      "caso aconteçam demoras me avisa",
      "caso haja mesmo demora me avisa",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // indireta positiva e escape (controles)
      "queria saber se haja demora",
      "queria saber se exista demora",
      "queria saber se ocorra demora",
      "me diz se haja demora",
      "caso haja demora me avisa, cadê meu pedido?",
      // positiva com atraso/qualquer/plural (furo da reauditoria)
      "queria saber se haja atraso",
      "queria saber se exista atraso",
      "queria saber se ocorra atraso",
      "me diz se exista atraso",
      "queria saber se haja qualquer demora",
      "queria saber se hajam demoras",
      // variantes positivas do mesmo slot
      "queria saber se aconteça atraso",
      "queria saber se aconteçam demoras",
    ]) {
      responde(msg);
    }
  });

  test("B9. presente dos auxiliares, 'continuar a' e 'começar/voltar a ficar atrasado' silenciam na condicional/negada; positiva responde", () => {
    for (const msg of [
      // presente dos mesmos auxiliares (frases da reauditoria)
      "se segue demorando eu cancelo",
      "se seguem demorando eu cancelo",
      "se meu pedido segue demorando eu cancelo",
      "se as pizzas seguem demorando eu cancelo",
      "não queria saber se segue demorando",
      "caso segue demorando me avisa",
      "quando segue demorando me avisa",
      "se segue atrasando eu cancelo",
      "se segue atrasado eu cancelo",
      "não me avisa se segue demorando",
      "se não segue demorando eu espero",
      "se fica demorando eu cancelo",
      "se ficam demorando eu cancelo",
      "se continua demorando eu cancelo",
      "se continuam demorando eu cancelo",
      "se permanece demorando eu cancelo",
      "se permanecem demorando eu cancelo",
      "não queria saber se continua demorando",
      "caso continua demorando me avisa",
      // "continuar a" e vizinhos no mesmo desenho
      "se continuar a demorar eu cancelo",
      "se continuar a atrasar eu cancelo",
      "caso continuar a demorar me avisa",
      "não queria saber se continuar a demorar",
      "não me avisa se continuar a demorar",
      "se vai continuar a demorar eu cancelo",
      "se for continuar a demorar eu cancelo",
      "se meu pedido continuar a demorar eu cancelo",
      "se continuar a ficar atrasado eu cancelo",
      "se seguir a demorar eu cancelo",
      "se permanecer a demorar eu cancelo",
      "se ficar a demorar eu cancelo",
      // composição começar/voltar a + ficar atrasado
      "se começar a ficar atrasado eu cancelo",
      "se voltar a ficar atrasado eu cancelo",
      "caso comece a ficar atrasado me avisa",
      "não queria saber se começar a ficar atrasado",
      // variantes das mesmas construções, todos os ramos
      "se continua a demorar eu cancelo",
      "se começa a demorar eu cancelo",
      "se volta a demorar eu cancelo",
      "não segue demorando",
      "não continua demorando",
      "não me avisa se vai continuar a demorar",
      "se for pra continuar a demorar eu cancelo",
      "me avisa se for continuar a demorar",
      "quando continuar a demorar me avisa",
      "se não continuar a demorar eu espero",
      "não queria saber se seguir a demorar",
      "se continuarem a demorar eu cancelo",
      "se continue a demorar eu cancelo",
      "se começar a ficar atrasada eu cancelo",
      "se voltarem a ficar atrasados eu cancelo",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // positiva que já respondia (controles)
      "queria saber se continua demorando",
      "me avisa se continua demorando",
      "queria saber se segue demorando",
      "me avisa se segue demorando",
      "queria saber se fica demorando",
      "me avisa se segue atrasado",
      "se segue demorando eu cancelo, cadê meu pedido?",
      "me avisa se continuar a demorar",
      "queria saber se continuar a demorar",
      "me fala se continuar a demorar",
      "me avisa se continuar a ficar atrasado",
      "me avisa se começar a ficar atrasado",
      "queria saber se começar a ficar atrasado",
      "me avisa se voltar a ficar atrasado",
      "se começar a ficar atrasado eu cancelo, cadê meu pedido?",
      // variantes positivas das mesmas construções
      "me avisa se continua a demorar",
      "me avisa se começa a demorar",
      "me avisa se volta a demorar",
      "meu pedido segue demorando",
      "segue demorando?",
      "me avisa se vai continuar a demorar",
      "me avisa se seguir a demorar",
      "queria saber se seguir a demorar",
      "me avisa se continue a demorar",
      "me avisa se começar a ficar atrasada",
      "queria saber se voltarem a ficar atrasados",
    ]) {
      responde(msg);
    }
  });
});

describe("correções da reauditoria final 14 (A10-C10, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A10. 'existir/ocorrer/acontecer' no existencial hipotético silencia; positiva com atraso e escape respondem", () => {
    for (const msg of [
      // frases da reauditoria final 14
      "se existir demora eu cancelo",
      "se ocorrer demora eu cancelo",
      "se acontecer demora eu cancelo",
      "se existir mesmo demora eu cancelo",
      "se existir muita demora eu cancelo",
      "se existir um pouco de demora eu cancelo",
      "se existir uma segunda demora eu cancelo",
      "se ocorrer mesmo demora eu cancelo",
      "se acontecer muita demora eu cancelo",
      "quando existir demora me avisa",
      "quando ocorrer demora me avisa",
      "quando acontecer demora me avisa",
      "me avisa se existir demora",
      "me avisa se ocorrer demora",
      "me avisa se acontecer demora",
      "não queria saber se existir demora",
      "não queria saber se ocorrer demora",
      "não queria saber se acontecer demora",
      "não me avisa se existir demora",
      "se não existir demora eu espero",
      // controles que têm que seguir silenciando
      "se existir qualquer demora eu cancelo",
      "se existir atraso eu cancelo",
      "me avisa se existir atraso",
      "não queria saber se existir atraso",
      "se existirem demoras eu cancelo",
      "se ocorrerem demoras eu cancelo",
      "se acontecerem demoras eu cancelo",
      // variantes do mesmo slot, todos os ramos
      "caso existir demora me avisa",
      "se ocorrer atraso eu cancelo",
      "se acontecer qualquer atraso eu cancelo",
      "não me avisa se ocorrer demora",
      "se não acontecer demora eu espero",
      "quando existirem demoras me avisa",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // positiva com atraso que silenciava (furo da reauditoria)
      "queria saber se existir atraso",
      "queria saber se ocorrer atraso",
      "queria saber se acontecer atraso",
      "me diz se existir atraso",
      "me diz se ocorrer atraso",
      "me diz se acontecer atraso",
      "me fala se existir atraso",
      "queria saber se existirem atrasos",
      "queria saber se ocorrerem atrasos",
      "queria saber se acontecerem atrasos",
      // controles que já respondiam
      "queria saber se existir demora",
      "me fala se existir demora",
      "se existir demora eu cancelo, cadê meu pedido?",
      // variantes positivas do mesmo slot
      "queria saber se existir qualquer demora",
      "queria saber se existir qualquer atraso",
      "me diz se acontecer demora",
    ]) {
      responde(msg);
    }
  });

  test("B10. 'me fala/conta/confirma/responde se tiver/houver/haja' responde; instrução e negada silenciam", () => {
    for (const msg of [
      // frases da reauditoria final 14
      "me fala se haja demora",
      "me fala se haja atraso",
      "me conta se haja demora",
      "me conta se haja atraso",
      "me confirma se haja atraso",
      "me responde se haja atraso",
      "avisa pra mim se haja demora",
      "avisa pra mim se haja atraso",
      "me fala se tenha atraso",
      "me fala se houver atraso",
      "me fala se tiver atraso",
      "me fala se exista atraso",
      "me conta se exista demora",
      "me fala se tiver mesmo demora",
      "me fala se houver qualquer demora",
      "me fala se meu pedido tiver demora",
      "fala pra mim se tiver demora",
      "conta pra mim se houver atraso",
      // controles que já respondiam
      "me diz se haja demora",
      "me diz se tiver atraso",
      "me diz se houver demora",
      "me diz se tenha atraso",
      "queria saber se tiver demora",
      "me fala se vai demorar",
      "me fala se tem demora",
      "me fala se há demora",
      "me fala se existe demora",
      "me conta se vai demorar",
      // variantes positivas do mesmo slot
      "me informa se tiver demora",
      "confirma pra mim se houver atraso",
      "me responde se existir demora",
      "me conta se tenha atraso",
      "me fala se der demora",
      "avisa pra mim se tiver demora",
    ]) {
      responde(msg);
    }
    for (const msg of [
      // instrução segue silêncio (controle)
      "me avisa se haja demora",
      "me avisa se tiver demora",
      // negada do mesmo slot não vira pergunta
      "não me fala se tiver demora",
      "não me conta se houver atraso",
      "não fala pra mim se tiver demora",
      "não avisa pra mim se haja demora",
      "nem me confirma se haja atraso",
    ]) {
      silencio(msg);
    }
  });

  test("C10. passado dos auxiliares silencia na hipótese/negada; positiva, reclamação e escape respondem", () => {
    for (const msg of [
      // frases da reauditoria final 14: começou/voltou/continuou a
      "se começou a demorar eu cancelo",
      "se voltou a demorar eu cancelo",
      "se continuou a demorar eu cancelo",
      "se começou a atrasar eu cancelo",
      "se voltou a atrasar eu cancelo",
      "se continuou a atrasar eu cancelo",
      "caso começou a demorar me avisa",
      "quando começou a demorar me avisa",
      "se meu pedido começou a demorar eu cancelo",
      "se as pizzas começaram a demorar eu cancelo",
      "se começou mesmo a demorar eu cancelo",
      "se voltaram a demorar eu cancelo",
      "não queria saber se começou a demorar",
      "não queria saber se voltou a demorar",
      "não me avisa se começou a demorar",
      "se não começou a demorar eu espero",
      "se começou a ficar atrasado eu cancelo",
      "se começou a ficar atrasada eu cancelo",
      "se começou a ficar atrasado me avisa",
      // frases da reauditoria: seguiu/continuou/ficou/permaneceu
      "se seguiu demorando eu cancelo",
      "se continuou demorando eu cancelo",
      "se ficou demorando eu cancelo",
      "se permaneceu demorando eu cancelo",
      "se seguiram demorando eu cancelo",
      "se continuaram demorando eu cancelo",
      "se ficaram demorando eu cancelo",
      "se seguiu atrasado eu cancelo",
      "se continuou atrasado eu cancelo",
      "se ficou atrasado eu cancelo",
      "se permaneceu atrasado eu cancelo",
      "caso seguiu demorando me avisa",
      "caso continuou demorando me avisa",
      "quando seguiu demorando me avisa",
      "não queria saber se seguiu demorando",
      "não queria saber se continuou demorando",
      "não me avisa se seguiu demorando",
      // controles que já silenciavam
      "se estava demorando eu cancelo",
      "se tava demorando eu cancelo",
      "se estavam demorando eu cancelo",
      "caso estava demorando me avisa",
      "não queria saber se estava demorando",
      "se estava atrasado eu cancelo",
      // variantes do mesmo slot, todos os ramos
      "se continuaram a demorar eu cancelo",
      "não queria saber se continuou a demorar",
      "se permaneceram demorando eu cancelo",
      "não seguiu demorando",
      "não começou a demorar",
      "se seguiu atrasando eu cancelo",
      "caso ficou demorando me avisa",
      "se meu pedido seguiu demorando eu cancelo",
      "não me fala se começou a demorar",
      "não fala pra mim se seguiu demorando",
      "se permaneceu a demorar eu cancelo",
      // menor barato junto: futuro/condicional dos mesmos auxiliares
      "se seguirá demorando eu cancelo",
      "se continuará demorando eu cancelo",
      "se ficará demorando eu cancelo",
      "se começará a demorar eu cancelo",
      "se voltará a demorar eu cancelo",
      "caso seguirá demorando me avisa",
      "não queria saber se seguirá demorando",
      "se seguiria demorando eu cancelo",
      "se continuaria demorando eu cancelo",
      "se começaria a demorar eu cancelo",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // positiva que já respondia (controles)
      "me avisa se começou a demorar",
      "queria saber se começou a demorar",
      "me fala se começou a demorar",
      "me avisa se seguiu demorando",
      "me avisa se estava demorando",
      "queria saber se voltou a demorar",
      "queria saber se seguiu demorando",
      "meu pedido começou a demorar",
      "meu pedido seguiu demorando",
      "começou a demorar?",
      "se começou a demorar eu cancelo, cadê meu pedido?",
      "se seguiu demorando eu cancelo, cadê meu pedido?",
      // variantes positivas das mesmas construções
      "me avisa se continuou a demorar",
      "queria saber se ficou demorando",
      "me fala se permaneceu atrasado",
      "me avisa se começou a ficar atrasado",
      "queria saber se seguirá demorando",
      "me conta se começou a demorar",
    ]) {
      responde(msg);
    }
  });
});

describe("correções da reauditoria final 15 (A11-D11, slots generalizados)", () => {
  const base = {
    mensagem: "vai demorar?",
    telefoneCliente: FONE,
    configTempos: CONFIG,
    agoraMs: AGORA,
  };
  const perto50 = () => [pedido({ preparoIniciadoEm: isoMinutosAtras(50) })];
  const silencio = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(false);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({
      acao: "silencio",
      faixa: "nao_e_pergunta",
      avisarAtendente: false,
    });
  };
  const responde = (msg: string) => {
    expect(detectarPerguntaDemora(msg), msg).toBe(true);
    expect(
      decidirDemoraPedido({ ...base, mensagem: msg, pedidos: perto50() }),
      msg,
    ).toMatchObject({ acao: "responder", faixa: "perto" });
  };

  test("A11. 'se existisse/ocorresse/acontecesse demora' silencia; positiva com atraso e escape respondem", () => {
    for (const msg of [
      // frases da reauditoria final 15
      "se existisse demora eu cancelava",
      "se ocorresse demora eu cancelava",
      "se acontecesse demora eu cancelava",
      "se existisse mesmo demora eu cancelava",
      "se existisse muita demora eu cancelava",
      "se existisse um pouco de demora eu cancelava",
      "se existisse uma segunda demora eu cancelava",
      "caso existisse demora me avisa",
      "quando existisse demora me avisa",
      "me avisa se existisse demora",
      "não queria saber se existisse demora",
      "não me avisa se existisse demora",
      "se não existisse demora eu esperava",
      // controles que têm que seguir silenciando
      "se houvesse demora eu cancelava",
      "se tivesse demora eu cancelava",
      "caso houvesse demora me avisa",
      "não queria saber se houvesse demora",
      "se existisse qualquer demora eu cancelava",
      "se existisse atraso eu cancelava",
      // variantes do mesmo slot, todos os ramos
      "se existissem demoras eu cancelava",
      "se ocorressem atrasos eu cancelava",
      "caso acontecesse atraso me avisa",
      "quando acontecesse demora me avisa",
      "me avisa se ocorresse atraso",
      "não me avisa se acontecesse demora",
      "se não ocorresse demora eu esperava",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // positiva com atraso que silenciava (furo da reauditoria)
      "queria saber se existisse atraso",
      "me diz se existisse atraso",
      "me diz se ocorresse atraso",
      "me conta se acontecesse atraso",
      "me fala se existisse atraso",
      "queria saber se existissem atrasos",
      // controles que já respondiam
      "queria saber se houvesse atraso",
      "me fala se tivesse atraso",
      "queria saber se existisse demora",
      "se existisse demora eu cancelava, cadê meu pedido?",
      // variantes positivas do mesmo slot
      "queria saber se existisse qualquer atraso",
      "me confirma se acontecesse demora",
      "queria saber se ocorressem atrasos",
    ]) {
      responde(msg);
    }
  });

  test("B11. imperfeito dos auxiliares e 'esteve demorando' silenciam na hipótese; positiva e escape respondem", () => {
    for (const msg of [
      // frases da reauditoria final 15: começava/voltava/continuava a
      "se começava a demorar eu cancelava",
      "se voltava a demorar eu cancelava",
      "se continuava a demorar eu cancelava",
      "se começava a atrasar eu cancelava",
      "se voltava a atrasar eu cancelava",
      "se começavam a demorar eu cancelava",
      "se as pizzas começavam a demorar eu cancelava",
      // seguia/continuava/ficava/permanecia demorando/atrasado
      "se meu pedido seguia demorando eu cancelava",
      "se seguia demorando eu cancelava",
      "se continuava demorando eu cancelava",
      "se ficava demorando eu cancelava",
      "se permanecia demorando eu cancelava",
      "se seguiam demorando eu cancelava",
      "se continuavam demorando eu cancelava",
      "se seguia atrasado eu cancelava",
      "se permanecia atrasado eu cancelava",
      "caso seguia demorando me avisa",
      "caso ficava demorando me avisa",
      "quando continuava demorando me avisa",
      "não queria saber se seguia demorando",
      "não queria saber se começava a demorar",
      "não me avisa se continuava demorando",
      "se não seguia demorando eu esperava",
      "se não começava a demorar eu esperava",
      "se começava a ficar atrasado eu cancelava",
      "se continuava a ficar atrasado eu cancelava",
      "se voltava a ficar atrasado eu cancelava",
      // perfeito de estar no mesmo slot
      "se esteve demorando eu cancelo",
      "se estiveram demorando eu cancelo",
      "se esteve atrasado eu cancelo",
      // controles que já silenciavam
      "se estava demorando eu cancelava",
      "se ficavam atrasados eu cancelava",
      // variantes do mesmo slot, todos os ramos
      "se ficavam demorando eu cancelava",
      "se permaneciam demorando eu cancelava",
      "não seguia demorando",
      "não começava a demorar",
      "não me avisa se esteve demorando",
      "caso esteve demorando me avisa",
      "quando esteve demorando me avisa",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // positiva que já respondia (controles)
      "queria saber se seguia demorando",
      "queria saber se começava a demorar",
      "me fala se continuava demorando",
      "me conta se voltava a demorar",
      "me avisa se seguia demorando",
      "meu pedido seguia demorando",
      "seguia demorando?",
      "se seguia demorando eu cancelava, cadê meu pedido?",
      // variantes positivas das mesmas construções
      "queria saber se esteve demorando",
      "me avisa se esteve demorando",
      "me fala se permanecia atrasado",
      "se começava a demorar eu cancelava, cadê meu pedido?",
    ]) {
      responde(msg);
    }
  });

  test("C11. subjuntivo imperfeito dos auxiliares silencia; 'me fala/conta/diz/confirma se demorasse' responde", () => {
    for (const msg of [
      // frases da reauditoria final 15
      "se começasse a demorar eu cancelava",
      "se voltasse a demorar eu cancelava",
      "se continuasse a demorar eu cancelava",
      "se seguisse a demorar eu cancelava",
      "se voltasse a atrasar eu cancelava",
      "se continuasse a atrasar eu cancelava",
      "se começassem a demorar eu cancelava",
      "se permanecesse demorando eu cancelava",
      "se permanecesse atrasado eu cancelava",
      "se permanecessem demorando eu cancelava",
      "caso começasse a demorar me avisa",
      "caso permanecesse demorando me avisa",
      "não queria saber se permanecesse demorando",
      "não me avisa se começasse a demorar",
      "não me avisa se permanecesse demorando",
      "se não permanecesse demorando eu esperava",
      "se começasse a ficar atrasado eu cancelava",
      "se continuasse a ficar atrasado eu cancelava",
      "se voltasse a ficar atrasado eu cancelava",
      // controles que já silenciavam
      "se seguisse demorando eu cancelava",
      "se continuasse demorando eu cancelava",
      "se ficasse demorando eu cancelava",
      "se seguisse atrasado eu cancelava",
      "se demorasse eu cancelava",
      "se estivesse demorando eu cancelava",
      "não me fala se demorasse",
      // variantes do mesmo slot
      "se permanecesse a demorar eu cancelava",
      "se ficasse a demorar eu cancelava",
      "me avisa se demorasse",
      "me avisa se estivesse demorando",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // cauda da indireta que silenciava (furo da reauditoria)
      "me fala se demorasse",
      "me conta se demorasse",
      "me diz se demorasse",
      "me confirma se demorasse",
      "avisa pra mim se demorasse",
      "me fala se atrasasse",
      "me fala se estivesse demorando",
      // controles que já respondiam
      "queria saber se demorasse",
      "queria saber se estivesse demorando",
      "queria saber se começasse a demorar",
      "me fala se começasse a demorar",
      "me avisa se começasse a demorar",
      "queria saber se permanecesse demorando",
      "me conta se permanecesse demorando",
      "se começasse a demorar eu cancelava, cadê meu pedido?",
      // variantes positivas do mesmo slot
      "me informa se atrasasse",
      "diz pra mim se demorasse",
      "me conta se estivesse atrasado",
      "me fala se meu pedido demorasse",
    ]) {
      responde(msg);
    }
  });

  test("D11. 'se vai/for ter/haver/existir/ocorrer/acontecer demora' silencia; positiva com atraso e escape respondem", () => {
    for (const msg of [
      // frases da reauditoria final 15
      "se vai ter demora eu cancelo",
      "se vai haver demora eu cancelo",
      "se vai existir demora eu cancelo",
      "se vai ocorrer demora eu cancelo",
      "se vai acontecer demora eu cancelo",
      "se for ter demora eu cancelo",
      "se for haver demora eu cancelo",
      "se for existir demora eu cancelo",
      "se vai ter atraso eu cancelo",
      "se vai existir qualquer demora eu cancelo",
      "caso vai ter demora me avisa",
      "quando vai ter demora me avisa",
      "me avisa se vai ter demora",
      "não queria saber se vai ter demora",
      "não me avisa se vai ter demora",
      // controles que já silenciavam
      "se vai demorar eu cancelo",
      "se for demorar eu cancelo",
      "se não vai ter demora eu espero",
      "se vai ter qualquer demora eu cancelo",
      // variantes do mesmo slot, todos os ramos
      "se for ocorrer demora eu cancelo",
      "se for acontecer atraso eu cancelo",
      "se vão ter demoras eu cancelo",
      "caso for existir atraso me avisa",
      "me avisa se vai existir atraso",
      "não me avisa se for ter demora",
      "se vai ter muita demora eu cancelo",
      "se vai existir um pouco de demora eu cancelo",
    ]) {
      silencio(msg);
    }
    for (const msg of [
      // positiva com atraso que silenciava (furo da reauditoria)
      "queria saber se vai existir atraso",
      "me diz se vai ocorrer atraso",
      "queria saber se for existir atraso",
      "me fala se vai existir atraso",
      // controles que já respondiam
      "queria saber se vai ter atraso",
      "queria saber se vai haver atraso",
      "me fala se vai ter demora",
      "se vai ter demora eu cancelo, cadê meu pedido?",
      // variantes positivas do mesmo slot
      "queria saber se vai acontecer atraso",
      "me conta se for haver atraso",
      "queria saber se vai ter qualquer atraso",
      "me fala se vai existir qualquer demora",
    ]) {
      responde(msg);
    }
  });
});
