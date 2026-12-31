// Máquina de estados do fluxo "receber" (regra do Lucas):
//
//   receber (4 opções: delivery/consumo local/retirada/agendamento)
//     ├─ delivery|retirada|dine_in ───────────────> pronto (sem agendamento)
//     └─ agendamento ─> calendario (dia/hora)
//                          └─ escolheu dia/hora ─> receber_agendado
//                               (SÓ delivery/retirada/consumo local,
//                                agendamento NÃO aparece de novo)
//                               └─ tipo escolhido ─> pronto (agendado)
//
// Depois de "pronto" o pedido segue normal (endereço se delivery,
// pagamento etc. são do checkout atual — nada muda aqui).

import { epochDeISOComFuso } from "./fuso";
import type { OpcaoReceber, TipoRecebimento } from "./tipos";

export type EstadoFluxo =
  | { etapa: "receber" }
  | { etapa: "calendario" }
  | { etapa: "receber_agendado"; agendadoParaISO: string }
  | {
      etapa: "pronto";
      tipo: TipoRecebimento;
      /** null = pedido pra agora; ISO = pedido agendado. */
      agendadoParaISO: string | null;
    };

export type EventoFluxo =
  | { tipo: "escolher_opcao"; opcao: OpcaoReceber }
  | { tipo: "escolher_data_hora"; agendadoParaISO: string }
  | { tipo: "voltar" }
  | { tipo: "reiniciar" };

export type ResultadoFluxo = {
  estado: EstadoFluxo;
  /** Preenchido quando o evento não vale na etapa atual (estado não muda). */
  erro?: string;
};

export const ESTADO_INICIAL: EstadoFluxo = { etapa: "receber" };

const TIPOS: TipoRecebimento[] = ["delivery", "retirada", "dine_in"];

/** Opções que a tela deve mostrar em cada etapa. */
export function opcoesVisiveis(estado: EstadoFluxo): OpcaoReceber[] {
  switch (estado.etapa) {
    case "receber":
      // Ordem do Lucas: delivery / consumo local / retirada / agendamento.
      return ["delivery", "dine_in", "retirada", "agendamento"];
    case "receber_agendado":
      // Depois do calendário, agendamento NÃO volta.
      return ["delivery", "dine_in", "retirada"];
    default:
      return [];
  }
}

export function transitar(estado: EstadoFluxo, evento: EventoFluxo): ResultadoFluxo {
  if (evento.tipo === "reiniciar") return { estado: ESTADO_INICIAL };

  switch (estado.etapa) {
    case "receber": {
      if (evento.tipo === "escolher_opcao") {
        if (evento.opcao === "agendamento") return { estado: { etapa: "calendario" } };
        return {
          estado: { etapa: "pronto", tipo: evento.opcao, agendadoParaISO: null },
        };
      }
      break;
    }
    case "calendario": {
      if (evento.tipo === "escolher_data_hora") {
        // Mesmo rigor da validação (reauditoria item C): fuso explícito
        // obrigatório e data existente — sem fuso deslocava a hora.
        const epoch = epochDeISOComFuso(evento.agendadoParaISO);
        if (epoch === null) {
          return { estado, erro: "Escolha um dia e um horário válidos." };
        }
        return {
          estado: {
            etapa: "receber_agendado",
            agendadoParaISO: new Date(epoch).toISOString(),
          },
        };
      }
      if (evento.tipo === "voltar") return { estado: { etapa: "receber" } };
      break;
    }
    case "receber_agendado": {
      if (evento.tipo === "escolher_opcao") {
        if (evento.opcao === "agendamento") {
          // Regra dura do fluxo: sem agendamento de novo depois do calendário.
          return { estado, erro: "O dia e a hora já foram escolhidos." };
        }
        return {
          estado: {
            etapa: "pronto",
            tipo: evento.opcao,
            agendadoParaISO: estado.agendadoParaISO,
          },
        };
      }
      // Voltar aqui = trocar o dia/hora no calendário.
      if (evento.tipo === "voltar") return { estado: { etapa: "calendario" } };
      break;
    }
    case "pronto": {
      if (evento.tipo === "voltar") {
        return estado.agendadoParaISO
          ? {
              estado: {
                etapa: "receber_agendado",
                agendadoParaISO: estado.agendadoParaISO,
              },
            }
          : { estado: { etapa: "receber" } };
      }
      // Trocar o tipo sem perder o agendamento (ex.: delivery -> retirada).
      if (
        evento.tipo === "escolher_opcao" &&
        TIPOS.includes(evento.opcao as TipoRecebimento)
      ) {
        return { estado: { ...estado, tipo: evento.opcao as TipoRecebimento } };
      }
      break;
    }
  }
  return { estado, erro: "Essa escolha não vale agora." };
}

/** Atalho pro checkout: o que gravar no pedido quando o fluxo termina. */
export function resumoPronto(estado: EstadoFluxo): {
  tipoEntrega: TipoRecebimento;
  agendadoParaISO: string | null;
} | null {
  if (estado.etapa !== "pronto") return null;
  return { tipoEntrega: estado.tipo, agendadoParaISO: estado.agendadoParaISO };
}
