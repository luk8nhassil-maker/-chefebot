import { lerPontoConfirmado } from "@/lib/destinoEntrega.server";
import { toleranciaPontoEntrega } from "@/lib/toleranciaPontoEntrega";
import { inferirPontoEntrega } from "@/lib/bairroNaDivisa";
import mapa from "@/lib/delivery-local-fixtures/mapa-teste.json";

import { pontoNoRecorte } from "@/lib/trajetoEntrega";
import { aceitaBairroDeclaradoSemContorno, pontoNaJanelaEndereco, normalizarBairroDoPino as bairroCanonico } from "@/lib/bairroPinoDeclarado";

export function bairrosSemAreaDePino(bairros: readonly string[]): string[] {
  const comArea = new Set(mapa.areas.filter(area => area.points.length >= 3)
    .map(area => bairroCanonico(area.bairro)));
  return bairros.filter(bairro => !comArea.has(bairroCanonico(bairro)));
}

// O GPS do dispositivo é autorizado no navegador. Aqui validamos somente
// a coordenada recebida e a sua correspondência com o bairro da taxa.
export function validarPinoAntesDoPix(entrada: unknown, bairro: string, areas: typeof mapa.areas = mapa.areas) {
  const ponto = lerPontoConfirmado(entrada, pontoNaJanelaEndereco);
  if (!ponto || !entrada || typeof entrada !== "object") return null;
  const normalizado = bairroCanonico(bairro);
  if (!normalizado) return null;
  const precisao = toleranciaPontoEntrega(entrada, 35);
  if (precisao === null) return null;
  const achado = inferirPontoEntrega({ lat: ponto.lat, lon: ponto.lng, accuracy: precisao },
    mapa, areas, (nome: string) => bairroCanonico(nome) === normalizado, (entrada as { origem?: unknown }).origem);
  if (achado?.zone === true && !achado.edge) {
    return bairroCanonico(achado.district ?? "") === normalizado ? ponto : null;
  }
  // Mantém coordenadas medidas/marcadas no recorte, sem fingir conhecer a divisa.
  // Um bairro com contorno confirmado diferente continua sendo rejeitado acima.
  return !areas.some(a => bairroCanonico(a.bairro) === normalizado) &&
    aceitaBairroDeclaradoSemContorno(bairro) && pontoNoRecorte(ponto) ? ponto : null;
}
