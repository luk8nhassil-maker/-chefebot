import "server-only";
import { buscarClientePorTelefone, clienteIdDoTelefone } from "../clientes";
import { obterExtratoPontos } from "../fidelidade";
import { consultarEventosCliente, TENANT_PADRAO_ANALYTICS } from "../historicoAnalitico";
import { obterMovimentosBonusTemporada } from "../rankingBonusTemporada";
import { formasDoTelefone } from "../telefone";
import { indicadoDoMovimento, montarAuditoriaCliente, type AuditoriaCliente, type CicloFonte } from "./auditoriaCliente";
import { janelaTemporada } from "./domain";
import { ranking3 } from "./server";

const CICLOS_MAX = 12;

/** Somente leitura: nenhum ponto, prêmio ou ciclo é criado ou alterado aqui. */
export async function lerAuditoriaPorTelefone(telefone: string, agora = Date.now()): Promise<AuditoriaCliente[]> {
  const store = ranking3();
  const atual = await store.atual(agora);
  const config = atual ? await store.config() : null;
  const janelas = atual && config
    ? Array.from({ length: Math.min(CICLOS_MAX, atual.indice + 1) }, (_, i) => janelaTemporada(config.ancora, atual.indice - i))
    : [];
  const resultados = await Promise.all(janelas.map((j) => store.resultado(j.indice)));

  const contas = await Promise.all(formasDoTelefone(telefone).map(async (numero) => {
    const clienteId = clienteIdDoTelefone(numero);
    const [perfil, movimentos, pedidos, premios] = await Promise.all([
      buscarClientePorTelefone(numero),
      obterExtratoPontos(clienteId),
      consultarEventosCliente(TENANT_PADRAO_ANALYTICS, clienteId, 0, agora),
      store.carteira(clienteId),
    ]);
    if (!perfil && !movimentos.length && !pedidos.length && !premios.length) return null;
    const ciclos: CicloFonte[] = await Promise.all(janelas.map(async (janela, i) => ({
      janela, resultado: resultados[i],
      bonus: await obterMovimentosBonusTemporada(store.tenant, janela.id, clienteId),
    })));
    const indicados = [...new Set(movimentos.map(indicadoDoMovimento).filter((id) => id !== null))];
    const pedidosIndicados = Object.fromEntries(await Promise.all(indicados.map(async (id) =>
      [id, await consultarEventosCliente(TENANT_PADRAO_ANALYTICS, id, 0, agora)] as const)));
    return montarAuditoriaCliente({
      clienteId, nome: perfil?.nome ?? null, cadastradoEm: perfil?.createdAt ?? null, movimentos, pedidos, ciclos, premios, pedidosIndicados,
    });
  }));
  return contas.filter((conta) => conta !== null);
}
