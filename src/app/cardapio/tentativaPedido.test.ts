import { webcrypto } from "node:crypto";
import { expect, it } from "vitest";
import { identificarTentativa } from "./tentativaPedido";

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
