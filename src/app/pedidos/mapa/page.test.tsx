// @vitest-environment jsdom
import React from "react"
import { readFileSync } from "node:fs"
import { documentoEditor } from "@/app/api/atendimento/mapa/editor/documento"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import MapaDeEntrega from "./page"
import EditorAreas from "./EditorAreas"

const lista = [{ bairro: "Centro", points: [{lat:-4.21,lon:-44.45},{lat:-4.22,lon:-44.45},{lat:-4.22,lon:-44.46}] }]
const { cookies, lerSessaoAdministrativa, redirect } = vi.hoisted(() => ({
  cookies: vi.fn().mockResolvedValue({ get: vi.fn() }),
  lerSessaoAdministrativa: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(url) }),
}))
vi.mock("next/headers", () => ({ cookies }))
vi.mock("next/navigation", () => ({ redirect }))
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa }))
vi.mock("@/lib/editorAreasMapa.server", () => ({ areasMapaEditor: [{ bairro: "Centro", points: [] }], REVISAO_MAPA_BASE: 446 }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe("Editor de mapa no Atendimento", () => {
  it.each(["admin", "dev", "atendente"])("permite editar com o login %s, sem sair do painel", async (role) => {
    lerSessaoAdministrativa.mockResolvedValue({ role })
    render(await MapaDeEntrega())
    expect(screen.getByRole("heading", { name: "Mapa de entrega" })).toBeInTheDocument()
    expect(screen.getByTitle("Editor de bairros e taxas")).toHaveAttribute("src", "/api/atendimento/mapa/editor")
    expect(screen.getByRole("main")).toContainElement(screen.getByTitle("Editor de bairros e taxas"))
  })

  it("preenche a tela sem margem e mantém a volta dentro dos controles flutuantes", () => {
    const css = readFileSync("src/app/pedidos/mapa/mapa.module.css", "utf8")
    expect(css).toMatch(/\.pagina\s*\{[^}]*position: fixed;[^}]*inset: 0;[^}]*height: 100dvh;/)
    expect(css).toMatch(/\.editorMapa\s*\{[^}]*width: 100%;[^}]*height: 100%;[^}]*border: 0;/)
    const html = new DOMParser().parseFromString(documentoEditor, "text/html")
    const voltar = html.querySelector(".floating-head .map-editor-back")
    expect(voltar?.getAttribute("href")).toBe("/pedidos")
    expect(voltar?.getAttribute("target")).toBe("_top")
    expect(voltar?.getAttribute("aria-label")).toBe("Voltar aos pedidos")
    expect(voltar?.textContent).toBe("")
    expect(voltar?.querySelector("svg path")?.getAttribute("d")).toBe("m15 18-6-6 6-6")
    expect(html.querySelector("#floating-top #filter-all")).not.toBeNull()
    expect(html.querySelector("#floating-bottom #publish")).not.toBeNull()
    expect(html.querySelector(".zone-stage .zoom")).not.toBeNull()
  })

  it("pede o login do Atendimento quando não há sessão", async () => {
    lerSessaoAdministrativa.mockResolvedValue(null)
    await expect(MapaDeEntrega()).rejects.toThrow("/login?callbackUrl=%2Fpedidos%2Fmapa")
  })

  it("abre bairro, ajusta o primeiro ponto e confirma apenas o rascunho", async () => {
    const request = vi.fn()
    request.mockResolvedValueOnce({ ok: true, json: async () => ({ rascunho: null }) })
    request.mockResolvedValueOnce({ ok: true, json: async () => ({ rascunho: { points: lista[0].points, revisao: 1, base: 446, salvoEm: "2026-12-08T16:00:00Z" } }) })
    vi.stubGlobal("fetch", request)
    render(<EditorAreas areas={lista} base={446} />)
    fireEvent.change(screen.getByLabelText("Bairro"), { target: { value: "Centro" } })
    const seletor = await screen.findByLabelText("Ponto selecionado")
    fireEvent.change(seletor, { target: { value: "0" } })
    fireEvent.click(screen.getByRole("button", { name: "Norte" }))
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Rascunho salvo. O mapa dos clientes não mudou."))
    const [url, args] = request.mock.calls[1]
    expect(url).toBe("/api/atendimento/mapa")
    expect(JSON.parse(args.body)).toMatchObject({ bairro: "Centro", base: 446, revisao: 0 })
    expect(JSON.parse(args.body).points[0].lat).toBeCloseTo(-4.20996, 6)
  })

  it("mantém as alterações e mostra o conflito se outra pessoa salvou primeiro", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ rascunho: null }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ erro: "Alguém salvou este bairro antes." }) }))
    render(<EditorAreas areas={lista} base={446} />)
    fireEvent.change(screen.getByLabelText("Bairro"), { target: { value: "Centro" } })
    fireEvent.change(await screen.findByLabelText("Ponto selecionado"), { target: { value: "0" } })
    fireEvent.click(screen.getByRole("button", { name: "Norte" }))
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Alguém salvou este bairro antes.")
    expect(screen.getByText("Alterações não salvas")).toBeInTheDocument()
  })
})
