import { describe, expect, it } from "vitest";
import {
  FRASES_CERTEZA,
  FRASES_CERTEZA_ESCRITA_ERRADA,
  FRASES_DUVIDA,
  MENSAGEM_DESPEDIDA,
  MENSAGEM_DUVIDA,
  avaliarMensagem,
  avaliarMensagemApagada,
  avaliarMensagemEditada,
  classificarDesistencia,
  normalizar,
} from "./desistencia";
import {
  DESISTENCIA_APOS_MS,
  ESTADO_SILENCIO_INICIAL,
  RESGATE_APOS_MS,
  RESGATE_ATE_MS,
  avaliarSilencio,
  registrarEventoSilencio,
  type EstadoSilencio,
} from "./silencio";
import {
  confirmarDesistenciaAprendida,
  criarArmazenamentoMemoria,
  frasesAprendidasCerteza,
  limparFraseParaGuardar,
  registrarAindaQuer,
  registrarFraseNova,
} from "./aprendizado";

describe("listas completas", () => {
  it("toda frase de certeza classifica como certeza", () => {
    for (const frase of FRASES_CERTEZA) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
    }
  });
  it("toda frase de dúvida classifica como dúvida", () => {
    for (const frase of FRASES_DUVIDA) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("duvida");
    }
  });
  it("escrita errada/abreviações classificam como certeza", () => {
    for (const frase of FRASES_CERTEZA_ESCRITA_ERRADA) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
    }
  });
  it("eskese/esqueçe são o 'esquece' da dúvida", () => {
    expect(classificarDesistencia("eskese").tipo).toBe("duvida");
    expect(classificarDesistencia("esqueçe").tipo).toBe("duvida");
  });
});

describe("normalização e erro pequeno", () => {
  it("tira acento e pontuação", () => {
    expect(classificarDesistencia("NÃO QUERO MAIS!!!").tipo).toBe("certeza");
    expect(classificarDesistencia("cancela...").tipo).toBe("certeza");
    expect(normalizar("Tá demorando?!")).toBe("ta demorando");
  });
  it("junta letras repetidas", () => {
    expect(classificarDesistencia("desistiii").tipo).toBe("certeza");
    expect(classificarDesistencia("cancelaaa").tipo).toBe("certeza");
    expect(classificarDesistencia("naaaao quero mais").tipo).toBe("certeza");
  });
  it("aceita erro pequeno de escrita novo", () => {
    expect(classificarDesistencia("desisiti").tipo).toBe("certeza"); // transposição
    expect(classificarDesistencia("cansela ai").tipo).toBe("certeza");
    expect(classificarDesistencia("quero canselar").tipo).toBe("certeza");
    expect(classificarDesistencia("ta demorano").tipo).toBe("duvida");
  });
  it("não confunde frase comum de pedido", () => {
    for (const frase of ["quero uma pizza", "quero pedir uma calabresa", "pode mandar", "vou querer uma coca", "quero mais uma"]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    }
  });
  it("certeza ganha da dúvida quando as duas aparecem", () => {
    expect(classificarDesistencia("esquece isso").tipo).toBe("certeza");
    expect(classificarDesistencia("hoje não vou pedir").tipo).toBe("certeza");
    expect(classificarDesistencia("deixa pra lá").tipo).toBe("certeza");
    expect(classificarDesistencia("tá demorando, desisti").tipo).toBe("certeza");
  });
});

describe("negações não são desistência", () => {
  it.each(["não quero cancelar", "não cancela", "não desisti", "ainda quero", "não quero desistir", "ainda quero pedir"])(
    "%s -> nenhum",
    (frase) => {
      const c = classificarDesistencia(frase);
      expect(c.tipo).toBe("nenhum");
      expect(c.aindaQuer).toBe(true);
    },
  );
  it("'não, cancela aí' continua certeza (vírgula separa)", () => {
    expect(classificarDesistencia("não, cancela aí").tipo).toBe("certeza");
  });
  it("'ainda quero cancelar' é certeza", () => {
    expect(classificarDesistencia("ainda quero cancelar").tipo).toBe("certeza");
  });
});

describe("decisão da mensagem", () => {
  it("certeza: para ciclo, despedida exata sem link, zera", () => {
    const d = avaliarMensagem("desisti");
    expect(d.acao).toBe("parar-ciclo");
    expect(d.mensagem).toBe("Tudo bem, eu entendo. Quando precisar, é só chamar de novo, tá? Tenha uma ótima noite 😊💛");
    expect(d.mensagem).toBe(MENSAGEM_DESPEDIDA);
    expect(d.contemLink).toBe(false);
    expect(d.mensagem).not.toContain("chefedapizza");
    expect(d.zerarContagem).toBe(true);
    expect(d.encerrarConversa).toBe(true);
  });
  it("dúvida: acolhe com texto aprovado + link, continua 6-9, nunca pergunta encerrar", () => {
    const d = avaliarMensagem("tá demorando");
    expect(d.acao).toBe("acolher-e-continuar");
    expect(d.mensagem).toBe(MENSAGEM_DUVIDA);
    expect(d.mensagem).toContain("chefedapizza.com.br/cardapio");
    expect(d.mensagem?.toLowerCase()).not.toContain("encerre");
    expect(d.continuaCiclo69).toBe(true);
    expect(d.perguntarEncerrar).toBe(false);
    expect(d.zerarContagem).toBe(false);
    expect(d.encerrarConversa).toBe(false);
  });
  it("nenhum: segue fluxo normal sem mensagem desta área", () => {
    const d = avaliarMensagem("quero uma pizza de calabresa");
    expect(d.acao).toBe("seguir-fluxo-normal");
    expect(d.mensagem).toBeNull();
  });
  it("editada para desisti para na hora; edição comum sem resposta", () => {
    expect(avaliarMensagemEditada("desisti").acao).toBe("parar-ciclo");
    expect(avaliarMensagemEditada("desisti").mensagem).toBe(MENSAGEM_DESPEDIDA);
    expect(avaliarMensagemEditada("quero calabresa").acao).toBe("sem-resposta");
    expect(avaliarMensagemEditada("quero calabresa").mensagem).toBeNull();
  });
  it("apagada: sem resposta, sem zerar", () => {
    const d = avaliarMensagemApagada();
    expect(d.acao).toBe("sem-resposta");
    expect(d.mensagem).toBeNull();
    expect(d.zerarContagem).toBe(false);
  });
});

describe("silêncio", () => {
  const t0 = 1_700_000_000_000;
  const ativo: EstadoSilencio = {
    conversaAtiva: true, ultimaAtividadeConfirmadaEm: t0,
    resgateEnviadoEm: null, fasePedido: "sem-pedido",
  };

  it("antes de 10 min: nada, com próxima avaliação aos 10", () => {
    const d = avaliarSilencio(ativo, t0 + RESGATE_APOS_MS - 1);
    expect(d.acao).toBe("nada");
    expect(d.proximaAvaliacaoEm).toBe(t0 + RESGATE_APOS_MS);
  });
  it("aos 10 min: resgate único com link", () => {
    const d = avaliarSilencio(ativo, t0 + RESGATE_APOS_MS);
    expect(d.acao).toBe("resgate");
    expect(d.mensagem).toContain("chefedapizza.com.br/cardapio");
    const depois = registrarEventoSilencio(ativo, { tipo: "resgate-enviado" }, t0 + RESGATE_APOS_MS);
    expect(avaliarSilencio(depois, t0 + 20 * 60 * 1000).acao).toBe("nada");
  });
  it("aos 30 min: desistência, zera sem despedida e sem mensagem", () => {
    const d = avaliarSilencio(ativo, t0 + DESISTENCIA_APOS_MS);
    expect(d.acao).toBe("desistencia-silencio");
    expect(d.mensagem).toBeNull();
    expect(d.zerarContagem).toBe(true);
    expect(d.encerrarConversa).toBe(true);
  });
  it("se só avaliar depois dos 30, não manda resgate atrasado", () => {
    expect(avaliarSilencio(ativo, t0 + 45 * 60 * 1000).acao).toBe("desistencia-silencio");
  });
  it("clique sozinho não zera o relógio", () => {
    const depois = registrarEventoSilencio(ativo, { tipo: "clique-sozinho" }, t0 + 25 * 60 * 1000);
    expect(depois).toBe(ativo);
    expect(avaliarSilencio(depois, t0 + DESISTENCIA_APOS_MS).acao).toBe("desistencia-silencio");
  });
  it("atividade confirmada e mensagem do cliente zeram o relógio", () => {
    for (const tipo of ["atividade-confirmada", "mensagem-cliente"] as const) {
      const depois = registrarEventoSilencio(ativo, { tipo }, t0 + 25 * 60 * 1000);
      expect(avaliarSilencio(depois, t0 + DESISTENCIA_APOS_MS).acao).toBe("nada");
      expect(depois.resgateEnviadoEm).toBeNull();
    }
  });
  it("cozinha/entrega: silêncio é espera, sem resgate nem desistência", () => {
    for (const fasePedido of ["cozinha", "entrega"] as const) {
      const estado = { ...ativo, fasePedido };
      expect(avaliarSilencio(estado, t0 + 60 * 60 * 1000).acao).toBe("espera");
    }
  });
  it("conversa inativa/sem atividade: nada", () => {
    expect(avaliarSilencio(ESTADO_SILENCIO_INICIAL, t0).acao).toBe("nada");
  });
});

describe("aprendizado de vocabulário", () => {
  it("guarda só a frase, sem nome/número/link", () => {
    expect(limparFraseParaGuardar("meu número é 86 99999-8888, fica pra proxima vez")).not.toMatch(/\d/);
    expect(limparFraseParaGuardar("olha chefedapizza.com.br/cardapio?c=a7k2 deixa pra depois")).not.toContain("chefedapizza");
    expect(limparFraseParaGuardar("86 99999-8888")).toBeNull();
  });
  it("frase nova entra candidata; frase já conhecida não aprende", async () => {
    const store = criarArmazenamentoMemoria();
    const r = await registrarFraseNova(store, "fica pra proxima vez");
    expect(r?.estado).toBe("candidata");
    expect(r?.pontos).toBe(0);
    expect(await registrarFraseNova(store, "desisti")).toBeNull();
  });
  it("3 clientes diferentes promovem a certeza; mesmo cliente não soma", async () => {
    const store = criarArmazenamentoMemoria();
    await registrarFraseNova(store, "fica pra proxima vez");
    await confirmarDesistenciaAprendida(store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "hash-a" });
    const repetido = await confirmarDesistenciaAprendida(store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "hash-a" });
    expect(repetido?.pontos).toBe(1);
    expect(repetido?.estado).toBe("candidata");
    await confirmarDesistenciaAprendida(store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "hash-b" });
    const terceiro = await confirmarDesistenciaAprendida(store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "hash-c" });
    expect(terceiro?.pontos).toBe(3);
    expect(terceiro?.estado).toBe("certeza");
    const aprendidas = await frasesAprendidasCerteza(store);
    expect(classificarDesistencia("fica pra proxima vez", aprendidas).tipo).toBe("certeza");
    expect(classificarDesistencia("fica pra proxima vez", aprendidas).via).toBe("aprendida");
  });
  it("atendente confirma: certeza na hora", async () => {
    const store = criarArmazenamentoMemoria();
    const r = await confirmarDesistenciaAprendida(store, "nao vai rolar hoje", { origem: "atendente" });
    expect(r?.estado).toBe("certeza");
    expect(r?.confirmadaPorAtendente).toBe(true);
  });
  it("'ainda quero' perde ponto e sai da certeza", async () => {
    const store = criarArmazenamentoMemoria();
    await confirmarDesistenciaAprendida(store, "nao vai rolar hoje", { origem: "atendente" });
    const r = await registrarAindaQuer(store, "nao vai rolar hoje");
    expect(r?.estado).toBe("candidata");
    expect(r?.pontos).toBe(0);
    expect(await frasesAprendidasCerteza(store)).toEqual([]);
  });
  it("recusa número de telefone como identificador de cliente", async () => {
    const store = criarArmazenamentoMemoria();
    await expect(
      confirmarDesistenciaAprendida(store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "86999998888" }),
    ).rejects.toThrow();
  });
});

describe("auditoria F1 — frase curta com objeto não mata pedido", () => {
  it.each([
    "não quero cebola", "não quero borda", "não quero refrigerante",
    "não quero mais uma coca", "não quero mais cebola",
    "não precisa de troco", "não precisa de guardanapo",
    "não precisa entregar, eu busco",
    "cancela a coca, deixa só a pizza", "cancela o refrigerante",
    "quero cancelar a coca", "pode esquecer a coca",
    "não vou querer cebola", "hoje não vou pedir coca",
  ])("%s -> nenhum", (frase) => {
    expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    expect(avaliarMensagem(frase).acao).toBe("seguir-fluxo-normal");
  });
  it("desistência verdadeira continua certeza", () => {
    for (const frase of [
      "não quero", "não quero mais", "não quero mais, obrigado",
      "eu não quero mais", "cancela", "cancela aí", "cancela o pedido",
      "quero cancelar meu pedido", "não precisa", "não precisa mais nada",
      "desisti", "então desisti, obrigado", "pode parar",
    ]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
    }
  });
});

describe("auditoria F2 — negações variantes e correção", () => {
  it.each([
    "não quero mais cancelar", "não quero que cancele",
    "não quero que você cancele", "não precisa cancelar",
    "não vou mais cancelar", "não quero mais desistir",
    "não pretendo cancelar", "nunca vou desistir", "jamais vou desistir",
    "desistir nunca", "sem cancelar, por favor",
    "cancela? não, quero continuar", "desisti nada, quero uma pizza",
    "não tenho intenção de cancelar",
  ])("%s -> nenhum/aindaQuer", (frase) => {
    const c = classificarDesistencia(frase);
    expect(c.tipo, frase).toBe("nenhum");
    expect(c.aindaQuer, frase).toBe(true);
  });
  it("correção posterior vence; certeza posterior também vence", () => {
    expect(classificarDesistencia("desisti, quero uma pizza").tipo).toBe("nenhum");
    expect(classificarDesistencia("ainda quero, cancela aí").tipo).toBe("certeza");
    expect(classificarDesistencia("não, cancela aí").tipo).toBe("certeza");
  });
});

describe("auditoria F3 — pagar não é parar; terceira pessoa não desiste", () => {
  it.each(["pode pagar no pix?", "pode pagar na entrega", "ele desistiu de pedir"])(
    "%s -> nenhum",
    (frase) => {
      expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    },
  );
});

describe("auditoria F4 — dúvida não dispara em frase comum", () => {
  it.each([
    "deixa eu ver o cardápio", "deixa a pizza na portaria",
    "deixa sem cebola", "não esquece a coca",
    "não esquece de mandar guardanapo", "deixo aqui meu endereço",
    "vou sair pra buscar", "hoje não tem calabresa?",
  ])("%s -> nenhum", (frase) => {
    expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
  });
  it("dúvida verdadeira continua dúvida", () => {
    for (const frase of ["deixa", "esquece", "vou sair", "hoje não", "agora não"]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("duvida");
    }
  });
});

describe("auditoria F5 — pergunta/hipótese de cancelar não para o ciclo", () => {
  it.each([
    "posso cancelar?", "como cancela?", "dá pra cancelar?",
    "e se eu desistir, devolve o pix?", "se eu cancelar, perco o dinheiro?",
  ])("%s -> nenhum", (frase) => {
    expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    expect(avaliarMensagem(frase).acao).toBe("seguir-fluxo-normal");
  });
});

describe("auditoria F6 — entregue sem resgate nem desistência", () => {
  const t0 = 1_700_000_000_000;
  it("sequência completa: entregue -> obrigado -> 10/30 min = espera", () => {
    let estado: EstadoSilencio = {
      conversaAtiva: true, ultimaAtividadeConfirmadaEm: t0,
      resgateEnviadoEm: null, fasePedido: "entrega",
    };
    estado = registrarEventoSilencio(estado, { tipo: "pedido-entregue" }, t0 + 5 * 60 * 1000);
    estado = registrarEventoSilencio(estado, { tipo: "mensagem-cliente" }, t0 + 6 * 60 * 1000);
    expect(estado.fasePedido).toBe("entregue");
    expect(avaliarSilencio(estado, t0 + 16 * 60 * 1000).acao).toBe("espera");
    expect(avaliarSilencio(estado, t0 + 60 * 60 * 1000).acao).toBe("espera");
    expect(avaliarSilencio(estado, t0 + 60 * 60 * 1000).mensagem).toBeNull();
  });
  it("nova-conversa reabre relógio; atividade após entregue é pedido novo", () => {
    const entregue: EstadoSilencio = {
      conversaAtiva: true, ultimaAtividadeConfirmadaEm: t0,
      resgateEnviadoEm: null, fasePedido: "entregue",
    };
    const nova = registrarEventoSilencio(entregue, { tipo: "nova-conversa" }, t0 + 60 * 60 * 1000);
    expect(nova.fasePedido).toBe("sem-pedido");
    expect(avaliarSilencio(nova, t0 + 70 * 60 * 1000).acao).toBe("resgate");
    const montando = registrarEventoSilencio(entregue, { tipo: "atividade-confirmada" }, t0 + 60 * 60 * 1000);
    expect(montando.fasePedido).toBe("montando");
  });
  it("resgate tardio tem janela máxima: 19:59 manda, 20:00/29:59 não", () => {
    const ativo: EstadoSilencio = {
      conversaAtiva: true, ultimaAtividadeConfirmadaEm: t0,
      resgateEnviadoEm: null, fasePedido: "sem-pedido",
    };
    expect(avaliarSilencio(ativo, t0 + RESGATE_ATE_MS - 1000).acao).toBe("resgate");
    expect(avaliarSilencio(ativo, t0 + RESGATE_ATE_MS).acao).toBe("nada");
    expect(avaliarSilencio(ativo, t0 + DESISTENCIA_APOS_MS - 1000).acao).toBe("nada");
    expect(avaliarSilencio(ativo, t0 + DESISTENCIA_APOS_MS).acao).toBe("desistencia-silencio");
  });
});

describe("auditoria F7 — travas do aprendizado", () => {
  it("palavra comum/curta e frase conhecida não promovem", async () => {
    const store = criarArmazenamentoMemoria();
    expect(await confirmarDesistenciaAprendida(store, "pizza", { origem: "atendente" })).toBeNull();
    expect(await confirmarDesistenciaAprendida(store, "quero uma pizza", { origem: "atendente" })).toBeNull();
    expect(await confirmarDesistenciaAprendida(store, "esquece", { origem: "atendente" })).toBeNull();
    expect(await registrarFraseNova(store, "pizza")).toBeNull();
    expect(await frasesAprendidasCerteza(store)).toEqual([]);
    expect(classificarDesistencia("quero uma pizza", await frasesAprendidasCerteza(store)).tipo).toBe("nenhum");
  });
  it("registro antigo de palavra comum é filtrado e não mata pedido", async () => {
    const store = criarArmazenamentoMemoria();
    await store.salvar({
      frase: "pizza", pontos: 5, clientesQueConfirmaram: [],
      confirmadaPorAtendente: true, estado: "certeza",
    });
    expect(await frasesAprendidasCerteza(store)).toEqual([]);
    // Mesmo se a frase aprendida chegar ao classificador, o trecho estrito protege.
    expect(classificarDesistencia("quero uma pizza", ["pizza"]).tipo).toBe("nenhum");
  });
  it("'ainda quero' não é desfeito sem ponto novo", async () => {
    const store = criarArmazenamentoMemoria();
    for (const hash of ["hash-a", "hash-b", "hash-c", "hash-d", "hash-e"]) {
      await confirmarDesistenciaAprendida(store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: hash });
    }
    const rebaixada = await registrarAindaQuer(store, "fica pra proxima vez");
    expect(rebaixada?.estado).toBe("candidata");
    const reconfirmada = await confirmarDesistenciaAprendida(
      store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "hash-a" },
    );
    expect(reconfirmada?.estado).toBe("candidata");
    expect(await frasesAprendidasCerteza(store)).toEqual([]);
    // Cliente novo com ponto novo pode repromover.
    const repromovida = await confirmarDesistenciaAprendida(
      store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "hash-f" },
    );
    expect(repromovida?.estado).toBe("certeza");
  });
  it("não guarda nome nem rua", () => {
    expect(limparFraseParaGuardar("sou a Maria Silva da rua das Flores, fica pra depois")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("moro na rua das flores fica pra depois")).toBeNull();
    expect(limparFraseParaGuardar("meu nome é Maria, nao vai rolar")).toBe("nao vai rolar");
    expect(limparFraseParaGuardar("fica pra depois Maria Silva")).toBe("fica pra depois");
  });
  it("recusa telefone com letra colada como identificador", async () => {
    const store = criarArmazenamentoMemoria();
    await expect(
      confirmarDesistenciaAprendida(store, "fica pra proxima vez", { origem: "cliente-confirmou", clienteHash: "86999998888abc" }),
    ).rejects.toThrow();
  });
});

describe("reauditoria F9 — encerrar: negação/pergunta/hipótese de cada verbo", () => {
  it.each([
    // encerrar (colapso: encerar/encera/poso) — os casos da reauditoria
    "não quero encerrar", "não vou encerrar", "não pretendo encerrar",
    "sem encerrar", "jamais vou encerrar", "nunca vou encerrar",
    "não pode encerrar", "não encerra", "não encerra não, quero pizza",
    "posso encerrar?", "como encerra?", "como encerro?",
    "se eu encerrar, perco?", "dá pra encerrar?", "caso eu encerre, devolve?",
    "de jeito nenhum vou encerrar", "nem pensar em encerrar",
    "jamais encerraria", "não tenho intenção de encerrar",
    "não é pra encerrar", "encerrar nunca", "quero saber se posso encerrar",
    // os outros verbos, mesma família
    "não quero cancelar", "posso cancelar?", "como cancela?",
    "se eu cancelar, perco?", "não quero desistir", "posso desistir?",
    "como desisto?", "se eu desistir, devolve?", "não quero parar",
    "posso parar?", "como paro?", "se eu parar, perco?",
  ])("%s -> nenhum", (frase) => {
    expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    expect(avaliarMensagem(frase).acao).toBe("seguir-fluxo-normal");
  });
  it("encerrar de verdade continua certeza; abertura estrita vale p/ encera", () => {
    for (const frase of ["encerra", "pode encerrar", "quero encerrar", "encerra aí, obrigado"]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
    }
    // "cebola encerra" não é o cliente encerrando (frase estrita).
    expect(classificarDesistencia("cebola encerra").tipo).toBe("nenhum");
    expect(classificarDesistencia("ele encerrou").tipo).toBe("nenhum");
    expect(classificarDesistencia("pode passar").tipo).toBe("nenhum");
  });
});

describe("reauditoria F10 — correção de quem quer vence desistência anterior", () => {
  it.each([
    "não quero mais nada, só a pizza",
    "não precisa de nada, só entrega a pizza",
    "não precisa mais nada, só a pizza",
    "não vou querer mais nada, só a pizza",
    "só a pizza, não quero mais nada",
    "só a pizza, não precisa de nada",
    "desisti, quero pizza", "cancela, quero pizza",
    "deixa pra lá, quero só pizza", "esquece isso, quero pizza",
    "desisti, manda uma pizza", "cancela, manda uma pizza aí",
    "desisti, traz uma pizza", "desisti não, quero só pizza",
    "não quero mais esperar, manda logo",
    "cansei de esperar, manda logo minha pizza",
    // sem vírgula, mesmo trecho
    "desisti quero pizza", "cancela manda uma pizza",
    "não quero mais nada só a pizza", "cansei de esperar manda logo",
    "deixa pra lá quero só pizza",
    // variantes da mesma família
    "desisti não", "cancela não", "tá demorando, manda logo",
    "quero uma pizza, não quero mais nada",
  ])("%s -> nenhum/aindaQuer", (frase) => {
    const c = classificarDesistencia(frase);
    expect(c.tipo, frase).toBe("nenhum");
    expect(c.aindaQuer, frase).toBe(true);
  });
  it("F1 continua nenhum e desistência posterior continua vencendo", () => {
    for (const frase of [
      "não quero cebola", "cancela a coca, deixa só a pizza",
      "não quero pizza", "hoje não quero pizza",
      "quero pizza, cancela", "só a pizza, cancela",
      "desisti, quero pizza em outro lugar",
    ]) {
      const esperado = frase.includes("cancela") && !frase.includes("coca") || frase.includes("outro lugar")
        ? "certeza" : "nenhum";
      expect(classificarDesistencia(frase).tipo, frase).toBe(esperado);
    }
    expect(classificarDesistencia("não quero mais nada").tipo).toBe("certeza");
    expect(classificarDesistencia("desisti").tipo).toBe("certeza");
  });
});

describe("reauditoria F11 — aprendizado: saudação/comum e nome minúsculo", () => {
  it("saudação/conversa comum e item comum não promovem, nem por atendente", async () => {
    const store = criarArmazenamentoMemoria();
    for (const frase of [
      "pizza grande", "coca gelada", "troco pra cem", "entrega rápida",
      "boa noite", "tudo bem", "obrigado tchau", "bom dia", "boa tarde",
      "tudo certo", "até logo", "feliz ano novo", "xuxa menezes",
    ]) {
      expect(await confirmarDesistenciaAprendida(store, frase, { origem: "atendente" }), frase).toBeNull();
      expect(await registrarFraseNova(store, frase), frase).toBeNull();
    }
    expect(await frasesAprendidasCerteza(store)).toEqual([]);
    expect(classificarDesistencia("boa noite", await frasesAprendidasCerteza(store)).tipo).toBe("nenhum");
  });
  it("registro antigo de saudação/nome é filtrado", async () => {
    const store = criarArmazenamentoMemoria();
    for (const frase of ["boa noite", "tudo bem", "piza grande", "maria silva fica pra depois"]) {
      await store.salvar({
        frase, pontos: 5, clientesQueConfirmaram: [],
        confirmadaPorAtendente: true, estado: "certeza",
      });
    }
    expect(await frasesAprendidasCerteza(store)).toEqual([]);
  });
  it("nome minúsculo não é guardado: começo, meio e fim", () => {
    expect(limparFraseParaGuardar("maria silva fica pra depois")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("fica pra depois maria silva")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("fica maria silva pra depois")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("maria fica pra depois")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("maria silva")).toBeNull();
    expect(limparFraseParaGuardar("xuxa menezes fica pra depois")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("fica pra depois xuxa menezes")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("boa noite, fica pra depois")).toBe("fica pra depois");
    expect(limparFraseParaGuardar("boa noite")).toBeNull();
  });
  it("frase legítima continua aprendendo e guardando só a frase", async () => {
    const store = criarArmazenamentoMemoria();
    const r = await confirmarDesistenciaAprendida(
      store, "maria silva fica pra depois", { origem: "atendente" },
    );
    expect(r?.frase).toBe("fica pra depois");
    expect(r?.estado).toBe("certeza");
    expect(await frasesAprendidasCerteza(store)).toEqual(["fica pra depois"]);
    const r2 = await confirmarDesistenciaAprendida(
      store, "não vai rolar hoje", { origem: "atendente" },
    );
    expect(r2?.estado).toBe("certeza");
  });
});

describe("reauditoria F9/F10 — sonda extra: pergunta com ? e queria", () => {
  it.each(["pode encerrar?", "pode cancelar?", "pode parar?", "cancela?", "desisti?"])(
    "%s -> nenhum (pergunta)",
    (frase) => expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum"),
  );
  it("sem ? continua certeza; queria + verbo é desistência", () => {
    for (const frase of ["pode encerrar", "pode cancelar", "queria encerrar", "queria cancelar"]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
    }
    expect(classificarDesistencia("queria uma pizza").tipo).toBe("nenhum");
    expect(classificarDesistencia("queria cancelar a coca").tipo).toBe("nenhum");
  });
});

describe("reauditoria2 F12 — fecho/abertura 'sim'", () => {
  it.each([
    "cancela sim", "desisti sim", "encerra sim", "pode cancelar sim",
    "pode encerrar sim", "quero cancelar sim", "não quero mais sim",
    "não precisa sim", "cancela aí sim", "sim cancela",
    "sim, cancela", "cancela mesmo", "cancela então",
  ])("%s -> certeza", (frase) => {
    expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
    expect(avaliarMensagem(frase).acao).toBe("parar-ciclo");
  });
  it.each(["hoje não sim", "esquece sim", "deixa sim", "tá demorando sim", "sim hoje não"])(
    "%s -> duvida",
    (frase) => {
      expect(classificarDesistencia(frase).tipo, frase).toBe("duvida");
      expect(avaliarMensagem(frase).perguntarEncerrar).toBe(false);
    },
  );
  it("'sim' não afrouxa F1/F10: item e correção continuam nenhum", () => {
    for (const frase of [
      "cancela a coca sim", "não quero cebola sim", "sim quero pizza",
      "quero pizza sim", "manda uma pizza sim", "sim, manda uma pizza",
      "cancela não sim", "sim desisti não", "não cancela sim",
    ]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    }
    expect(classificarDesistencia("desisti, manda uma pizza sim").tipo).toBe("nenhum");
    expect(classificarDesistencia("desisti, manda uma pizza sim").aindaQuer).toBe(true);
  });
});

describe("reauditoria2 F12 — 'manda cancelar' não é pedido de novo", () => {
  it.each([
    "manda cancelar", "manda cancelar aí", "pode mandar cancelar",
    "manda logo cancelar", "manda encerrar", "pode mandar encerrar",
    "manda desistir", "traz cancelar", "manda cancelar sim",
    "manda cancelar o pedido", "manda cancelar tudo",
    "então manda cancelar", "sim manda cancelar", "me manda cancelar",
    "pode mandar logo cancelar", "desisti manda logo cancelar",
    "desisti manda cancelar", "tá demorando manda cancelar",
    "quero pizza, manda cancelar",
  ])("%s -> certeza", (frase) => {
    expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
    expect(avaliarMensagem(frase).acao).toBe("parar-ciclo");
  });
  it("item, negação, pergunta e correção posterior continuam nenhum", () => {
    for (const frase of [
      "manda cancelar a coca", "manda uma pizza", "manda logo",
      "pode mandar", "manda logo uma pizza", "não manda cancelar",
      "não pode mandar encerrar", "manda cancelar?",
      "pode mandar cancelar?", "cancela sim?", "sim cancela?",
      "posso mandar cancelar?", "se mandar cancelar, devolve?",
    ]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    }
    const corrigido = classificarDesistencia("manda cancelar, manda uma pizza");
    expect(corrigido.tipo).toBe("nenhum");
    expect(corrigido.aindaQuer).toBe(true);
    expect(classificarDesistencia("não manda cancelar").aindaQuer).toBe(true);
  });
});

describe("reauditoria2 F12 — adversativa sem vírgula separa trecho", () => {
  it.each([
    "quero pizza mas cancela", "quero pizza porém cancela",
    "quero pizza só que cancela", "quero pizza mas desisti",
    "só a pizza mas cancela", "manda uma pizza mas cancela",
    "quero pizza mas não quero mais", "quero pizza, mas cancela",
    "quero pizza mas manda cancelar", "tá demorando mas desisti",
  ])("%s -> certeza", (frase) => {
    expect(classificarDesistencia(frase).tipo, frase).toBe("certeza");
  });
  it("correção de quem quer depois do 'mas' continua vencendo (F10)", () => {
    for (const frase of [
      "desisti mas quero pizza", "cancela mas manda uma pizza",
      "não quero mais nada mas só a pizza", "tá demorando mas manda logo",
      "deixa pra lá mas quero só pizza",
    ]) {
      const c = classificarDesistencia(frase);
      expect(c.tipo, frase).toBe("nenhum");
      expect(c.aindaQuer, frase).toBe(true);
    }
  });
  it("'mas' não afrouxa F1 nem quebra pedido normal", () => {
    for (const frase of [
      "quero pizza mas sem cebola", "quero pizza mas cancela a coca",
      "quero só queijo", "não quero mais nada só a pizza",
      "quero pizza mas não cancela",
    ]) {
      expect(classificarDesistencia(frase).tipo, frase).toBe("nenhum");
    }
    expect(classificarDesistencia("não quero mais").tipo).toBe("certeza");
    expect(classificarDesistencia("só a pizza mas não quero mais nada").tipo).toBe("nenhum");
  });
});
