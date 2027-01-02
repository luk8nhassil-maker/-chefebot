// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ConversasPage from "./page"

const router = { push: vi.fn() }
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@/components/PanelShell", () => ({ default: ({ children }: { children: ReactNode }) => children }))

const ANA = "5598999990011"
const BRUNO = "5598999990012"
const JSONResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const historico = (texto: string) => JSONResponse({ mensagens: [{ autor: "cliente", texto }], proximo: null, versao: "1" })
const adiado = () => {
  let resolver!: (r: Response) => void
  const promessa = new Promise<Response>(resolve => { resolver = resolve })
  return { promessa, resolver }
}

function iniciarFetch(
  ler: (phone: string, opcoes?: RequestInit) => Promise<Response>,
  enviar: (body: Record<string, unknown>) => Promise<Response> = () => { throw new Error("Não deve enviar") },
) {
  const fetcher = vi.fn((entrada: string, opcoes?: RequestInit) => {
    if (entrada === "/api/orders") return Promise.resolve(JSONResponse([]))
    if (entrada === "/api/conversas/recentes") return Promise.resolve(JSONResponse([
      { phone: ANA, nome: "Ana Fictícia", status: "humano" },
      { phone: BRUNO, nome: "Bruno Fictício", status: "humano" },
    ]))
    if (entrada === "/api/conversas/historico") return ler(JSON.parse(String(opcoes?.body)).phone, opcoes)
    if (entrada === "/api/conversas/enviar-mensagem-humana") return enviar(JSON.parse(String(opcoes?.body)))
    throw new Error("URL inesperada")
  })
  vi.stubGlobal("fetch", fetcher)
}
const selecionar = async (nome: string) => fireEvent.click((await screen.findAllByText(nome))[0])
const campo = () => screen.getByPlaceholderText("Digite sua mensagem…") as HTMLTextAreaElement

beforeEach(() => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("Conversas: contatos fictícios não compartilham rascunho nem respostas", () => {
  it("não exibe histórico atrasado nem erro do contato anterior após a troca", async () => {
    const lenta = adiado()
    let opcaoAna: RequestInit | undefined
    iniciarFetch((phone, opcoes) => {
      if (phone === ANA) { opcaoAna = opcoes; return lenta.promessa }
      return Promise.resolve(historico("Histórico de Bruno"))
    })
    render(<ConversasPage />)
    await selecionar("Ana Fictícia")
    await waitFor(() => expect(opcaoAna?.signal).toBeTruthy())
    await selecionar("Bruno Fictício")
    expect(await screen.findByText("Histórico de Bruno")).toBeTruthy()
    expect(opcaoAna?.signal?.aborted).toBe(true)
    // A promessa fora do navegador ignora o abort, simulando uma resposta já em trânsito.
    await act(async () => lenta.resolver(historico("Histórico privado de Ana")))
    expect(screen.queryByText("Histórico privado de Ana")).toBeNull()
    expect(screen.getByText("Histórico de Bruno")).toBeTruthy()
  })

  it("preserva o rascunho de Bruno quando o envio atrasado de Ana termina", async () => {
    const envio = adiado()
    const chamarEnvio = vi.fn(() => envio.promessa)
    iniciarFetch(phone => Promise.resolve(historico(phone === ANA ? "Histórico de Ana" : "Histórico de Bruno")), chamarEnvio)
    render(<ConversasPage />)
    await selecionar("Ana Fictícia")
    fireEvent.change(campo(), { target: { value: "Resposta para Ana" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }))
    expect(chamarEnvio).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ phone: ANA, text: "Resposta para Ana" }))
    await selecionar("Bruno Fictício")
    expect(campo().value).toBe("")
    fireEvent.change(campo(), { target: { value: "Rascunho de Bruno" } })
    expect((screen.getByRole("button", { name: "Enviar mensagem" }) as HTMLButtonElement).disabled).toBe(false)
    await act(async () => envio.resolver(JSONResponse({ ok: true, status: "delivered" })))
    expect(campo().value).toBe("Rascunho de Bruno")
    expect(screen.queryByText("Resposta para Ana")).toBeNull()
    await selecionar("Ana Fictícia")
    expect(campo().value).toBe("")
    await selecionar("Bruno Fictício")
    expect(campo().value).toBe("Rascunho de Bruno")
  })

  it("não apaga rascunho novo na mesma conversa enquanto a resposta anterior é enfileirada", async () => {
    const envio = adiado()
    const chamarEnvio = vi.fn(() => envio.promessa)
    iniciarFetch(() => Promise.resolve(historico("Histórico")), chamarEnvio)
    render(<ConversasPage />)
    await selecionar("Ana Fictícia")
    fireEvent.change(campo(), { target: { value: "Primeira resposta" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }))
    fireEvent.change(campo(), { target: { value: "Segunda resposta" } })
    fireEvent.keyDown(campo(), { key: "Enter" })
    expect(chamarEnvio).toHaveBeenCalledTimes(1)
    await act(async () => envio.resolver(JSONResponse({ ok: true, status: "queued" }, 202)))
    expect(campo().value).toBe("Segunda resposta")
    expect(screen.getByText("Mensagem enfileirada; aguardando confirmação.")).toBeTruthy()
    expect(screen.queryByText("Primeira resposta")).toBeNull()
  })
})

describe("Conversas: histórico paginado", () => {
  it("carrega anteriores só quando pedido e mantém ordem e rascunho", async () => {
    const ler = vi.fn((phone: string, opcoes?: RequestInit) => {
      const consulta = JSON.parse(String(opcoes?.body))
      expect(phone).toBe(ANA)
      expect(opcoes?.method).toBe("POST")
      if (consulta.antes) return Promise.resolve(JSONResponse({ mensagens: [{ autor: "cliente", texto: "Mensagem antiga" }], proximo: null, versao: "v1" }))
      return Promise.resolve(JSONResponse({ mensagens: [{ autor: "cliente", texto: "Mensagem recente" }], proximo: "opaco-123", versao: "v1" }))
    })
    iniciarFetch(ler)
    render(<ConversasPage />)
    await selecionar("Ana Fictícia")
    expect(await screen.findByText("Mensagem recente")).toBeTruthy()
    expect(ler).toHaveBeenCalledTimes(1)
    fireEvent.change(campo(), { target: { value: "Rascunho preservado" } })
    fireEvent.click(screen.getByRole("button", { name: "Ver mensagens anteriores" }))
    const antiga = await screen.findByText("Mensagem antiga")
    expect(antiga.compareDocumentPosition(screen.getByText("Mensagem recente")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(campo().value).toBe("Rascunho preservado")
    expect(screen.queryByRole("button", { name: "Ver mensagens anteriores" })).toBeNull()
    expect(ler).toHaveBeenCalledTimes(2)
  })
})

it("filtro de período vale pela última mensagem e Tudo mostra todas de novo", async () => {
  const conversa = (phone: string, nome: string, dias: number) => ({ phone, nome, status: "finalizado", ultimaMensagem: "Oi", mensagensCount: 1, ultimaTs: Date.now() - dias * 864e5 })
  vi.stubGlobal("fetch", vi.fn(async (entrada: string) => JSONResponse(entrada === "/api/conversas/recentes"
    ? [conversa(ANA, "Ana Fictícia", 0), conversa(BRUNO, "Bruno Fictício", 20)] : [])))
  render(<ConversasPage />)
  expect((await screen.findAllByText("Bruno Fictício")).length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole("button", { name: "Semana" }))
  expect(screen.queryByText("Bruno Fictício")).toBeNull()
  expect(screen.getAllByText("Ana Fictícia").length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole("button", { name: "Mês" }))
  expect(screen.getAllByText("Bruno Fictício").length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole("button", { name: "Semana" }))
  fireEvent.click(screen.getByRole("button", { name: "Tudo" }))
  expect(screen.getAllByText("Bruno Fictício").length).toBeGreaterThan(0)
})
