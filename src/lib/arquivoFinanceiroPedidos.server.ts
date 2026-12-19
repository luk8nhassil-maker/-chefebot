import "server-only";
import { redis } from "@/lib/redis";
import { chaveOperacionalPedidoDashboard, type PedidoDashboardTemporal } from "@/lib/adminDashboardPedidos";

type PedidoParaArquivo = PedidoDashboardTemporal & {
  id: string;
  status: string;
  total?: unknown;
  escalonado?: unknown;
  snapshotOficial?: { totalCents?: number };
};

export type PedidoFinanceiroArquivado = {
  pedidoId: string;
  expediente: string;
  status: "entregue" | "cancelado";
  totalCentavos: number | null;
  escalonado?: boolean; // ausente em registros anteriores a esta correção
};

const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

export function chaveArquivoFinanceiroPedidos(mes: string): string {
  if (!MES_VALIDO.test(mes)) throw new Error("mes_arquivo_financeiro_invalido");
  return `financeiro:pedidos:v1:${mes}`;
}

export function prepararPedidoFinanceiro(pedido: PedidoParaArquivo, agora: number): PedidoFinanceiroArquivado | null {
  if (!pedido.id || (pedido.status !== "entregue" && pedido.status !== "cancelado")) return null;

  const expediente = chaveOperacionalPedidoDashboard(pedido, agora);
  if (!expediente || !MES_VALIDO.test(expediente.slice(0, 7))) return null;

  const { total } = pedido;
  const emReais = typeof total === "number" || (typeof total === "string" && total.trim() !== "")
    ? Math.round(Number(total) * 100)
    : NaN;
  const centavosDoSnapshot = pedido.snapshotOficial?.totalCents;
  const totalCentavos = Number.isSafeInteger(emReais) && emReais >= 0
    ? emReais
    : typeof centavosDoSnapshot === "number" && Number.isSafeInteger(centavosDoSnapshot) && centavosDoSnapshot >= 0
      ? centavosDoSnapshot
      : null;

  // Um pedido entregue sem valor confiável continua na origem para conferência.
  if (totalCentavos === null && pedido.status === "entregue") return null;
  return { pedidoId: pedido.id, expediente, status: pedido.status, totalCentavos, escalonado: Boolean(pedido.escalonado) };
}

/** Fonte para a futura leitura do extrato. Mês vazio descreve somente este arquivo. */
export async function lerArquivoFinanceiroPedidos(mes: string): Promise<PedidoFinanceiroArquivado[]> {
  const registros = await redis.hgetall<Record<string, PedidoFinanceiroArquivado>>(chaveArquivoFinanceiroPedidos(mes));
  return Object.values(registros ?? {});
}
