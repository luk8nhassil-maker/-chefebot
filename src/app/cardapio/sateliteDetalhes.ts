export const ZOOM_DETALHE = 4.5;
const DIVISOES = 5;
const PREFIXO = "/mapa-alto-alegre-detalhe-20260829";
// Grade EPSG:4326 da cena nativa, na mesma projeção linear do seletor.
const OESTE = 197 + (-44.474 + 44.451) * 25700;
const NORTE = 385 - (-4.190 + 4.211) * 25700;
const LARGURA = (-44.432 + 44.474) * 25700 / DIVISOES;
const ALTURA = (-4.190 + 4.230) * 25700 / DIVISOES;

export type BlocoSatelite = { arquivo: string; x: number; y: number; largura: number; altura: number };

export function blocosSateliteVisiveis(
  zoom: number, centro: { x: number; y: number }, meiaLargura: number, meiaAltura: number,
): BlocoSatelite[] {
  if (zoom < ZOOM_DETALHE) return [];
  const deX = Math.max(0, Math.floor((centro.x - meiaLargura - OESTE) / LARGURA));
  const ateX = Math.min(DIVISOES - 1, Math.floor((centro.x + meiaLargura - OESTE) / LARGURA));
  const deY = Math.max(0, Math.floor((centro.y - meiaAltura - NORTE) / ALTURA));
  const ateY = Math.min(DIVISOES - 1, Math.floor((centro.y + meiaAltura - NORTE) / ALTURA));
  const blocos: BlocoSatelite[] = [];
  for (let linha = deY; linha <= ateY; linha++) {
    for (let coluna = deX; coluna <= ateX; coluna++) {
      blocos.push({
        arquivo: `${PREFIXO}/${linha}-${coluna}.webp`, x: OESTE + coluna * LARGURA, y: NORTE + linha * ALTURA,
        largura: LARGURA, altura: ALTURA,
      });
    }
  }
  return blocos;
}
