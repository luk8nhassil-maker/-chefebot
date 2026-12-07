// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import NovoPedidoManual from "./NovoPedidoManual"
import { adaptarCardapioParaMontagem } from "@/lib/montagemManual"

const precos = (centavos: number) => ({ P: centavos, M: centavos, G: centavos, F: centavos })
const menu = adaptarCardapioParaMontagem({
  sizes: [{ code: "P", label: "Pequena", price: 33 }], saltyFlavors: [], sweetFlavors: [], borders: [], neighborhoods: [],
  pizzaCatalog: {
    sizes: [{ id: "pizza-p", code: "P", label: "Pequena", fatias: 4 }],
    flavors: [{ id: "mussarela", name: "Mussarela", category: "tradicional", ingredients: "", available: true, pricesBySizeCode: { P: 3300 } }],
    borders: [{ id: "borda-catupiry", label: "Catupiry", available: true, pricesBySizeCode: precos(500) }],
    addOns: [
      { id: "add-bacon", label: "Bacon", available: true, pricesBySizeCode: precos(700) },
      { id: "add-barbecue", label: "Barbecue", available: true, pricesBySizeCode: precos(300) },
    ],
  },
})!

afterEach(cleanup)

describe("adicionais no pedido manual", () => {
  it("não pula os adicionais depois de marcar a borda e soma dois opcionais no resumo", async () => {
    const user = userEvent.setup()
    render(<NovoPedidoManual menu={menu} onFechar={vi.fn()} onCriado={vi.fn()} />)
    await user.click(screen.getByRole("button", { name: /sem número de telefone/i }))
    await user.type(screen.getByPlaceholderText("Nome do cliente"), "Pessoa de teste")
    await user.click(screen.getByRole("button", { name: /continuar/i }))
    await user.click(screen.getByRole("button", { name: "Adicionar" }))
    await user.click(screen.getByRole("button", { name: /pequena/i }))
    const montagem = within(screen.getByRole("dialog", { name: /montar/i }))
    await user.click(montagem.getByRole("checkbox", { name: "Mussarela" }))
    await user.click(montagem.getByRole("button", { name: /continuar para borda/i }))
    await user.click(montagem.getByRole("radio", { name: "Catupiry" }))
    expect(montagem.queryByRole("button", { name: "Adicionar ao pedido" })).not.toBeInTheDocument()
    await user.click(montagem.getByRole("button", { name: /continuar para adicionais/i }))
    await user.click(montagem.getByRole("checkbox", { name: "Bacon" }))
    await user.click(montagem.getByRole("checkbox", { name: "Barbecue" }))
    expect(montagem.getByRole("checkbox", { name: "Bacon" })).toBeChecked()
    expect(montagem.getByRole("checkbox", { name: "Barbecue" })).toBeChecked()
    await user.click(montagem.getByRole("button", { name: "Adicionar ao pedido" }))
    expect(screen.getByText(/Bacon.*Barbecue/i)).toBeInTheDocument()
    expect(screen.getAllByText("R$ 48,00").length).toBeGreaterThan(0)
  })
})
