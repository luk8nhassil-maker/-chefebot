import { expect, it } from "vitest"
import { buscarPedidosPainel } from "./buscaPedidosPainel"

// 01h40 no horário da loja: o expediente de 01/01 ainda está aberto.
const agora = Date.parse("2027-01-02T04:40:00Z")
const p = (id: string, criadoEm: string) => ({ id, cliente: "Ana", criadoEm })
const pedidos = [
  p("velho", "2025-12-20T22:00:00Z"), p("ano", "2026-03-01T22:00:00Z"), p("mes", "2026-12-10T22:00:00Z"),
  p("semana", "2026-12-28T22:00:00Z"), p("noite", "2027-01-01T22:00:00Z"), p("madrugada", "2027-01-02T04:00:00Z"),
]
const ids = (...args: [(Parameters<typeof buscarPedidosPainel>[3])?]) => buscarPedidosPainel(pedidos, "ana", 0, ...args, agora).resultados.map(r => r.id)

it("sem período procura em tudo; com período corta pelo dia de trabalho da loja", () => {
  expect(buscarPedidosPainel(pedidos, "ana", 0).resultados).toHaveLength(6)
  expect(ids("hoje")).toEqual(["madrugada", "noite"])
  expect(ids("semana")).toEqual(["madrugada", "noite", "semana"])
  expect(ids("mes")).toEqual(["madrugada", "noite", "semana", "mes"])
  expect(ids("ano")).toEqual(["madrugada", "noite", "semana", "mes", "ano"])
})
