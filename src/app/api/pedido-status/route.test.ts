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

  it('mantém retirada e finalização sem depender do GPS', async () => {
    mock.get.mockResolvedValueOnce([{ ...pedido, tipoEntrega: 'retirada' }])
    expect((await (await lerComToken()).json()).status).toBe('saiu_entrega')
    mock.get.mockResolvedValueOnce([{ ...pedido, status: 'entregue' }])
    expect((await (await lerComToken()).json()).status).toBe('entregue')
    expect(mock.mget).not.toHaveBeenCalled()
  })
})
