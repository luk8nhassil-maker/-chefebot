import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// A tela de pedido confirmado foi ao ar com duas imagens que não estavam no
// repositório: o cliente via o ícone de imagem quebrada.
it("toda imagem e som citados nas telas existem em public/", () => {
  const arquivos = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" }).split("\n")
    .filter((f) => /\.(tsx?|css)$/.test(f) && !f.includes(".test."));
  const faltando = arquivos.flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/["'`(](\/[\w./-]+\.(?:webp|png|jpe?g|svg|gif|ico|mp3|wav|ogg|woff2))["'`)?]/g)]
      .filter((m) => !existsSync(`public${m[1]}`)).map((m) => `${f}: ${m[1]}`));
  expect(faltando).toEqual([]);
});
