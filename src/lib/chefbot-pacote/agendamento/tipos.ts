// Área 9/12 — Agendamento (pacote ChefBot, construção isolada).
// Fluxo do Lucas: tela "receber" com 4 opções (delivery / consumo local /
// retirada / agendamento). Clicou agendamento -> calendário dia/hora ->
// depois só delivery/retirada/consumo local (sem agendamento de novo) ->
// segue o pedido normal. O pedido fica guardado e entra sozinho na hora
// certa pra cozinha.
//
// Os valores de tipo são os MESMOS já usados na base (delType no cardápio e
// tipoEntrega no pedido): "delivery" | "retirada" | "dine_in".

export const FUSO_AGENDAMENTO = "America/Sao_Paulo";

/** Como o cliente recebe o pedido (valores iguais aos da base). */
export type TipoRecebimento = "delivery" | "retirada" | "dine_in";

/** Opções da tela "receber": os 3 tipos + agendamento. */
export type OpcaoReceber = TipoRecebimento | "agendamento";

export const ROTULO_TIPO: Record<TipoRecebimento, string> = {
  delivery: "Entrega (delivery)",
  retirada: "Buscar na loja",
  dine_in: "Consumo no local",
};

/** Horário de um dia da loja, em minutos desde 00:00 local.
 *  `fimMin` pode passar de 1440 quando fecha depois da meia-noite
 *  (mesma convenção de src/lib/horarioFuncionamento.ts). */
export type HorarioDia = { inicioMin: number; fimMin: number };

export type ConfigAgendamento = {
  /** Tempo mínimo entre "agora" e a hora escolhida. Padrão: 60 min. */
  antecedenciaMinimaMin?: number;
  /** Até quantos dias pra frente dá pra agendar. Padrão: 14. */
  horizonteMaxDias?: number;
  /** Passo dos horários oferecidos no calendário. Padrão: 15 min. */
  intervaloSlotMin?: number;
  /** Último horário agendável antes do fechamento. Padrão: 30 min. */
  minutosAntesDoFechamento?: number;
  /**
   * GANCHO ÁREA 6 (loja fechada/feriado): horário da loja num dia
   * ("AAAA-MM-DD" no fuso America/Sao_Paulo). Retornar null = fechado
   * naquele dia. Na integração, ligar em lerHorario() de
   * src/lib/horarioFuncionamento.ts + config salva da loja.
   */
  horarioDaLoja: (diaISO: string) => HorarioDia | null;
  /**
   * GANCHO ÁREA 6: feriado / "fechar agora" programado. Retornar o motivo
   * (texto curto pro cliente) se o dia estiver fechado, ou null se aberto.
   */
  diaFechado?: (diaISO: string) => string | null;
};

export type ConfigResolvida = Required<Omit<ConfigAgendamento, "diaFechado">> &
  Pick<ConfigAgendamento, "diaFechado">;

export function resolverConfig(config: ConfigAgendamento): ConfigResolvida {
  return {
    antecedenciaMinimaMin: config.antecedenciaMinimaMin ?? 60,
    horizonteMaxDias: config.horizonteMaxDias ?? 14,
    intervaloSlotMin: config.intervaloSlotMin ?? 15,
    minutosAntesDoFechamento: config.minutosAntesDoFechamento ?? 30,
    horarioDaLoja: config.horarioDaLoja,
    diaFechado: config.diaFechado,
  };
}
