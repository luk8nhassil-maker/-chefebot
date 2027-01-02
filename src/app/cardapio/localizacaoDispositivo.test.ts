// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lerLocalizacao } from "./localizacaoDispositivo";

const pos = (accuracy: number) => ({ coords: { latitude: -4.21, longitude: -44.45, accuracy } }) as GeolocationPosition;
const erro = (code: number) => ({ code }) as GeolocationPositionError;
function aparelho() {
  const atual = vi.fn<Geolocation["getCurrentPosition"]>();
  const acompanhar = vi.fn<Geolocation["watchPosition"]>(() => 7);
  const parar = vi.fn();
  return { gps: { getCurrentPosition: atual, watchPosition: acompanhar, clearWatch: parar } as unknown as Geolocation, atual, acompanhar, parar };
}
function permissao(state: PermissionState) {
  const p = { state, onchange: null as null | (() => void) };
  Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => p } });
  return p;
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); Reflect.deleteProperty(navigator, "permissions"); });

it("espera o cliente responder ao aviso de permissão antes de contar o tempo", async () => {
  const p = permissao("prompt"), { gps, atual } = aparelho(), ok = vi.fn(), falha = vi.fn();
  lerLocalizacao(gps, ok, falha);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(falha).not.toHaveBeenCalled();
  p.state = "granted"; p.onchange?.();
  await vi.advanceTimersByTimeAsync(2000);
  atual.mock.calls[0][0](pos(12));
  expect(ok).toHaveBeenCalledOnce();
});
it("com a permissão já dada, desiste em 9 segundos se o aparelho não responde", async () => {
  permissao("granted");
  const { gps } = aparelho(), falha = vi.fn();
  lerLocalizacao(gps, vi.fn(), falha);
  await vi.advanceTimersByTimeAsync(9000);
  expect(falha).toHaveBeenCalledExactlyOnceWith(3);
});
it("leitura grosseira melhora em vez de falhar, e para de acompanhar", () => {
  const { gps, atual, acompanhar, parar } = aparelho(), ok = vi.fn();
  lerLocalizacao(gps, ok, vi.fn());
  atual.mock.calls[0][0](pos(300));
  acompanhar.mock.calls[0][0](pos(90));
  expect(ok).not.toHaveBeenCalled();
  acompanhar.mock.calls[0][0](pos(20));
  acompanhar.mock.calls[0][0](pos(10));
  expect(ok).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ accuracy: 20 }));
  expect(parar).toHaveBeenCalledWith(7);
});
it("sem melhora, entrega a melhor leitura que teve", async () => {
  const { gps, atual, acompanhar } = aparelho(), ok = vi.fn();
  lerLocalizacao(gps, ok, vi.fn());
  atual.mock.calls[0][0](pos(300));
  acompanhar.mock.calls[0][0](pos(90));
  await vi.advanceTimersByTimeAsync(6000);
  expect(ok).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ accuracy: 90 }));
});
it("GPS lento tenta uma vez pela rede; quem negou não é perguntado de novo", () => {
  const a = aparelho(), ok = vi.fn();
  lerLocalizacao(a.gps, ok, vi.fn());
  a.atual.mock.calls[0][1]?.(erro(3));
  expect(a.atual.mock.calls[1][2]).toMatchObject({ enableHighAccuracy: false });
  a.atual.mock.calls[1][0](pos(30));
  expect(ok).toHaveBeenCalledOnce();
  const b = aparelho(), falha = vi.fn();
  lerLocalizacao(b.gps, vi.fn(), falha);
  b.atual.mock.calls[0][1]?.(erro(1));
  expect(b.atual).toHaveBeenCalledOnce();
  expect(falha).toHaveBeenCalledExactlyOnceWith(1);
});
it("cancelar ignora respostas atrasadas", async () => {
  const { gps, atual } = aparelho(), ok = vi.fn(), falha = vi.fn();
  lerLocalizacao(gps, ok, falha)();
  atual.mock.calls[0][0](pos(5));
  await vi.advanceTimersByTimeAsync(70_000);
  expect(ok).not.toHaveBeenCalled(); expect(falha).not.toHaveBeenCalled();
});
