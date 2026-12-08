// @vitest-environment jsdom
import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import MapaDeEntrega from "./page"

const { cookies, lerSessaoAdministrativa, redirect } = vi.hoisted(() => ({
  cookies: vi.fn(),
  lerSessaoAdministrativa: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(url) }),
}))
vi.mock("next/headers", () => ({ cookies }))
vi.mock("next/navigation", () => ({ redirect }))
vi.mock("@/lib/sessaoAdministrativa", () => ({ lerSessaoAdministrativa }))

afterEach(() => { cleanup(); vi.unstubAllEnvs() })

describe("Mapa de entrega no Atendimento", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("EDITOR_MAPA_PILOTO_URL", "https://editor-exemplo.chatgpt.site/bairros")
    cookies.mockResolvedValue({ get: vi.fn() })
  })

  it.each(["admin", "dev"])("abre o editor privado para a sessão %s", async (role) => {
    lerSessaoAdministrativa.mockResolvedValue({ role })
    render(await MapaDeEntrega())
    expect(lerSessaoAdministrativa).toHaveBeenCalledWith({ cookies: await cookies() })
    expect(screen.getByRole("heading", { name: "Mapa de entrega" })).toBeInTheDocument()
    const link = screen.getByRole("link", { name: "Abrir editor do mapa" })
    expect(link).toHaveAttribute("href", "https://editor-exemplo.chatgpt.site/bairros")
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
    expect(screen.getByRole("link", { name: "Voltar aos pedidos" })).toHaveAttribute("href", "/pedidos")
  })

  it("não dá acesso por ter apenas o papel atendente", async () => {
    lerSessaoAdministrativa.mockResolvedValue({ role: "atendente" })
    await expect(MapaDeEntrega()).rejects.toThrow("/pedidos")
  })

  it("não abre um destino inválido ou não configurado", async () => {
    vi.stubEnv("EDITOR_MAPA_PILOTO_URL", "")
    lerSessaoAdministrativa.mockResolvedValue({ role: "admin" })
    render(await MapaDeEntrega())
    expect(screen.getByRole("status")).toHaveTextContent("ainda não foi configurado")
    expect(screen.queryByRole("link", { name: "Abrir editor do mapa" })).toBeNull()
  })

  it("pede login quando não há uma sessão válida", async () => {
    lerSessaoAdministrativa.mockResolvedValue(null)
    await expect(MapaDeEntrega()).rejects.toThrow("/login?callbackUrl=%2Fpedidos%2Fmapa")
  })
})
