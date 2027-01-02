import { describe, expect, it } from "vitest";
import { deCampoHora, descreverProximaAbertura, descreverProximaAberturaConfig, estaAbertoConfig, estaAbertoEm, formatarHora, horarioNaData, horarioParaSalvar, lerDiasDiferentes, lerHorario, lerSemana, paraCampoHora, semanaParaSalvar } from "./horarioFuncionamento";

const h = (a: string, f: string) => {
  const x = deCampoHora(a)!, y = deCampoHora(f)!;
  return lerHorario({ horaAbertura: x.hora, minutoAbertura: x.minuto, horaFechamento: y.hora, minutoFechamento: y.minuto });
};
// Horário local da loja (UTC-3).
const t = (hora: string, dia = "2026-12-24") => Date.parse(`${dia}T${hora}-03:00`);

describe("horário de funcionamento, minuto a minuto", () => {
  it("lê o horário antigo, só com horas inteiras", () => {
    expect(lerHorario({ horaAbertura: 18, horaFechamento: 23 })).toEqual({ inicio: 1080, fim: 1380 });
    expect(lerHorario({ horaAbertura: 0, horaFechamento: 24 })).toEqual({ inicio: 0, fim: 1440 });
  });
  it("abre e fecha no segundo exato para qualquer minuto do dia", () => {
    for (let m = 1; m < 1439; m++) {
      const horario = { inicio: m, fim: m + 1 };
      const inicio = t("00:00:00") + m * 60_000;
      expect(estaAbertoEm(horario, inicio - 1)).toBe(false);
      expect(estaAbertoEm(horario, inicio)).toBe(true);
      expect(estaAbertoEm(horario, inicio + 59_999)).toBe(true);
      expect(estaAbertoEm(horario, inicio + 60_000)).toBe(false);
      expect(lerHorario(horarioParaSalvar(horario))).toEqual(horario);
    }
  });
  it("fecha à meia-noite ou de madrugada", () => {
    expect(h("18:00", "00:00")).toEqual({ inicio: 1080, fim: 1440 });
    const madrugada = h("18:01", "01:30")!;
    expect(estaAbertoEm(madrugada, t("23:59:59"))).toBe(true);
    expect(estaAbertoEm(madrugada, t("01:29:59", "2026-12-25"))).toBe(true);
    expect(estaAbertoEm(madrugada, t("01:30:00", "2026-12-25"))).toBe(false);
    expect(estaAbertoEm(madrugada, t("18:00:59"))).toBe(false);
    expect(lerHorario(horarioParaSalvar(madrugada))).toEqual(madrugada);
  });
  it("recusa horário impossível ou provável erro de digitação", () => {
    expect(h("18:00", "10:00")).toBeNull();
    expect(h("18:30", "18:30")).toBeNull();
    expect(h("18:00", "03:01")).toBeNull();
    expect(lerHorario({ horaAbertura: 18.5, horaFechamento: 23 })).toBeNull();
    expect(lerHorario({ horaAbertura: 18, horaFechamento: 24, minutoFechamento: 1 })).toBeNull();
    expect(lerHorario({ horaAbertura: 18, minutoAbertura: 60, horaFechamento: 23 })).toBeNull();
    expect(lerHorario(null)).toBeNull();
    expect(deCampoHora("")).toBeNull();
  });
  it("semana por dia: fechado, 24 horas e próxima abertura (2026-12-24 é quinta)", () => {
    const dia = { horaAbertura: 18, horaFechamento: 23 };
    const config = { ...dia, horariosSemana: [null, dia, dia, dia, dia, dia, { horaAbertura: 0, horaFechamento: 24 }] };
    expect(estaAbertoConfig(config, t("19:00:00"))).toBe(true);
    expect(estaAbertoConfig(config, t("19:00:00", "2026-12-27"))).toBe(false); // domingo fechado
    expect(estaAbertoConfig(config, t("03:00:00", "2026-12-26"))).toBe(true); // sábado 24h
    expect(descreverProximaAbertura(lerSemana(config)!, t("19:00:00", "2026-12-27"))).toBe("amanhã às 18h");
    expect(descreverProximaAbertura(lerSemana(config)!, t("10:00:00"))).toBe("hoje às 18h");
    expect(lerSemana({ horariosSemana: [dia] })).toBeNull();
    expect(semanaParaSalvar(lerSemana(config)!)[0]).toBeNull();
    expect(semanaParaSalvar(lerSemana(config)!)[6]).toMatchObject({ horaAbertura: 0, horaFechamento: 24 });
    // Config antiga sem semana: horário único todos os dias.
    expect(estaAbertoConfig(dia, t("19:00:00", "2026-12-27"))).toBe(true);
    // Madrugada de quinta vale na sexta cedinho, mesmo com sexta fechada.
    const madrugada = { horariosSemana: [null, null, null, null, { horaAbertura: 18, horaFechamento: 1, minutoFechamento: 30 }, null, null] };
    expect(estaAbertoConfig(madrugada, t("01:00:00", "2026-12-25"))).toBe(true);
    expect(estaAbertoConfig(madrugada, t("02:00:00", "2026-12-25"))).toBe(false);
  });
  it("escreve o horário para cliente e para o campo", () => {
    expect(formatarHora(1080)).toBe("18h");
    expect(formatarHora(1081)).toBe("18h01");
    expect(formatarHora(1440)).toBe("24h");
    expect(formatarHora(1440 + 90)).toBe("1h30");
    expect(paraCampoHora(24)).toBe("00:00");
    expect(paraCampoHora(5, 7)).toBe("05:07");
  });
  it("dia diferente vale só naquela data e volta sozinho ao normal", () => {
    const dia = { horaAbertura: 18, horaFechamento: 23 };
    const config = { ...dia, diasDiferentes: [
      { data: "2026-12-24", horario: { horaAbertura: 16, horaFechamento: 20 } },
      { data: "2026-12-25", horario: null },
    ]};
    expect(estaAbertoConfig(config, t("17:00:00"))).toBe(true); // abriu mais cedo
    expect(estaAbertoConfig(config, t("21:00:00"))).toBe(false); // fechou mais cedo
    expect(estaAbertoConfig(config, t("19:00:00", "2026-12-25"))).toBe(false); // Natal fechado
    expect(estaAbertoConfig(config, t("19:00:00", "2026-12-26"))).toBe(true); // voltou ao normal
    expect(horarioNaData(config, "2026-12-24")).toEqual({ inicio: 960, fim: 1200 });
    expect(descreverProximaAberturaConfig(config, t("21:00:00"))).toBe("sábado às 18h");
    expect(lerDiasDiferentes({ diasDiferentes: [{ data: "2026-02-30", horario: null }] })).toBeNull();
    expect(lerDiasDiferentes({ diasDiferentes: [{ data: "2026-12-24", horario: { horaAbertura: 18, horaFechamento: 10 } }] })).toBeNull();
  });
});
