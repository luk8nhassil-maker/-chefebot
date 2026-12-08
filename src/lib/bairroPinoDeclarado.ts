export const normalizarBairroDoPino = (bairro: string) =>
  bairro.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

const bairrosDeclarados = new Set(["santo antonio", "proximo ao posto recreio"]);

// São as duas áreas atendidas já cadastradas que ainda não têm desenho.
// O ponto vem do cliente; isso não cadastra área, muda taxa ou inventa contorno.
export function aceitaBairroDeclaradoSemContorno(bairro: string): boolean {
  return bairrosDeclarados.has(normalizarBairroDoPino(bairro));
}

// Janela já usada pelo mapa de endereços (não concede área, preço nem rota).
export function pontoNaJanelaEndereco({ lat, lng }: { lat: number; lng: number }): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -4.30 && lat <= -4.15 && lng >= -44.55 && lng <= -44.36;
}
