import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { GET, POST } from "./route"

const mocks = vi.hoisted(() => ({ sessao: vi.fn(), get: vi.fn(), eval: vi.fn() }))
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa: mocks.sessao }))
vi.mock("@/lib/redis", () => ({ redis: { get: mocks.get, eval: mocks.eval } }))

const url = "https://chefedapizza.com.br/api/atendimento/mapa"
const points = [{lat:-4.21,lon:-44.45},{lat:-4.22,lon:-44.45},{lat:-4.22,lon:-44.46}]
const payload = { bairro: "Centro", points, base: 446, revisao: 0 }
const post = (body: object = payload, origin = "https://chefedapizza.com.br") =>
  new NextRequest(url, { method: "POST", headers: { host: "chefedapizza.com.br", origin, "content-type": "application/json" }, body: JSON.stringify(body) })

describe("API de rascunhos de áreas", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.sessao.mockResolvedValue({ role: "atendente" })
    mocks.eval.mockResolvedValue(1)
    mocks.get.mockResolvedValue(null)
  })
  it("não grava nem lê sem sessão", async () => {
    mocks.sessao.mockResolvedValue(null)
    expect((await POST(post())).status).toBe(401)
    expect((await GET(new NextRequest(url+"?bairro=Centro"))).status).toBe(401)
    expect(mocks.eval).not.toHaveBeenCalled()
    expect(mocks.get).not.toHaveBeenCalled()
  })
  it("grava somente na chave de rascunho do bairro com controle de versão", async () => {
    const r = await POST(post())
    expect(r.status).toBe(200)
    expect(r.headers.get("cache-control")).toBe("private, no-store")
    expect((await r.json()).rascunho).toMatchObject({ revisao: 1, base: 446, points })
    expect(mocks.eval.mock.calls[0]?.[1]).toEqual(["chefe:mapa:rascunho:v1:Centro"])
    expect(mocks.eval.mock.calls[0]?.[2][0]).toBe(0)
    expect(mocks.eval.mock.calls[0]?.[0]).toContain("revisao ~= tonumber(ARGV[1])")
  })
  it("carrega a versão compartilhada pelo bairro", async () => {
    mocks.get.mockResolvedValue({ points, revisao: 3, base: 446 })
    const r = await GET(new NextRequest(url+"?bairro=Centro"))
    expect((await r.json()).rascunho.revisao).toBe(3)
    expect(mocks.get).toHaveBeenCalledWith("chefe:mapa:rascunho:v1:Centro")
  })
  it("não grava de fora do painel, nem com bairro inventado ou contorno inválido", async () => {
    expect((await POST(post(payload,"https://exemplo.org"))).status).toBe(403)
    expect((await POST(post({...payload,bairro:"inventado"}))).status).toBe(404)
    expect((await POST(post({...payload,points:[...points,points[0]]}))).status).toBe(422)
    expect((await POST(post({...payload,points:[points[0],points[2],points[1],{lat:-4.21,lon:-44.46}]}))).status).toBe(422)
    expect(mocks.eval).not.toHaveBeenCalled()
  })
  it("impede sobrescrita concorrente e edição a partir de uma base antiga", async () => {
    mocks.eval.mockResolvedValue(0)
    expect((await POST(post({...payload,base:445}))).status).toBe(409)
    expect(mocks.eval).not.toHaveBeenCalled()
    expect((await POST(post())).status).toBe(409)
  })
  it("não devolve sucesso se o armazenamento está indisponível", async () => {
    mocks.eval.mockRejectedValue(new Error("falha de teste"))
    expect((await POST(post())).status).toBe(503)
  })
})
