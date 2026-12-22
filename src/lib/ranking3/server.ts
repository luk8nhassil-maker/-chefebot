import "server-only";
import { redis } from "../redis";
import { Ranking3Store } from "./store";
import { obterRegrasJogoSecretoParaClientes } from "../consentimentoRanking";
import { premioPublico } from "./domain";
import type { EntradaRanking } from "../rankingClientes";

export const ranking3Ativo = () => process.env.RANKING3_ENABLED === "true";
export const ranking3 = (tenant = "default") => new Ranking3Store(redis, tenant);

export const premiosDoCliente = async (clienteId: string) =>
  ranking3Ativo() ? (await ranking3().carteira(clienteId)).map(premioPublico) : [];

export async function painelRanking3(clienteId: string, agora = Date.now(), projecao: EntradaRanking[] = []) {
  if (!ranking3Ativo()) return null;
  const store = ranking3();
  const janela = await store.atual(agora);
  if (!janela) return null;
  const premios = await premiosDoCliente(clienteId);
  const checkpoint = Number(await redis.get<number>(store.chave("checkpoint")) ?? -1);
  // Leitura jamais fecha nem concede prêmio. Scheduler pode retomar sozinho.
  if (checkpoint < janela.indice - 1) return { janela, atualizando: true as const, premios };
  // A tela reaproveita a projeção já lida pelo painel. Ledger completo e
  // histórico de cada cliente são consultados só na apuração oficial.
  const regras = await obterRegrasJogoSecretoParaClientes(projecao.map((e) => e.clienteId));
  const lista = projecao.filter((e) => {
    const regra = regras.get(e.clienteId);
    return regra?.participa === true && regra.aceitaRevelacao30d === true;
  });
  const posicao = lista.findIndex((e) => e.clienteId === clienteId);
  const anterior = janela.indice ? await store.resultado(janela.indice - 1) : null;
  return {
    janela, atualizando: false as const, posicao: posicao >= 0 ? posicao + 1 : null,
    score: lista[posicao]?.score ?? 0, premios,
    // Só para telas abertas antes do ranking único, que ainda leem o nível.
    liga: 1 as const,
    // Não expõe IDs/nomes de outros clientes nem resultados econômicos alheios.
    lista: lista.slice(0, 50).map((e, i) => ({ posicao: i + 1, score: e.score, eVoce: e.clienteId === clienteId })),
    conquistaAnterior: anterior?.campeoes.some((e) => e.clienteId === clienteId) ? "Campeão da temporada" : null,
  };
}
