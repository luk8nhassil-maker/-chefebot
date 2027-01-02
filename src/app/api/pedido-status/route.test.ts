import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { emitirAcessoGpsPedido } from '@/lib/acessoGpsPedido.server'
import { GET } from './route'

const mock = vi.hoisted(() => ({
  get: vi.fn(), mget: vi.fn(), lerSessaoCliente: vi.fn(), buscarClientePorId: vi.fn(),
}))
vi.mock('@/lib/redis', () => ({ redis: { get: mock.get, mget: mock.mget } }))
vi.mock('@/lib/clienteAuth', () => ({ CLIENTE_COOKIE: 'cliente-token', lerSessaoCliente: mock.lerSessaoCliente }))
vi.mock('@/lib/clientes', () => ({ buscarClientePorId: mock.buscarClientePorId }))

const pedido = {
  id: 'ped_status_1', numero: 12, clienteId: 'dono-1', telefone: '98900000001',
  status: 'saiu_entrega', entregador: { id: 'motoboy-1' }, tipoEntrega: 'delivery', endereco: 'Endereço de teste',
  itens: ['1x Produto de teste'], total: 20, statusToken: 'chave-privada-teste-1',
}
const req = (id = pedido.id, headers?: Record<string, string>) =>
  new NextRequest(`https://example.invalid/api/pedido-status?pedidoId=${id}`, { headers })
const lerComToken = () => GET(req(pedido.id, { 'x-chefe-pedido': pedido.statusToken }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_SECRET', 'segredo-local-para-testes-apenas')
  mock.get.mockResolvedValue([pedido])
  mock.mget.mockResolvedValue([[], null])
})
afterEach(() => vi.unstubAllEnvs())

describe('status de acompanhamento privado', () => {
  it('não consulta o banco sem credencial e não distingue pedido ausente de acesso inválido', async () => {
    const semAcesso = await GET(req())
    expect(semAcesso.status).toBe(404)
    expect(mock.get).not.toHaveBeenCalled()
    const resultado = await GET(req(pedido.id, { 'x-chefe-pedido': 'token-incorreto' }))
    expect(resultado.status).toBe(404)
    expect(await resultado.json()).toEqual(await semAcesso.json())
  })

  it('entrega os dados mínimos ao cliente autenticado, não a outro cliente', async () => {
    const headers = { authorization: 'Bearer sessao-teste' }
    mock.lerSessaoCliente.mockResolvedValue({ clienteId: 'outro-1' })
    mock.buscarClientePorId.mockResolvedValue({ clienteId: 'outro-1', telefone: pedido.telefone })
    expect((await GET(req(pedido.id, headers))).status).toBe(404)
    mock.lerSessaoCliente.mockResolvedValue({ clienteId: 'dono-1' })
    mock.buscarClientePorId.mockResolvedValue({ clienteId: 'dono-1', telefone: pedido.telefone })
    const resultado = await GET(req(pedido.id, headers))
    expect(resultado.headers.get('cache-control')).toContain('no-store')
    expect(await resultado.json()).toEqual({
      numero: 12, status: 'aguardando_entregador', tipoEntrega: 'delivery', itens: pedido.itens, total: 20,
      pagamento: {
        metodos: { pix: false, dinheiro: false, cartao: false }, misto: false,
        pix_pago: false, dinheiro_recebido: false, cartao_recebido: false,
        pago_total: false, ver_pedido: false,
      },
    })
  })

  it('aceita o link assinado somente no pedido e entregador correspondentes', async () => {
    const errado = emitirAcessoGpsPedido(pedido.id, 'entregador-errado')!
    expect((await GET(req(pedido.id, { 'x-chefe-rota': errado }))).status).toBe(404)
    const rota = emitirAcessoGpsPedido(pedido.id, pedido.entregador.id)!
    expect((await GET(req(pedido.id, { 'x-chefe-rota': rota }))).status).toBe(200)
    expect((await GET(req('pedido_2', { 'x-chefe-rota': rota }))).status).toBe(404)
  })

  it('distingue atribuição de saída, sem exigir uma coordenada para informar que começou', async () => {
    expect((await (await lerComToken()).json()).status).toBe('aguardando_entregador')
    const fila = [{ pedidoId: pedido.id, status: 'em_rota' }]
    mock.mget.mockResolvedValue([fila, { pedidoId: 'pedido_2', iniciouEm: 1, sessaoId: 'sessao' }])
    expect((await (await lerComToken()).json()).status).toBe('aguardando_entregador')
    mock.mget.mockResolvedValue([fila, { pedidoId: pedido.id, iniciouEm: 1, sessaoId: 'sessao' }])
    expect((await (await lerComToken()).json()).status).toBe('saiu_entrega')
  })

  it('saiu sem motoboy acionado ou sem pino continua saiu_entrega: Saiu abre o mapa', async () => {
    // Atendente escolheu "Sair sem enviar link": nenhum entregador.
    // O cliente cai na tela do motoboy, aguardando a localização.
    mock.get.mockResolvedValueOnce([{ ...pedido, entregador: undefined }])
    const semMotoboy = await (await lerComToken()).json()
    expect(semMotoboy.status).toBe('saiu_entrega')
    // Motivo objetivo do aviso na tela: atendente não escolheu motoboy.
    expect(semMotoboy.semMotoboyEscolhido).toBe(true)
    // Motoboy saiu sem pino: em rota pelo endereço, mapa aguardando.
    // Ele foi escolhido, então o aviso de não escolhido não vem.
    mock.get.mockResolvedValueOnce([{ ...pedido, saidaSemPino: true }])
    const semPino = await (await lerComToken()).json()
    expect(semPino.status).toBe('saiu_entrega')
    expect(semPino).not.toHaveProperty('semMotoboyEscolhido')
    // Nenhum dos dois consulta fila/GPS: não há rota para confirmar.
    expect(mock.mget).not.toHaveBeenCalled()
    // Motoboy escolhido e ainda não começou: também sem o aviso
    // (esse sim consulta a fila/GPS para não anunciar saída antes da hora).
    mock.get.mockResolvedValueOnce([pedido])
    expect(await (await lerComToken()).json()).not.toHaveProperty('semMotoboyEscolhido')
    expect(mock.mget).toHaveBeenCalledTimes(1)
  })

  it('entregue devolve itens para repetir, sem presente/prêmio; antes de entregar, não', async () => {
    const itensDetalhados = [
      { kind: 'pizza', name: 'Pizza G', detail: 'Calabresa', price: 60, qty: 1, pizzaSelection: { sizeId: 'G', flavorIds: ['calabresa'], segredo: 'não vaza' } },
      { kind: 'simple', name: 'Refrigerante 2L', detail: '', price: 15, qty: 2 },
      { kind: 'pizza', name: 'Pizza presente', detail: '', price: 0, qty: 1, recompensaJornadaId: 'presente-1' },
      { kind: 'pizza', name: 'Pizza prêmio', detail: '', price: 0, qty: 1, premioRankingId: 'premio-1' },
    ]
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'em_preparo', itensDetalhados }])
    const preparando = await (await lerComToken()).json()
    expect(preparando).not.toHaveProperty('itensRepetir')
    // card do pedido: quantidade, nome e detalhe em qualquer status,
    // inclusive presente/prêmio (foi o que pediu), sem preço nem seleção
    expect(preparando.itensCard).toEqual([
      { qty: 1, name: 'Pizza G', detail: 'Calabresa' },
      { qty: 2, name: 'Refrigerante 2L' },
      { qty: 1, name: 'Pizza presente' },
      { qty: 1, name: 'Pizza prêmio' },
    ])
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'entregue', itensDetalhados }])
    const entregue = await (await lerComToken()).json()
    expect(entregue.itensRepetir).toEqual([
      { kind: 'pizza', name: 'Pizza G', detail: 'Calabresa', price: 60, qty: 1, pizzaSelection: { sizeId: 'G', flavorIds: ['calabresa'] } },
      { kind: 'simple', name: 'Refrigerante 2L', detail: '', price: 15, qty: 2 },
    ])
    // pedido antigo, sem itensDetalhados: campo ausente (tela não mostra Repetir)
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'entregue' }])
    const antigo = await (await lerComToken()).json()
    expect(antigo).not.toHaveProperty('itensRepetir')
    expect(antigo).not.toHaveProperty('itensCard')
  })

  it('card do pedido também no cancelado e item malformado não inventa detalhe', async () => {
    const itensDetalhados = [{ kind: 'pizza', name: 'Pizza G', detail: 'Borda de catupiry', price: 60, qty: 1 }]
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'cancelado', itensDetalhados }])
    expect((await (await lerComToken()).json()).itensCard).toEqual([
      { qty: 1, name: 'Pizza G', detail: 'Borda de catupiry' },
    ])
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'novo', itensDetalhados: [{ name: 'Pizza G', qty: 'um' }] }])
    expect(await (await lerComToken()).json()).not.toHaveProperty('itensCard')
  })

  it('mantém retirada e finalização sem depender do GPS', async () => {
    mock.get.mockResolvedValueOnce([{ ...pedido, tipoEntrega: 'retirada', entregador: undefined }])
    const retirada = await (await lerComToken()).json()
    expect(retirada.status).toBe('saiu_entrega')
    expect(retirada).not.toHaveProperty('semMotoboyEscolhido')
    // Antes de sair, sem motoboy ainda não é motivo de aviso.
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'em_preparo', entregador: undefined }])
    expect(await (await lerComToken()).json()).not.toHaveProperty('semMotoboyEscolhido')
    mock.get.mockResolvedValueOnce([{ ...pedido, tipoEntrega: 'retirada' }])
    expect((await (await lerComToken()).json()).status).toBe('saiu_entrega')
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'entregue', entregador: undefined }])
    expect(await (await lerComToken()).json()).not.toHaveProperty('semMotoboyEscolhido')
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'entregue' }])
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'entregue' }])
    expect((await (await lerComToken()).json()).status).toBe('entregue')
    expect(mock.mget).not.toHaveBeenCalled()
  })
  it('selo Editado: editado só quando já houve edição salva, sem resumo do que mudou', async () => {
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'novo', editStatus: 'edited', changesSummary: ['trocou a borda'] }])
    const editado = await (await lerComToken()).json()
    expect(editado.editado).toBe(true)
    expect(editado).not.toHaveProperty('changesSummary')
    expect(editado).not.toHaveProperty('editStatus')
    for (const editStatus of ['none', 'editing', undefined]) {
      mock.get.mockResolvedValueOnce([{ ...pedido, status: 'novo', editStatus }])
      expect(await (await lerComToken()).json()).not.toHaveProperty('editado')
    }
  })
  it('pagamento real: só booleanos do servidor, sem carimbo/troco/token', async () => {
    // Dinheiro marcado como recebido no painel: pago_total e Ver pedido.
    mock.get.mockResolvedValueOnce([{
      ...pedido, status: 'saiu_entrega', entregador: undefined, pagamento: 'Dinheiro',
      troco: 'Troco para R$ 100,00', dinheiroRecebidoEm: '2027-01-01T22:00:00.000Z',
    }])
    const dinheiro = await (await lerComToken()).json()
    expect(dinheiro.pagamento).toEqual({
      metodos: { pix: false, dinheiro: true, cartao: false }, misto: false,
      pix_pago: false, dinheiro_recebido: true, cartao_recebido: false,
      pago_total: true, ver_pedido: true,
    })
    expect(dinheiro).not.toHaveProperty('troco')
    expect(dinheiro).not.toHaveProperty('dinheiroRecebidoEm')
    expect(dinheiro).not.toHaveProperty('statusToken')
    // Misto faltando o Pix: dinheiro recebido não confirma o total.
    mock.get.mockResolvedValueOnce([{
      ...pedido, status: 'em_preparo', entregador: undefined,
      pagamento: 'Pix (R$ 30,00) + Dinheiro (R$ 20,00)', pix: { status: 'pendente' },
      dinheiroRecebidoEm: '2027-01-01T22:00:00.000Z',
    }])
    const misto = await (await lerComToken()).json()
    expect(misto.pagamento).toMatchObject({ misto: true, pix_pago: false, pago_total: false })
    expect(misto).not.toHaveProperty('pix')
    // Pix puro pago acompanha; entregue vira Ver pedido mesmo sem marca.
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'em_preparo', entregador: undefined, pagamento: 'Pix', pixConfirmado: true }])
    expect((await (await lerComToken()).json()).pagamento)
      .toMatchObject({ pix_pago: true, pago_total: true, ver_pedido: false })
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'entregue', entregador: undefined, pagamento: 'Cartão' }])
    expect((await (await lerComToken()).json()).pagamento)
      .toMatchObject({ cartao_recebido: false, pago_total: false, ver_pedido: true })
  })
})
