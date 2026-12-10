// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import SalaoImprimirPedido from "./SalaoImprimirPedido"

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
