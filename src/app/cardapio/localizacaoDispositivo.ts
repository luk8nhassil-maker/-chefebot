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

const PRAZO_PERMISSAO_MS = 60_000;
const PRAZO_MELHORAR_MS = 6000;
const PRAZO_REDE_MS = 5000;

/**
 * Uma leitura do aparelho, com três cuidados que os dados da loja pediram:
 * - o relógio só corre depois que o cliente responde ao aviso de permissão;
 * - leitura grosseira ganha alguns segundos para melhorar;
 * - GPS que não responde tenta uma vez pela rede (Wi-Fi ou antena).
 * Responde uma única vez. `falha` recebe o código do navegador (1 = negou).
 */
export function lerLocalizacao(
  gps: Geolocation,
  ok: (coords: GeolocationCoordinates) => void,
  falha: (codigo: number) => void,
): () => void {
  let fim = false;
  let etapa = 1;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  let acompanhando: number | undefined;
  const alta = pedirAltaPrecisao();

  function armar(ms: number, aoVencer: () => void) {
    clearTimeout(relogio);
    relogio = setTimeout(aoVencer, ms);
  }
  function encerrar() {
    if (fim) return false;
    fim = true;
    clearTimeout(relogio);
    if (acompanhando !== undefined) gps.clearWatch?.(acompanhando);
    return true;
  }
  const entregar = (c: GeolocationCoordinates) => { if (encerrar()) ok(c); };
  const falhar = (codigo: number) => { if (encerrar()) falha(codigo); };

  function melhorar(primeira: GeolocationCoordinates) {
    etapa = 2;
    let melhor = primeira;
    armar(PRAZO_MELHORAR_MS, () => entregar(melhor));
    try {
      const id = gps.watchPosition(({ coords }) => {
        if (coords.accuracy < melhor.accuracy) melhor = coords;
        if (melhor.accuracy <= GPS_PRECISAO_ENDERECO_M) entregar(melhor);
      }, () => entregar(melhor), { enableHighAccuracy: true, timeout: PRAZO_MELHORAR_MS, maximumAge: 0 });
      if (fim) gps.clearWatch?.(id); else acompanhando = id;
    } catch { entregar(melhor); }
  }
  function tentarPelaRede() {
    etapa = 3;
    armar(PRAZO_REDE_MS, () => falhar(3));
    gps.getCurrentPosition(({ coords }) => entregar(coords), e => falhar(e.code === 1 ? 1 : 3),
      { enableHighAccuracy: false, timeout: PRAZO_REDE_MS, maximumAge: 60_000 });
  }

  armar(GPS_PRAZO_MS, () => falhar(3));
  gps.getCurrentPosition(({ coords }) => {
    if (fim || etapa !== 1) return;
    if (alta && coords.accuracy > GPS_PRECISAO_ENDERECO_M && typeof gps.watchPosition === "function") melhorar(coords);
    else entregar(coords);
  }, erro => {
    if (fim || etapa !== 1) return;
    if (erro.code === 3 && alta) tentarPelaRede();
    else falhar(erro.code);
  }, { enableHighAccuracy: alta, timeout: GPS_PRAZO_MS - 500, maximumAge: 0 });

  // Sem isso, quem demorava a tocar em "Permitir" era tratado como GPS lento.
  if (!fim) void navigator.permissions?.query?.({ name: "geolocation" }).then(p => {
    if (fim || etapa !== 1 || p.state !== "prompt") return;
    armar(PRAZO_PERMISSAO_MS, () => falhar(3));
    p.onchange = () => {
      p.onchange = null;
      if (!fim && etapa === 1) armar(GPS_PRAZO_MS, () => falhar(3));
    };
  }).catch(() => {});

  return () => { encerrar(); };
}
