import { describe, expect, it } from "vitest";
import { agendaEconomicaCliente, diasExpedienteValidos } from "./expedienteEconomicoCliente";

const t = (iso: string) => Date.parse(iso);
const config = { horaAbertura: 18, horaFechamento: 23, modoEconomicoCliente: true };

describe("expediente econômico do cliente", () => {
  it("desliga às 23h e volta às 18h no fuso do Maranhão", () => {
    expect(agendaEconomicaCliente(config, t("2026-12-09T20:59:59Z"))).toEqual({
      emExpediente: false, proximaMudancaEm: t("2026-12-09T21:00:00Z"),
    });
    expect(agendaEconomicaCliente(config, t("2026-12-09T21:00:00Z"))).toEqual({
      emExpediente: true, proximaMudancaEm: t("2026-12-10T02:00:00Z"),
    });
    expect(agendaEconomicaCliente(config, t("2026-12-10T02:00:00Z"))).toEqual({
      emExpediente: false, proximaMudancaEm: t("2026-12-10T21:00:00Z"),
    });
  });
  it("usa os dias escolhidos e o horário salvo, sem fixar 18–23", () => {
    const cfg = { ...config, horaAbertura: 16, horaFechamento: 20, diasExpedienteCliente: [6, 1] };
    expect(agendaEconomicaCliente(cfg, t("2026-12-09T21:00:00Z"))).toEqual({
      emExpediente: false, proximaMudancaEm: t("2026-12-12T19:00:00Z"),
    });
    expect(agendaEconomicaCliente(cfg, t("2026-12-12T20:00:00Z"))).toEqual({
      emExpediente: true, proximaMudancaEm: t("2026-12-12T23:00:00Z"),
    });
  });
  it("não interrompe 24h seguidas e respeita a virada para dia sem expediente", () => {
    const cfg = { ...config, horaAbertura: 0, horaFechamento: 24 };
    expect(agendaEconomicaCliente(cfg, t("2026-12-09T14:00:00Z"))).toEqual({
      emExpediente: true, proximaMudancaEm: null,
    });
    expect(agendaEconomicaCliente({ ...cfg, diasExpedienteCliente: [3, 4] }, t("2026-12-09T14:00:00Z"))).toEqual({
      emExpediente: true, proximaMudancaEm: t("2026-12-11T03:00:00Z"),
    });
  });
  it("respeita minutos e o fechamento de madrugada do dia anterior", () => {
    const cfg = { ...config, minutoAbertura: 31, horaFechamento: 1, minutoFechamento: 5, diasExpedienteCliente: [4] };
    expect(agendaEconomicaCliente(cfg, t("2026-12-25T04:04:59Z"))).toEqual({
      emExpediente: true, proximaMudancaEm: t("2026-12-25T04:05:00Z"),
    });
    expect(agendaEconomicaCliente(cfg, t("2026-12-25T04:05:00Z"))).toEqual({
      emExpediente: false, proximaMudancaEm: t("2026-12-31T21:31:00Z"),
    });
  });
  it("não hiberna quando não ativado ou se o horário está inválido", () => {
    expect(agendaEconomicaCliente({ ...config, modoEconomicoCliente: false }, 0)).toBeUndefined();
    expect(agendaEconomicaCliente({ ...config, horaFechamento: 12 }, 0)).toBeUndefined();
    expect(agendaEconomicaCliente({ ...config, diasExpedienteCliente: [] }, 0)).toBeUndefined();
    expect(diasExpedienteValidos([1, 1])).toBe(false);
    expect(diasExpedienteValidos([0, 6])).toBe(true);
  });
});
