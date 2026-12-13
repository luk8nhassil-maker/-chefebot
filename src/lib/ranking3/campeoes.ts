import { createHash } from "node:crypto";
import type { Janela, Resultado } from "./domain";

export type CampeaoPublico = { temporada: number; fim: string; pontos: number };

/** Nenhuma participação ao vivo, prêmio legado ou identidade sai desta leitura. */
export function campeaoDoSnapshot(snapshot: unknown, esperada: Janela, agora: number, referencia?: string): CampeaoPublico | null {
  if (!snapshot || typeof snapshot !== "object" || !Number.isFinite(agora) || Date.parse(esperada.fim) > agora) return null;
  const { auditoria, ...resultado } = snapshot as Resultado & { auditoria?: { versao?: number; fonteVersao?: string; referencia?: string; sha256?: string } };
  if (auditoria?.versao !== 3 || typeof auditoria?.referencia !== "string" || !auditoria.referencia.trim()
      || (referencia !== undefined && auditoria.referencia !== referencia)
      || typeof auditoria.fonteVersao !== "string" || !/^\d+$/.test(auditoria.fonteVersao)
      || auditoria.sha256 !== createHash("sha256").update(JSON.stringify(resultado)).digest("hex")) return null;
  const janela = resultado.janela;
  if (!janela || janela.id !== esperada.id || janela.inicio !== esperada.inicio
      || janela.fim !== esperada.fim || janela.indice !== esperada.indice) return null;
  if (!Array.isArray(resultado.normal) || !Array.isArray(resultado.campeoes)) return null;
  const primeiro = resultado.normal[0];
  const candidatos = resultado.campeoes.filter((e) => e?.liga === 1);
  if (candidatos.length !== 1 || !primeiro || typeof primeiro.clienteId !== "string" || !primeiro.clienteId
      || primeiro.clienteId !== candidatos[0].clienteId || !Number.isSafeInteger(primeiro.score) || primeiro.score <= 0
      || resultado.normal.slice(1).some((e) => e?.clienteId === primeiro.clienteId || Number(e?.score) > primeiro.score)) return null;
  return { temporada: janela.indice + 1, fim: janela.fim, pontos: primeiro.score };
}
