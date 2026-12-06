// Mesma projeção empregada no SVG de ruas de Alto Alegre.
export function viewBoxLocalizacaoEntrega(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -4.30 || lat > -4.15 || lon < -44.55 || lon > -44.36) return null;
  const x = 197 + (lon + 44.451) * 25700;
  const y = 385 - (lat + 4.211) * 25700;
  return `${(x - 135).toFixed(2)} ${(y - 76).toFixed(2)} 270 152`;
}
