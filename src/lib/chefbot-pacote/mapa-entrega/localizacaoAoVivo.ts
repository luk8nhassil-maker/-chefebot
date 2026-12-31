import { pontoNaJanelaEndereco } from "../../bairroPinoDeclarado";

/**
 * Localização ao vivo econômica (regra aprovada 2026-12-30):
 * guarda só a ÚLTIMA posição (sobrescreve, sem histórico), atualiza no
 * máximo a cada 1 minuto ou se andou mais de 100 m (com piso de tempo para
 * GPS pulando não gravar a cada segundo), responde ao cliente uma vez só
 * por conversa/pedido e apaga ao parar de compartilhar, ao entregar ou
 * quando a última posição expira (TTL). Sem mapa pago, sem aviso repetido.
 */

export type PosicaoAoVivo = {
  lat: number;
  lon: number;
  precisao?: number;
  /** Epoch ms da posição guardada. */
  atualizadoEm: number;
};

export type EventoAoVivo = "posicao" | "parou" | "entregue";

export type DecisaoAoVivo = {
  acao: "guardar" | "ignorar" | "apagar";
  /** Posição que deve ficar guardada depois desta decisão (null = nenhuma). */
  posicao: PosicaoAoVivo | null;
  /** true só na primeira posição da conversa/pedido: responder uma vez, sem link. */
  responderCliente: boolean;
  /**
   * Estado "já respondi" que a integração guarda POR CONVERSA/PEDIDO,
   * separado da posição: parar e retomar o compartilhamento não responde
   * de novo. Passe de volta em `opcoes.jaRespondeuCliente` na próxima chamada.
   */
  jaRespondeuCliente: boolean;
  motivo:
    | "primeira" | "retomada" | "intervalo" | "deslocamento" | "cedo_demais"
    | "parou" | "entregue" | "invalida" | "precisao_baixa" | "expirada";
};

export const INTERVALO_MINIMO_AO_VIVO_MS = 60_000;
/** Piso de tempo mesmo com deslocamento: jitter de GPS não grava sem parar. */
export const PISO_DESLOCAMENTO_AO_VIVO_MS = 30_000;
export const DESLOCAMENTO_MINIMO_AO_VIVO_METROS = 100;
/** Precisão pior que isso não sobrescreve uma posição boa já guardada. */
export const PRECISAO_MAXIMA_AO_VIVO_METROS = 100;
/** Sem atualização por esse tempo, a última posição expira e deve ser apagada. */
export const TTL_AO_VIVO_MS = 2 * 60 * 60_000;

export function distanciaMetros(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const rad = (graus: number) => (graus * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** A integração confere isto ao ler a posição guardada (e apaga se expirou). */
export function posicaoAoVivoExpirada(
  posicao: PosicaoAoVivo | null,
  agora: number,
): boolean {
  return !!posicao && agora - posicao.atualizadoEm > TTL_AO_VIVO_MS;
}

export function decidirAtualizacaoAoVivo(
  atual: PosicaoAoVivo | null,
  nova: { lat: number; lon?: number; lng?: number; precisao?: number } | null,
  agora: number,
  evento: EventoAoVivo = "posicao",
  opcoes: { jaRespondeuCliente?: boolean } = {},
): DecisaoAoVivo {
  // Já respondeu nesta conversa/pedido (ou já havia posição guardada):
  // parar/retomar nunca gera segunda resposta ao cliente.
  const jaRespondeu = opcoes.jaRespondeuCliente === true || atual !== null;
  if (evento === "parou" || evento === "entregue") {
    return {
      acao: "apagar", posicao: null, responderCliente: false,
      jaRespondeuCliente: jaRespondeu, motivo: evento,
    };
  }

  const expirada = posicaoAoVivoExpirada(atual, agora);
  const vigente = expirada ? null : atual;

  const lat = nova?.lat;
  const lon = nova?.lon ?? nova?.lng;
  const precisao = nova?.precisao;
  if (
    typeof lat !== "number" || typeof lon !== "number" ||
    !Number.isFinite(lat) || !Number.isFinite(lon) ||
    // Fora da janela da cidade (ex.: 0,0) não guarda nem responde.
    !pontoNaJanelaEndereco({ lat, lng: lon }) ||
    (precisao !== undefined &&
      (typeof precisao !== "number" || !Number.isFinite(precisao) || precisao < 0))
  ) {
    return expirada
      ? {
          acao: "apagar", posicao: null, responderCliente: false,
          jaRespondeuCliente: jaRespondeu, motivo: "expirada",
        }
      : {
          acao: "ignorar", posicao: atual, responderCliente: false,
          jaRespondeuCliente: jaRespondeu, motivo: "invalida",
        };
  }

  // Posição imprecisa não sobrescreve posição boa (precisão 5000 m × 5 m).
  if (
    vigente && precisao !== undefined && precisao > PRECISAO_MAXIMA_AO_VIVO_METROS &&
    (vigente.precisao === undefined || vigente.precisao <= precisao)
  ) {
    return {
      acao: "ignorar", posicao: vigente, responderCliente: false,
      jaRespondeuCliente: jaRespondeu, motivo: "precisao_baixa",
    };
  }

  const posicao: PosicaoAoVivo = { lat, lon, precisao, atualizadoEm: agora };
  if (!vigente) {
    const responderCliente = !jaRespondeu;
    return {
      acao: "guardar", posicao, responderCliente,
      jaRespondeuCliente: jaRespondeu || responderCliente,
      motivo: expirada || jaRespondeu ? "retomada" : "primeira",
    };
  }
  const decorrido = agora - vigente.atualizadoEm;
  if (
    decorrido >= PISO_DESLOCAMENTO_AO_VIVO_MS &&
    distanciaMetros(vigente, posicao) > DESLOCAMENTO_MINIMO_AO_VIVO_METROS
  ) {
    return {
      acao: "guardar", posicao, responderCliente: false,
      jaRespondeuCliente: jaRespondeu, motivo: "deslocamento",
    };
  }
  if (decorrido >= INTERVALO_MINIMO_AO_VIVO_MS) {
    return {
      acao: "guardar", posicao, responderCliente: false,
      jaRespondeuCliente: jaRespondeu, motivo: "intervalo",
    };
  }
  return {
    acao: "ignorar", posicao: vigente, responderCliente: false,
    jaRespondeuCliente: jaRespondeu, motivo: "cedo_demais",
  };
}
