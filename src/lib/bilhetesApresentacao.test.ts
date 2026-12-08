import { describe, expect, it } from 'vitest'
import { arteDoBilhete, filtrarBilhetes, pagamentoDoBilhete } from './bilhetesApresentacao'
import { paraResumoPublico, type PedidoClienteResumo } from './clientePedidos'

const resumo = (id: string, status: string, props?: Partial<PedidoClienteResumo>): PedidoClienteResumo =>
  ({ id, status, total: 0, itens: [], ...props })

describe('Bilhetes do cliente', () => {
  it('filtra os estados sem reordenar, esconder cancelados do total ou considerar arquivados em andamento', () => {
    const pedidos = [resumo('5','entregue'),resumo('4','novo'),resumo('3','saiu_entrega',{isArchived:true}),resumo('2','em_preparo'),resumo('1','cancelado')]
    expect(filtrarBilhetes(pedidos, 'todos')).toEqual(pedidos)
    expect(filtrarBilhetes(pedidos, 'andamento').map(p=>p.id)).toEqual(['4','2'])
    expect(filtrarBilhetes(pedidos, 'entregues').map(p=>p.id)).toEqual(['5'])
  })

  it('mostra apenas formas reconhecidas, inclusive pagamento misto, sem inventar informação', () => {
    expect(pagamentoDoBilhete('Pix (R$ 20) + Cartão de crédito (R$ 40)')).toEqual(['Pix','Cartão'])
    expect(pagamentoDoBilhete('Prêmio (sem cobrança)')).toEqual(['Prêmio'])
    expect(pagamentoDoBilhete('')).toEqual([])
    expect(arteDoBilhete('Pizza Família')).toMatch(/\/pizza\.webp$/)
    expect(arteDoBilhete('Produto desconhecido')).toBeNull()
  })

  it('exibe somente os campos do snapshot de apresentação, sem IDs, GPS ou tokens', () => {
    const fonte = { id:'abc', total:61, itens:['Pizza Família'], snapshotOficial:{totalCents:6100,itens:[{ nome:'Pizza Família',detalhe:'Calabresa',quantidade:2,totalCents:5800,selecao:{id:'privado'},statusToken:'secreto' }] } }
    expect(paraResumoPublico(fonte).itensOficiais).toEqual([{nome:'Pizza Família',detalhe:'Calabresa',quantidade:2,totalCents:5800}])
    expect(JSON.stringify(paraResumoPublico(fonte))).not.toMatch(/selecao|privado|statusToken|secreto|snapshotOficial/)
    expect(paraResumoPublico({...fonte,total:60}).itensOficiais).toBeUndefined()
    expect(paraResumoPublico({...fonte,snapshotOficial:{totalCents:6100,itens:[null]}}).itensOficiais).toBeUndefined()
    expect(paraResumoPublico({id:'antigo',itens:['Pizza']}).itens).toEqual(['Pizza'])
  })
})
