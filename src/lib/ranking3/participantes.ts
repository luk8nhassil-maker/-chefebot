// Quantas pessoas disputaram cada temporada do ranking — regra pura, sem I/O.
import type { Janela, Resultado } from "./domain";

export type ParticipantesTemporada = {
  numero: number; inicio: string; fim: string; emAndamento: boolean;
  /** null = temporada encerrada que ainda não teve o resultado confirmado. */
  participantes: number | null;
  /** Disputaram pela primeira vez. */
  novos: number;
  /** Também disputaram a temporada anterior. */
  voltaram: number;
  pontos: number;
  /** O ranking estava desligado quando ela acabou: não teve ganhador. */
  desligado?: boolean;
};
type Fonte = { janela: Janela; emAndamento: boolean; entradas: { clienteId: string; score: number }[] | null; desligado?: boolean };

/** Ciclos antigos guardavam o Nível 2 em lista separada: aqui todos contam juntos. */
export const todosDoResultado = (r: Resultado) => [...r.normal, ...(r.top10 ?? [])];

/** Recebe da temporada mais antiga para a mais nova e devolve a mais nova primeiro. */
export function evolucaoParticipantes(fontes: Fonte[]): ParticipantesTemporada[] {
  const conhecidos = new Set<string>();
  let anteriores = new Set<string>();
  return fontes.map(({ janela, emAndamento, entradas, desligado }) => {
    const ids = new Set(entradas?.map((e) => e.clienteId));
    const linha = {
      numero: janela.indice + 1, inicio: janela.inicio, fim: janela.fim, emAndamento,
      participantes: entradas ? ids.size : null,
      novos: [...ids].filter((id) => !conhecidos.has(id)).length,
      voltaram: [...ids].filter((id) => anteriores.has(id)).length,
      pontos: entradas?.reduce((soma, e) => soma + e.score, 0) ?? 0,
      ...(desligado ? { desligado } : {}),
    };
    ids.forEach((id) => conhecidos.add(id));
    anteriores = ids;
    return linha;
  }).reverse();
}
