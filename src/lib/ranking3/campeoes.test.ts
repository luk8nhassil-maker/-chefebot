import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { campeaoDoSnapshot } from "./campeoes";
import { janelaTemporada } from "./domain";

const janela = janelaTemporada("2026-10-01", 0);
const corte = Date.parse(janela.fim);
const participante = { clienteId: "id-privado", score: 14, atingidoEm: corte - 100 };
const resultado = { janela, normal: [participante], campeoes: [{ liga: 1, clienteId: participante.clienteId }] };
function auditar(r: object) {
  return { ...r, auditoria: { versao: 3, referencia: "referencia", fonteVersao: "2",
    sha256: createHash("sha256").update(JSON.stringify(r)).digest("hex") } };
}

describe("histórico público de campeões", () => {
  it("só projeta os três campos públicos de temporadas finalizadas", () => {
    expect(campeaoDoSnapshot(auditar(resultado), janela, corte)).toEqual({ temporada: 1, fim: janela.fim, pontos: 14 });
  });
  it("exclui temporada futura, ausente ou cujo snapshot aponta para outra janela", () => {
    expect(campeaoDoSnapshot(auditar(resultado), janela, corte - 1)).toBeNull();
    expect(campeaoDoSnapshot(null, janela, corte)).toBeNull();
    expect(campeaoDoSnapshot(auditar({ ...resultado, janela: { ...janela, inicio: janela.fim } }), janela, corte)).toBeNull();
  });
  it("exclui snapshots adulterados, não confirmados, duplicados ou inconsistentes", () => {
    expect(campeaoDoSnapshot(resultado, janela, corte)).toBeNull();
    expect(campeaoDoSnapshot({ ...auditar(resultado), normal: [] }, janela, corte)).toBeNull();
    expect(campeaoDoSnapshot(auditar({ ...resultado, campeoes: [...resultado.campeoes, ...resultado.campeoes] }), janela, corte)).toBeNull();
    expect(campeaoDoSnapshot(auditar({ ...resultado, campeoes: [{ liga: 1, clienteId: "outro" }] }), janela, corte)).toBeNull();
  });
  it("não inventa campeão de zero pontos, de outra liga ou a partir de concessão antiga", () => {
    expect(campeaoDoSnapshot(auditar({ ...resultado, normal: [{ ...participante, score: 0 }] }), janela, corte)).toBeNull();
    expect(campeaoDoSnapshot(auditar({ ...resultado, campeoes: [{ liga: 2, clienteId: participante.clienteId }] }), janela, corte)).toBeNull();
    expect(campeaoDoSnapshot({ origem: "excecao_historica" }, janela, corte)).toBeNull();
  });
});
