import { describe, expect, it } from "vitest";
import { configAgendamentoLoja } from "./chefbot-pacote/integracao/agendamentoServidor";
import { validarAgendamento } from "./chefbot-pacote/agendamento";
import { avaliarLoja } from "./chefbot-pacote/loja-fechada";
import { areaLoja } from "./resumoVisaoGeral";

// Domingo fechado, sábado até 1h, resto 18h–23h; Natal (sexta) fechado. O
// horário único antigo continua salvo junto e não pode mais mandar sozinho.
const H = { horaAbertura: 18, minutoAbertura: 0, horaFechamento: 23, minutoFechamento: 0 };
const config = {
  ...H,
  horariosSemana: [null, H, H, H, H, H, { ...H, horaFechamento: 1 }],
  diasDiferentes: [{ data: "2026-12-25", horario: null }],
};
const em = (s: string) => Date.parse(`${s}:00-03:00`);
const aberta = (s: string) => avaliarLoja({ horario: config }, em(s)).aberta;

describe("horário por dia vale em toda a loja", () => {
  it("robô: fecha no domingo e no dia diferente, respeita a madrugada de sábado", () => {
    expect(aberta("2027-01-02T20:00")).toBe(true);
    expect(aberta("2027-01-03T00:30")).toBe(true);
    expect(aberta("2027-01-03T20:00")).toBe(false);
    expect(aberta("2026-12-25T20:00")).toBe(false);
    const msg = avaliarLoja({ horario: config }, em("2027-01-03T20:00")).mensagemFechado;
    expect(msg).toContain("Hoje estamos fechados");
    expect(msg).toContain("Abrimos amanhã às 18h");
    expect(avaliarLoja({ horario: config }, em("2027-01-04T10:00")).mensagemFechado).not.toContain("Nosso horário é das 18h às 23h");
  });
  it("robô: o aviso de fechado é um só durante o domingo inteiro", () => {
    const inicio = (s: string) => avaliarLoja({ horario: config }, em(s)).inicioPeriodoFechadoMs;
    expect(inicio("2027-01-03T10:00")).toBe(em("2027-01-03T01:00"));
    expect(inicio("2027-01-03T20:00")).toBe(inicio("2027-01-03T10:00"));
    expect(inicio("2027-01-04T10:00")).toBe(inicio("2027-01-03T10:00"));
  });
  it("todos os dias fechados não trava a conta", () => {
    expect(avaliarLoja({ horario: { ...H, horariosSemana: Array(7).fill(null) } }, em("2027-01-03T20:00")).aberta).toBe(false);
  });
  it("agendamento: servidor recusa dia fechado e aceita o aberto", async () => {
    const c = await configAgendamentoLoja({ get: async (k: string) => (k === "config:pizzaria" ? config : null) } as never);
    const agendar = (s: string, agora = "2026-12-20T10:00") => validarAgendamento(`${s}:00-03:00`, `${agora}:00-03:00`, c);
    expect(agendar("2027-01-03T19:00")).toMatchObject({ ok: false, erro: "loja_fechada_no_dia" });
    expect(agendar("2026-12-25T19:00")).toMatchObject({ ok: false, erro: "loja_fechada_no_dia" });
    expect(agendar("2026-12-28T19:00").ok).toBe(true);
    expect(agendar("2027-01-03T00:15").ok).toBe(true);
  });
  it("painel do Dev não promete abrir em dia fechado", () => {
    expect(areaLoja(config, em("2027-01-03T10:00")).texto).toBe("Fechada agora. Abre amanhã às 18h");
  });
});
