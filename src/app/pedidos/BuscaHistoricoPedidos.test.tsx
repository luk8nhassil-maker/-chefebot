// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { BuscaHistoricoPedidos } from "./BuscaHistoricoPedidos"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("debounce: busca só a versão final e mostra ativo e arquivado; só ativo abre detalhe", async () => {
  const abrir = vi.fn()
  const ativo = { id: "a", numero: "1", cliente: "Ana da Silva", bairro: "Centro", status: "novo", horario: "2026-12-07T03:00:00Z", arquivado: false }
  const arquivado = { ...ativo, id: "b", cliente: "Ana Souza", status: "entregue", arquivado: true }
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ resultados: [ativo, arquivado], proximo: null })))
  vi.stubGlobal("fetch", fetcher)
  const ids = new Set(["a"])
  const { rerender } = render(<BuscaHistoricoPedidos busca="An" abrirPedido={abrir} pedidosAtivos={ids} />)
  rerender(<BuscaHistoricoPedidos busca="Ana" abrirPedido={abrir} pedidosAtivos={ids} />)
  expect(fetcher).not.toHaveBeenCalled()
  await screen.findByText("Ana Souza")
  expect(screen.getByText("Entregue · Arquivado")).toBeTruthy()
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/orders/busca", expect.objectContaining({
    method: "POST", body: JSON.stringify({ consulta: "Ana", deslocamento: 0 }),
  }))
  fireEvent.click(screen.getByRole("button", { name: "Ver pedido" }))
  expect(abrir).toHaveBeenCalledExactlyOnceWith("a")
})

it("não exibe erro como 'nenhum pedido'; permite tentar novamente", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ resultados: [], proximo: null }))))
  render(<BuscaHistoricoPedidos busca="bairro" abrirPedido={vi.fn()} pedidosAtivos={new Set()} />)
  expect(await screen.findByRole("alert")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))
  expect(await screen.findByText("Nenhum pedido encontrado.")).toBeTruthy()
})
