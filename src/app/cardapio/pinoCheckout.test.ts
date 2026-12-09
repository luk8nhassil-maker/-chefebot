import { afterEach, expect, it, vi } from "vitest";
import { criarConfirmacaoPinoCheckout, recuperarPinoConfirmadoCheckout, salvarPinoDoCheckout } from "./pinoCheckout";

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

it("a seleção manual explícita usa a localização indicada, sem fingir precisão do GPS", async () => {
  const { precisao: _precisao, ...pontoSemGps } = ponto;
  const f = vi.fn(async () => Response.json({ confirmado: true }));
  vi.stubGlobal("fetch", f);
  const marcado = criarConfirmacaoPinoCheckout({ ...pontoSemGps, origem: "mapa" }, endereco, agora)!;
  expect(marcado).not.toBeNull();
  expect(criarConfirmacaoPinoCheckout({ ...pontoSemGps, origem: "mapa" }, { ...endereco, bairro: "Outro" }, agora)).toBeNull();
  expect(await salvarPinoDoCheckout(marcado, endereco, { id: "ped-local", token: "ficticio" }, agora)).toBe(true);
  expect(f).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    body: JSON.stringify({ lat: ponto.lat, lng: ponto.lng, origem: "mapa", confirmado: true }),
  }));
});

it("no fluxo novo, corrigir a rua mantém o pino e mudar o bairro não o redireciona", () => {
  const original = { ...ponto };
  const corrigido = { ...endereco, rua: "Rua com nome corrigido" };
  const pino = criarConfirmacaoPinoCheckout(original, corrigido, agora, true);
  expect(pino).toMatchObject({ lat: ponto.lat, lng: ponto.lng, bairro: "Centro" });
  expect(pino?.endereco).toContain("Rua com nome corrigido");
  expect(criarConfirmacaoPinoCheckout(original, { ...corrigido, bairro: "Tucum" }, agora, true)).toBeNull();
  expect(original).toEqual(ponto);
  const ajustado = { ...original, origem: "mapa" as const, lat: original.lat + 0.001, bairro: "Tucum" };
  expect(criarConfirmacaoPinoCheckout(ajustado, {...corrigido, bairro: "Tucum"}, agora, true)?.lat).toBe(ajustado.lat);
});

it("no fluxo novo, preencher o endereço que o GPS não reconheceu mantém as coordenadas", () => {
  const pinoSemEndereco = { ...ponto, bairro: "", ruaSugerida: "" };
  const enderecoManual = { ...endereco, bairro: "Santo Antônio", rua: "Rua digitada" };
  expect(criarConfirmacaoPinoCheckout(pinoSemEndereco, enderecoManual, agora, true))
    .toMatchObject({ lat: ponto.lat, lng: ponto.lng, bairro: "Santo Antônio" });
  expect(criarConfirmacaoPinoCheckout(pinoSemEndereco, { ...enderecoManual, bairro: "" }, agora, true)).toBeNull();
  expect(pinoSemEndereco.bairro).toBe("");
});

it("restaura o destino já confirmado após dez minutos apenas para o endereço original", () => {
  const confirmado = criarConfirmacaoPinoCheckout(ponto, endereco, agora);
  expect(recuperarPinoConfirmadoCheckout(confirmado, endereco, agora + 11 * 60_000)).toEqual(confirmado);
  expect(recuperarPinoConfirmadoCheckout(confirmado, {...endereco, bairro: "Outro"}, agora + 11 * 60_000)).toBeNull();
  expect(recuperarPinoConfirmadoCheckout(confirmado, {...endereco, numero: "99"}, agora)).toBeNull();
  expect(recuperarPinoConfirmadoCheckout(confirmado, endereco, agora + 121 * 60_000)).toBeNull();
  const manual = { ...ponto, origem: "mapa" as const };
  expect(criarConfirmacaoPinoCheckout(manual, endereco, agora + 11 * 60_000)).toMatchObject({ lat: ponto.lat, lng: ponto.lng, origem: "mapa" });
});
