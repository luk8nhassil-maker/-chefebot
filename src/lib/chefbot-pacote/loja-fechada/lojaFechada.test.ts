import { describe, expect, it } from "vitest";
import {
  avaliarLoja, bloquearNumero, decidirEntrada, desbloquearNumero,
  detectarPerguntaEnderecoHorario, estaBloqueado, normalizarTelefone,
  normalizarTipoEntrada, telefoneValidoParaBloqueio, type ConfigLoja,
} from "./lojaFechada";

// Horário local da loja (America/Sao_Paulo, UTC-3 nas datas usadas).
const t = (hora: string, dia = "2026-12-24") => Date.parse(`${dia}T${hora}-03:00`);

const normal: ConfigLoja = {
  horario: { horaAbertura: 18, horaFechamento: 23 },
  nomeLoja: "Chefe da Pizza",
  enderecoLoja: "Rua Exemplo, 123",
  linkCardapio: "https://exemplo.com/cardapio",
};
const madrugada: ConfigLoja = { ...normal, horario: { horaAbertura: 18, minutoAbertura: 30, horaFechamento: 1, minutoFechamento: 30 } };

describe("horário de funcionamento", () => {
  it("aberta dentro, fechada fora, com minutos", () => {
    expect(avaliarLoja(normal, t("18:00:00")).aberta).toBe(true);
    expect(avaliarLoja(normal, t("22:59:59")).aberta).toBe(true);
    expect(avaliarLoja(normal, t("23:00:00")).estado).toBe("fechada-horario");
    expect(avaliarLoja(normal, t("17:59:59")).estado).toBe("fechada-horario");
    const comMinutos = { horario: { horaAbertura: 18, minutoAbertura: 31, horaFechamento: 23, minutoFechamento: 45 } };
    expect(avaliarLoja(comMinutos, t("18:30:59")).aberta).toBe(false);
    expect(avaliarLoja(comMinutos, t("18:31:00")).aberta).toBe(true);
    expect(avaliarLoja(comMinutos, t("23:45:00")).aberta).toBe(false);
    expect(avaliarLoja(comMinutos, t("17:00:00")).faixaHorario).toBe("das 18h31 às 23h45");
  });

  it("madrugada até 3h: aberta depois da meia-noite, fecha no minuto certo", () => {
    expect(avaliarLoja(madrugada, t("23:59:59")).aberta).toBe(true);
    expect(avaliarLoja(madrugada, t("00:30:00", "2026-12-25")).aberta).toBe(true);
    expect(avaliarLoja(madrugada, t("01:29:59", "2026-12-25")).aberta).toBe(true);
    expect(avaliarLoja(madrugada, t("01:30:00", "2026-12-25")).aberta).toBe(false);
    const ate3 = { horario: { horaAbertura: 18, horaFechamento: 3 } };
    expect(avaliarLoja(ate3, t("02:59:00", "2026-12-25")).aberta).toBe(true);
    expect(avaliarLoja(ate3, t("03:00:00", "2026-12-25")).aberta).toBe(false);
  });

  it("24h nunca fecha pelo horário", () => {
    const diaTodo = { horario: { horaAbertura: 0, horaFechamento: 24 } };
    for (const hora of ["00:00:00", "03:00:00", "12:00:00", "23:59:59"]) {
      expect(avaliarLoja(diaTodo, t(hora)).aberta).toBe(true);
    }
    expect(avaliarLoja(diaTodo, t("12:00:00")).faixaHorario).toBe("24 horas");
  });

  it("fuso America/Sao_Paulo manda, não o relógio de quem chama", () => {
    // 20:00 UTC = 17:00 em São Paulo: ainda fechada p/ abertura 18h.
    expect(avaliarLoja(normal, Date.parse("2026-12-24T20:00:00Z")).aberta).toBe(false);
    // 21:00 UTC = 18:00 em São Paulo: aberta.
    expect(avaliarLoja(normal, Date.parse("2026-12-24T21:00:00Z")).aberta).toBe(true);
  });

  it("frase certa antes de abrir, depois de fechar e na madrugada", () => {
    expect(avaliarLoja(normal, t("10:00:00")).mensagemFechado)
      .toContain("Ainda não abrimos. Abrimos hoje às 18h.");
    expect(avaliarLoja(normal, t("23:30:00")).mensagemFechado)
      .toContain("Já encerramos por hoje. Abrimos amanhã às 18h.");
    // Pós-meia-noite (erro do código atual: dizia "ainda não abrimos hoje").
    const posMeiaNoite = avaliarLoja(normal, t("00:30:00", "2026-12-25")).mensagemFechado!;
    expect(posMeiaNoite).toContain("Já encerramos. Abrimos hoje às 18h.");
    expect(posMeiaNoite).not.toContain("Ainda não abrimos");
    // Depois de fechar de madrugada (1h30): encerramos, abre hoje.
    expect(avaliarLoja(madrugada, t("02:00:00", "2026-12-25")).mensagemFechado)
      .toContain("Já encerramos. Abrimos hoje às 18h30.");
    // Manhã seguinte ao turno de madrugada: ainda não abrimos.
    expect(avaliarLoja(madrugada, t("10:00:00", "2026-12-25")).mensagemFechado)
      .toContain("Ainda não abrimos. Abrimos hoje às 18h30.");
  });

  it("horário inválido: fechado sem inventar faixa reserva 18–23", () => {
    for (const horario of [
      { horaAbertura: 18, horaFechamento: 10 }, // erro de digitação
      { horaAbertura: 18, horaFechamento: 3, minutoFechamento: 1 }, // madrugada além das 3h
      { horaAbertura: 25, horaFechamento: 23 },
      null, undefined,
    ]) {
      const a = avaliarLoja({ ...normal, horario }, t("20:00:00"));
      expect(a.aberta).toBe(false);
      expect(a.estado).toBe("horario-invalido");
      expect(a.faixaHorario).toBeNull();
      expect(a.mensagemFechado).toBe("Olá! Estamos fechados no momento.");
      expect(a.mensagemFechado).not.toContain("18h");
      expect(a.mensagemFechado).not.toContain("23h");
    }
  });

  it("mensagem de fechado nunca traz link", () => {
    for (const agora of [t("10:00:00"), t("23:30:00"), t("00:30:00", "2026-12-25")]) {
      expect(avaliarLoja(normal, agora).mensagemFechado).not.toContain("http");
    }
  });
});

describe("avisar uma vez só, insistência quieta", () => {
  it("primeira vez avisa sem link; depois quieto em qualquer tipo de entrada", () => {
    const primeira = decidirEntrada({ agoraMs: t("23:30:00"), config: normal, tipoEntrada: "texto" });
    expect(primeira.acao).toBe("avisar-fechado-uma-vez");
    expect(primeira.incluirLink).toBe(false);
    expect(primeira.mensagem).not.toContain("http");
    expect(primeira.chaveAvisoParaGuardar).toBeTruthy();
    expect(primeira.ttlAvisoSegundos).toBeGreaterThan(0);

    const tipos = ["texto", "audioMessage", "imageMessage", "documentMessage",
      "stickerMessage", "locationMessage", "videoMessage", "gif", "contactMessage",
      "reactionMessage", "pollCreationMessage", "call", "qualquer-coisa"];
    for (const tipoEntrada of tipos) {
      const d = decidirEntrada({
        agoraMs: t("23:45:00"), config: normal, tipoEntrada,
        chaveAvisoFechadoGuardada: primeira.chaveAvisoParaGuardar,
      });
      expect(d.acao, tipoEntrada).toBe("quieto");
      expect(d.motivo).toBe("insistencia-fechado");
      expect(d.mensagem).toBeNull();
      expect(d.incluirLink).toBe(false);
      expect(d.contarInsistencia).toBe(false);
      expect(d.avisarAtendente).toBe(false);
    }
  });

  it("foto/PDF/áudio também recebem o aviso uma vez (não furam mais)", () => {
    for (const tipoEntrada of ["imageMessage", "documentMessage", "audioMessage"]) {
      const d = decidirEntrada({ agoraMs: t("23:30:00"), config: normal, tipoEntrada });
      expect(d.acao, tipoEntrada).toBe("avisar-fechado-uma-vez");
    }
  });

  it("chave atravessa a meia-noite: insistir 23h30 e 0h30 é um aviso só", () => {
    const noite = decidirEntrada({ agoraMs: t("23:30:00"), config: normal });
    const madrugadaD = decidirEntrada({
      agoraMs: t("00:30:00", "2026-12-25"), config: normal,
      chaveAvisoFechadoGuardada: noite.chaveAvisoParaGuardar,
    });
    expect(madrugadaD.acao).toBe("quieto");
    // Noite seguinte é outro período: avisa de novo.
    const outraNoite = decidirEntrada({
      agoraMs: t("23:30:00", "2026-12-25"), config: normal,
      chaveAvisoFechadoGuardada: noite.chaveAvisoParaGuardar,
    });
    expect(outraNoite.acao).toBe("avisar-fechado-uma-vez");
  });

  it("normaliza tipos crus da Evolution", () => {
    expect(normalizarTipoEntrada("conversation")).toBe("texto");
    expect(normalizarTipoEntrada("extendedTextMessage")).toBe("texto");
    expect(normalizarTipoEntrada("audioMessage")).toBe("audio");
    expect(normalizarTipoEntrada("imageMessage")).toBe("foto");
    expect(normalizarTipoEntrada("stickerMessage")).toBe("figurinha");
    expect(normalizarTipoEntrada("liveLocationMessage")).toBe("localizacao");
    expect(normalizarTipoEntrada(undefined)).toBe("outro");
  });
});

describe("fechar agora e feriado/exceção", () => {
  const fechadaAgora: ConfigLoja = { ...normal, fecharAgora: { ativo: true, desde: t("20:00:00"), motivo: "forno quebrou" } };

  it("fechar agora: avisa uma vez sem link, sem prometer volta, sem motivo interno", () => {
    const d = decidirEntrada({ agoraMs: t("20:30:00"), config: fechadaAgora });
    expect(d.estadoLoja).toBe("fechada-agora");
    expect(d.acao).toBe("avisar-fechado-uma-vez");
    expect(d.mensagem).toContain("Estamos fechados no momento.");
    expect(d.mensagem).not.toContain("http");
    expect(d.mensagem).not.toContain("forno");
    const insistencia = decidirEntrada({
      agoraMs: t("20:40:00"), config: fechadaAgora, tipoEntrada: "foto",
      chaveAvisoFechadoGuardada: d.chaveAvisoParaGuardar,
    });
    expect(insistencia.acao).toBe("quieto");
  });

  it("reabrir e fechar de novo (novo desde) avisa outra vez", () => {
    const antes = decidirEntrada({ agoraMs: t("20:30:00"), config: fechadaAgora });
    const deNovo = decidirEntrada({
      agoraMs: t("21:30:00"),
      config: { ...normal, fecharAgora: { ativo: true, desde: t("21:00:00") } },
      chaveAvisoFechadoGuardada: antes.chaveAvisoParaGuardar,
    });
    expect(deNovo.acao).toBe("avisar-fechado-uma-vez");
    expect(avaliarLoja({ ...normal, fecharAgora: { ativo: false } }, t("20:30:00")).aberta).toBe(true);
  });

  it("feriado fecha o dia todo e diz quando abre", () => {
    const config = { ...normal, excecoes: [{ data: "2026-12-25", tipo: "feriado" as const, motivoPublico: "Natal" }] };
    const a = avaliarLoja(config, t("20:00:00", "2026-12-25"));
    expect(a.estado).toBe("fechada-feriado");
    expect(a.mensagemFechado).toContain("fechados neste feriado (Natal)");
    expect(a.mensagemFechado).toContain("Abrimos amanhã às 18h.");
    // Antes da hora de abrir no feriado também é feriado, não "ainda não abrimos".
    expect(avaliarLoja(config, t("10:00:00", "2026-12-25")).estado).toBe("fechada-feriado");
    // Dia seguinte volta normal.
    expect(avaliarLoja(config, t("20:00:00", "2026-12-26")).aberta).toBe(true);
  });

  it("feriado com turno de madrugada: fecha a madrugada seguinte, não corta a anterior", () => {
    const config = { ...madrugada, excecoes: [{ data: "2026-12-25", tipo: "feriado" as const }] };
    // Madrugada do dia 25 = turno do dia 24: segue aberta.
    expect(avaliarLoja(config, t("00:30:00", "2026-12-25")).aberta).toBe(true);
    // Noite do feriado e madrugada do dia 26: fechada.
    expect(avaliarLoja(config, t("20:00:00", "2026-12-25")).estado).toBe("fechada-feriado");
    expect(avaliarLoja(config, t("00:30:00", "2026-12-26")).estado).toBe("fechada-feriado");
  });

  it("horário especial do dia manda; especial inválido fecha sem inventar", () => {
    const especial = {
      ...normal,
      excecoes: [{ data: "2026-12-24", tipo: "horario-especial" as const, horarioEspecial: { horaAbertura: 19, horaFechamento: 22 } }],
    };
    expect(avaliarLoja(especial, t("18:30:00")).estado).toBe("fechada-excecao");
    expect(avaliarLoja(especial, t("18:30:00")).mensagemFechado).toContain("Hoje às 19h abrimos (horário especial).");
    expect(avaliarLoja(especial, t("19:30:00")).aberta).toBe(true);
    expect(avaliarLoja(especial, t("22:30:00")).aberta).toBe(false);

    const invalido = {
      ...normal,
      excecoes: [{ data: "2026-12-24", tipo: "horario-especial" as const, horarioEspecial: { horaAbertura: 19, horaFechamento: 10 } }],
    };
    const a = avaliarLoja(invalido, t("20:00:00"));
    expect(a.estado).toBe("horario-invalido");
    expect(a.mensagemFechado).not.toContain("19h");
  });

  it("cozinha/entrega, urgente, sacola com itens e atendente furam o fechado", () => {
    const base = { agoraMs: t("20:30:00"), config: fechadaAgora };
    expect(decidirEntrada({ ...base, statusCozinhaEntrega: true }))
      .toMatchObject({ acao: "seguir-normal", motivo: "status-cozinha-entrega" });
    expect(decidirEntrada({ ...base, intencaoUrgente: true }))
      .toMatchObject({ acao: "seguir-normal", motivo: "intencao-urgente" });
    expect(decidirEntrada({ ...base, temItensSacola: true }))
      .toMatchObject({ acao: "seguir-normal", motivo: "ja-tinha-itens" });
    expect(decidirEntrada({ ...base, atendenteAssumiu: true }))
      .toMatchObject({ acao: "quieto", motivo: "atendente-assumiu", mensagem: null });
  });
});

describe("número bloqueado", () => {
  const bloqueados = bloquearNumero([], "(11) 99999-9999", t("19:00:00"), "spam");

  it("canoniza telefone e casa painel x WhatsApp", () => {
    expect(normalizarTelefone("(11) 99999-9999")).toBe("5511999999999");
    expect(estaBloqueado("5511999999999", bloqueados)).toBe(true);
    expect(estaBloqueado("11 99999-9999", bloqueados)).toBe(true);
    expect(estaBloqueado("5511888888888", bloqueados)).toBe(false);
  });

  it("robô totalmente quieto: sem link, sem aviso, sem contagem — qualquer entrada", () => {
    for (const tipoEntrada of ["texto", "foto", "audio", "pdf", "figurinha", "localizacao", "video"]) {
      const d = decidirEntrada({
        agoraMs: t("20:00:00"), config: normal, tipoEntrada,
        telefone: "5511999999999", bloqueados,
      });
      expect(d, tipoEntrada).toMatchObject({
        acao: "quieto", motivo: "numero-bloqueado", mensagem: null,
        incluirLink: false, contarInsistencia: false, avisarAtendente: false,
      });
    }
    // Nem status/urgente furam o bloqueio (totalmente quieto).
    expect(decidirEntrada({
      agoraMs: t("20:00:00"), config: normal, telefone: "5511999999999",
      bloqueados, statusCozinhaEntrega: true, intencaoUrgente: true,
    }).acao).toBe("quieto");
  });

  it("desbloqueio volta ao normal; bloquear de novo não duplica", () => {
    const semBloqueio = desbloquearNumero(bloqueados, "11 99999-9999");
    expect(decidirEntrada({
      agoraMs: t("20:00:00"), config: normal, telefone: "5511999999999", bloqueados: semBloqueio,
    })).toMatchObject({ acao: "seguir-normal", motivo: "loja-aberta" });
    expect(bloquearNumero(bloqueados, "5511999999999", t("20:00:00"))).toHaveLength(1);
  });
});

describe("endereço/horário da loja", () => {
  it("detecta pergunta de endereço/horário, não endereço de entrega", () => {
    for (const texto of [
      "onde fica a pizzaria?", "qual o endereço da loja?", "que horas abre?",
      "abre que horas hoje", "até que horas vocês funcionam?", "tão abertos?",
      "qual o horário de funcionamento?", "funciona no feriado?",
    ]) expect(detectarPerguntaEnderecoHorario(texto), texto).toBe(true);
    for (const texto of ["meu endereço é Rua X, 10", "quero uma pizza", "manda pra Rua Y"]) {
      expect(detectarPerguntaEnderecoHorario(texto), texto).toBe(false);
    }
  });

  it("aberta: responde curto + link, sem atendente", () => {
    const d = decidirEntrada({ agoraMs: t("20:00:00"), config: normal, perguntaEnderecoHorario: true });
    expect(d.acao).toBe("responder-endereco-horario");
    expect(d.mensagem).toContain("Rua Exemplo, 123");
    expect(d.mensagem).toContain("das 18h às 23h");
    expect(d.mensagem).toContain("https://exemplo.com/cardapio");
    expect(d.incluirLink).toBe(true);
    expect(d.avisarAtendente).toBe(false);
  });

  it("fechada: avisa fechado sem link (e sem endereço inventado)", () => {
    const d = decidirEntrada({ agoraMs: t("10:00:00"), config: normal, perguntaEnderecoHorario: true });
    expect(d.acao).toBe("avisar-fechado-uma-vez");
    expect(d.mensagem).not.toContain("http");
    expect(d.incluirLink).toBe(false);
  });

  it("sem endereço/link configurados não inventa", () => {
    const d = decidirEntrada({
      agoraMs: t("20:00:00"),
      config: { horario: { horaAbertura: 18, horaFechamento: 23 } },
      perguntaEnderecoHorario: true,
    });
    expect(d.mensagem).toBe("Nosso horário é das 18h às 23h.");
    expect(d.incluirLink).toBe(false);
  });
});

describe("auditoria: bloqueado DDD 55 e zero de operadora", () => {
  it("DDD 55 sem código do país canoniza igual ao WhatsApp e bloqueia", () => {
    expect(normalizarTelefone("55 99999-9999")).toBe("5555999999999");
    expect(normalizarTelefone("55 3333-4444")).toBe("555533334444");
    expect(normalizarTelefone("+55 55 99999-9999")).toBe("5555999999999");
    expect(telefoneValidoParaBloqueio("55 99999-9999")).toBe(true);
    const lista = bloquearNumero([], "55 99999-9999", t("19:00:00"));
    expect(lista[0].telefone).toBe("5555999999999");
    expect(estaBloqueado("5555999999999", lista)).toBe(true);
    expect(estaBloqueado("5555999999999@s.whatsapp.net", lista)).toBe(true);
    expect(decidirEntrada({
      agoraMs: t("20:00:00"), config: normal, telefone: "5555999999999", bloqueados: lista,
    })).toMatchObject({ acao: "quieto", motivo: "numero-bloqueado", mensagem: null });
    // Lista guardada no formato errado antigo também casa.
    expect(estaBloqueado("5555999999999", ["55999999999"])).toBe(true);
    expect(desbloquearNumero(lista, "55 99999-9999")).toHaveLength(0);
  });

  it("zero de operadora e 00 internacional canonizam certo", () => {
    expect(normalizarTelefone("0 11 99999-9999")).toBe("5511999999999");
    expect(normalizarTelefone("0 21 11 99999-9999")).toBe("5511999999999");
    expect(normalizarTelefone("0 55 99999-9999")).toBe("5555999999999");
    expect(normalizarTelefone("0055 11 99999-9999")).toBe("5511999999999");
    expect(telefoneValidoParaBloqueio("0 11 99999-9999")).toBe(true);
    const lista = bloquearNumero([], "0 11 99999-9999", t("19:00:00"));
    expect(estaBloqueado("5511999999999@s.whatsapp.net", lista)).toBe(true);
  });
});

describe("auditoria: aviso não repete na troca de motivo", () => {
  // Simula a integração: guarda a chave sempre que a decisão mandar.
  const simular = (passos: { agoraMs: number; config: ConfigLoja }[]) => {
    let guardada: string | null = null;
    return passos.map(({ agoraMs, config }) => {
      const d = decidirEntrada({ agoraMs, config, chaveAvisoFechadoGuardada: guardada });
      if (d.chaveAvisoParaGuardar) guardada = d.chaveAvisoParaGuardar;
      return d.acao;
    });
  };

  it("horário → fechar agora → solta (segue fechado): um aviso só", () => {
    const acoes = simular([
      { agoraMs: t("23:30:00"), config: normal },
      { agoraMs: t("23:40:00"), config: { ...normal, fecharAgora: { ativo: true, desde: t("23:40:00") } } },
      { agoraMs: t("23:50:00"), config: normal },
      { agoraMs: t("00:30:00", "2026-12-25"), config: normal },
    ]);
    expect(acoes).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto", "quieto"]);
  });

  it("mesmo sem renovar a chave na insistência, a troca de motivo não reavisa", () => {
    const primeira = decidirEntrada({ agoraMs: t("23:30:00"), config: normal });
    const guardada = primeira.chaveAvisoParaGuardar;
    expect(decidirEntrada({
      agoraMs: t("23:40:00"),
      config: { ...normal, fecharAgora: { ativo: true, desde: t("23:40:00") } },
      chaveAvisoFechadoGuardada: guardada,
    }).acao).toBe("quieto");
    expect(decidirEntrada({
      agoraMs: t("23:50:00"), config: normal, chaveAvisoFechadoGuardada: guardada,
    }).acao).toBe("quieto");
  });

  it("fechar agora no turno → fechamento pelo horário avisa de novo", () => {
    // Reauditoria: soltar cedo (reabre 21h, fecha 23h) e soltar só às
    // 23h30 chegam ao módulo com os mesmos dados. Preferimos avisar no
    // fechamento pelo horário a calar um fechamento novo (zero aviso);
    // o custo é um possível segundo aviso se soltou só depois das 23h.
    const acoes = simular([
      { agoraMs: t("20:30:00"), config: { ...normal, fecharAgora: { ativo: true, desde: t("20:00:00") } } },
      { agoraMs: t("23:30:00"), config: normal },
      // Dia seguinte abre normal e fecha pelo horário: fechamento novo.
      { agoraMs: t("23:30:00", "2026-12-25"), config: normal },
    ]);
    expect(acoes).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
  });

  it("feriado ↔ fechar agora não reavisa", () => {
    const feriado: ConfigLoja = {
      ...normal,
      excecoes: [{ data: "2026-12-25", tipo: "feriado", motivoPublico: "Natal" }],
    };
    const acoes = simular([
      { agoraMs: t("20:00:00", "2026-12-25"), config: feriado },
      { agoraMs: t("20:10:00", "2026-12-25"), config: { ...feriado, fecharAgora: { ativo: true, desde: t("20:10:00", "2026-12-25") } } },
      { agoraMs: t("20:20:00", "2026-12-25"), config: feriado },
    ]);
    expect(acoes).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto"]);
  });

  it("chaves do formato antigo também não reavisam na troca de motivo", () => {
    const abre = `abre:${t("18:00:00", "2026-12-25")}`;
    expect(decidirEntrada({
      agoraMs: t("23:40:00"),
      config: { ...normal, fecharAgora: { ativo: true, desde: t("23:40:00") } },
      chaveAvisoFechadoGuardada: abre,
    }).acao).toBe("quieto");
    // Chave antiga de fechar agora no turno → fechamento pelo horário:
    // mesmo caso ambíguo da reauditoria, avisa (não cala fechamento novo).
    expect(decidirEntrada({
      agoraMs: t("23:30:00"), config: normal,
      chaveAvisoFechadoGuardada: `agora:${t("20:00:00")}`,
    }).acao).toBe("avisar-fechado-uma-vez");
    // Mas fechamento novo depois de abrir avisa mesmo com chave antiga.
    expect(decidirEntrada({
      agoraMs: t("23:30:00", "2026-12-25"), config: normal,
      chaveAvisoFechadoGuardada: abre,
    }).acao).toBe("avisar-fechado-uma-vez");
  });
});

describe("auditoria: horário especial encerrado e faixa do dia", () => {
  const especial: ConfigLoja = {
    ...normal,
    excecoes: [{ data: "2026-12-24", tipo: "horario-especial", horarioEspecial: { horaAbertura: 19, horaFechamento: 22 } }],
  };

  it("especial encerrado diz já encerramos, com a faixa especial", () => {
    const a = avaliarLoja(especial, t("22:30:00"));
    expect(a.aberta).toBe(false);
    expect(a.mensagemFechado).toContain("Já encerramos por hoje. Abrimos amanhã às 18h.");
    expect(a.mensagemFechado).toContain("Hoje nosso horário especial foi das 19h às 22h.");
    expect(a.mensagemFechado).not.toContain("Ainda não abrimos");
    expect(a.faixaHorario).toBe("das 19h às 22h");
    expect(a.especialHoje).toBe(true);
  });

  it("aberta no dia especial, pergunta de horário responde a faixa do dia", () => {
    const d = decidirEntrada({
      agoraMs: t("20:00:00"), config: especial, perguntaEnderecoHorario: true,
    });
    expect(d.acao).toBe("responder-endereco-horario");
    expect(d.mensagem).toContain("Hoje nosso horário especial é das 19h às 22h.");
    expect(d.mensagem).not.toContain("das 18h às 23h");
  });

  it("antes do especial, faixa e frase são as do dia especial", () => {
    const a = avaliarLoja(especial, t("18:30:00"));
    expect(a.faixaHorario).toBe("das 19h às 22h");
    expect(a.mensagemFechado).toContain("Hoje às 19h abrimos (horário especial).");
    expect(a.mensagemFechado).toContain("Hoje nosso horário especial é das 19h às 22h.");
  });
});

describe("auditoria: recesso longo", () => {
  const recesso = (dias: number): ConfigLoja => ({
    ...normal,
    excecoes: Array.from({ length: dias }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10);
      return { data: d, tipo: "feriado" as const };
    }),
  });

  it("20 dias de feriado: diz quando abre e avisa uma vez só", () => {
    const config = recesso(20); // 25/12 a 13/01, abre 14/01
    const primeira = decidirEntrada({ agoraMs: t("20:00:00", "2026-12-25"), config });
    expect(primeira.acao).toBe("avisar-fechado-uma-vez");
    expect(primeira.mensagem).toContain("Abrimos dia 14/01 às 18h.");
    let guardada = primeira.chaveAvisoParaGuardar;
    for (const dia of ["2026-12-26", "2027-01-05", "2027-01-13"]) {
      const d = decidirEntrada({ agoraMs: t("20:00:00", dia), config, chaveAvisoFechadoGuardada: guardada });
      expect(d.acao, dia).toBe("quieto");
      if (d.chaveAvisoParaGuardar) guardada = d.chaveAvisoParaGuardar;
    }
    // Reabriu e fechou de novo: avisa outra vez.
    expect(decidirEntrada({
      agoraMs: t("23:30:00", "2027-01-14"), config, chaveAvisoFechadoGuardada: guardada,
    }).acao).toBe("avisar-fechado-uma-vez");
  });

  it("recesso além da varredura: chave estável, sem reavisar todo dia", () => {
    const config = recesso(80);
    const primeira = decidirEntrada({ agoraMs: t("20:00:00", "2026-12-25"), config });
    expect(primeira.acao).toBe("avisar-fechado-uma-vez");
    expect(primeira.mensagem).toContain("fechados neste feriado");
    let guardada = primeira.chaveAvisoParaGuardar;
    for (const dia of ["2026-12-26", "2027-01-20", "2027-02-20"]) {
      const d = decidirEntrada({ agoraMs: t("20:00:00", dia), config, chaveAvisoFechadoGuardada: guardada });
      expect(d.acao, dia).toBe("quieto");
      if (d.chaveAvisoParaGuardar) guardada = d.chaveAvisoParaGuardar;
    }
  });

  it("véspera de feriado não antecipa a frase, e no feriado fica quieto", () => {
    const config: ConfigLoja = {
      ...normal,
      excecoes: [{ data: "2026-12-25", tipo: "feriado", motivoPublico: "Natal" }],
    };
    const vespera = decidirEntrada({ agoraMs: t("23:30:00"), config });
    expect(vespera.mensagem).toContain("Já encerramos por hoje. Abrimos dia 26/12 às 18h.");
    expect(vespera.mensagem).not.toContain("neste feriado");
    const noFeriado = decidirEntrada({
      agoraMs: t("20:00:00", "2026-12-25"), config,
      chaveAvisoFechadoGuardada: vespera.chaveAvisoParaGuardar,
    });
    expect(noFeriado.acao).toBe("quieto");
  });

  it("motivo público com link não fura o fechado sem link", () => {
    const config: ConfigLoja = {
      ...normal,
      excecoes: [{ data: "2026-12-25", tipo: "feriado", motivoPublico: "Natal https://exemplo.com/x" }],
    };
    expect(avaliarLoja(config, t("20:00:00", "2026-12-25")).mensagemFechado)
      .not.toContain("http");
  });
});

describe("auditoria: fechar agora segurando e sem desde", () => {
  it("segura além da abertura e solta de manhã: quieto; noite seguinte avisa", () => {
    let guardada: string | null = null;
    const passo = (agoraMs: number, config: ConfigLoja) => {
      const d = decidirEntrada({ agoraMs, config, chaveAvisoFechadoGuardada: guardada });
      if (d.chaveAvisoParaGuardar) guardada = d.chaveAvisoParaGuardar;
      return d.acao;
    };
    const cfg = { ...normal, fecharAgora: { ativo: true, desde: t("20:00:00") } };
    expect(passo(t("20:30:00"), cfg)).toBe("avisar-fechado-uma-vez");
    expect(passo(t("19:00:00", "2026-12-25"), cfg)).toBe("quieto");
    expect(passo(t("10:00:00", "2026-12-26"), normal)).toBe("quieto");
    expect(passo(t("23:30:00", "2026-12-26"), normal)).toBe("avisar-fechado-uma-vez");
  });

  it("fechar agora sem desde (config antiga) não reavisa no dia seguinte", () => {
    const cfg: ConfigLoja = { ...normal, fecharAgora: true };
    const primeira = decidirEntrada({ agoraMs: t("20:30:00"), config: cfg });
    expect(primeira.acao).toBe("avisar-fechado-uma-vez");
    expect(decidirEntrada({
      agoraMs: t("20:30:00", "2026-12-25"), config: cfg,
      chaveAvisoFechadoGuardada: primeira.chaveAvisoParaGuardar,
    }).acao).toBe("quieto");
  });
});

describe("reauditoria: fechamento novo depois de reabrir avisa", () => {
  const simular = (passos: { agoraMs: number; config: ConfigLoja }[], renovar = true) => {
    let guardada: string | null = null;
    return passos.map(({ agoraMs, config }) => {
      const d = decidirEntrada({ agoraMs, config, chaveAvisoFechadoGuardada: guardada });
      if (renovar && d.chaveAvisoParaGuardar) guardada = d.chaveAvisoParaGuardar;
      else if (!renovar && !guardada && d.chaveAvisoParaGuardar) guardada = d.chaveAvisoParaGuardar;
      return d.acao;
    });
  };
  const recesso = (dias: number): ConfigLoja => ({
    ...normal,
    excecoes: Array.from({ length: dias }, (_, i) => ({
      data: new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10),
      tipo: "feriado" as const,
    })),
  });

  it("fechar agora solto cedo, reabre e fecha pelo horário: avisa (não cala)", () => {
    expect(simular([
      { agoraMs: t("20:30:00"), config: { ...normal, fecharAgora: { ativo: true, desde: t("20:00:00") } } },
      // Soltou 21h, reabriu, fechou 23h pelo horário.
      { agoraMs: t("23:30:00"), config: normal },
      { agoraMs: t("23:45:00"), config: normal },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez", "quieto"]);
    // Só volta na manhã seguinte ao fechamento novo: também avisa.
    expect(simular([
      { agoraMs: t("20:30:00"), config: { ...normal, fecharAgora: { ativo: true, desde: t("20:00:00") } } },
      { agoraMs: t("10:00:00", "2026-12-25"), config: normal },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
  });

  it("feriado removido no dia, reabre e fecha: avisa", () => {
    const feriado: ConfigLoja = {
      ...normal, excecoes: [{ data: "2026-12-25", tipo: "feriado", motivoPublico: "Natal" }],
    };
    expect(simular([
      { agoraMs: t("20:00:00", "2026-12-25"), config: feriado },
      { agoraMs: t("23:30:00", "2026-12-25"), config: normal },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
  });

  it("horário antecipado (avisou 10h, abre 12h–17h): 17h30 avisa", () => {
    expect(simular([
      { agoraMs: t("10:00:00"), config: normal },
      { agoraMs: t("17:30:00"), config: { horario: { horaAbertura: 12, horaFechamento: 17 } } },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
  });

  it("especial estendido (avisou 22h30, estende até 23h): 23h30 avisa", () => {
    const esp = (fim: number): ConfigLoja => ({
      ...normal,
      excecoes: [{ data: "2026-12-24", tipo: "horario-especial", horarioEspecial: { horaAbertura: 19, horaFechamento: fim } }],
    });
    expect(simular([
      { agoraMs: t("22:30:00"), config: esp(22) },
      { agoraMs: t("23:30:00"), config: esp(23) },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
  });

  it("sem fim previsto não cala: inválido corrigido, abre e fecha na noite seguinte", () => {
    const invalido: ConfigLoja = { ...normal, horario: { horaAbertura: 18, horaFechamento: 10 } };
    expect(simular([
      { agoraMs: t("20:00:00"), config: invalido },
      { agoraMs: t("23:30:00", "2026-12-25"), config: normal },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
    // Sem horário nenhum e fechar agora com base inválida: idem.
    expect(simular([
      { agoraMs: t("20:00:00"), config: { ...normal, horario: null } },
      { agoraMs: t("23:30:00", "2026-12-25"), config: normal },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
    expect(simular([
      { agoraMs: t("20:30:00"), config: { horario: null, fecharAgora: { ativo: true, desde: t("20:00:00") } } },
      { agoraMs: t("23:30:00", "2026-12-25"), config: normal },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
    // Chave antiga sem-previsao também não cala o fechamento novo.
    expect(decidirEntrada({
      agoraMs: t("23:30:00"), config: normal,
      chaveAvisoFechadoGuardada: "sem-previsao:2026-12-24:{}",
    }).acao).toBe("avisar-fechado-uma-vez");
    // Inválido corrigido + novo aperto de fechar agora: avisa.
    expect(simular([
      { agoraMs: t("20:00:00"), config: invalido },
      { agoraMs: t("20:30:00"), config: { ...normal, fecharAgora: { ativo: true, desde: t("20:30:00") } } },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
  });

  it("recesso >62 dias: quieto durante, avisa ao voltar depois de reabrir", () => {
    const config = recesso(80); // 25/12 a 14/03, reabre 15/03
    expect(simular([
      { agoraMs: t("20:00:00", "2026-12-25"), config },
      { agoraMs: t("20:00:00", "2026-12-26"), config },
      { agoraMs: t("20:00:00", "2027-02-20"), config },
      // Some e só volta depois de a loja reabrir e fechar de novo.
      { agoraMs: t("23:30:00", "2027-03-15"), config },
    ])).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto", "avisar-fechado-uma-vez"]);
    // Volta na manhã do dia em que reabre (abertura nunca prevista).
    expect(simular([
      { agoraMs: t("20:00:00", "2026-12-25"), config },
      { agoraMs: t("10:00:00", "2027-03-15"), config },
    ])).toEqual(["avisar-fechado-uma-vez", "avisar-fechado-uma-vez"]);
  });

  it("quietos legítimos continuam quietos", () => {
    // Troca de motivo sem reabrir, com e sem renovar a chave.
    for (const renovar of [true, false]) {
      expect(simular([
        { agoraMs: t("23:30:00"), config: normal },
        { agoraMs: t("23:40:00"), config: { ...normal, fecharAgora: { ativo: true, desde: t("23:40:00") } } },
        { agoraMs: t("23:50:00"), config: normal },
      ], renovar)).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto"]);
    }
    // Feriado ↔ fechar agora com o feriado ainda na config.
    const feriado: ConfigLoja = { ...normal, excecoes: [{ data: "2026-12-25", tipo: "feriado" }] };
    expect(simular([
      { agoraMs: t("20:00:00", "2026-12-25"), config: feriado },
      { agoraMs: t("20:10:00", "2026-12-25"), config: { ...feriado, fecharAgora: { ativo: true, desde: t("20:10:00", "2026-12-25") } } },
      { agoraMs: t("20:20:00", "2026-12-25"), config: feriado },
    ])).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto"]);
    // Recesso longo ↔ fechar agora durante o recesso.
    const rec80 = recesso(80);
    expect(simular([
      { agoraMs: t("20:00:00", "2026-12-25"), config: rec80 },
      { agoraMs: t("20:10:00", "2026-12-25"), config: { ...rec80, fecharAgora: { ativo: true, desde: t("20:10:00", "2026-12-25") } } },
      { agoraMs: t("20:20:00", "2026-12-25"), config: rec80 },
    ])).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto"]);
    // Inválido ↔ fechar agora com a mesma config inválida.
    expect(simular([
      { agoraMs: t("20:00:00"), config: { horario: null } },
      { agoraMs: t("20:10:00"), config: { horario: null, fecharAgora: { ativo: true, desde: t("20:10:00") } } },
      { agoraMs: t("20:20:00"), config: { horario: null } },
    ])).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto"]);
    // Fechar agora segurando além da abertura e soltando de manhã,
    // mesmo sem renovar a chave na insistência.
    const segurando: ConfigLoja = { ...normal, fecharAgora: { ativo: true, desde: t("20:00:00") } };
    for (const renovar of [true, false]) {
      expect(simular([
        { agoraMs: t("20:30:00"), config: segurando },
        { agoraMs: t("19:00:00", "2026-12-25"), config: segurando },
        { agoraMs: t("10:00:00", "2026-12-26"), config: normal },
        { agoraMs: t("23:30:00", "2026-12-26"), config: normal },
      ], renovar)).toEqual(["avisar-fechado-uma-vez", "quieto", "quieto", "avisar-fechado-uma-vez"]);
    }
  });
});
