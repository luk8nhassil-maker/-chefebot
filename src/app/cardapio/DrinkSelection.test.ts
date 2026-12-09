import { describe, expect, it } from "vitest";
import { drinkGrid, drinkParts, opcoesBebidasSemCadastro, type Option } from "./DrinkSelection";

describe("grade de bebidas por marca", () => {
  it("mantém versões Original e Zero e normaliza o volume", () => {
    expect(drinkParts("Guaraná 1,5L")).toEqual({ brand: "Guaraná Antarctica", line: "Original", ml: 1500, label: "1,5 L" });
    expect(drinkParts("Guaraná Zero Lata").line).toBe("Zero");
  });

  it("mantém o SKU real e nunca disponibiliza outro volume para venda", () => {
    const original = { id: "real", name: "Guaraná 2L", price: 13 }, zero = { id: "zero", name: "Guaraná Zero Lata", price: 6 };
    const inputs: Option<typeof original>[] = [{ ...drinkParts(original.name), available: true, item: original }, { ...drinkParts(zero.name), available: false, item: zero }];
    const options = drinkGrid("Guaraná Antarctica", inputs);
    expect(options.find((choice) => choice.available)?.item).toBe(original);
    expect(options.find((choice) => choice.item === zero)).toMatchObject({ available: false, ml: 350 });
    expect(options.filter((choice) => choice.item === null).every((choice) => !choice.available)).toBe(true);
  });
});

it("lista no Atendimento as variantes que ainda não têm preço e cadastro", () => {
  const pendentes = opcoesBebidasSemCadastro([{ name: "Coca-Cola 1L" }, { name: "Coca-Cola Lata" }]);
  expect(pendentes).toContain("Coca-Cola 600 ml");
  expect(pendentes).not.toContain("Coca-Cola 350 ml · lata");
});
