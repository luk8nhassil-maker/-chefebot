/**
 * Usa o estado do DTO autenticado, não prazo inferido no dispositivo.
 * O contrato atual não expira prêmios; quando o servidor aplicar validade,
 * a projeção "expirado" não conta. Qualquer outro estado também fica de fora.
 */
export function contarPremiosRankingDisponiveis(premios?: ReadonlyArray<{ estado: string }> | null): number {
  return premios?.filter(({ estado }) => estado === 'disponivel').length ?? 0;
}
