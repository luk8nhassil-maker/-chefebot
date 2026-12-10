// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import ImprimirPedido from "./ImprimirPedido"

it("chama a impressão uma vez quando o cupom do Salão abre com auto=1", async () => {
  const original = location.pathname + location.search + location.hash
  history.replaceState(null, "", "/salao/imprimir/c1/r1?auto=1")
  const imprimir = vi.spyOn(window, "print").mockImplementation(() => {})
  const ler = vi.fn().mockResolvedValue(Response.json([{
    id: "p1", numero: 7, cliente: "Cliente fictício", itens: ["Pizza"], total: 32,
    status: "novo", tipoEntrega: "dine_in", endereco: "Consumo no local", horario: "21:00",
  }]))
  vi.stubGlobal("fetch", ler)
  try {
    render(<ImprimirPedido endpointSalao="/api/salao/comandas/c1/imprimir/r1" />)
    expect(await screen.findByText(/Cliente fictício/)).toBeInTheDocument()
    await waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1))
    expect(ler).toHaveBeenCalledExactlyOnceWith("/api/salao/comandas/c1/imprimir/r1", { cache: "no-store" })
  } finally {
    cleanup()
    imprimir.mockRestore()
    vi.unstubAllGlobals()
    history.replaceState(null, "", original)
  }
})
