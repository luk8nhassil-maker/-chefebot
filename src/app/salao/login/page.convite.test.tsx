// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SalaoLoginPage from "./page";
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("a prévia do link não consome; toque abre sem pedir conta e limpa o fragmento", async () => {
  window.history.replaceState(null, "", "/salao/login#convite=teste");
  const fetch = vi.fn(async () => new Response(JSON.stringify({ok:true}), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  render(<SalaoLoginPage />);
  const botao = await screen.findByRole("button", { name: "Abrir Salão" });
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByText("Entrar como equipe")).toBeNull();
  fireEvent.click(botao);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/salao"));
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/salao/convite", {
    method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({convite:"teste"}),
  });
  expect(window.location.hash).toBe("");
});

it("um convite vencido orienta pedir novo link sem oferecer conta como única saída", async () => {
  window.history.replaceState(null, "", "/salao/login#convite=vencido");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
  render(<SalaoLoginPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir Salão" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Peça um novo link pelo WhatsApp");
  expect(router.replace).not.toHaveBeenCalled();
});
