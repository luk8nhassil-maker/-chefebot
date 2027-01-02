// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { BuscaHistoricoPedidos } from "./BuscaHistoricoPedidos"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("debounce: busca só a versão final e mostra ativo e arquivado; os dois abrem o bilhete", async () => {
  const abrir = vi.fn()
  const ativo = { premio: null, data: "07/12/2026", id: "a", numero: "1", cliente: "Ana da Silva", bairro: "Centro", status: "novo", horario: "2026-12-07T03:00:00Z", arquivado: false }
  const arquivado = { ...ativo, id: "b", cliente: "Ana Souza", status: "entregue", arquivado: true, premio: "ranking", horario: "19:06" }
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ resultados: [ativo, arquivado], proximo: null })))
  vi.stubGlobal("fetch", fetcher)
  const { rerender } = render(<BuscaHistoricoPedidos busca="An" abrirPedido={abrir} abertoId="a" />)
  rerender(<BuscaHistoricoPedidos busca="Ana" abrirPedido={abrir} abertoId="a" />)
  expect(fetcher).not.toHaveBeenCalled()
  await screen.findByText("Ana Souza")
  expect(screen.getByText("Entregue · Arquivado")).toBeTruthy()
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/orders/busca", expect.objectContaining({
    method: "POST", body: JSON.stringify({ consulta: "Ana", deslocamento: 0 }),
  }))
  const cardAtivo = screen.getByRole("button", { name: /Ana da Silva/ })
  const cardGanhador = screen.getByRole("button", { name: /Ana Souza/ })
  expect(cardAtivo.getAttribute("aria-pressed")).toBe("true")
  expect(cardAtivo.textContent).not.toContain("Ganhador")
  expect(cardGanhador.textContent).toContain("Ganhador do ranking")
  expect(cardGanhador.textContent).toContain("07/12/2026 19:06")
  fireEvent.click(cardAtivo)
  fireEvent.click(cardGanhador)
  expect(abrir.mock.calls).toEqual([["a"], ["b"]])
})

it("não exibe erro como 'nenhum pedido'; permite tentar novamente", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ resultados: [], proximo: null }))))
  render(<BuscaHistoricoPedidos busca="bairro" abrirPedido={vi.fn()} abertoId={null} />)
  expect(await screen.findByRole("alert")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))
  expect(await screen.findByText("Nenhum pedido encontrado.")).toBeTruthy()
})

it("filtro de período: manda o período, avisa quando não acha e volta com Tudo", async () => {
  const fetcher = vi.fn(async (_url: string, _opcoes: RequestInit) => new Response(JSON.stringify({ resultados: [], proximo: null })))
  vi.stubGlobal("fetch", fetcher)
  render(<BuscaHistoricoPedidos busca="Ana" abrirPedido={vi.fn()} abertoId={null} />)
  expect(screen.getByRole("button", { name: "Tudo" }).getAttribute("aria-pressed")).toBe("true")
  fireEvent.click(screen.getByRole("button", { name: "Mês" }))
  expect(await screen.findByText(/Nenhum pedido encontrado nos últimos 30 dias/)).toBeTruthy()
  expect(JSON.parse(String(fetcher.mock.lastCall?.[1].body))).toEqual({ consulta: "Ana", deslocamento: 0, periodo: "mes" })
  fireEvent.click(screen.getByRole("button", { name: "Tudo" }))
  expect(await screen.findByText("Nenhum pedido encontrado.")).toBeTruthy()
})
