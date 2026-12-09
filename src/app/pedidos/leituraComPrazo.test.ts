import { describe, expect, it, vi } from "vitest";
import { leituraComPrazo } from "./leituraComPrazo";

describe("prazo de leitura do Atendimento", () => {
  it("sinaliza falha e desbloqueia o próximo ciclo se não vier resposta", async () => {
    vi.useFakeTimers();
    try {
      let abortado = false;
      const leitura = leituraComPrazo(sinal => {
        sinal.addEventListener("abort", () => { abortado = true; });
        return new Promise(() => {});
      }, 500);
      const resposta = expect(leitura).rejects.toThrow("Consulta demorou");
      await vi.advanceTimersByTimeAsync(500);
      await resposta;
      expect(abortado).toBe(true);
      await expect(leituraComPrazo(async () => ["pedido"])).resolves.toEqual(["pedido"]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
