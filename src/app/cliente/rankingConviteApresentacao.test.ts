import { expect, test } from 'vitest'
import { convitePizzaDoRanking } from './rankingConviteApresentacao'
const agora = Date.parse('2030-01-01T00:00:00Z')
const temporada = { nome: 'Exemplo', estado: 'ativa', diasRestantes: 1, fimEm: '2030-01-02T00:00:00Z', premio: { descricao: '1 pizza família', quantidadePremiados: 1 } }

test('usa o prêmio aprovado e informa quantos podem ganhar', () => {
  expect(convitePizzaDoRanking(temporada, false, agora)).toBe('Prêmio para o campeão.')
  expect(convitePizzaDoRanking({ ...temporada, premio: { ...temporada.premio, quantidadePremiados: 3 } }, false, agora)).toBe('Prêmio para os 3 primeiros.')
})

test('não promete pizza para outra liga, época sem prêmio, vencida ou descrição ambígua', () => {
  expect(convitePizzaDoRanking(temporada, true, agora)).toBeNull()
  expect(convitePizzaDoRanking({ ...temporada, premio: null }, false, agora)).toBeNull()
  expect(convitePizzaDoRanking({ ...temporada, estado: 'encerrada' }, false, agora)).toBeNull()
  expect(convitePizzaDoRanking({ ...temporada, fimEm: 'inválido' }, false, agora)).toBeNull()
  expect(convitePizzaDoRanking(temporada, false, Date.parse(temporada.fimEm))).toBeNull()
  for (const descricao of ['Desconto na pizza', 'Cupom de pizza', '1 fatia de pizza', 'Vale para pizza']) {
    expect(convitePizzaDoRanking({ ...temporada, premio: { ...temporada.premio, descricao } }, false, agora)).toBeNull()
  }
})
