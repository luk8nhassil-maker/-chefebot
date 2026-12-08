// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import BotaoGpsAjusteEntrega from "./BotaoGpsAjusteEntrega";

const acessorOriginal = Object.getOwnPropertyDescriptor(navigator, "geolocation");
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (acessorOriginal) Object.defineProperty(navigator, "geolocation", acessorOriginal);
  else Reflect.deleteProperty(navigator, "geolocation");
});

function montar(ocupado = false, disponivel = true) {
  const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>();
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: disponivel ? { getCurrentPosition } : undefined,
  });
  const onPonto = vi.fn(), onAviso = vi.fn(), onBuscando = vi.fn();
  const view = render(<BotaoGpsAjusteEntrega {...{ ocupado, onPonto, onAviso, onBuscando }} />);
  return { getCurrentPosition, onPonto, onAviso, onBuscando, ...view };
}

function posicao(accuracy: number, latitude = -4.21, longitude = -44.45): GeolocationPosition {
  return { coords: { accuracy, latitude, longitude }, timestamp: Date.now() } as GeolocationPosition;
}

function clicar() {
  fireEvent.click(screen.getByRole("button", { name: "Usar minha localização" }));
}

it("só pede acesso no toque e entrega o ponto preciso sem enviar o formulário", () => {
  const { getCurrentPosition, onPonto, onBuscando } = montar();
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(screen.getByRole("button")).toHaveAttribute("type", "button");
  clicar();
  const carregando = screen.getByRole("button", { name: "Buscando localização…" });
  expect(carregando).toBeDisabled();
  fireEvent.click(carregando);
  expect(getCurrentPosition).toHaveBeenCalledOnce();
  const [ok, , opcoes] = getCurrentPosition.mock.calls[0];
  expect(opcoes).toEqual({ enableHighAccuracy: true, timeout: 9000, maximumAge: 0 });
  act(() => ok(posicao(35)));
  expect(onPonto).toHaveBeenCalledExactlyOnceWith({ lat: -4.21, lng: -44.45 });
  expect(onBuscando.mock.calls).toEqual([[true], [false]]);
});

it.each([1200.1, 0, Infinity])("não desloca o ponto quando a precisão é %s", (accuracy) => {
  const { getCurrentPosition, onPonto, onAviso } = montar();
  clicar();
  act(() => getCurrentPosition.mock.calls[0][0](posicao(accuracy)));
  expect(onPonto).not.toHaveBeenCalled();
  expect(onAviso).toHaveBeenLastCalledWith("A localização não foi precisa. Ajuste o ponto no mapa.");
});

it("dá uma referência no mapa para uma localização aproximada, mas não passa ponto preciso falso", () => {
  const { getCurrentPosition, onPonto } = montar();
  clicar();
  act(() => getCurrentPosition.mock.calls[0][0](posicao(320)));
  expect(onPonto).toHaveBeenCalledExactlyOnceWith({lat:-4.21,lng:-44.45,aproximado:true});
});

it("não usa estimativa aproximada de fora da cidade", () => {
  const { getCurrentPosition, onPonto } = montar();
  clicar();
  act(() => getCurrentPosition.mock.calls[0][0](posicao(120, -2.52, -44.30)));
  expect(onPonto).not.toHaveBeenCalled();
});

it("permite continuar com o ponto manual quando GPS é negado ou indisponível", () => {
  const { getCurrentPosition, onPonto, onAviso } = montar();
  clicar();
  act(() => getCurrentPosition.mock.calls[0][1]?.({ code: 1 } as GeolocationPositionError));
  expect(onAviso.mock.calls.at(-1)?.[0]).toContain("não permitiu");
  expect(onPonto).not.toHaveBeenCalled();
  cleanup();
  const semGps = montar(false, false);
  clicar();
  expect(semGps.onAviso.mock.calls.at(-1)?.[0]).toContain("GPS indisponível");
});

it("libera o botão no timeout, ignorando retorno atrasado e aceitando uma nova tentativa", () => {
  vi.useFakeTimers();
  const { getCurrentPosition, onPonto, onAviso } = montar();
  clicar();
  act(() => vi.advanceTimersByTime(9000));
  expect(onAviso.mock.calls.at(-1)?.[0]).toContain("O GPS demorou");
  clicar();
  act(() => getCurrentPosition.mock.calls[0][0](posicao(5)));
  expect(onPonto).not.toHaveBeenCalled();
  act(() => getCurrentPosition.mock.calls[1][0](posicao(5)));
  expect(onPonto).toHaveBeenCalledOnce();
});

it("não pede GPS enquanto ocupado e ignora callback após sair da tela", () => {
  const ocupado = montar(true);
  clicar();
  expect(ocupado.getCurrentPosition).not.toHaveBeenCalled();
  cleanup();
  const { getCurrentPosition, onPonto, unmount } = montar();
  clicar();
  unmount();
  act(() => getCurrentPosition.mock.calls[0][0](posicao(5)));
  expect(onPonto).not.toHaveBeenCalled();
});
