// Evento: a atendente respondeu ao cliente (aprovado por Lucas em 2026-12-30).
// QUALQUER resposta humana dela — texto, áudio, foto, figurinha, pelo celular
// ou pelo painel — pausa o robô/link, zera a contagem, cancela pendências
// (transcrição, resgate, sequência do link) e some com os avisos comuns
// daquele cliente do botão/painel. Corrige o furo atual: áudio dela pelo
// celular não pausava o robô.
// EXCEÇÃO (auditoria 2026-12-31): decisão pendente (mudar/cancelar) e
// estorno pendente NÃO somem só porque ela respondeu — ficam até ela
// decidir / confirmar que devolveu o Pix (avisosMantidos conta esses).
// Telefone do evento pode vir em qualquer formato (normalizado dentro).
// Robô só volta pelas regras de pedido/entrega (fora desta área).

import { limparAvisosDoCliente, type EstadoAvisos } from "./avisos";

export type FormatoRespostaAtendente =
  | "texto"
  | "audio"
  | "foto"
  | "figurinha"
  | "video"
  | "documento"
  | "localizacao";

export interface EventoAtendenteRespondeu {
  tipo: "atendente-respondeu";
  telefone: string;
  canal: "celular" | "painel";
  formato: FormatoRespostaAtendente;
  em: number;
}

/**
 * Quem mandou a mensagem de saída?
 * A integração precisa distinguir: mensagem do robô (fromMe pela Evolution)
 * NÃO conta como resposta da atendente. Só conta humano de verdade —
 * celular dela ou painel. Se a origem for desconhecida, não pausar à toa:
 * tratar como robô até a integração provar que foi ela.
 */
export function ehRespostaDaAtendente(origem: {
  de: "atendente-celular" | "atendente-painel" | "robo" | "cliente" | "desconhecida";
  formato: FormatoRespostaAtendente;
}): boolean {
  void origem.formato; // formato não importa: qualquer um pausa
  return origem.de === "atendente-celular" || origem.de === "atendente-painel";
}

export interface EfeitosAtendenteRespondeu {
  pausarRobo: true;
  pausarLink: true;
  zerarContagem: true;
  cancelarPendencias: ["transcricao", "resgate", "sequencia-link"];
  /** Depois que ela assumiu, não gastar transcrição/Whisper com esse cliente. */
  gastarTranscricao: false;
  avisosRemovidos: number;
  /** Decisão/estorno pendentes que continuam esperando ela (não somem). */
  avisosMantidos: number;
}

export function aplicarAtendenteRespondeu(
  estado: EstadoAvisos,
  evento: EventoAtendenteRespondeu,
): { estado: EstadoAvisos; efeitos: EfeitosAtendenteRespondeu } {
  const { estado: novoEstado, removidos, mantidos } = limparAvisosDoCliente(
    estado,
    evento.telefone,
  );
  return {
    estado: novoEstado,
    efeitos: {
      pausarRobo: true,
      pausarLink: true,
      zerarContagem: true,
      cancelarPendencias: ["transcricao", "resgate", "sequencia-link"],
      gastarTranscricao: false,
      avisosRemovidos: removidos,
      avisosMantidos: mantidos,
    },
  };
}
