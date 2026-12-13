import "server-only";
import { redis } from "../redis";
import { campeaoDoSnapshot, type CampeaoPublico } from "./campeoes";
import { janelaTemporada } from "./domain";
import { ranking3, ranking3Ativo } from "./server";
import type { ConfigRanking3 } from "./store";

const LIMITE = 12;
const TTL_MS = 30_000;
let cache: { chave: string; ate: number; campeoes: CampeaoPublico[] } | undefined;

/** Chamado só após autenticar o cliente; não recebe nem guarda dados de sessão. */
export async function lerHistoricoCampeoes(agora = Date.now()): Promise<CampeaoPublico[]> {
  if (!ranking3Ativo()) return [];
  const store = ranking3();
  const [config, checkpointBruto] = await redis.mget<[ConfigRanking3 | null, number | string | null]>(
    store.chave("config"), store.chave("checkpoint"),
  );
  if (!config) return [];
  if (config.versao !== 3 || typeof config.auditoriaHistoricaRef !== "string" || !config.auditoriaHistoricaRef.trim()) {
    throw new Error("historico_campeoes_sem_auditoria");
  }
  const checkpoint = checkpointBruto === null ? -1 : Number(checkpointBruto);
  if (!Number.isSafeInteger(checkpoint) || checkpoint < -1 || checkpoint > 10000) throw new Error("checkpoint_campeoes_invalido");
  if (checkpoint === -1) return [];
  // Uma nova temporada encerrada ou outra referência de auditoria torna
  // instantaneamente inalcançável a entrada anterior, mesmo antes do TTL.
  const chave = JSON.stringify([store.tenant, config.ancora, config.auditoriaHistoricaRef, checkpoint]);
  if (cache?.chave === chave && agora < cache.ate) return cache.campeoes;
  const janelas = Array.from({ length: Math.min(LIMITE, checkpoint + 1) }, (_, i) => janelaTemporada(config.ancora, checkpoint - i));
  const snapshots = await redis.mget<unknown[]>(...janelas.map(j => store.chave(`resultado:${j.indice}`)));
  // Não cachear ausências de uma réplica, respostas incompletas ou datas
  // futuras. Só resultados públicos projetados entram neste cache local.
  if (snapshots.length !== janelas.length || snapshots.some(s => !s) || janelas.some(j => Date.parse(j.fim) > agora)) {
    throw new Error("historico_campeoes_incompleto");
  }
  const campeoes = janelas.map((j, i) => campeaoDoSnapshot(snapshots[i], j, agora, config.auditoriaHistoricaRef))
    .filter((c): c is CampeaoPublico => c !== null);
  cache = { chave, ate: agora + TTL_MS, campeoes };
  return campeoes;
}
