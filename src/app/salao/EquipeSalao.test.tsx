// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import EquipeSalao from "./EquipeSalao"
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("não mostra o cadastro para quem entrou só por convite", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 401 }))
  vi.stubGlobal("fetch", fetcher)
  render(<EquipeSalao />)
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
  expect(fetcher.mock.calls[0][0]).toBe("/api/salao/equipe?capacidade=1")
  expect(screen.queryByRole("button", { name: "Equipe do Salão" })).toBeNull()
})

it("não envia no cadastro e só manda o convite após escolher a pessoa", async () => {
  const pessoa = { id: "equipe-teste", nome: "Pessoa Teste", whatsapp: "99987654321" }
  let cadastrada = false
  const fetcher = vi.fn(async (url: string, req: RequestInit = {}) => {
    if (url.endsWith("?capacidade=1")) return Response.json({ ok: true })
    if (req.method !== "POST") return Response.json({ ok: true, pessoas: cadastrada ? [pessoa] : [] })
    const dados = JSON.parse(req.body as string)
    if (dados.acao === "cadastrar") {
      cadastrada = true
      return Response.json({ ok: true, pessoa })
    }
    expect(dados).toEqual({ acao: "enviar", id: pessoa.id })
    return Response.json({ ok: true, linkEnviado: true })
  })
  vi.stubGlobal("fetch", fetcher)
  render(<EquipeSalao />)
  const atalho = await screen.findByRole("button", { name: "Equipe do Salão" })
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(atalho)
  fireEvent.change(await screen.findByLabelText("Nome"), { target: { value: pessoa.nome } })
  fireEvent.change(screen.getByLabelText("WhatsApp com DDD"), { target: { value: pessoa.whatsapp } })
  fireEvent.click(screen.getByRole("button", { name: "Cadastrar" }))
  expect(await screen.findByText("Pessoa cadastrada. Nenhum link foi enviado.")).toBeInTheDocument()
  const escritas = () => fetcher.mock.calls.filter(([, req]) => req?.method === "POST")
  expect(escritas()).toHaveLength(1)
  fireEvent.click(await screen.findByRole("button", { name: "Enviar link para Pessoa Teste" }))
  expect(await screen.findByText("Link enviado pelo WhatsApp.")).toBeInTheDocument()
  expect(escritas()).toHaveLength(2)
})
