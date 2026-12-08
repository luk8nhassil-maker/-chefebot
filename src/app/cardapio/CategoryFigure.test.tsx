// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CategoryFigure } from "./CategoryFigure";

afterEach(cleanup);

describe("arte de categoria compartilhada", () => {
  it("preserva a arte decorativa e o clique do cardápio original", () => {
    const onClick = vi.fn();
    const { container } = render(<button className="home-cat" onClick={onClick}>
      <div className="home-cat-top"><CategoryFigure food="pizza"><svg /></CategoryFigure></div>
      <strong>Pizzas</strong>
    </button>);
    const button = screen.getByRole("button", { name: "Pizzas" });
    const img = container.querySelector("img")!;
    expect(new URL(img.getAttribute("src")!, document.baseURI).pathname).toBe("/cardapio/ilustracoes/home/pizza.webp");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.closest("[data-food]")?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.error(img);
    expect(img.hidden).toBe(true);
    expect(container.querySelector(".pilot-category-fallback svg")).not.toBeNull();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("expõe a pilha de bebidas original num host isolado do Salão", () => {
    const onOpen = vi.fn();
    const { container } = render(<section aria-label="Consumo no local">
      <button type="button" onClick={onOpen}><CategoryFigure food="bebida"><svg /></CategoryFigure>Bebidas</button>
    </section>);
    const imgs = Array.from(container.querySelectorAll(".pilot-drink-stack img"));
    expect(imgs.map((img) => [img.getAttribute("data-position"), new URL(img.getAttribute("src")!, document.baseURI).pathname])).toEqual([
      ["left", "/cardapio/ilustracoes/home/fanta-uva.webp"],
      ["right", "/cardapio/ilustracoes/home/guarana-antarctica.webp"],
      ["front", "/cardapio/ilustracoes/home/coca-cola.webp"],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Bebidas" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
