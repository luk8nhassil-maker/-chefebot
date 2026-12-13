// @vitest-environment jsdom
import {cleanup, render, screen, within} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import {afterEach, expect, it, vi} from "vitest"
import ResumoOperacionalPedido, {metodosPagamentoPedido} from "./ResumoOperacionalPedido"

afterEach(cleanup)

it("mantém nome, modalidade, item e pagamento; não confunde o detalhe com o avanço", async () => {
  const detalhar = vi.fn(), preparar = vi.fn()
  const user = userEvent.setup()
  const {container} = render(<ResumoOperacionalPedido
    id="local-1" numero={8} cliente="Marina Lopes de Almeida" entrega="delivery" bairro="Centro"
    itens={["Pizza Baiana", "Refrigerante"]} quantidade={3} status="Novo" tomStatus="var(--info)" origem="Site"
    pagamento="Misto (Pix R$ 10,00 + Dinheiro R$ 25,00)" total={35} horario="18:00"
    tempo={{minutos:4,meta:7,cor:"var(--attention)",rotulo:"Aguardando aceite"}}
    aberto={false} verDetalhes={detalhar} acao={<button onClick={preparar}>Começar a preparar</button>} />)
  expect(screen.getByRole("heading",{name:"Marina Lopes de Almeida"})).toBeInTheDocument()
  expect(screen.getByText("Entrega · Centro")).toBeInTheDocument()
  expect(screen.getByText("3 itens")).toBeInTheDocument()
  expect(screen.getByRole("img",{name:"Pix e Dinheiro"})).toBeInTheDocument()
  expect(screen.getByRole("img",{name:/4 minutos/})).toBeInTheDocument()
  const actions = within(container.querySelector(".po-card__acoes")!)
  const bilhete = actions.getByRole("button",{name:"Ver pedido 8"})
  expect(bilhete.querySelector(".po-card__detalhes-icone")).toHaveAttribute("aria-hidden","true")
  expect(bilhete.querySelector(".po-card__detalhes-texto")).toHaveTextContent("Detalhes")
  await user.click(bilhete)
  expect(detalhar).toHaveBeenCalledOnce()
  expect(preparar).not.toHaveBeenCalled()
  await user.click(actions.getByRole("button",{name:"Começar a preparar"}))
  expect(preparar).toHaveBeenCalledOnce()
  expect(detalhar).toHaveBeenCalledOnce()
})
it("não inventa uma forma para pedidos sem cobrança nem rotula a comanda em aberto como Pix", () => {
  expect(metodosPagamentoPedido("Prêmio sem cobrança")).toEqual(["Prêmio"])
  expect(metodosPagamentoPedido("Comanda em aberto")).toEqual([])
  expect(metodosPagamentoPedido("Cartão de débito")).toEqual(["Cartão"])
})
