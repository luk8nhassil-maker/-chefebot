// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { identificarArteBebidaSemCadastro } from "./ArteBebidaSemCadastro";
import { bebidasControleInterno } from "@/lib/catalog/variantesBebidas";
import { DrinkSelection } from "./DrinkSelection";

afterEach(cleanup);

const catalogo = [
  "Guaraná 1L", "Guaraná 1,5L", "Guaraná 2L", "Guaraná Lata", "Guaraná Zero Lata",
  "Guaraná Zero 1L", "Guaraná Zero 2L", "Pepsi Lata", "Coca-Cola 1L", "Jesus 1L",
  "Fanta Laranja 1L", "Kuat 1L", "Coca-Cola 2L", "Jesus 2L", "Fanta Laranja 2L",
  "Fanta Uva 2L", "Kuat 2L", "Refrigerante 1,5L", "Refrigerante Lata",
  "Refrigerante Retornável", "Água sem Gás", "Água com Gás", "Cerveja Long Neck",
  "Coca-Cola 1,5L", "Coca-Cola Lata",
].map(name => ({ name, price: 10 }));

it("tem ilustração específica para as 24 opções e distingue volume e versão", () => {
  const ids = bebidasControleInterno(catalogo).map(x => x.id);
  expect(ids).toHaveLength(24);
  expect(ids.every(id => identificarArteBebidaSemCadastro(id))).toBe(true);
  const zero = identificarArteBebidaSemCadastro("guarana-antarctica-zero-600-ml");
  const original = identificarArteBebidaSemCadastro("guarana-antarctica-original-600-ml");
  const litroEmeioZero = identificarArteBebidaSemCadastro("guarana-antarctica-zero-1-5-l");
  expect(zero).toMatchObject({ ml: 600, marca: "guarana-antarctica-zero", lata: false });
  expect(original?.marca).not.toBe(zero?.marca);
  expect(litroEmeioZero?.escalaX).toBeGreaterThan(zero!.escalaX);
  expect(identificarArteBebidaSemCadastro("jesus-350-ml-lata")).toMatchObject({ ml: 350, lata: true });
});
it("mostra a embalagem ausente sem botão de compra ou preço fictício", () => {
  const onAdd = vi.fn();
  vi.stubGlobal("scrollTo", vi.fn());
  try {
    render(<DrinkSelection items={catalogo} soldOut={[]} exactName="" onReset={vi.fn()} onBack={vi.fn()} price={() => "R$ 10"} quantity={() => 0} onAdd={onAdd} onRemove={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Guaraná Antarctica" }));
    const linha = screen.getByText("600 ml · Zero").closest(".pilot-drink-row") as HTMLElement;
    expect(linha.querySelector("svg[data-variante='guarana-antarctica-zero']")).toHaveAttribute("data-volume", "600");
    expect(within(linha).getByText("Sem cadastro")).toBeInTheDocument();
    expect(within(linha).queryByRole("button")).not.toBeInTheDocument();
    expect(within(linha).queryByText("R$ 10")).not.toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});
