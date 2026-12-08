import { readFileSync } from "node:fs"
import { describe, expect, test } from "vitest"

const source = readFileSync(new URL("./LimpezaOperacionalPainel.tsx", import.meta.url), "utf8")

describe("LimpezaOperacionalPainel — contrato do modal obrigatório", () => {
  test("não pode ser desligado pela flag antiga de rollout", () => {
    expect(source).not.toContain("NEXT_PUBLIC_LIMPEZA_OPERACIONAL_ENABLED")
    expect(source).toMatch(/export function limpezaOperacionalAtiva\(\): boolean \{\s*return true\s*\}/)
  })

  test("usa copy curta e explica o efeito de cada ação", () => {
    expect(source).not.toContain("atual.descricao")
    expect(source).toContain("Decida: fazer, aguardar ou cancelar.")
    expect(source).toContain("Atualize se avançou ou continua fazendo.")
    expect(source).toContain("Move o pedido para Fazendo.")
    expect(source).toContain("O alerta volta em ${minutos} min.")
    expect(source).toContain("Finaliza este pedido.")
    expect(source).toContain("Se confirmado, o Pix sai da fila. Se não, continua pendente.")
    expect(source).not.toContain("Cancela o pedido e passa ao próximo.")
  })

  test("continua bloqueante e processa uma pendência por vez", () => {
    expect(source).toContain('role="dialog"')
    expect(source).toContain('aria-modal="true"')
    expect(source).toContain('const atual = pendenciasVisiveis[0]')
    expect(source).toContain('total > 1')
    expect(source).toContain('Mais ${total - 1}')
    expect(source).not.toContain("Fechar sem ação")
  })
})
