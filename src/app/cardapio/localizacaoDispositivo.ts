export const GPS_PRECISAO_ENDERECO_M = 35;
const PRECISAO_MAPA_M = 1200;
export const GPS_PRAZO_MS = 9000;

export type PontoDispositivo = { lat: number; lng: number; aproximado?: true };

export function pedirAltaPrecisao() {
  // Um computador sem toque normalmente encontra a posição por Wi-Fi/rede.
  // Não dependemos do nome do dispositivo nem tentamos adivinhar a casa pelo IP.
  return !(typeof matchMedia === "function" && matchMedia("(pointer: fine)").matches &&
    typeof navigator !== "undefined" && !navigator.maxTouchPoints);
}

export function pontoDoDispositivo(coords: Pick<GeolocationCoordinates, "latitude" | "longitude" | "accuracy">): PontoDispositivo | null {
  const {latitude: lat, longitude: lng, accuracy} = coords;
  if (![lat, lng, accuracy].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || accuracy <= 0) return null;
  if (accuracy <= GPS_PRECISAO_ENDERECO_M) return {lat,lng};

  // Só reaproveite uma estimativa dentro do recorte local e com erro limitado.
  // Ela serve para aproximar o mapa e nunca é gravada como pino confirmado.
  const noMapa = lat >= -4.239 && lat <= -4.176 && lng >= -44.489 && lng <= -44.423;
  return noMapa && accuracy <= PRECISAO_MAPA_M ? {lat,lng,aproximado:true} : null;
}
