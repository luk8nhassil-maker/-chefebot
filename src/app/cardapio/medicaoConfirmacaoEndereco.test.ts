import { describe, expect, it } from "vitest";
import { lerEventoLocalizacaoCheckout, resumirLocalizacaoCheckout } from "@/lib/localizacaoCheckoutMetricas";
import { medirConfirmacaoEndereco } from "./medicaoConfirmacaoEndereco";
import type { PinoConfirmadoCheckout } from "./pinoCheckout";

const casa = { bairro: "Centro", rua: "Rua de teste" };
const base = { ...casa, lat:-4.21, lng:-44.45, ruaSugerida:"", medidoEm:1000, endereco:"conferido" };
const gps:PinoConfirmadoCheckout = { ...base, precisao:12 };
const mapa:PinoConfirmadoCheckout = { ...base, origem:"mapa" };

describe("Visitas, tentativas e confirmações do GPS no Dev", () => {
  it("conta GPS com endereço digitado quando a rua não foi sugerida", () => {
    const confirmado = medirConfirmacaoEndereco(gps,null,casa);
    expect(confirmado).toEqual({alterouSugestao:false,evento:"local_confirmado"});
    const evento = lerEventoLocalizacaoCheckout({visita:"a1618da7-83e1-4400-a818-ada4c53218c0", evento:confirmado.evento})!;
    expect(resumirLocalizacaoCheckout({[evento.mascara]:1})).toMatchObject({
      abriram:1,tentaram:1,gpsConfirmadoExclusivo:1,sugestaoConfirmada:0,manualExclusivo:0,
    });
  });
  it("distingue correção de rua da confirmação de uma sugestão", () => {
    expect(medirConfirmacaoEndereco(gps,casa,casa).evento).toBe("sugestao_confirmada");
    expect(medirConfirmacaoEndereco(gps,casa,{...casa,rua:"Outra rua"})).toEqual({
      alterouSugestao:true,evento:"local_confirmado",
    });
  });
  it("não conta pino manual ou GPS não confirmado como confirmação pelo GPS", () => {
    expect(medirConfirmacaoEndereco(mapa,casa,casa).evento).toBe("manual_confirmado");
    expect(medirConfirmacaoEndereco(null,casa,casa).evento).toBe("manual_confirmado");
  });
});
