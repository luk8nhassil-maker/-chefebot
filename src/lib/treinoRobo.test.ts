import { describe, expect, test, vi } from "vitest";
import { MAX_ENSINOS, anotarFrase, ensinar, lerEnsinos, lerFrases, limparFraseTreino } from "./treinoRobo";

function memoria() {
  const h = new Map<string, Map<string, unknown>>();
  const de = (k: string) => h.get(k) ?? h.set(k, new Map()).get(k)!;
  return {
    h, hgetall: async (k: string) => (h.has(k) ? Object.fromEntries(de(k)) : null),
    hincrby: async (k: string, f: string, n: number) => { const v = Number(de(k).get(f) ?? 0) + n; de(k).set(f, v); return v; },
    hlen: async (k: string) => h.get(k)?.size ?? 0, hexists: async (k: string, f: string) => (h.get(k)?.has(f) ? 1 : 0),
    hset: async (k: string, c: Record<string, unknown>) => { for (const [f, v] of Object.entries(c)) de(k).set(f, v); return 1; },
    hdel: async (k: string, f: string) => (h.get(k)?.delete(f) ? 1 : 0), expire: vi.fn(async () => 1),
  };
}

describe("limparFraseTreino", () => {
  test.each([
    ["Oi, boa noite! Cadê o motoboy??", "cade o motoboy"],
    ["cadêêêê o motoboy por favor", "cade o motoboy"],
    ["Alguém atende aí?", "alguem atende ai"],
  ])("junta jeitos parecidos: %s", (a, b) => { expect(limparFraseTreino(a)).toBe(b); expect(limparFraseTreino(b)).toBe(b); });
  test.each([
    "meu número é 86999990001", "moro na rua das flores", "fala com a Neide que eu vou", "aqui quem fala é a neide", "a maria já vem",
    "xuxa menezes", "me responde em fulano@x.com", "veja https://x.com", "já paguei o pix", "quero cancelar isso", "veio errado o sabor já",
    "quero uma pizza grande", "boa noite", "oi", "", "eu queria saber se vocês ainda estão por aí hoje mesmo gente",
  ])("não guarda: %s", (t) => expect(limparFraseTreino(t)).toBeNull());
});

describe("memória do ensino", () => {
  const agora = new Date("2027-01-02T23:00:00Z");
  test("soma os dias, mais vistas primeiro, com validade", async () => {
    const r = memoria();
    await anotarFrase(r, "cade o motoboy", new Date("2027-01-01T23:00:00Z"));
    await anotarFrase(r, "cade o motoboy", agora); await anotarFrase(r, "alguem atende ai", agora);
    expect(await lerFrases(r, agora)).toEqual([{ frase: "cade o motoboy", vezes: 2, ensino: null }, { frase: "alguem atende ai", vezes: 1, ensino: null }]);
    expect(r.expire).toHaveBeenCalled();
  });
  test("ensina, desfaz e recusa frase que nunca apareceu", async () => {
    const r = memoria(); await anotarFrase(r, "cade o motoboy");
    expect(await ensinar(r, "cade o motoboy", "demora")).toBe("ok");
    expect(await lerEnsinos(r)).toEqual({ "cade o motoboy": "demora" });
    expect(await ensinar(r, "cade o motoboy", null)).toBe("ok");
    expect(await lerEnsinos(r)).toEqual({});
    expect(await ensinar(r, "inventada agora", "demora")).toBe("desconhecida");
  });
  test("tem teto, ignora valor estranho e nunca trava o atendimento", async () => {
    const r = memoria(); await anotarFrase(r, "cade o motoboy");
    await r.hset("robo:treino:ensinos", Object.fromEntries(Array.from({ length: MAX_ENSINOS }, (_, i) => [`f${i}`, "demora"])));
    expect(await ensinar(r, "cade o motoboy", "demora")).toBe("cheio");
    await r.hset("robo:treino:ensinos", { f0: "aprovar_pix" });
    expect((await lerEnsinos(r)).f0).toBeUndefined();
    await expect(anotarFrase({ ...r, hlen: async () => { throw new Error("fora"); } }, "x y")).resolves.toBeUndefined();
  });
});
