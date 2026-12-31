import { describe, expect, it } from "vitest";
import { ESTADO_INICIAL, opcoesVisiveis, resumoPronto, transitar } from "./fluxo";

const QUANDO = "2027-01-02T22:30:00.000Z"; // 19:30 em America/Sao_Paulo

describe("fluxo receber/agendamento (regra do Lucas)", () => {
  it("tela receber mostra 4 opções na ordem delivery/consumo/retirada/agendamento", () => {
    expect(opcoesVisiveis(ESTADO_INICIAL)).toEqual([
      "delivery",
      "dine_in",
      "retirada",
      "agendamento",
    ]);
  });

  it("tipo direto na tela receber = pronto pra agora, sem agendamento", () => {
    const { estado } = transitar(ESTADO_INICIAL, {
      tipo: "escolher_opcao",
      opcao: "delivery",
    });
    expect(resumoPronto(estado)).toEqual({
      tipoEntrega: "delivery",
      agendadoParaISO: null,
    });
  });

  it("agendamento -> calendário -> só 3 opções, sem agendamento de novo", () => {
    const calendario = transitar(ESTADO_INICIAL, {
      tipo: "escolher_opcao",
      opcao: "agendamento",
    }).estado;
    expect(calendario.etapa).toBe("calendario");

    const depois = transitar(calendario, {
      tipo: "escolher_data_hora",
      agendadoParaISO: QUANDO,
    }).estado;
    expect(depois.etapa).toBe("receber_agendado");
    expect(opcoesVisiveis(depois)).toEqual(["delivery", "dine_in", "retirada"]);
    expect(opcoesVisiveis(depois)).not.toContain("agendamento");

    // Mesmo se a tela tentar, a máquina recusa agendar de novo.
    const recusado = transitar(depois, { tipo: "escolher_opcao", opcao: "agendamento" });
    expect(recusado.estado).toBe(depois);
    expect(recusado.erro).toBeTruthy();
  });

  it("depois do calendário, tipo escolhido segue agendado (3 tipos)", () => {
    const calendario = transitar(ESTADO_INICIAL, {
      tipo: "escolher_opcao",
      opcao: "agendamento",
    }).estado;
    const depois = transitar(calendario, {
      tipo: "escolher_data_hora",
      agendadoParaISO: QUANDO,
    }).estado;
    for (const tipo of ["delivery", "retirada", "dine_in"] as const) {
      const pronto = transitar(depois, { tipo: "escolher_opcao", opcao: tipo }).estado;
      expect(resumoPronto(pronto)).toEqual({
        tipoEntrega: tipo,
        agendadoParaISO: QUANDO,
      });
    }
  });

  it("voltar: calendário->receber, receber_agendado->calendário, pronto agendado->receber_agendado", () => {
    const calendario = transitar(ESTADO_INICIAL, {
      tipo: "escolher_opcao",
      opcao: "agendamento",
    }).estado;
    expect(transitar(calendario, { tipo: "voltar" }).estado.etapa).toBe("receber");

    const depois = transitar(calendario, {
      tipo: "escolher_data_hora",
      agendadoParaISO: QUANDO,
    }).estado;
    expect(transitar(depois, { tipo: "voltar" }).estado.etapa).toBe("calendario");

    const pronto = transitar(depois, { tipo: "escolher_opcao", opcao: "retirada" }).estado;
    const voltou = transitar(pronto, { tipo: "voltar" }).estado;
    expect(voltou).toEqual({ etapa: "receber_agendado", agendadoParaISO: QUANDO });
  });

  it("trocar tipo no pronto mantém o agendamento; data inválida não avança", () => {
    const calendario = transitar(ESTADO_INICIAL, {
      tipo: "escolher_opcao",
      opcao: "agendamento",
    }).estado;
    const invalido = transitar(calendario, {
      tipo: "escolher_data_hora",
      agendadoParaISO: "não é data",
    });
    expect(invalido.estado.etapa).toBe("calendario");
    expect(invalido.erro).toBeTruthy();

    const depois = transitar(calendario, {
      tipo: "escolher_data_hora",
      agendadoParaISO: QUANDO,
    }).estado;
    const pronto = transitar(depois, { tipo: "escolher_opcao", opcao: "delivery" }).estado;
    const trocado = transitar(pronto, { tipo: "escolher_opcao", opcao: "dine_in" }).estado;
    expect(resumoPronto(trocado)).toEqual({
      tipoEntrega: "dine_in",
      agendadoParaISO: QUANDO,
    });
  });
});

describe("reauditoria: fluxo exige ISO com fuso e data real (item C)", () => {
  it("escolher_data_hora sem fuso ou 30/02 não avança", () => {
    const calendario = transitar(ESTADO_INICIAL, {
      tipo: "escolher_opcao",
      opcao: "agendamento",
    }).estado;
    for (const iso of ["2027-01-02T19:30:00", "2027-02-30T22:30:00Z"]) {
      const r = transitar(calendario, { tipo: "escolher_data_hora", agendadoParaISO: iso });
      expect(r.estado.etapa).toBe("calendario");
      expect(r.erro).toBeTruthy();
    }
    const comOffset = transitar(calendario, {
      tipo: "escolher_data_hora",
      agendadoParaISO: "2027-01-02T19:30:00-03:00",
    });
    expect(comOffset.estado).toEqual({
      etapa: "receber_agendado",
      agendadoParaISO: QUANDO,
    });
  });
});
