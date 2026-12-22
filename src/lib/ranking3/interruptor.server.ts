import "server-only";
import { redis } from "../redis";
import { lerMudancas, ligadoEm, MUDAR_RANKING_LUA, type MudancaRanking } from "./interruptor";

const CHAVE = "ranking3:default:interruptor";

export async function estadoDoRanking(agora = Date.now()) {
  const mudancas = lerMudancas(await redis.get(CHAVE));
  return { ligado: ligadoEm(mudancas, agora), desde: mudancas.at(-1)?.em ?? null };
}

/** Para as telas do cliente: se a leitura falhar, nada muda na tela. */
export const rankingLigado = () => estadoDoRanking().then((e) => e.ligado, () => true);

export async function mudarRanking(ligado: boolean) {
  const mudanca: MudancaRanking = { ligado, em: new Date().toISOString() };
  await redis.eval(MUDAR_RANKING_LUA, [CHAVE], [JSON.stringify(mudanca)]);
  return estadoDoRanking(Date.parse(mudanca.em));
}
