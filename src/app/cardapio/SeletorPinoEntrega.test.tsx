// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SeletorPinoEntrega from "./SeletorPinoEntrega";
import { ruaDepoisDeAjustarPino } from "./enderecoGps";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function ponteiro(el: Element, type: string, x: number, y: number, pointerId = 1) {
  const evento = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(evento, { pointerId: { value: pointerId }, isPrimary: { value: true } });
  fireEvent(el, evento);
}

it("desloca o mapa, não o pino, e confirma as coordenadas do novo centro", () => {
  const onUsar = vi.fn();
  render(<SeletorPinoEntrega ocupado={false} inicial={{ lat: -4.211, lng: -44.451 }} onUsar={onUsar} onVoltar={vi.fn()} endereco="Rua teste · Centro" />);
  const mapa = screen.getByLabelText("Mapa ajustável");
  const pin = document.querySelector(".checkout-pino-tela__pin");
  vi.spyOn(mapa, "getBoundingClientRect").mockReturnValue({width:420,height:580} as DOMRect);
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(screen.getByRole("button", {name:"Mapa"})).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByRole("button", {name:"Usar este ponto"})).toHaveLength(1);
  expect(screen.getByText("Rua teste · Centro")).toBeVisible();
  ponteiro(mapa, "pointerdown", 100, 100);
  ponteiro(mapa, "pointermove", 140, 130);
  expect(screen.getByRole("button", { name: "Usar este ponto" })).toBeDisabled();
  ponteiro(mapa, "pointerup", 140, 130);
  expect(document.querySelector(".checkout-pino-tela__pin")).toBe(pin);
  fireEvent.click(screen.getByRole("button", { name: "Usar este ponto" }));
  expect(onUsar).toHaveBeenCalledTimes(1);
  expect(onUsar.mock.calls[0][0].lng).toBeCloseTo(-44.451 - 40/25700, 7);
  expect(onUsar.mock.calls[0][0].lat).toBeCloseTo(-4.211 + 30/25700, 7);
});

it("não deixa um toque acidental confirmar o centro padrão; permite confirmar pelo teclado", () => {
  const onUsar = vi.fn();
  render(<SeletorPinoEntrega ocupado={false} onUsar={onUsar} onVoltar={vi.fn()} />);
  const mapa = screen.getByLabelText("Mapa ajustável");
  vi.spyOn(mapa, "getBoundingClientRect").mockReturnValue({width:420,height:580} as DOMRect);
  const botao = screen.getByRole("button", { name: "Usar este ponto" });
  ponteiro(mapa, "pointerdown", 20, 20);
  ponteiro(mapa, "pointerup", 20, 20);
  expect(botao).toBeDisabled();
  fireEvent.keyDown(mapa, {key: "ArrowRight"});
  fireEvent.click(botao);
  expect(onUsar).toHaveBeenCalledOnce();
});

it("mantém a seleção após erro, bloqueia novo envio enquanto confere e permite sair sem salvar", () => {
  const onVoltar = vi.fn(), onUsar = vi.fn(), inicial = {lat: -4.21, lng: -44.45};
  const {rerender} = render(<SeletorPinoEntrega inicial={inicial} ocupado onUsar={onUsar} onVoltar={onVoltar} />);
  expect(screen.getByRole("button", { name: "Conferindo ponto…" })).toBeDisabled();
  fireEvent.click(screen.getByRole("link", { name: "Voltar ao endereço" }));
  expect(onVoltar).not.toHaveBeenCalled();
  rerender(<SeletorPinoEntrega inicial={inicial} ocupado={false} aviso="Ponto fora do bairro" onUsar={onUsar} onVoltar={onVoltar} />);
  expect(screen.getByRole("status")).toHaveTextContent("Ponto fora do bairro");
  expect(screen.getByRole("button", { name: "Usar este ponto" })).toBeEnabled();
  fireEvent.click(screen.getByRole("link", { name: "Voltar ao endereço" }));
  expect(onVoltar).toHaveBeenCalledOnce();
  expect(onUsar).not.toHaveBeenCalled();
});

it("substitui a rua sugerida antes, nunca sobrescreve a rua digitada",()=>{
  expect(ruaDepoisDeAjustarPino("Rua A","Rua A","Rua B")).toBe("Rua B");
  expect(ruaDepoisDeAjustarPino("Rua própria","Rua A","Rua B")).toBeNull();
  expect(ruaDepoisDeAjustarPino("   ",undefined,"Rua B")).toBe("Rua B");
  expect(ruaDepoisDeAjustarPino("Rua A","Rua A","")).toBeNull();
});

it("alterna só o fundo e preserva o centro e a confirmação ao voltar", () => {
  const onUsar=vi.fn();
  const {container}=render(<SeletorPinoEntrega inicial={{lat:-4.211,lng:-44.451}} ocupado={false} onUsar={onUsar} onVoltar={vi.fn()}/>);
  const mapa=screen.getByLabelText("Mapa ajustável");
  const centro=mapa.getAttribute("viewBox");
  const sat=screen.getByRole("button", {name:"Satélite"});
  const ruas = () => mapa.querySelector('image[href*="ruas-satelite"]');
  expect(ruas()).toBeNull();
  expect(screen.getByRole("dialog")).toHaveAttribute("data-camada", "mapa");
  expect(container.querySelector('image[href*="cbers4a"]')).toBeNull();
  fireEvent.click(sat);
  expect(sat).toHaveAttribute("aria-pressed","true");
  const imagem=container.querySelector('image[href*="cbers4a"]')!;
  expect(imagem).not.toBeNull();
  expect(imagem).not.toHaveAttribute("class");
  expect(screen.getByRole("dialog")).toHaveAttribute("data-camada", "satelite");
  expect(ruas()).not.toBeNull();
  expect(mapa.getAttribute("viewBox")).toBe(centro);
  fireEvent.error(imagem);
  expect(ruas()).toBeNull();
  expect(screen.getByRole("dialog")).toHaveAttribute("data-camada", "mapa");
  expect(container.querySelector('image[href*="cbers4a"]')).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("mapa normal continua funcionando");
  fireEvent.click(screen.getByRole("button",{name:"Mapa"}));
  expect(mapa.getAttribute("viewBox")).toBe(centro);
  fireEvent.click(screen.getByRole("button",{name:"Usar este ponto"}));
  expect(onUsar).toHaveBeenCalledWith({lat:-4.211,lng:-44.451});
});

it("aproxima com rodinha até 12x sem confirmar nem mexer no ponto", () => {
  const onUsar = vi.fn();
  render(<SeletorPinoEntrega ocupado={false} inicial={{ lat: -4.211, lng: -44.451 }} onUsar={onUsar} onVoltar={vi.fn()} />);
  const mapa = screen.getByLabelText("Mapa ajustável");
  for (let i = 0; i < 10; i++) fireEvent.wheel(mapa, {deltaY:-240});
  expect(mapa.getAttribute("viewBox")?.split(" ").slice(2).map(Number)).toEqual([35, 580 / 12]);
  fireEvent.click(screen.getByRole("button", {name:"Satélite"}));
  expect(mapa.querySelector(".checkout-pino-tela__rotulos")).not.toBeNull();
  expect(mapa.getAttribute("viewBox")?.split(" ").slice(2).map(Number)).toEqual([35, 580 / 12]);
  expect(onUsar).not.toHaveBeenCalled();
  for (let i = 0; i < 10; i++) fireEvent.wheel(mapa, {deltaY:240});
  expect(mapa.getAttribute("viewBox")?.split(" ").slice(2).map(Number)).toEqual([16800, 23200]);
  fireEvent.click(screen.getByRole("button", {name:"Usar este ponto"}));
  expect(onUsar).toHaveBeenCalledWith({lat:-4.211,lng:-44.451});
});

it("a pinça aumenta o zoom sem virar arrasto ao levantar um dedo", () => {
  const onUsar = vi.fn();
  render(<SeletorPinoEntrega ocupado={false} inicial={{lat:-4.211,lng:-44.451}} onUsar={onUsar} onVoltar={vi.fn()} />);
  const mapa = screen.getByLabelText("Mapa ajustável");
  vi.spyOn(mapa, "getBoundingClientRect").mockReturnValue({width:420,height:580} as DOMRect);
  function toque(type: string, id: number, x: number) {
    const evento = new MouseEvent(type, {bubbles:true, button:0, clientX:x, clientY:290});
    Object.defineProperties(evento, {pointerId:{value:id},pointerType:{value:"touch"},isPrimary:{value:id===1}});
    fireEvent(mapa, evento);
  }
  toque("pointerdown", 1, 170);
  toque("pointerdown", 2, 250);
  toque("pointermove", 1, 130);
  toque("pointermove", 2, 290);
  expect(mapa).toHaveAttribute("viewBox", "92 240 210 290");
  toque("pointerup", 1, 130);
  toque("pointermove", 2, 390);
  toque("pointerup", 2, 390);
  expect(mapa).toHaveAttribute("viewBox", "92 240 210 290");
  fireEvent.click(screen.getByRole("button", {name:"Usar este ponto"}));
  expect(onUsar).toHaveBeenCalledWith({lat:-4.211,lng:-44.451});
});

it("só libera a confirmação de um ponto aproximado depois de ajuste manual", () => {
  const onUsar = vi.fn();
  render(<SeletorPinoEntrega inicial={{lat:-4.211,lng:-44.451}} inicialAproximado ocupado={false} onUsar={onUsar} onVoltar={vi.fn()} />);
  const botao = screen.getByRole("button", {name:"Usar este ponto"});
  expect(botao).toBeDisabled();
  fireEvent.click(botao);
  expect(onUsar).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByLabelText("Mapa ajustável"),{key:"ArrowRight"});
  expect(botao).toBeEnabled();
  fireEvent.click(botao);
  expect(onUsar.mock.calls[0][0].lng).toBeCloseTo(-44.451 + 14/25700,8);
});

it("oferece o endereço digitado sem enviar as coordenadas rejeitadas", () => {
  const onUsar = vi.fn(), onDigitar = vi.fn();
  render(<SeletorPinoEntrega inicial={{lat:-4.211,lng:-44.451}} ocupado={false} onUsar={onUsar} onVoltar={vi.fn()} onDigitar={onDigitar} />);
  fireEvent.click(screen.getByRole("button", {name:"Digitar endereço"}));
  expect(onDigitar).toHaveBeenCalledOnce();
  expect(onUsar).not.toHaveBeenCalled();
});
