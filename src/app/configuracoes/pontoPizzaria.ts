// Ponto da pizzaria (Lucas, 2027-01-01): mesma área aceita pela API
// /api/configuracoes. Fora daqui nada é salvo — nunca um ponto inventado.
export type PontoPizzaria = { lat: number; lng: number }

export const LIMITES_PONTO_PIZZARIA = {
  latMin: -4.239,
  latMax: -4.176,
  lngMin: -44.489,
  lngMax: -44.423,
} as const

// Só o centro da área para abrir o mapa. Não é o ponto da pizzaria:
// sem clique/arrasto do atendente, nenhum pino nasce daqui.
export const CENTRO_AREA_PIZZARIA: PontoPizzaria = {
  lat: (LIMITES_PONTO_PIZZARIA.latMin + LIMITES_PONTO_PIZZARIA.latMax) / 2,
  lng: (LIMITES_PONTO_PIZZARIA.lngMin + LIMITES_PONTO_PIZZARIA.lngMax) / 2,
}

export function pontoPizzariaValido(ponto: Partial<PontoPizzaria> | null | undefined): ponto is PontoPizzaria {
  return !!ponto
    && typeof ponto.lat === 'number' && Number.isFinite(ponto.lat)
    && typeof ponto.lng === 'number' && Number.isFinite(ponto.lng)
    && ponto.lat >= LIMITES_PONTO_PIZZARIA.latMin && ponto.lat <= LIMITES_PONTO_PIZZARIA.latMax
    && ponto.lng >= LIMITES_PONTO_PIZZARIA.lngMin && ponto.lng <= LIMITES_PONTO_PIZZARIA.lngMax
}

export function pontoSalvoDaConfig(config: { enderecoLat?: unknown; enderecoLng?: unknown }): PontoPizzaria | null {
  const ponto = { lat: config.enderecoLat, lng: config.enderecoLng }
  return pontoPizzariaValido(ponto as Partial<PontoPizzaria>) ? (ponto as PontoPizzaria) : null
}

export function mesmoPonto(a: PontoPizzaria | null, b: PontoPizzaria | null): boolean {
  return !!a && !!b && Math.abs(a.lat - b.lat) < 0.000001 && Math.abs(a.lng - b.lng) < 0.000001
}

// Ajuste fino pelo teclado/botões: passos pequenos, sempre dentro da área.
export function moverPonto(ponto: PontoPizzaria, dLat: number, dLng: number): PontoPizzaria {
  return {
    lat: Math.min(LIMITES_PONTO_PIZZARIA.latMax, Math.max(LIMITES_PONTO_PIZZARIA.latMin, ponto.lat + dLat)),
    lng: Math.min(LIMITES_PONTO_PIZZARIA.lngMax, Math.max(LIMITES_PONTO_PIZZARIA.lngMin, ponto.lng + dLng)),
  }
}
