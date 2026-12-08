import type { PainelFidelidade } from './painelFidelidadeTipos'

/** Copy, não elegibilidade: prêmio aprovado, temporada vigente e uma pizza inteira. */
export function convitePizzaDoRanking(
  temporada: PainelFidelidade['temporada'] | undefined,
  temLigas: boolean,
  agora = Date.now(),
): string | null {
  if (temLigas || temporada?.estado !== 'ativa' || !temporada.fimEm || Date.parse(temporada.fimEm) <= agora || !Number.isFinite(Date.parse(temporada.fimEm))) return null
  const premio = temporada.premio
  if (!premio || !Number.isSafeInteger(premio.quantidadePremiados) || premio.quantidadePremiados < 1) return null
  const nome = premio.descricao?.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (!nome || !/^(?:(?:1|uma) )?pizza(?: (?:familia|grande|media|pequena))?(?: gratis)?[.!]?$/.test(nome)) return null
  return premio.quantidadePremiados === 1 ? 'Prêmio para o campeão.' : `Prêmio para os ${premio.quantidadePremiados} primeiros.`
}
