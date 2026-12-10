import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ admin: vi.fn(), salao: vi.fn(), comanda: vi.fn(), get: vi.fn() }))
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: mocks.admin }))
vi.mock("@/lib/salaoAuth", () => ({ lerSessaoSalao: mocks.salao }))
vi.mock("@/lib/comandas", () => ({ buscarComanda: mocks.comanda, comRodadasNormalizadas: (c: unknown) => c }))
vi.mock("@/lib/redis", () => ({ redis: { get: mocks.get } }))

import { GET } from "./route"

const req = new NextRequest("https://chefedapizza.com.br/api/salao/comandas/c1/imprimir/r1")
const ctx = { params: Promise.resolve({ id: "c1", rodadaId: "r1" }) }
const pedido = { id: "p1", cliente: "Cliente fictício", itens: ["Pizza"], total: 20, status: "novo", tipoEntrega: "dine_in", telefone: "confidencial" }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.comanda.mockResolvedValue({ rodadas: [{ id: "r1", status: "enviada", pedidoId: "p1", pedidoNumero: 9 }] })
  mocks.get.mockResolvedValue([pedido, { ...pedido, id: "p2" }])
})

it("nega sem sessão antes de consultar os dados", async () => {
  expect((await GET(req, ctx)).status).toBe(401)
  expect(mocks.comanda).not.toHaveBeenCalled()
  expect(mocks.get).not.toHaveBeenCalled()
})

it.each(["admin", "salao"] as const)("entrega só o bilhete vinculado no acesso %s", async papel => {
  mocks[papel].mockResolvedValue(true)
  const res = await GET(req, ctx)
  expect(res.headers.get("Cache-Control")).toBe("private, no-store")
  expect(await res.json()).toEqual([{ id: "p1", numero: 9, cliente: "Cliente fictício", telefone: "", itens: ["Pizza"], total: 20, status: "novo", tipoEntrega: "dine_in", endereco: "Consumo no local" }])
})

it("não imprime rodada ainda não enviada", async () => {
  mocks.salao.mockResolvedValue(true)
  mocks.comanda.mockResolvedValue({ rodadas: [{ id: "r1", status: "rascunho", pedidoId: "p1" }] })
  expect((await GET(req, ctx)).status).toBe(404)
  expect(mocks.get).not.toHaveBeenCalled()
})

it.each([{ tipoEntrega: "delivery", endereco: "Consumo no local" }, { status: "cancelado" }])("não imprime pedido indisponível: %o", async override => {
  mocks.admin.mockResolvedValue(true)
  mocks.get.mockResolvedValue([{ ...pedido, ...override }])
  expect((await GET(req, ctx)).status).toBe(404)
})
