// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, test, vi } from "vitest"
import LimpezaOperacionalGate from "./LimpezaOperacionalPainel"
import type { PedidoLimpeza } from "@/lib/limpezaOperacionalPedidos"

const MIN = 60_000
function pedido(extra: Partial<PedidoLimpeza> = {}): PedidoLimpeza {
  return { id: String(Date.now() - 30 * MIN), status: "novo", numero: 2, cliente: "Cliente Teste", ...extra }
}
afterEach(cleanup)

describe("alertas do painel", () => {
  test("dá destaque ao pedido e separa avançar, aguardar e cancelar", () => {
    render(<LimpezaOperacionalGate pedidos={[pedido()]} onResolver={vi.fn()} />)
    const dialog = screen.getByRole("dialog")
    expect(dialog).toHaveAccessibleDescription(/Pedido #2 Cliente Teste Há 30 min/)
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/pedido/i)
    const [avancar, adiar, cancelar] = screen.getAllByRole("button")
    expect(avancar).toHaveClass("op-pendencia__botao--principal")
    expect(avancar).toHaveAccessibleDescription("Move o pedido para Fazendo.")
    expect(adiar).toHaveClass("op-pendencia__botao--secundario")
    expect(adiar).toHaveAccessibleDescription("O alerta volta em 15 min.")
    expect(cancelar).toHaveAccessibleName("Cancelar pedido")
    expect(cancelar).toHaveClass("op-pendencia__botao--perigo")
  })

  test("só mostra a quantidade quando existe outro alerta", () => {
    const onResolver = vi.fn()
    const atual = pedido()
    const {rerender} = render(<LimpezaOperacionalGate pedidos={[atual]} onResolver={onResolver} />)
    expect(screen.queryByText(/Mais .* alerta/)).toBeNull()
    const outro = pedido({id:String(Date.now() - 31 * MIN),numero:3})
    rerender(<LimpezaOperacionalGate pedidos={[atual,outro]} onResolver={onResolver} />)
    expect(screen.getByText("Mais 1 alerta")).toBeVisible()
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(screen.queryByRole("img")).toBeNull()
  })

  test("uma falha ao consultar Pix mantém a pendência e avisa a atendente", async () => {
    const onResolver = vi.fn(async () => { throw new Error("indisponível") })
    render(<LimpezaOperacionalGate pedidos={[pedido({ pagamento: "Pix" })]} onResolver={onResolver} />)
    fireEvent.click(screen.getByRole("button", { name: "VERIFICAR PIX AGORA" }))
    expect(await screen.findByRole("status")).toHaveTextContent("Não consegui verificar o Pix agora.")
    expect(screen.getByRole("dialog")).toBeVisible()
    expect(screen.queryByRole("button", { name: "COMEÇAR A FAZER" })).toBeNull()
  })

  test("a retirada com contato registrado não duplica a ação de esperar", () => {
    const carimbo = new Date(Date.now() - 8 * MIN).toISOString()
    render(<LimpezaOperacionalGate pedidos={[pedido({
      status: "saiu_entrega", tipoEntrega: "pickup", statusAtualizadoEm: carimbo,
      limpezaOperacional: { motivo: "entrega_longa", acao: "adiou", resolvidoEm: carimbo, tentativas: 2 },
      entregaProblema: { motivo: "retirada_atrasada", registradoEm: carimbo, registradoPor: "Atendente teste", contatoStatus: "enviado", tentativasContato: 1 },
    })]} onResolver={vi.fn()} />)
    expect(screen.getAllByRole("button", { name: /CLIENTE ESTÁ A CAMINHO/ })).toHaveLength(1)
    expect(screen.getByRole("button", { name: "CLIENTE RETIROU" })).toBeVisible()
  })

  test("encaminhar para a escolha do entregador não dá a decisão como resolvida", async () => {
    const onResolver = vi.fn(async () => false as const)
    render(<LimpezaOperacionalGate pedidos={[pedido({
      status: "em_preparo", tipoEntrega: "delivery", statusAtualizadoEm: new Date(Date.now() - 76 * MIN).toISOString(),
    })]} onResolver={onResolver} />)
    fireEvent.click(screen.getByRole("button", { name: "SAIU PARA ENTREGA" }))
    expect(await screen.findByRole("button", { name: "SAIU PARA ENTREGA" })).toBeEnabled()
    expect(onResolver).toHaveBeenCalledOnce()
  })
})
