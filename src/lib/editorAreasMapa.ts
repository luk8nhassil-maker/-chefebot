export type PontoArea = { lat: number; lon: number }
export type AreaMapa = { bairro: string; points: PontoArea[] }
export type RascunhoArea = { points: PontoArea[]; revisao: number; base: number; salvoEm: string }
export const MAX_PONTOS_AREA = 80
// Mesma projeção da base de ruas e do seletor de endereço da loja.
const ESCALA = 25700
export const projetarArea = ({ lat, lon }: PontoArea) => ({
  x: 197 + (lon + 44.451) * ESCALA, y: 385 - (lat + 4.211) * ESCALA,
})
export const recuperarPontoArea = (x: number, y: number): PontoArea => ({
  lat: Number((-4.211 + (385 - y) / ESCALA).toFixed(6)),
  lon: Number((-44.451 + (x - 197) / ESCALA).toFixed(6)),
})
