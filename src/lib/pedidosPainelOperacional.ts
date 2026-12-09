import {
  chaveExpedienteDoPedido,
  chaveExpedienteOperacional,
  type PedidoComTempoOperacional,
} from "./expedienteOperacional";

type PedidoPainelOperacional = PedidoComTempoOperacional & {
  status?: unknown;
  reservaCozinhaEm?: unknown;
};

export function pedidoReservadoPeloEntregador(pedido: { status?: unknown; reservaCozinhaEm?: unknown }) {
  return pedido?.status === "em_preparo" && typeof pedido.reservaCozinhaEm === "string" && pedido.reservaCozinhaEm.length > 0;
}

const STATUS_TERMINAIS = new Set(["entregue", "cancelado"]);

/**
 * Visibilidade da área operacional do painel:
 * - pedidos não terminais continuam visíveis entre turnos, salvo a reserva já assumida pelo entregador;
 * - pedido terminal aparece somente no expediente em que nasceu;
 * - pedido legado sem instante confiável permanece visível (fail-open para
 *   histórico operacional), evitando sumiço silencioso de dado antigo.
 *
 * Esta função não arquiva, apaga ou altera pedido algum. É só uma projeção de
 * leitura para a tela /pedidos.
 */
export function pedidosVisiveisNoPainel<T extends PedidoPainelOperacional>(
  pedidos: readonly T[],
  agora: number = Date.now()
): T[] {
  if (!Array.isArray(pedidos)) return [];
  const expedienteAtual = chaveExpedienteOperacional(agora);

  return pedidos.filter((pedido) => {
    if (pedidoReservadoPeloEntregador(pedido)) return false;
    const status = typeof pedido?.status === "string" ? pedido.status : "";
    if (!STATUS_TERMINAIS.has(status)) return true;

    const expedientePedido = chaveExpedienteDoPedido(pedido, agora);
    if (expedientePedido === null) return true;
    return expedientePedido === expedienteAtual;
  });
}
