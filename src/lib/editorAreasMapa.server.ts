import { redis } from '@/lib/redis'
import { clean } from '@/lib/delivery-local-fixtures/geo.mjs'
import mapa from '@/lib/delivery-local-fixtures/mapa-teste.json'
import type { AreaMapa, PontoArea, RascunhoArea } from './editorAreasMapa'

export const REVISAO_MAPA_BASE = mapa.revision
export const areasMapaEditor: AreaMapa[] = [
  ...mapa.areas.map(({ bairro, points }) => ({ bairro, points })),
  { bairro: 'Santo Antônio', points: [] },
  { bairro: 'Próximo ao Posto Recreio', points: [] },
]
const chaveEditor = (bairro: string) => 'chefe:mapa:rascunho:v1:' + encodeURIComponent(bairro)

export function areaMapaEditor(bairro: unknown) {
  return areasMapaEditor.find(a => a.bairro === bairro)
}

export function validarContornoArea(valor: unknown): PontoArea[] | null {
  return clean(valor) ?? null
}

export async function lerRascunhoArea(bairro: string) {
  return redis.get<RascunhoArea>(chaveEditor(bairro))
}

// Versão concorrente por bairro: uma aba desatualizada jamais substitui outro trabalho.
const SALVAR = `
  local atual = redis.call('GET', KEYS[1])
  local revisao = 0
  if atual then revisao = cjson.decode(atual).revisao end
  if revisao ~= tonumber(ARGV[1]) then return 0 end
  redis.call('SET', KEYS[1], ARGV[2])
  return 1
`
export async function salvarRascunhoArea(bairro: string, points: PontoArea[], revisao: number) {
  const rascunho: RascunhoArea = { points, revisao: revisao + 1, base: REVISAO_MAPA_BASE, salvoEm: new Date().toISOString() }
  const ok = await redis.eval(SALVAR, [chaveEditor(bairro)], [revisao, JSON.stringify(rascunho)])
  return ok === 1 ? rascunho : null
}
