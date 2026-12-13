import { describe, expect, it } from 'vitest';
import { contarPremiosRankingDisponiveis } from './premiosRankingPerfil';

describe('contagem de prêmios do Ranking no Perfil', () => {
  it('mostra zero com painel ausente, vazio ou sem direitos disponíveis', () => {
    expect(contarPremiosRankingDisponiveis()).toBe(0);
    expect(contarPremiosRankingDisponiveis([])).toBe(0);
    expect(contarPremiosRankingDisponiveis([
      { estado: 'expirado' }, { estado: 'associado' }, { estado: 'em_preparo' },
      { estado: 'saiu_entrega' }, { estado: 'entregue' }, { estado: 'bloqueado' },
    ])).toBe(0);
  });
  it('conta só o direito disponível, sem reabrir expirados', () => {
    expect(contarPremiosRankingDisponiveis([{ estado: 'disponivel' }, { estado: 'expirado' }])).toBe(1);
  });
  it('conta vários direitos disponíveis sem confundir histórico', () => {
    expect(contarPremiosRankingDisponiveis([{ estado: 'disponivel' }, { estado: 'disponivel' }, { estado: 'entregue' }])).toBe(2);
  });
});
