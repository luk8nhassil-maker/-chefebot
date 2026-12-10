import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ admin: vi.fn(), salao: vi.fn(), validar: vi.fn(), buscar: vi.fn(), eval: vi.fn(), del: vi.fn(), hsetnx: vi.fn(), hgetall: vi.fn(), get: vi.fn() }))
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: m.admin }))
vi.mock("@/lib/salaoAuth", () => ({ lerSessaoSalao: m.salao }))
vi.mock("@/lib/auth", () => ({ validateCredentials: m.validar }))
vi.mock("@/lib/comandas", () => ({ buscarComanda: m.buscar, comRodadasNormalizadas: (c: unknown) => c }))
vi.mock("@/lib/redis", () => ({ redis: m }))
import { GET, POST } from "./route"

const origem = "https://chefedapizza.com.br"
const url = origem + "/api/salao/comandas/c1/cancelamentos"
const ctx = { params: Promise.resolve({ id: "c1" }) }
const post = (origin = origem) => new NextRequest(url, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ rodadaId: "r1", senha: "teste-ficticio" }) })
const admin = { role: "admin", username: "teste" }
const rodada = { id: "r1", status: "enviada", pedidoId: "p1" }

beforeEach(() => {
  vi.resetAllMocks()
  m.admin.mockResolvedValue(admin)
  m.validar.mockReturnValue(admin)
  m.buscar.mockResolvedValue({ id: "c1", status: "fechada", rodadas: [rodada] })
  m.eval.mockResolvedValue(1)
  m.del.mockResolvedValue(1)
  m.hsetnx.mockResolvedValue(1)
})

it("registra concluído sem alterar pedido, caixa ou pagamento", async () => {
  expect((await POST(post(), ctx)).status).toBe(200)
  expect(m.hsetnx).toHaveBeenCalledExactlyOnceWith("salao:cancelamentos-operacionais:v1:c1", "r1", {
    rodadaId: "r1", pedidoId: "p1", registradoEm: expect.any(String), por: "teste",
  })
  expect(m.get).not.toHaveBeenCalled()
  expect(m.del).toHaveBeenCalledExactlyOnceWith("salao:cancelamento:tentativas:v1:teste")
})

it("não registra duas vezes", async () => {
  m.hsetnx.mockResolvedValue(0)
  expect(await (await POST(post(), ctx)).json()).toEqual({ ok: true, jaRegistrado: true })
})

it("bloqueia origem externa, atendente, senha incorreta e tentativas excessivas", async () => {
  expect((await POST(post("https://outro.invalid"), ctx)).status).toBe(403)
  m.admin.mockResolvedValueOnce({ role: "atendente" })
  expect((await POST(post(), ctx)).status).toBe(403)
  m.validar.mockReturnValueOnce(null)
  expect((await POST(post(), ctx)).status).toBe(401)
  m.eval.mockResolvedValueOnce(6)
  expect((await POST(post(), ctx)).status).toBe(429)
  expect(m.hsetnx).not.toHaveBeenCalled()
  expect(m.buscar).not.toHaveBeenCalled()
})

it("em comanda aberta valida que a rodada já foi servida", async () => {
  m.buscar.mockResolvedValue({ status: "enviada", rodadas: [rodada] })
  m.get.mockResolvedValueOnce([{ id: "p1", status: "novo" }]).mockResolvedValueOnce([{ id: "p1", status: "entregue" }])
  expect((await POST(post(), ctx)).status).toBe(409)
  expect((await POST(post(), ctx)).status).toBe(200)
  expect(m.hsetnx).toHaveBeenCalledTimes(1)
})

it("só exibe o registro da própria comanda", async () => {
  m.admin.mockResolvedValue({ role: "atendente" })
  m.hgetall.mockResolvedValue({ r1: {}, outra: {} })
  expect(await (await GET(new NextRequest(url), ctx)).json()).toEqual({ ok: true, podeRegistrar: false, canceladas: ["r1"] })
})
