import { expect, test } from "vitest";
import { readFileSync } from "node:fs";

const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");

// O horário tem um único formulário nas duas telas, gravado por PATCH próprio.
// O "Salvar" geral não pode regravar por cima um horário velho da aba.
test.each(["./page.tsx", "../configuracoes/page.tsx"])("%s usa o formulário único e não regrava o horário no salvamento geral", (tela) => {
  const fonte = ler(tela);
  expect(fonte).toContain("<HorarioFuncionamentoForm salvo={config}");
  expect(fonte).toContain("horaAbertura: undefined, minutoAbertura: undefined, horaFechamento: undefined, minutoFechamento: undefined");
});
