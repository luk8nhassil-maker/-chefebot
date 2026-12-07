import { describe, expect, test } from "vitest"
import { buscaConversa, combinaContato, dadosRascunho, idPedidoExato, telefoneBrasil, textoAudio } from "./operacao"

describe("Caixa de entrada e vínculo seguro com pedido", () => {
  test("busca nome sem acento e número com formatação", () => {
    expect(buscaConversa("Íris Araújo", "5598987776655", "iris araujo")).toBe(true);
    expect(buscaConversa("Íris Araújo", "5598987776655", "(98) 98777-6655")).toBe(true);
    expect(buscaConversa("Íris Araújo", "5598987776655", "x6655")).toBe(false);
  });
  test("relaciona apenas telefone inteiro e abre com DDI válido", () => {
    expect(combinaContato("5598987776655", "(98) 98777-6655")).toBe(true);
    expect(combinaContato("5598987776655", "5597987776655")).toBe(false);
    expect(combinaContato("", "")).toBe(false);
    expect(telefoneBrasil("++abc")).toBe("");
  });
  test("atalho só aceita ID estável, não trecho nem URL", () => {
    expect(idPedidoExato("PED_001-23")).toBe("PED_001-23");
    expect(idPedidoExato("23?q=outro")).toBeNull();
    expect(idPedidoExato(null)).toBeNull();
  });
  test("transcrições e marcadores reais são apresentados sem inventar arquivo de áudio", () => {
    expect(textoAudio("cliente", "[Áudio transcrito] Olá,\none")).toEqual({ transcricao: "Olá,\none" });
    expect(textoAudio("cliente", "[Áudio recebido — ouvir no WhatsApp]")).toEqual({ transcricao: null });
    expect(textoAudio("bot", "[Áudio transcrito] inventado")).toBeNull();
    expect(textoAudio("cliente", "Uma conversa normal")).toBeNull();
  });
  test("rascunho exibe só o conteúdo fornecido pela sessão do contato", () => {
    const r = { rascunho: { telefone: "5598987776655", itens: ["Pizza G", 20], total: 42 }, pendencias: ["Forma de pagamento"] };
    expect(dadosRascunho(r, "5598987776655")).toEqual({ itens: ["Pizza G"], pendencias: ["Forma de pagamento"] });
    expect(dadosRascunho(r, "5598987776656")).toBeNull();
  });
})
