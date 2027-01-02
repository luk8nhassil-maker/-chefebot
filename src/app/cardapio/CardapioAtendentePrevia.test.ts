import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const fonte = readFileSync(new URL("./CardapioAtendentePrevia.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("./cardapioAtendentePrevia.css", import.meta.url), "utf8");
const pagina = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

describe("Cardápio do atendente na prévia fictícia", () => {
  test("adicionar, editar, remover e esgotar existem na tela do atendente", () => {
    expect(fonte).toContain("Adicionar produto");
    expect(fonte).toContain("Editar produto");
    expect(fonte).toContain("Remover produto");
    expect(fonte).toContain("Esgotar");
    expect(fonte).toContain("Disponibilizar");
  });

  test("prévia não chama API nem salva nada real", () => {
    expect(fonte).not.toContain("fetch(");
    expect(fonte).not.toContain("/api/");
  });

  test("sem banner de prévia e sem vidro", () => {
    expect(fonte).not.toContain("Prévia fictícia local");
    expect(css).not.toContain("backdrop-filter");
  });

  test("só a prévia desvia para o atendente; cliente e admin reais intactos", () => {
    expect(pagina).toContain("if (previaFicticia) return <CardapioAtendentePrevia />;");
    expect(pagina).toMatch(/if \(isAdmin\) return <AdminCardapio menu=\{menu\} onSair=\{[^}]*\} \/>;/);
    expect(pagina).toContain("return <PublicCardapio menu={menu} atualizarMenu={retry} />;");
  });
});
