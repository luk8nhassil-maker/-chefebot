import { describe, expect, test } from "vitest";

import {
  calcularCrc16Pix,
  extrairValorPixCopiaEColaCentavos,
  gerarPixCopiaEColaEstatico,
  validarCrcPixPayload,
} from "./pixCopiaECola";

describe("Pix copia e cola estatico", () => {
  test("gera payload EMV com chave, valor, txid e CRC valido", () => {
    const payload = gerarPixCopiaEColaEstatico({
      chavePix: "99974000691",
      valor: 42.5,
      nomeRecebedor: "Kellyne Pizzaria",
      cidade: "Alto Alegre",
      txid: "chefebot_123",
    });

    expect(payload).toContain("br.gov.bcb.pix");
    expect(payload).toContain("99974000691");
    expect(payload).toContain("540542.50");
    expect(payload).toContain("KELLYNE PIZZARIA");
    expect(payload).toContain("CHEFEBOT123");
    expect(payload).toMatch(/6304[0-9A-F]{4}$/);
    expect(validarCrcPixPayload(payload!)).toBe(true);
  });

  test("nao gera copia e cola sem beneficiario completo", () => {
    expect(gerarPixCopiaEColaEstatico({
      chavePix: "99974000691",
      valor: 42.5,
      nomeRecebedor: "",
    })).toBeUndefined();
  });
});

describe("extrairValorPixCopiaEColaCentavos", () => {
  test("lê o valor embutido (tag 54) em centavos", () => {
    const payload = gerarPixCopiaEColaEstatico({
      chavePix: "chave-teste-exemplo",
      valor: 249.99,
      nomeRecebedor: "Recebedor Teste",
      cidade: "SAO PAULO",
    })!;
    expect(extrairValorPixCopiaEColaCentavos(payload)).toBe(24999);
  });

  test("código sem valor retorna null", () => {
    const semCrc =
      "00020126500014br.gov.bcb.pix0128chave-teste-exemplo-000000005204000053039865802BR5915RECEBEDOR TESTE6009SAO PAULO62070503***6304";
    const payload = `${semCrc}${calcularCrc16Pix(semCrc)}`;
    expect(validarCrcPixPayload(payload)).toBe(true);
    expect(extrairValorPixCopiaEColaCentavos(payload)).toBeNull();
  });

  test("CRC inválido retorna null", () => {
    const payload = gerarPixCopiaEColaEstatico({
      chavePix: "chave-teste-exemplo",
      valor: 10,
      nomeRecebedor: "Recebedor Teste",
      cidade: "SAO PAULO",
    })!;
    const adulterado = payload.replace("540510.00", "540599.00");
    expect(extrairValorPixCopiaEColaCentavos(adulterado)).toBeNull();
    expect(extrairValorPixCopiaEColaCentavos("000201lixo")).toBeNull();
    expect(extrairValorPixCopiaEColaCentavos("")).toBeNull();
  });
});
