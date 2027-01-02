// Agendamento no servidor (área 9 + 6): horário da loja e feriados
// vêm da mesma config/controles que o WhatsApp usa — uma fonte só.

import { horarioNaData, lerHorario, type ConfigHorario } from "../../horarioFuncionamento";
import type { ConfigAgendamento } from "../agendamento";
import { lerControlesLoja, type RedisPacote } from "./persistencia";

export async function configAgendamentoLoja(
  redis: RedisPacote,
): Promise<ConfigAgendamento> {
  const [config, controles] = await Promise.all([
    redis.get<ConfigHorario>("config:pizzaria").catch(() => null),
    lerControlesLoja(redis),
  ]);
  const excecoes = new Map(controles.excecoes.map((e) => [e.data, e]));
  return {
    // Mesmo horizonte do modal aprovado: mês seguinte inteiro (62d).
    horizonteMaxDias: 62,
    horarioDaLoja: (diaISO) => {
      const excecao = excecoes.get(diaISO);
      if (excecao?.tipo === "feriado" || excecao?.tipo === "fechado") return null;
      if (excecao?.tipo === "horario-especial" && excecao.horarioEspecial) {
        const especial = lerHorario(excecao.horarioEspecial);
        return especial ? { inicioMin: especial.inicio, fimMin: especial.fim } : null;
      }
      // Dia da semana e dia diferente (Natal…) salvos no painel.
      const horario = horarioNaData(config, diaISO);
      return horario ? { inicioMin: horario.inicio, fimMin: horario.fim } : null;
    },
    diaFechado: (diaISO) => {
      const excecao = excecoes.get(diaISO);
      if (excecao?.tipo === "feriado" || excecao?.tipo === "fechado") {
        return excecao.motivoPublico || "Feriado";
      }
      return null;
    },
  };
}
