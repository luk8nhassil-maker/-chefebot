import "server-only";
import { obterElegibilidadeRankingNoCorte } from "../consentimentoRanking";
import { janelaTemporada } from "./domain";
import { evolucaoParticipantes, todosDoResultado, type ParticipantesTemporada } from "./participantes";
import { ranking3 } from "./server";

/**
 * Só leitura. As temporadas encerradas vêm do resultado gravado no fechamento,
 * que nunca muda nem vence: é ele o registro permanente da evolução.
 */
export async function lerParticipantesPorTemporada(agora = Date.now()): Promise<ParticipantesTemporada[]> {
  const store = ranking3();
  const [config, atual] = [await store.config(), await store.atual(agora)];
  if (!config || !atual) return [];
  const encerradas = await Promise.all(Array.from({ length: atual.indice }, async (_, indice) => {
    const resultado = await store.resultado(indice);
    return { janela: janelaTemporada(config.ancora, indice), emAndamento: false, entradas: resultado && todosDoResultado(resultado), desligado: resultado?.desligado };
  }));
  return evolucaoParticipantes([...encerradas, {
    janela: atual, emAndamento: true, entradas: await store.classificacao(atual, obterElegibilidadeRankingNoCorte),
  }]);
}
