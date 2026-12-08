const ESCALA = 25700;
const RAD = Math.PI / 180;
const ORIGEM_LNG = -44.451;
const ORIGEM_LAT = -4.211;
const MAX_LAT = 60;

export function limitarCentroMapa(x: number, y: number) {
  return {
    x: Math.max(197 + (-180 - ORIGEM_LNG) * ESCALA, Math.min(197 + (180 - ORIGEM_LNG) * ESCALA, x)),
    y: Math.max(385 - (MAX_LAT - ORIGEM_LAT) * ESCALA, Math.min(385 - (-MAX_LAT - ORIGEM_LAT) * ESCALA, y)),
  };
}

export function blocosMapaRegional(
  centro: { x: number; y: number }, meiaLargura: number, meiaAltura: number, zoom: number,
) {
  // Slippy-map/Web Mercator tile edges projected into the existing lat/lon viewport.
  // Select only tiles intersecting this viewport. No prefetch or bulk downloads.
  const z = Math.max(8, Math.min(19, Math.round(15 + Math.log2(zoom))));
  const n = 2 ** z;
  const xTile = (x: number) => ((x - 197) / ESCALA + ORIGEM_LNG + 180) / 360 * n;
  const yTile = (y: number) => {
    const lat = Math.max(-85.05112878, Math.min(85.05112878, ORIGEM_LAT + (385 - y) / ESCALA));
    return (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n;
  };
  const xSvg = (col: number) => 197 + (col / n * 360 - 180 - ORIGEM_LNG) * ESCALA;
  const ySvg = (row: number) => 385 - (Math.atan(Math.sinh(Math.PI * (1 - 2 * row / n))) / RAD - ORIGEM_LAT) * ESCALA;
  const blocos = [];
  for (let col = Math.max(0, Math.floor(xTile(centro.x - meiaLargura)));
    col <= Math.min(n - 1, Math.ceil(xTile(centro.x + meiaLargura)) - 1); col++) {
    for (let row = Math.max(0, Math.floor(yTile(centro.y - meiaAltura)));
      row <= Math.min(n - 1, Math.ceil(yTile(centro.y + meiaAltura)) - 1); row++) {
      if (blocos.length >= 48) return blocos;
      const x = xSvg(col), y = ySvg(row);
      blocos.push({ x, y, largura: xSvg(col + 1) - x, altura: ySvg(row + 1) - y,
        url: `https://tile.openstreetmap.org/${z}/${col}/${row}.png` });
    }
  }
  return blocos;
}
