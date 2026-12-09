import { webcrypto } from "node:crypto";
import { expect, it } from "vitest";
import { enviarCheckout, guardarEstadoTentativa, identificarTentativa, TentativaPendente } from "./tentativaPedido";

it("reutiliza o ID após recarregar e não grava nome no armazenamento da tentativa", async () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
  const cryptoImpl = webcrypto as unknown as Crypto;
  const payload = { cliente: "Teste do Pix", pagamento: "Pix" };
  const a = await identificarTentativa(payload, null, storage, cryptoImpl);
  expect(a.id).toMatch(/^web-checkout-[a-f0-9]{32}$/);
  expect(await identificarTentativa(payload, null, storage, cryptoImpl)).toEqual(a);
  expect([...map.values()].join()).not.toContain(payload.cliente);
  expect((await identificarTentativa({ ...payload, pagamento: "Cartão" }, a, storage, cryptoImpl)).id).not.toEqual(a.id);
});

it("não cria outro identificador para dados alterados enquanto a tentativa estiver incerta", async () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
  const c = webcrypto as unknown as Crypto;
  const original = { pagamento: "Pix", rua: "Rua de teste" };
  const primeira = await identificarTentativa(original, null, storage, c);
  const emCurso = guardarEstadoTentativa(primeira, true, storage);
  expect(await identificarTentativa(original, null, storage, c)).toEqual(emCurso);
  await expect(identificarTentativa({ ...original, rua: "Outra rua" }, null, storage, c)).rejects.toBeInstanceOf(TentativaPendente);
  guardarEstadoTentativa(primeira, false, storage);
  expect((await identificarTentativa({ ...original, rua: "Outra rua" }, null, storage, c)).id).not.toBe(primeira.id);
});

it("interrompe o envio sem resposta sem confirmar o pedido", async () => {
  const semResposta = (_url: string, init: RequestInit) => new Promise<Response>((_ok, rejeitar) => {
    init.signal?.addEventListener("abort", () => rejeitar(new Error("prazo esgotado")));
  });
  await expect(enviarCheckout(semResposta, { pagamento: "Pix" }, 5)).rejects.toThrow("prazo esgotado");
});
