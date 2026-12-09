import { beforeEach, expect, it, vi } from "vitest";

const doubles = vi.hoisted(() => {
  const valores = new Map<string, unknown>();
  const hashes = new Map<string, unknown>();
  const redis = {
    get: vi.fn(async (k: string) => valores.get(k) ?? null),
    set: vi.fn(async (k: string, valor: unknown) => { valores.set(k, valor); return "OK"; }),
    del: vi.fn(async (k: string) => valores.delete(k)),
    eval: vi.fn(async (_script: string, [k]: [string]) => {
      const v = valores.get(k) ?? null;
      valores.delete(k);
      return v;
    }),
    hvals: vi.fn(async () => [...hashes.values()]),
    hget: vi.fn(async (_k: string, id: string) => hashes.get(id) ?? null),
    hsetnx: vi.fn(async (_k: string, id: string, valor: unknown) => {
      if (hashes.has(id)) return 0;
      hashes.set(id, valor);
      return 1;
    }),
  };
  return { redis, valores, hashes };
});
vi.mock("./redis", () => ({ redis: doubles.redis }));

import {
  cadastroLinkSalao, cadastrarPessoaEquipeSalao, consumirConviteSalao, criarConvitePessoaEquipeSalao,
  criarConviteSalao, listarPessoasEquipeSalao, salvarCadastroLinkSalao,
} from "./salaoConvite";
import { criarTokenSalao, lerSessaoSalao, SALAO_COOKIE } from "./salaoAuth";

beforeEach(() => {
  doubles.valores.clear();
  doubles.hashes.clear();
  vi.clearAllMocks();
});

const ticket = (link: string) => link.split("#convite=")[1];
const req = (token: string) => ({ cookies: { get: (nome: string) => nome === SALAO_COOKIE ? { value: token } : undefined } });

it("não sobrescreve o cadastro da mesma pessoa nem altera o legado", async () => {
  await salvarCadastroLinkSalao("98999999900");
  const legado = await cadastroLinkSalao();
  const [ana, duplicado] = await Promise.all([
    cadastrarPessoaEquipeSalao("Ana", "98999999901"),
    cadastrarPessoaEquipeSalao("Outra", "98999999901"),
  ]);
  const bruno = await cadastrarPessoaEquipeSalao("Bruno", "98999999902");
  expect(ana).toBeTruthy();
  expect(duplicado).toBeNull();
  expect((await listarPessoasEquipeSalao()).map(p => p.nome)).toEqual(["Ana", "Bruno"]);
  expect(bruno?.id).not.toBe(ana?.id);
  expect(await cadastroLinkSalao()).toEqual(legado);
});

it("mantém sessões individuais e legado, e só aceita cada convite uma vez", async () => {
  await salvarCadastroLinkSalao("98999999900");
  const legado = (await cadastroLinkSalao())!;
  const antigo = await criarConviteSalao(legado.vinculo);
  const ana = (await cadastrarPessoaEquipeSalao("Ana", "98999999901"))!;
  const bruno = (await cadastrarPessoaEquipeSalao("Bruno", "98999999902"))!;
  const linkAna = await criarConvitePessoaEquipeSalao(ana);
  const linkBruno = await criarConvitePessoaEquipeSalao(bruno);

  const resultados = await Promise.all([consumirConviteSalao(ticket(linkAna.link)), consumirConviteSalao(ticket(linkAna.link))]);
  expect(resultados.filter(Boolean)).toEqual(["equipe:" + ana.id]);
  expect(await consumirConviteSalao(ticket(linkBruno.link))).toBe("equipe:" + bruno.id);
  expect(await consumirConviteSalao(ticket(antigo.link))).toBe(legado.vinculo);
  const sessaoAna = await criarTokenSalao(resultados.find(Boolean)!);
  const sessaoLegado = await criarTokenSalao(legado.vinculo);
  expect(await lerSessaoSalao(req(sessaoAna))).toEqual({ tipo: "salao" });
  expect(await lerSessaoSalao(req(sessaoLegado))).toEqual({ tipo: "salao" });
  doubles.hashes.delete(ana.id);
  expect(await lerSessaoSalao(req(sessaoAna))).toBeNull();
  expect(await lerSessaoSalao(req(sessaoLegado))).toEqual({ tipo: "salao" });
});
