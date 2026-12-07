import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

describe("atalho de Conversas para o bilhete", () => {
  test("mantém a seleção automática suspensa até abrir o pedido por ID", () => {
    expect(source).toMatch(/queueMicrotask\(\(\) => \{\s*if \(pedidoVinculadoRef\.current !== id\) return\s*pedidoVinculadoRef\.current = null\s*if \(vinculado\) \{\s*setFiltro\(vinculado\.status\)\s*setDetailId\(vinculado\.id\)/);
    expect(source).toContain("if (pedidoVinculadoRef.current || filtroDetalheAutomaticoRef.current === filtro) return");
    expect(source).toContain("setAvisoPedidoVinculado(true)");
  });
});
