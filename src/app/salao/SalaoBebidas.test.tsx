// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProdutoManual } from "@/lib/montagemManual";
import type { ItemApp } from "@/lib/pedidoAppItens";
import SalaoBebidas, { itemEhBebidaSalao } from "./SalaoBebidas";

function produto(id: string, nome: string, precoBase: number, esgotado = false): ProdutoManual {
  return { id, catalogProductId: id, nome, categoria: "bebidas", categoriaLabel: "Bebidas", precoBase, esgotado, requerMontagem: false, textoBusca: nome };
}
const lata = produto("bebida-coca-cola-lata", "Coca-Cola Lata", 5);
const umLitro = produto("bebida-coca-cola-1l", "Coca-Cola 1L", 9, true);
const outro = produto("bebida-coca-cola-15l", "Coca-Cola 1,5L", 12);

beforeEach(() => { vi.stubGlobal("scrollTo", vi.fn()); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("abre a marca, separa os tamanhos e só oferece ação para o SKU disponível", () => {
  const onAdd = vi.fn(), onRemove = vi.fn(), onBack = vi.fn();
  const props = { produtos: [lata, umLitro, outro], onAdd, onRemove, onBack };
  const { rerender } = render(<SalaoBebidas {...props} itens={[]} />);
  expect(screen.queryByRole("button", { name: /adicionar coca-cola lata/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Coca-Cola" }));

  const comprar = screen.getByRole("button", { name: /adicionar coca-cola lata/i });
  expect(comprar).toHaveTextContent("350 ml");
  expect(comprar).toHaveTextContent(/R\$\s*5,00/);
  expect(comprar.querySelector("img")?.getAttribute("src")).toContain("bebida-coca-cola-lata.svg");
  expect(screen.queryByRole("button", { name: /adicionar coca-cola 1L\b/i })).not.toBeInTheDocument();
  expect(screen.getAllByText("Esgotado")).toHaveLength(1);
  expect(screen.queryByRole("group", { name: /quantidade de coca-cola lata/i })).not.toBeInTheDocument();
  fireEvent.click(within(comprar).getByText(/R\$/));
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(lata);
  rerender(<SalaoBebidas {...props} itens={[{ kind: "simple", name: lata.nome, price: 5, qty: 1, simpleSelection: { productId: lata.id } }]} />);
  const quantidade = screen.getByRole("group", { name: /quantidade de coca-cola lata/i });
  expect(quantidade).toHaveTextContent("1");
  fireEvent.click(within(quantidade).getByRole("button", { name: /diminuir quantidade de coca-cola lata/i }));
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(lata);
  rerender(<SalaoBebidas {...props} itens={[]} />);
  expect(screen.queryByRole("group", { name: /quantidade de coca-cola lata/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
  expect(screen.getByRole("button", { name: "Coca-Cola" })).toBeInTheDocument();
  expect(onBack).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
  expect(onBack).toHaveBeenCalledOnce();
});

it("usa o ID oficial mesmo quando o rótulo coincide; aceita pelo nome somente o item legado simples", () => {
  const item: ItemApp = { kind: "simple", name: lata.nome, price: 5, qty: 1 };
  expect(itemEhBebidaSalao({ ...item, simpleSelection: { productId: outro.id } }, lata)).toBe(false);
  expect(itemEhBebidaSalao({ ...item, name: "Rótulo antigo", simpleSelection: { productId: lata.id } }, lata)).toBe(true);
  expect(itemEhBebidaSalao({ ...item, name: "COCA-COLA LATA" }, lata)).toBe(true);
  expect(itemEhBebidaSalao({ ...item, detail: "Sabor personalizado" }, lata)).toBe(false);
  expect(itemEhBebidaSalao({ ...item, kind: "pizza" }, lata)).toBe(false);
});
