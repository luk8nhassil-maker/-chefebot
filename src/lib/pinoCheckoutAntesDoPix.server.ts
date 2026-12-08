import { lerPontoConfirmado } from "@/lib/destinoEntrega.server";
import { toleranciaPontoEntrega } from "@/lib/toleranciaPontoEntrega";
import { inferAddress } from "@/lib/delivery-local-fixtures/geo.mjs";
import mapa from "@/lib/delivery-local-fixtures/mapa-teste.json";

const bairroCanonico = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

export function bairrosSemAreaDePino(bairros: readonly string[]): string[] {
  const comArea = new Set(mapa.areas.filter(area => area.points.length >= 3)
    .map(area => bairroCanonico(area.bairro)));
  return bairros.filter(bairro => !comArea.has(bairroCanonico(bairro)));
}

// O GPS do dispositivo é autorizado no navegador. Aqui validamos somente
// a coordenada recebida e a sua correspondência com o bairro da taxa.
export function validarPinoAntesDoPix(entrada: unknown, bairro: string) {
  const ponto = lerPontoConfirmado(entrada);
  if (!ponto || !entrada || typeof entrada !== "object") return null;
  const normalizado = bairroCanonico(bairro);
  if (!normalizado) return null;
  const precisao = toleranciaPontoEntrega(entrada, 35);
  if (precisao === null) return null;
  const achado = inferAddress({ lat: ponto.lat, lon: ponto.lng, accuracy: precisao },
    mapa, mapa.areas, (nome: string) => bairroCanonico(nome) === normalizado);
  return achado?.zone === true && !achado.edge &&
    bairroCanonico(achado.district ?? "") === normalizado ? ponto : null;
}
