// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLiveMenu } from "./liveMenu";

const cardapio: { esgotados: string[]; horario: { aberto: boolean } } = { esgotados: [], horario: { aberto: true } };
const esgotado = { ...cardapio, esgotados: ["Coca-Cola Lata"] };
const resposta = (body = cardapio) => new Response(JSON.stringify(body));
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("mantém o mesmo cardápio se nada mudou e aplica estoque e horário no próximo ciclo", async () => {
  const fetch = vi.fn().mockImplementationOnce(() => resposta())
    .mockImplementationOnce(() => resposta())
    .mockImplementationOnce(() => resposta({ ...esgotado, horario: { aberto: false } }))
    .mockImplementationOnce(() => resposta());
  vi.stubGlobal("fetch", fetch);
  let renders = 0;
  const { result } = renderHook(() => { renders++; return useLiveMenu(); });
  await tick();
  const primeiro = result.current.menu;
  const rendersAntes = renders;
  expect(primeiro).toEqual(cardapio);
  await tick(3000);
  expect(result.current.menu).toBe(primeiro);
  expect(renders).toBe(rendersAntes);
  await tick(3000);
  expect(result.current.menu).toEqual({ ...esgotado, horario: { aberto: false } });
  await tick(3000);
  expect(result.current.menu).toEqual(cardapio);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("não abre outra consulta se o intervalo e o retorno à aba coincidirem", async () => {
  let concluir!: (response: Response) => void;
  const fetch = vi.fn().mockImplementationOnce(() => new Promise<Response>(r => { concluir = r; }))
    .mockImplementation(() => resposta(esgotado));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useLiveMenu());
  await tick(3000);
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => { concluir(resposta()); });
  expect(result.current.menu).toEqual(cardapio);
  await tick(3000);
  expect(result.current.menu).toEqual(esgotado);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("preserva o catálogo em falha de fundo e permite repetir após erro inicial", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockImplementationOnce(() => resposta())
    .mockRejectedValueOnce(new Error("offline"));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useLiveMenu());
  await tick();
  expect(result.current.erro).toBe(true);
  await act(async () => { result.current.retry(); });
  expect(result.current.erro).toBe(false);
  await tick(3000);
  expect(result.current.menu).toEqual(cardapio);
  expect(result.current.erro).toBe(false);
});

it("aborta uma consulta travada e volta a atualizar sem acumular chamadas", async () => {
  const fetch = vi.fn().mockImplementationOnce((_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("timeout")))))
    .mockImplementation(() => resposta());
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useLiveMenu());
  await tick(10_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.current.erro).toBe(true);
  await tick(2000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(result.current.menu).toEqual(cardapio);
  expect(result.current.erro).toBe(false);
});
