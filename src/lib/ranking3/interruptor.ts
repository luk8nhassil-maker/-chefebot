// Liga e desliga do ranking, sem apagar nada. Regra pura, sem I/O.
// Os pontos (estrelas) têm a própria configuração e nunca passam por aqui.
export type MudancaRanking = { ligado: boolean; em: string };

/** Sem nenhum registro, o ranking está ligado: é o estado de antes do botão existir. */
export function lerMudancas(valor: unknown): MudancaRanking[] {
  if (valor === null || valor === undefined) return [];
  if (!Array.isArray(valor) || valor.some((m) => typeof m?.ligado !== "boolean" || !Number.isFinite(Date.parse(m?.em)))) {
    throw new Error("interruptor_ranking_invalido");
  }
  return valor;
}

/** Vale o que estava marcado naquele instante, mesmo que o botão mude depois. */
export function ligadoEm(mudancas: MudancaRanking[], instante: number): boolean {
  return mudancas.filter((m) => Date.parse(m.em) <= instante).at(-1)?.ligado ?? true;
}

// Junta a mudança ao fim do histórico; repetir o mesmo estado não grava nada.
export const MUDAR_RANKING_LUA = `
local bruto = redis.call('GET', KEYS[1])
local lista = bruto and cjson.decode(bruto) or {}
local atual = true
if #lista > 0 then atual = lista[#lista].ligado end
local nova = cjson.decode(ARGV[1])
if atual == nova.ligado then return 0 end
table.insert(lista, nova)
redis.call('SET', KEYS[1], cjson.encode(lista))
return 1
`;
