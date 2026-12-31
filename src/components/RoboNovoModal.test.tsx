// @vitest-environment jsdom
import { render, screen, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import RoboNovoModal, { ROBO_NOVO_SEGUNDOS } from "./RoboNovoModal";

describe("RoboNovoModal", () => {
  beforeEach(() => { window.localStorage.clear(); vi.useRealTimers(); });

  it("15s reais, sem botão, depois check e brilho dourado na tela toda", async () => {
    expect(ROBO_NOVO_SEGUNDOS).toBe(15);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => init?.method === "POST" ? { ok: true, roboNovo: true } : { ativo: true, roboNovo: false },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers();
    render(<RoboNovoModal />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getAllByText(/Novidade pra você/).length).toBeGreaterThan(0);
    expect(screen.getByText("novo robô")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/Robô em teste/)).toBeNull();
    act(() => { vi.advanceTimersByTime(14000); });
    expect(screen.queryByRole("status", { name: "Confirmado" })).toBeNull();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByRole("status", { name: "Confirmado" })).toBeTruthy();
    expect(fetchMock.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true);
    act(() => { vi.advanceTimersByTime(2300); });
    expect(screen.getByRole("status", { name: "Robô novo em teste" })).toBeTruthy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("já ativo: só brilho, sem modal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true, json: async () => ({ ativo: true, roboNovo: true }),
    })));
    render(<RoboNovoModal />);
    expect(await screen.findByRole("status", { name: "Robô novo em teste" })).toBeTruthy();
    expect(screen.queryByText(/Novidade pra você/)).toBeNull();
    vi.unstubAllGlobals();
  });
});
