import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { areaErros, areaLoja, areaPedidos, areaPlano, areaVeredito, resumirLoja, traduzirLog, type Area } from "./resumoVisaoGeral";

const agora = Date.parse("2027-01-02T02:00:00Z"); // 23h em Fortaleza
const ok: Area = { nome: "A", nivel: "ok", texto: "certo" };
const fixo = { nome: "WhatsApp", href: "/w", botao: "Abrir", falhou: "Não consegui conferir", tudoBem: "Conectado" };

describe("Está tudo bem na loja?", () => {
  it("só fica verde com tudo conferido", () => {
    expect(resumirLoja([ok, { ...ok, nivel: "neutro" }])).toMatchObject({ nivel: "ok", titulo: "Está tudo bem na loja", link: null });
    expect(resumirLoja([ok, { ...ok, nivel: "espera" }])).toMatchObject({ nivel: "neutro", titulo: "Conferindo a loja…" });
    for (const a of [areaPedidos(null), areaVeredito(fixo, null), areaPlano(null, true), areaErros(null, agora)]) {
      expect(a.nivel, a.nome).toBe("atencao");
      expect(resumirLoja([ok, a]).nivel, a.nome).toBe("atencao");
    }
  });
  it("mostra o pior primeiro, conta os outros e leva para a tela certa", () => {
    const whats = areaVeredito(fixo, { nivel: "problema", titulo: "WhatsApp desconectado", acao: "Leia o QR Code." });
    expect(resumirLoja([areaPlano(true, true), whats, ok])).toEqual({
      nivel: "problema", titulo: "WhatsApp desconectado", acao: "Leia o QR Code. E tem 1 outro aviso na lista abaixo.", link: { href: "/w", texto: "Abrir" },
    });
  });
  it("não diz que a loja está liberada quando a memória do sistema caiu", () => {
    expect(areaPlano(false, false).nivel).toBe("atencao");
    expect(areaPlano(false, true).nivel).toBe("ok");
    expect(areaPlano(false, undefined).nivel).toBe("espera");
    expect(areaPedidos({ redis: "down", orders: "down" }).nivel).toBe("problema");
  });
  it("conta só erros das últimas 24 horas, sem avisos", () => {
    const log = (nivel: "erro" | "aviso", horas: number) => ({ nivel, mensagem: "x", data: new Date(agora - horas * 36e5).toISOString() });
    expect(areaErros([log("erro", 30), log("aviso", 1)], agora).nivel).toBe("ok");
    expect(areaErros([log("erro", 2)], agora)).toMatchObject({ nivel: "atencao", texto: "1 erro nas últimas 24 horas", href: "#erros-dev" });
  });
  it("loja fechada é informação, não problema", () => {
    expect(areaLoja({ horaAbertura: 18, horaFechamento: 23 }, agora)).toMatchObject({ nivel: "neutro", texto: "Fechada agora. Abre amanhã às 18h" });
    expect(areaLoja({ horaAbertura: 18, horaFechamento: 24 }, agora).texto).toBe("Aberta agora. Fecha às 24h");
    expect(areaLoja(null, agora).texto).toBe("Não deu para ler o horário");
  });
});

it("toda mensagem que o sistema anota tem frase em palavras comuns", () => {
  const arquivos = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : /\.ts$/.test(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
  const mensagens = arquivos("src").flatMap((a) => [...readFileSync(a, "utf8").matchAll(/\blog\(\s*["'](?:erro|aviso|info)["'],\s*["'`]([^"'`$]+)/g)].map((m) => m[1]));
  expect(mensagens.length).toBeGreaterThan(10);
  expect(mensagens.filter((m) => !traduzirLog(m))).toEqual([]);
  expect(traduzirLog("Mensagem nova")).toBeNull();
});
