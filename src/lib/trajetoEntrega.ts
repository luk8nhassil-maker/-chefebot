export type PontoEntrega = { lat: number; lng: number };
export type RotaEntrega = { km: number; shape: Array<[number, number]>; junctions?: number[] };
export type AmostraGps = PontoEntrega & { timestamp: number };

export function metrosEntrePontos(a: PontoEntrega, b: PontoEntrega): number {
  const lat = (a.lat + b.lat) * Math.PI / 360;
  return Math.hypot((a.lat-b.lat)*110900, (a.lng-b.lng)*111195*Math.cos(lat));
}

// Nunca envie duas leituras sobrepostas. Em repouso, só renovamos com uma
// nova posição válida; não simulamos batimento com um ponto antigo.
export function enviarAmostraGps(anterior: AmostraGps | null, nova: AmostraGps, agora: number): boolean {
  if (![nova.lat, nova.lng, nova.timestamp, agora].every(Number.isFinite) || nova.timestamp > agora + 1000 ||
      agora - nova.timestamp > 10000 || Math.abs(nova.lat)>90 || Math.abs(nova.lng)>180) return false;
  if (!anterior) return true;
  const tempo = nova.timestamp - anterior.timestamp;
  return tempo >= 12000 || (tempo >= 4000 && metrosEntrePontos(anterior, nova) >= 12);
}

export function pontoNoRecorte(p: PontoEntrega): boolean {
  return Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat >= -4.239 && p.lat <= -4.176 && p.lng >= -44.489 && p.lng <= -44.423;
}

let moduloLocal: Promise<(origem: PontoEntrega, destino: PontoEntrega) => RotaEntrega | null> | undefined;

// O grafo público é carregado uma vez e só quando há pino confirmado. Os
// pontos privados ficam no dispositivo; não consultamos API de rotas por ping.
export function obterCalculadorDeRota() {
  moduloLocal ??= Promise.all([
    import("./rotasLocais/engine.mjs"),
    import("./rotasLocais/alto-alegre.json"),
  ]).then(([m, grafo]) => {
    const resolver = m.makeRouter(grafo.default);
    return (origem: PontoEntrega, destino: PontoEntrega) => {
      if (!pontoNoRecorte(origem) || !pontoNoRecorte(destino)) return null;
      const rota = resolver({ lat: origem.lat, lon: origem.lng }, { lat: destino.lat, lon: destino.lng });
      return rota && rota.shape.length > 1 ? { km: rota.km, shape: rota.shape, junctions: rota.junctions } : null;
    };
  }).catch(err => { moduloLocal = undefined; throw err; });
  return moduloLocal;
}
