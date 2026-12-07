// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetchCliente: vi.fn() }));
vi.mock("@/lib/clienteSessaoFront", () => ({ fetchCliente: mocks.fetchCliente }));
vi.mock("next/dynamic", () => ({ default: () => (props: { onMapaVisivel: () => void }) =>
  <button type="button" onClick={props.onMapaVisivel}>Mapa carregado</button> }));

import ConfirmarDestinoEntrega from "./ConfirmarDestinoEntrega";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function setGps() {
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
    getCurrentPosition: (ok: PositionCallback) => ok({ coords:{latitude:-4.211, longitude:-44.450, accuracy:12}, timestamp:Date.now() } as GeolocationPosition),
  } });
}

describe("local de entrega opcional", () => {
  it("não inicia GPS na abertura; somente envia depois de ver o mapa e confirmar", async () => {
    setGps();
    const gps = vi.spyOn(navigator.geolocation, "getCurrentPosition");
    mocks.fetchCliente.mockResolvedValue({ ok:true, json:async()=>({ok:true, confirmado:false}) });
    render(<ConfirmarDestinoEntrega pedidoId="teste" token="meu-pedido" />);
    const ver = await screen.findByRole("button", { name:"Ver meu ponto" });
    expect(gps).not.toHaveBeenCalled();
    fireEvent.click(ver);
    const confirmar = screen.getByRole("button", { name:"Confirmar local da entrega" });
    expect(confirmar).toBeDisabled();
    expect(mocks.fetchCliente.mock.calls.filter(([,o])=>o.method==="POST")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name:"Mapa carregado" }));
    mocks.fetchCliente.mockResolvedValue({ ok:true, json:async()=>({ok:true, confirmado:true}) });
    fireEvent.click(confirmar);
    await waitFor(() => expect(screen.getByText("Local confirmado")).toBeVisible());
    expect(mocks.fetchCliente.mock.calls.find(([,o])=>o.method==="POST")?.[1]?.body).toContain('"confirmado":true');
  });

  it("voltar ao endereço digitado descarta o ponto sem gravação", async () => {
    setGps();
    mocks.fetchCliente.mockResolvedValue({ ok:true, json:async()=>({ok:true, confirmado:false}) });
    render(<ConfirmarDestinoEntrega pedidoId="teste" token={null} />);
    fireEvent.click(await screen.findByRole("button", { name:"Ver meu ponto" }));
    fireEvent.click(screen.getByRole("button", { name:"Usar endereço digitado" }));
    expect(screen.queryByRole("button", { name:"Confirmar local da entrega" })).toBeNull();
    expect(mocks.fetchCliente.mock.calls.filter(([,o])=>o.method==="POST")).toHaveLength(0);
  });
});
