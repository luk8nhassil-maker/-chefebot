// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"
import ResumoOperacionalPedido, { rotuloReservaMotoboy } from "./ResumoOperacionalPedido"

const reservaCozinhaEm = "2026-12-08T22:00:00.000Z"
it("mostra a reserva no bilhete sem substituir a etapa Em preparo", () => {
  const reserva = rotuloReservaMotoboy({ status: "em_preparo", reservaCozinhaEm, entregador: { nome: " Lucas " } })
  render(<ResumoOperacionalPedido id="1" cliente="Teste" entrega="delivery" itens={[]} status="Em preparo"
     tomStatus="#334" pagamento="Pix" total={12} horario="19:00" aberto={false} verDetalhes={() => {}} reservaMotoboy={reserva} />)
  expect(screen.getByText("Reservado por Lucas")).toBeInTheDocument()
  expect(screen.getByText("Em preparo")).toBeInTheDocument()
})

it("não marca entregas atribuídas normalmente, canceladas, na rua ou finalizadas como reservadas", () => {
  const entregador = { nome: "Lucas" }
  expect(rotuloReservaMotoboy({ status: "em_preparo", entregador })).toBeUndefined()
  for (const status of ["novo", "saiu_entrega", "entregue", "cancelado"]) {
    expect(rotuloReservaMotoboy({ status, reservaCozinhaEm, entregador })).toBeUndefined()
  }
  expect(rotuloReservaMotoboy({ status: "em_preparo", reservaCozinhaEm })).toBe("Reservado pelo entregador")
})
