import { afterEach, expect, it, vi } from "vitest";
import { criarConfirmacaoPinoCheckout, salvarPinoDoCheckout } from "./pinoCheckout";

const agora = 1_000_000;
const ponto = { lat: -4.211, lng: -44.45, precisao: 15, bairro: "Centro", ruaSugerida: "Rua Teste", medidoEm: agora };
const endereco = { bairro: "Centro", rua: "Rua Teste", numero: "12", referencia: "" };
afterEach(() => vi.unstubAllGlobals());
it("exige escolha explícita, precisão, bairro e rua consistentes", () => {
  expect(criarConfirmacaoPinoCheckout(null, endereco, agora)).toBeNull();
  expect(criarConfirmacaoPinoCheckout({...ponto, precisao: 60}, endereco, agora)).toBeNull();
  expect(criarConfirmacaoPinoCheckout(ponto, {...endereco, rua: "Outra rua"}, agora)).toBeNull();
  expect(criarConfirmacaoPinoCheckout(ponto, endereco, agora + 700_000)).toBeNull();
});
it("salva só no pedido aprovado e sem reaproveitar endereço alterado", async () => {
  const f = vi.fn(async () => Response.json({ confirmado: true }));
  vi.stubGlobal("fetch", f);
  const pino = criarConfirmacaoPinoCheckout(ponto, endereco, agora)!;
  expect(await salvarPinoDoCheckout(pino, {...endereco, numero: "99"}, {id:"ped-1", token:"token-ficticio"}, agora)).toBe(false);
  expect(await salvarPinoDoCheckout(pino, endereco, {id:"ped-1", token:null}, agora)).toBe(false);
  expect(f).not.toHaveBeenCalled();
  expect(await salvarPinoDoCheckout(pino, endereco, {id:"ped-1", token:"token-ficticio"}, agora)).toBe(true);
  expect(f).toHaveBeenCalledWith("/api/destino-entrega?pedidoId=ped-1",expect.objectContaining({method:"POST", headers:expect.objectContaining({"X-Chefe-Pedido":"token-ficticio"}), body:JSON.stringify({lat:-4.211,lng:-44.45,precisao:15,confirmado:true})}));
});
