import {
  adquirirMutexComandas,
  chaveMesaSalao,
  liberarMutexComandas,
  listarComandas,
  MutexComandasIndisponivelError,
  persistirComandasComMutex,
  type Comanda,
} from "./comandas";

export type AtualizarClienteSalaoResultado =
  | { ok: true; comanda: Comanda }
  | { ok: false; motivo: "cliente_invalido" | "nao_encontrada" | "comanda_fechada" | "mesa_ocupada" | "pedido_ja_enviado" | "mutex_indisponivel" };

/**
 * Identifica o cliente e, antes do primeiro envio, vincula a mesa opcional.
 * Usa o mesmo lock que a abertura de mesa; nunca toca em itens ou pagamento.
 */
export async function atualizarClienteSalao(
  comandaId: string,
  cliente: string,
  dados: { mesa?: string; observacao?: string } = {},
): Promise<AtualizarClienteSalaoResultado> {
  const clienteTrim = cliente.trim();
  if (!clienteTrim) return { ok: false, motivo: "cliente_invalido" };

  let token: string | undefined;
  try {
    token = await adquirirMutexComandas();
    const lista = await listarComandas();
    const idx = lista.findIndex((c) => c.id === comandaId);
    if (idx < 0) return { ok: false, motivo: "nao_encontrada" };
    if (lista[idx].status === "fechada") return { ok: false, motivo: "comanda_fechada" };

    const existente = lista[idx];
    if ((dados.mesa !== undefined || dados.observacao !== undefined) && existente.status !== "aberta") {
      return { ok: false, motivo: "pedido_ja_enviado" };
    }
    const mesa = dados.mesa?.trim() || undefined;
    if (mesa && lista.some((c) => c.id !== comandaId && c.status !== "fechada" && chaveMesaSalao(c.mesa) === chaveMesaSalao(mesa))) {
      return { ok: false, motivo: "mesa_ocupada" };
    }
    const atualizada: Comanda = {
      ...existente,
      cliente: clienteTrim,
      ...(dados.mesa !== undefined ? { mesa, ...(!mesa ? { complemento: undefined } : {}) } : {}),
      ...(dados.observacao !== undefined ? { observacao: dados.observacao.trim() || undefined } : {}),
    };
    await persistirComandasComMutex(
      lista.map((comanda, i) => i === idx ? atualizada : comanda),
      token,
    );
    return { ok: true, comanda: atualizada };
  } catch (erro) {
    if (erro instanceof MutexComandasIndisponivelError) return { ok: false, motivo: "mutex_indisponivel" };
    throw erro;
  } finally {
    if (token) await liberarMutexComandas(token);
  }
}
