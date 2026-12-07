import { describe, expect, test } from 'vitest'
import { conflitoNaAcaoAtendente, estadoVistoDoPedido, parseEstadoVisto, pixPendenteParaAceite, type StatusAtendimento } from './pedidoAcaoAtendente'

describe('avançar pedido no atendimento', () => {
  test.each(['Pix', 'PIX + Cartão', 'Dinheiro + Pix'])('bloqueia aceite pendente de %s sem impedir cancelar', pagamento => {
    const p = { status: 'novo' as const, pagamento, pixConfirmado: false };
    expect(pixPendenteParaAceite(p)).toBe(true)
    expect(conflitoNaAcaoAtendente(p, 'em_preparo', estadoVistoDoPedido(p), true)).toMatch(/Confira o Pix/)
    expect(conflitoNaAcaoAtendente(p, 'cancelado', estadoVistoDoPedido(p), false)).toBeNull()
  })

  test('aceita Pix confirmado por metadata, dinheiro e prêmio sem cobrança', () => {
    for (const p of [
      { status: 'novo' as const, pagamento: 'Pix', pix: { status: 'confirmado' } },
      { status: 'novo' as const, pagamento: 'Dinheiro' },
      { status: 'novo' as const, pagamento: 'Prêmio sem cobrança' },
    ]) expect(conflitoNaAcaoAtendente(p, 'em_preparo', estadoVistoDoPedido(p), true)).toBeNull()
  })

  test('recusa uma revisão mais antiga mesmo que a etapa pareça igual', () => {
    const p = { status: 'em_preparo' as const, statusAtualizadoEm: '2026-12-01T15:05:00.000Z' }
    expect(conflitoNaAcaoAtendente(p,'saiu_entrega',{status:p.status,atualizadoEm:'2026-12-01T15:04:00.000Z'},true)).toMatch(/mudou/)
    expect(conflitoNaAcaoAtendente(p,'saiu_entrega',estadoVistoDoPedido(p),true)).toBeNull()
  })

  test('não atua sobre pedido arquivado depois de abrir a tela', () => {
    const p = { status: 'em_preparo' as const, isArchived: true }
    expect(conflitoNaAcaoAtendente(p,'saiu_entrega',estadoVistoDoPedido(p),true)).toMatch(/arquivado/)
  })

  test('não salta etapas na ação normal; opção explícita de ajuste preexistente continua', () => {
    const p = { status: 'novo' as const, pagamento: 'Cartão' }
    expect(conflitoNaAcaoAtendente(p,'entregue',estadoVistoDoPedido(p),true)).toMatch(/não corresponde/)
    expect(conflitoNaAcaoAtendente(p,'entregue',estadoVistoDoPedido(p),false)).toBeNull()
    expect(parseEstadoVisto({ status: 'novo' })).toBeNull()
    expect(parseEstadoVisto({ status: 'novo' as StatusAtendimento, atualizadoEm: null })).toEqual(estadoVistoDoPedido(p))
  })
})
