import { redis } from "./redis";
import { chaveRotaGpsAtiva, emitirAcessoGpsPedido, type RotaGpsAtiva } from "./acessoGpsPedido.server";
import { normalizarTelefoneBrasil } from "./telefone";
import {
  agendarDrenoWhatsapp,
  enfileirarMensagemWhatsapp,
  obterJobWhatsapp,
  processarFilaWhatsapp,
  type JobOutboxWhatsapp,
} from "./whatsappOutbox";
import { executarJobWhatsapp } from "./whatsappMensagem";

type InicioRota = NonNullable<JobOutboxWhatsapp["inicioRota"]>;
type PedidoRotaAviso = {
  id: string; status: string; isArchived?: boolean; tipoEntrega?: string; telefone?: string;
  entregador?: { id: string };
};
type LinhaRotaAviso = { pedidoId: string; status: string; avisarAoIniciarRota?: boolean; avisoInicioRotaOutbox?: true };

async function lerDestinatarioAtual({ pedidoId, entregadorId }: InicioRota) {
  const [rota, pedidos, fila] = await Promise.all([
    redis.get<RotaGpsAtiva>(chaveRotaGpsAtiva(entregadorId)),
    redis.get<PedidoRotaAviso[]>("pedidos"),
    redis.get<LinhaRotaAviso[]>(`entregador:pedidos:${entregadorId}`),
  ]);
  const pedido = pedidos?.find(p => p.id === pedidoId);
  if (rota?.pedidoId !== pedidoId || pedido?.entregador?.id !== entregadorId || pedido.status !== "saiu_entrega" ||
      pedido.isArchived || (pedido.tipoEntrega && pedido.tipoEntrega !== "delivery") ||
      !fila?.some(p => p.pedidoId === pedidoId && p.status === "em_rota" && p.avisarAoIniciarRota === true && p.avisoInicioRotaOutbox === true)) return null;
  const telefone = normalizarTelefoneBrasil(pedido.telefone);
  return { rota, phone: telefone ? `55${telefone.nacional}` : null };
}

export async function autorizarAvisoInicioRota(job: Pick<JobOutboxWhatsapp, "phone" | "inicioRota">): Promise<boolean> {
  if (!job.inicioRota) return false;
  return (await lerDestinatarioAtual(job.inicioRota))?.phone === job.phone;
}

const avisoPendente = "Rota iniciada. O envio do link ao cliente ainda não foi confirmado.";

export async function avisarClienteDaRota({ pedidoId, entregadorId, sessaoGpsId }: InicioRota & { sessaoGpsId: string }) {
  if (process.env.VERCEL_ENV === "preview") return avisoPendente;
  try {
    const atual = await lerDestinatarioAtual({ pedidoId, entregadorId });
    if (!atual || atual.rota.sessaoId !== sessaoGpsId) return avisoPendente;
    if (!atual.phone) return "Rota iniciada. O pedido não tem WhatsApp válido para receber o rastreio.";
    const acesso = emitirAcessoGpsPedido(pedidoId, entregadorId);
    if (!acesso) return "Rota iniciada. Não foi possível gerar o link do cliente.";
    const link = `https://chefedapizza.com.br/rastrear/${encodeURIComponent(pedidoId)}#rota=${encodeURIComponent(acesso)}`;
    const { jobId } = await enfileirarMensagemWhatsapp({
      phone: atual.phone, text: `Seu pedido está a caminho! 🛵\nAcompanhe: ${link}`,
      idempotencyKey: `rastreio-inicio:${pedidoId}`, priority: "critica",
      expiresAt: Date.now() + 15 * 60_000, inicioRota: { pedidoId, entregadorId },
    });
    // Nunca use o drain amplo nesta chamada: só a mensagem deste pedido.
    // O worker já existente mantém a recuperação se configurado, sem exigir
    // novo serviço/variável. Em uma instalação sem agenda, retomar reencontra
    // o job durável; em hipótese nenhuma fazemos fallback de envio direto.
    await Promise.all([
      agendarDrenoWhatsapp(),
      processarFilaWhatsapp(executarJobWhatsapp, 1, 1, jobId),
    ]);
    return (await obterJobWhatsapp(jobId))?.state === "delivered" ? undefined : avisoPendente;
  } catch {
    return avisoPendente;
  }
}
