import { describe, expect, it } from "vitest";
import { epochDeLocal, partesLocais, rotuloDataHora } from "./fuso";
import type { ConfigAgendamento } from "./tipos";
import { diasDoCalendario, horariosDoDia, validarAgendamento } from "./validar";

// Agora fixo: 31/12/2026 15:00 em America/Sao_Paulo (= 18:00 UTC).
const AGORA = "2026-12-31T18:00:00.000Z";

// Loja 18h–23h todo dia; 01/01 é feriado (gancho área 6).
const config: ConfigAgendamento = {
  antecedenciaMinimaMin: 60,
  horizonteMaxDias: 14,
  intervaloSlotMin: 15,
  minutosAntesDoFechamento: 30,
  horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 23 * 60 }),
  diaFechado: (dia) => (dia === "2027-01-01" ? "Dia 01/01 a loja não abre." : null),
};

const isoLocal = (dia: number, hora: number, minuto = 0, mes = 12, ano = 2026) =>
  new Date(epochDeLocal({ ano, mes, dia, hora, minuto })).toISOString();

describe("fuso America/Sao_Paulo", () => {
  it("19:30 local = 22:30 UTC e volta igual", () => {
    const epoch = epochDeLocal({ ano: 2027, mes: 1, dia: 2, hora: 19, minuto: 30 });
    expect(new Date(epoch).toISOString()).toBe("2027-01-02T22:30:00.000Z");
    expect(partesLocais(epoch)).toEqual({
      ano: 2027, mes: 1, dia: 2, hora: 19, minuto: 30,
    });
    expect(rotuloDataHora(epoch)).toBe("sáb., 02/01 às 19:30");
  });
});

describe("validarAgendamento", () => {
  it("aceita dia/hora dentro do expediente", () => {
    expect(validarAgendamento(isoLocal(2, 19, 30, 1, 2027), AGORA, config).ok).toBe(true);
  });

  it("recusa passado", () => {
    const r = validarAgendamento(isoLocal(31, 14), AGORA, config);
    expect(r).toMatchObject({ ok: false, erro: "passado" });
  });

  it("recusa dentro da antecedência mínima configurável", () => {
    // 15:30 local: futuro, mas a menos de 60 min (e fora do expediente —
    // antecedência é checada antes, é o erro que o cliente deve ver).
    const r = validarAgendamento(isoLocal(31, 15, 30), AGORA, config);
    expect(r).toMatchObject({ ok: false, erro: "antecedencia" });
    // Com antecedência menor e loja aberta mais cedo, o mesmo instante passa
    // da checagem de antecedência.
    const flexivel: ConfigAgendamento = {
      ...config,
      antecedenciaMinimaMin: 15,
      horarioDaLoja: () => ({ inicioMin: 11 * 60, fimMin: 23 * 60 }),
    };
    expect(validarAgendamento(isoLocal(31, 15, 30), AGORA, flexivel).ok).toBe(true);
  });

  it("recusa feriado pelo gancho da área 6, com o motivo", () => {
    const r = validarAgendamento(isoLocal(1, 19, 30, 1, 2027), AGORA, config);
    expect(r).toMatchObject({ ok: false, erro: "loja_fechada_no_dia" });
    if (!r.ok) expect(r.mensagem).toContain("01/01");
  });

  it("recusa fora do horário da loja e perto demais do fechamento", () => {
    expect(validarAgendamento(isoLocal(2, 16, 0, 1, 2027), AGORA, config)).toMatchObject({
      ok: false, erro: "fora_do_horario_da_loja",
    });
    // 22:45: loja fecha 23h, último agendamento é 22:30.
    expect(validarAgendamento(isoLocal(2, 22, 45, 1, 2027), AGORA, config)).toMatchObject({
      ok: false, erro: "fora_do_horario_da_loja",
    });
    expect(validarAgendamento(isoLocal(2, 22, 30, 1, 2027), AGORA, config).ok).toBe(true);
  });

  it("recusa além do horizonte máximo", () => {
    const r = validarAgendamento(isoLocal(20, 19, 30, 1, 2027), AGORA, config);
    expect(r).toMatchObject({ ok: false, erro: "fora_do_horizonte" });
  });

  it("loja que fecha depois da meia-noite: madrugada pertence ao dia anterior", () => {
    const madrugada: ConfigAgendamento = {
      ...config,
      diaFechado: undefined,
      horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 26 * 60 }), // 18h–02h
    };
    // 01:00 de 02/01 = expediente de 01/01. Último horário: 01:30.
    expect(validarAgendamento(isoLocal(2, 1, 0, 1, 2027), AGORA, madrugada).ok).toBe(true);
    expect(validarAgendamento(isoLocal(2, 1, 30, 1, 2027), AGORA, madrugada).ok).toBe(true);
    expect(validarAgendamento(isoLocal(2, 1, 45, 1, 2027), AGORA, madrugada)).toMatchObject({
      ok: false, erro: "fora_do_horario_da_loja",
    });
  });

  it("feriado do dia dono barra a madrugada herdada", () => {
    const madrugada: ConfigAgendamento = {
      ...config, // feriado 01/01
      horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 26 * 60 }),
    };
    // 01:00 de 02/01 pertence ao expediente de 01/01 (feriado): barra.
    expect(validarAgendamento(isoLocal(2, 1, 0, 1, 2027), AGORA, madrugada)).toMatchObject({
      ok: false, erro: "loja_fechada_no_dia",
    });
  });
});

describe("calendário", () => {
  it("dias: hoje até o horizonte, feriado marcado fechado", () => {
    const dias = diasDoCalendario(AGORA, config);
    expect(dias).toHaveLength(15);
    expect(dias[0]).toMatchObject({ diaISO: "2026-12-31", aberto: true });
    expect(dias[1]).toMatchObject({ diaISO: "2027-01-01", aberto: false });
  });

  it("horários do dia: 18:00–22:30 de 15 em 15, sem feriado", () => {
    const horarios = horariosDoDia("2027-01-02", AGORA, config);
    expect(horarios[0]).toBe(isoLocal(2, 18, 0, 1, 2027));
    expect(horarios[horarios.length - 1]).toBe(isoLocal(2, 22, 30, 1, 2027));
    expect(horarios).toHaveLength(19);
    expect(horariosDoDia("2027-01-01", AGORA, config)).toEqual([]);
  });

  it("hoje: só horários com antecedência (agora 15:00, loja 18h — todos valem)", () => {
    const horarios = horariosDoDia("2026-12-31", AGORA, config);
    expect(horarios[0]).toBe(isoLocal(31, 18));
    // Se já são 19:00, o primeiro horário é 20:00 (60 min de antecedência).
    const maisTarde = horariosDoDia("2026-12-31", isoLocal(31, 19), config);
    expect(maisTarde[0]).toBe(isoLocal(31, 20));
  });

  it("madrugada herdada aparece no dia seguinte", () => {
    const madrugada: ConfigAgendamento = {
      ...config,
      diaFechado: undefined,
      horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 26 * 60 }),
    };
    const horarios = horariosDoDia("2027-01-02", AGORA, madrugada);
    expect(horarios[0]).toBe(isoLocal(2, 0, 0, 1, 2027));
    expect(horarios).toContain(isoLocal(2, 1, 30, 1, 2027));
    // Fecha 02h do dia seguinte: no próprio dia vai até 23:45.
    expect(horarios[horarios.length - 1]).toBe(isoLocal(2, 23, 45, 1, 2027));
  });
});

describe("auditoria: feriado x madrugada herdada (item 4)", () => {
  // Loja 18h–02h; feriado em 02/01. O expediente de 02/01 está barrado,
  // mas a madrugada herdada de 01/01 (00:00–01:30 de 02/01) é válida.
  const feriadoMadrugada: ConfigAgendamento = {
    ...config,
    horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 26 * 60 }),
    diaFechado: (dia) => (dia === "2027-01-02" ? "Dia 02/01 a loja não abre." : null),
  };

  it("dia do feriado com madrugada herdada nasce clicável, só com esses slots", () => {
    const dias = diasDoCalendario(AGORA, feriadoMadrugada);
    const dia2 = dias.find((d) => d.diaISO === "2027-01-02");
    expect(dia2).toEqual({ diaISO: "2027-01-02", aberto: true, motivoFechado: null });

    const horarios = horariosDoDia("2027-01-02", AGORA, feriadoMadrugada);
    expect(horarios).toHaveLength(7); // 00:00, 00:15, ..., 01:30
    expect(horarios[0]).toBe(isoLocal(2, 0, 0, 1, 2027));
    expect(horarios[horarios.length - 1]).toBe(isoLocal(2, 1, 30, 1, 2027));
    // Expediente do próprio dia do feriado continua barrado.
    expect(validarAgendamento(isoLocal(2, 19, 30, 1, 2027), AGORA, feriadoMadrugada))
      .toMatchObject({ ok: false, erro: "loja_fechada_no_dia" });
    expect(validarAgendamento(isoLocal(2, 1, 0, 1, 2027), AGORA, feriadoMadrugada).ok)
      .toBe(true);
  });

  it("feriado no dia dono e no seguinte: sem slot, dia fechado", () => {
    const doisFeriados: ConfigAgendamento = {
      ...feriadoMadrugada,
      diaFechado: (dia) =>
        dia === "2027-01-01" || dia === "2027-01-02" ? "Loja fechada." : null,
    };
    const dia2 = diasDoCalendario(AGORA, doisFeriados)
      .find((d) => d.diaISO === "2027-01-02");
    expect(dia2?.aberto).toBe(false);
    expect(horariosDoDia("2027-01-02", AGORA, doisFeriados)).toEqual([]);
  });

  it("invariante: aberto === tem horário válido, em toda config", () => {
    for (const cfg of [config, feriadoMadrugada]) {
      for (const dia of diasDoCalendario(AGORA, cfg)) {
        expect(dia.aberto).toBe(horariosDoDia(dia.diaISO, AGORA, cfg).length > 0);
      }
    }
  });

  it("decisão item 7: fora do slot da tela é aceito (19:37:59)", () => {
    const foraDoSlot = new Date(
      epochDeLocal({ ano: 2027, mes: 1, dia: 2, hora: 19, minuto: 37 }) + 59000,
    ).toISOString();
    const r = validarAgendamento(foraDoSlot, AGORA, config);
    expect(r).toEqual({ ok: true, agendadoParaISO: foraDoSlot });
  });
});

describe("reauditoria: ISO de entrada exige fuso e data real (item C)", () => {
  // Loja aberta à tarde: se o formato sem fuso fosse aceito como UTC,
  // "19:30" viraria 16:30 local e passaria — é o deslocamento proibido.
  const abertaTarde: ConfigAgendamento = {
    ...config,
    diaFechado: undefined,
    horarioDaLoja: () => ({ inicioMin: 11 * 60, fimMin: 23 * 60 }),
  };

  it("sem fuso é horario_invalido, mesmo caindo dentro do expediente", () => {
    expect(validarAgendamento("2027-01-02T19:30:00", AGORA, abertaTarde))
      .toMatchObject({ ok: false, erro: "horario_invalido" });
  });

  it("dia que não existe (30/02) é horario_invalido, não desloca pra março", () => {
    expect(validarAgendamento("2027-02-30T22:30:00Z", AGORA, abertaTarde))
      .toMatchObject({ ok: false, erro: "horario_invalido" });
  });

  it("com offset explícito vale e normaliza pra UTC", () => {
    expect(validarAgendamento("2027-01-02T19:30:00-03:00", AGORA, config))
      .toEqual({ ok: true, agendadoParaISO: "2027-01-02T22:30:00.000Z" });
  });

  it("agoraISO sem fuso também é recusado", () => {
    expect(validarAgendamento(isoLocal(2, 19, 30, 1, 2027), "2026-12-31T15:00:00", config))
      .toMatchObject({ ok: false, erro: "horario_invalido" });
  });
});
