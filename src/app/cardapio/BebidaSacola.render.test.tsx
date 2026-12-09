// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicCardapio, type MenuType } from "./page";
import { MENU } from "@/lib/menu";
import { buildSimpleCatalog } from "@/lib/catalog/simpleProducts.base";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/pedido",
  useSearchParams: () => new URLSearchParams(),
}));

const menu: MenuType = {
  sizes: [], saltyFlavors: [], sweetFlavors: [], lanches: [], bebidas: [], sucos: [],
  borders: [], neighborhoods: [], payments: [],
  horario: { horaAbertura: 18, horaFechamento: 23, aberto: true },
};

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe("Pepsi 350 ml no link do cliente", () => {
  it("adiciona pelo preço, mostra contador só depois e mantém a imagem da lata na sacola", () => {
    render(<PublicCardapio menu={{ ...menu, catalog: buildSimpleCatalog(MENU) }} />);
    fireEvent.click(screen.getByRole("button", { name: /bebidas/i }));
    fireEvent.click(screen.getByRole("button", { name: "Pepsi" }));
    const lata = screen.getByRole("button", { name: /adicionar pepsi lata/i });
    const linha = lata.closest(".pilot-drink-row") as HTMLElement;
    const preco = within(lata).getByText(/R\$/);
    expect(preco).toHaveClass("pilot-drink-price");
    expect(linha.querySelector(".qty-pill")).toBeNull();
    const foto = linha.querySelector("img")?.getAttribute("src");
    expect(foto).toMatch(/bebida-pepsi-lata\.svg$/);
    fireEvent.click(preco);
    expect(within(linha).getByRole("group", { name: /quantidade de pepsi lata/i })).toHaveTextContent("1");
    fireEvent.click(within(linha).getByRole("button", { name: /diminuir/i }));
    expect(linha.querySelector(".qty-pill")).toBeNull();
    fireEvent.click(within(lata).getByText(/350 ml/i));
    fireEvent.click(screen.getByRole("button", { name: "Revisar pedido" }));
    const carrinho = screen.getByText("Pepsi Lata").closest(".cart-item");
    expect(carrinho?.querySelector("img")?.getAttribute("src")).toBe(foto);
    expect(carrinho).toHaveTextContent("R$ 5,00");
  });
});
