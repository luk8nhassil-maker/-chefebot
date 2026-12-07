import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { redis } from "@/lib/redis";
import { mutarPedidos } from "@/lib/pedidosConcorrencia";
import { ehPedidoSalaoParaInicioAutomatico } from "@/lib/salaoCozinhaAutomatica";
import { edicaoOficialSalaoHabilitada } from "@/lib/salaoAmbiente";
import { enviarTextoWhatsApp } from "@/lib/whatsappMensagem";

async function checkAuth(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value ?? null;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload || !["atendente", "admin"].includes(payload.role as string)) return null;
  return payload;
}

type Pedido = {
  id: string;
  cliente: string;
  telefone: string;
  itens: string[];
  total: number;
  status: "novo" | "em_preparo" | "saiu_entrega" | "entregue" | "cancelado";
  horario: string;
  endereco: string;
  escalonado?: boolean;
  tipoEntrega?: string;
  pagamento?: string;
  cancelamentoSolicitado?: boolean;
  observacao?: string;
};

async function enviarMensagem(phone: string, message: string) {
  try {
    await enviarTextoWhatsApp(phone, message, { prioridade: "critica", maxAttempts: 1 });
  } catch (err) {
    console.error("[ChefeBot] Erro ao enviar mensagem de encerramento:", err);
  }
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req);
  if (!auth) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });

  const { phone } = await req.json();
  if (!phone) return NextResponse.json({ ok: false }, { status: 400 });

  // Fecha o card urgente no painel e devolve o pedido para o fluxo normal
  // (cozinha), protegido pelo lock GLOBAL de "pedidos" (ver
  // src/lib/pedidosConcorrencia.ts).
  const bloqueouSalao = await mutarPedidos<Pedido, boolean>((pedidosFrescos) => {
    let comandaAguardando = false;
    let mudouOutroPedido = false;
    const pedidos = pedidosFrescos.map(p => {
      if (p.telefone !== phone || p.escalonado !== true || p.status !== "novo") return p;
      if (edicaoOficialSalaoHabilitada() && ehPedidoSalaoParaInicioAutomatico(p)) {
        comandaAguardando = true;
        return p;
      }
      mudouOutroPedido = true;
      return { ...p, escalonado: false, status: "em_preparo" as const };
    });
    return comandaAguardando && !mudouOutroPedido
      ? { persistir: false, resultado: true }
      : { persistir: true, pedidos, resultado: false };
  });
  if (bloqueouSalao) {
    return NextResponse.json({ ok: false, code: "salao_aguarda_aceite",
      error: "A comanda aguarda confirmação no painel de pedidos." }, { status: 409 });
  }

  // Limpa tudo relacionado ao cliente — sessão, manual, resolvendo
  await redis.del(`session:${phone}`);
  await redis.del(`manual:${phone}`);
  await redis.del(`resolvendo:${phone}`);

  // Envia mensagem de encerramento humanizada (o pedido continua, só o atendimento foi resolvido)
  await enviarMensagem(
    phone,
    `Fico feliz em ter ajudado! 😊\n\nSeu pedido já está sendo preparado com carinho. Qualquer coisa é só chamar! 🍕`
  );

  return NextResponse.json({ ok: true });
}
