// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import SalaoImprimirPedido from "./SalaoImprimirPedido"

afterEach(cleanup)

it("só abre o cupom confirmado no clique, já solicitando impressão", () => {
  const abrir = vi.spyOn(window, "open").mockImplementation(() => null)
  try {
    const rodada = { id: "r1", status: "rascunho", pedidoId: "p1" }
    const { rerender } = render(<SalaoImprimirPedido comandaId="c1" rodada={rodada} />)
    expect(screen.queryByRole("button", { name: "Imprimir pedido" })).toBeNull()
    rerender(<SalaoImprimirPedido comandaId="c1" rodada={{ ...rodada, status: "enviada" }} />)
    expect(abrir).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Imprimir pedido" }))
    expect(abrir).toHaveBeenCalledExactlyOnceWith("/salao/imprimir/c1/r1?auto=1", "_blank", "noopener,noreferrer")
  } finally { abrir.mockRestore() }
})

it("confirma a cozinha antes de imprimir uma rodada nova", async () => {
  const trocarUrl = vi.fn()
  const aba = { opener: window, closed: false, location: { replace: trocarUrl }, close: vi.fn() } as unknown as Window
  const abrir = vi.spyOn(window, "open").mockReturnValue(aba)
  const cozinha = vi.fn()
  let responder: ((r: Response) => void) | undefined
  const ler = vi.fn(() => new Promise<Response>(resolve => { responder = resolve }))
  vi.stubGlobal("fetch", ler)
  try {
    render(<SalaoImprimirPedido comandaId="c1" rodada={{ id: "r1", status: "enviada", pedidoId: "p1", pedidoStatus: "novo" }} confirmarCozinha onCozinha={cozinha} />)
    fireEvent.click(screen.getByRole("button", { name: "Imprimir pedido" }))
    expect(ler).toHaveBeenCalledExactlyOnceWith("/api/salao/comandas/c1/rodadas/r1/cozinha", expect.objectContaining({ method: "POST" }))
    expect(trocarUrl).not.toHaveBeenCalled()
    responder?.(Response.json({ ok: true, status: "em_preparo" }))
    await waitFor(() => expect(cozinha).toHaveBeenCalledExactlyOnceWith("em_preparo"))
    expect(trocarUrl).toHaveBeenCalledExactlyOnceWith("/salao/imprimir/c1/r1?auto=1")
  } finally { abrir.mockRestore(); vi.unstubAllGlobals() }
})

it("permite confirmar a cozinha sem abrir o cupom", async () => {
  const abrir = vi.spyOn(window, "open").mockImplementation(() => null)
  const cozinha = vi.fn()
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, status: "em_preparo" })))
  try {
    render(<SalaoImprimirPedido comandaId="c1" rodada={{ id: "r1", status: "enviada", pedidoId: "p1", pedidoStatus: "novo" }} confirmarCozinha onCozinha={cozinha} />)
    fireEvent.click(screen.getByRole("button", { name: "Confirmar envio à cozinha" }))
    await waitFor(() => expect(cozinha).toHaveBeenCalledExactlyOnceWith("em_preparo"))
    expect(abrir).not.toHaveBeenCalled()
  } finally { abrir.mockRestore(); vi.unstubAllGlobals() }
})
