import { pontoNaJanelaEndereco } from "../../bairroPinoDeclarado";
import { toleranciaPontoEntrega } from "../../toleranciaPontoEntrega";
// Mesma geometria do checkout (identify: dentro/fora/divisa com margem da precisão).
import { identify, margin } from "../../delivery-local-fixtures/geo.mjs";
import type { BairroCobertura, CoberturaVigente } from "./fonte";

export type PontoCompartilhado = {
  lat: number;
  /** WhatsApp/Evolution manda longitude; aceita lon ou lng. */
  lon?: number;
  lng?: number;
  /** Precisão do GPS em metros, quando houver. */
  precisao?: number;
  /** "gps" = localização do aparelho; "mapa" = pino marcado (margem fixa de 10 m). */
  origem?: "gps" | "mapa";
};

export type ResultadoPonto =
  | { tipo: "dentro"; bairro: BairroCobertura; distanciaDivisaMetros: number }
  /** Na divisa ou precisão fraca demais: não promete entrega nem taxa. */
  | { tipo: "divisa_ou_incerto"; motivo: "divisa" | "precisao_baixa" | "sem_precisao" }
  /**
   * Fora dos polígonos, mas dentro da janela da cidade: pode ser bairro sem
   * contorno (Santo Antônio/Posto Recreio) — perguntar o bairro antes de negar.
   */
  | { tipo: "fora_dos_poligonos"; bairrosSemContorno: string[] }
  /** Longe da janela da cidade: não entrega. */
  | { tipo: "fora_definitivo" }
  | { tipo: "invalido" };

/** Mesmo teto de precisão do checkout (pinoCheckoutAntesDoPix: 35 m). */
export const LIMITE_PRECISAO_GPS_METROS = 35;

export function avaliarPonto(
  ponto: PontoCompartilhado,
  cobertura: CoberturaVigente,
): ResultadoPonto {
  const lat = ponto?.lat;
  const lon = ponto?.lon ?? ponto?.lng;
  if (
    typeof lat !== "number" || typeof lon !== "number" ||
    !Number.isFinite(lat) || !Number.isFinite(lon) ||
    lat < -90 || lat > 90 || lon < -180 || lon > 180
  ) {
    return { tipo: "invalido" };
  }
  if (!pontoNaJanelaEndereco({ lat, lng: lon })) {
    return { tipo: "fora_definitivo" };
  }

  // Reaproveita a tolerância do checkout: pino de mapa = 10 m fixos;
  // GPS exige precisão válida até 35 m. Sem isso, não promete nada.
  const corpo: Record<string, unknown> = { origem: ponto.origem ?? "gps" };
  if (ponto.precisao !== undefined) corpo.precisao = ponto.precisao;
  const tolerancia = toleranciaPontoEntrega(corpo, LIMITE_PRECISAO_GPS_METROS);
  if (tolerancia === null) {
    return {
      tipo: "divisa_ou_incerto",
      motivo: ponto.precisao === undefined ? "sem_precisao" : "precisao_baixa",
    };
  }

  // Identifica pela CHAVE, não pelo rótulo exibido: label renomeado no editor
  // ("Centro Novo") mantém o contorno da chave ("Centro"), igual ao checkout.
  const areas = cobertura.bairros
    .filter((b) => b.temContorno && b.pontos)
    .map((b) => ({ bairro: b.chave, points: b.pontos! }));
  const achado = identify({ lat, lon, accuracy: tolerancia }, areas) as
    | { bairro: string }
    | { uncertain: true }
    | null;

  if (achado && "uncertain" in achado) {
    return { tipo: "divisa_ou_incerto", motivo: "divisa" };
  }
  if (achado && "bairro" in achado) {
    const bairro = cobertura.bairros.find((b) => b.chave === achado.bairro);
    // Polígono sem taxa vigente não promete: trata como incerto/atendente.
    if (!bairro) return { tipo: "divisa_ou_incerto", motivo: "divisa" };
    return {
      tipo: "dentro",
      bairro,
      distanciaDivisaMetros: Math.round(margin({ lat, lon }, bairro.pontos!)),
    };
  }
  return {
    tipo: "fora_dos_poligonos",
    bairrosSemContorno: cobertura.bairros.filter((b) => !b.temContorno).map((b) => b.nome),
  };
}
