import { NextRequest, NextResponse } from "next/server";
import { processMessage, createInitialSession, BotSession } from "@/lib/bot";
import { resolverFallbackInteligente } from "@/lib/fallbackInteligente";
import { redis } from "@/lib/redis";
import { gerarIdPedidoUnico, proximoNumeroPedido } from "@/lib/numeracao";
import { criarPixMetadata, type PixMetadata } from "@/lib/pix";
import { mutarPedidos } from "@/lib/pedidosConcorrencia";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";

type Pedido = {
  id: string;
  numero?: number;
  cliente: string;
  telefone: string;
  itens: string[];
  total: number;
  status: "novo" | "em_preparo" | "saiu_entrega" | "entregue" | "cancelado";
  horario: string;
  endereco: string;
  data?: string;
  pagamento?: string;
  troco?: string;
  pix?: PixMetadata;
  tipoEntrega?: string;
  taxaEntrega?: number;
  bairro?: string;
  observacao?: string;
};

async function salvarPedido(session: BotSession, phone: string) {
  const itens = session.cart.map((item) => {
    const border = item.border && item.border !== "Sem borda" ? ` + ${item.border}` : "";
    const size = item.size ? ` ${item.size}` : "";
    const flavor = item.flavor ? ` ${item.flavor}` : "";
    return `${item.name}${size}${flavor}${border}`;
  });
  const total = session.cart.reduce((sum, item) => sum + item.price, 0) + session.deliveryFee;

  const endereco = session.deliveryType === "delivery"
    ? `${session.address} - ${session.neighborhood}`
    : session.deliveryType === "dine_in"
    ? "Consumo no local"
    : "Retirada na loja";

  const numeroPedido = await proximoNumeroPedido();
  const agora = new Date();
  const pedidoId = await gerarIdPedidoUnico();
  const pix = criarPixMetadata(pedidoId, session.paymentMethod, total);
  const novoPedido: Pedido = {
    id: pedidoId,
    numero: numeroPedido,
    cliente: session.customerName || phone,
    telefone: phone,
    itens,
    total,
    status: "novo",
    horario: agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }),
    data: agora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    endereco,
    ...(session.paymentMethod ? { pagamento: session.paymentMethod } : {}),
    ...(pix ? { pix } : {}),
    ...(session.troco ? { troco: session.troco } : {}),
    ...(session.deliveryType ? { tipoEntrega: session.deliveryType } : {}),
    ...(session.deliveryFee ? { taxaEntrega: session.deliveryFee } : {}),
    ...(session.neighborhood ? { bairro: session.neighborhood } : {}),
    ...(session.observacao ? { observacao: session.observacao } : {}),
  };
  await mutarPedidos<Pedido, void>((pedidosFrescos) => ({
    persistir: true,
    pedidos: [...pedidosFrescos, novoPedido],
    resultado: undefined,
  }));
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { message, session, phone } = body as {
    message: string;
    session: BotSession | null;
    phone: string;
  };

  const currentSession = session ?? createInitialSession();
  const result = processMessage(message, currentSession);

  // Fallback Inteligente Universal: nunca devolve resposta "seca" ao simulador.
  // Só troca o TEXTO de saída — não altera a sessão/carrinho retornados.
  const fb = await resolverFallbackInteligente({
    mensagemAtual: message,
    session: result.session,
    mensagensFallback: result.messages,
    jaEscalou: result.escalar,
  });
  result.messages = fb.messages;

  if (
    currentSession.step === "confirm" &&
    (message.trim() === "1" || message.trim().toLowerCase() === "sim")
  ) {
    // O simulador continua público para conversar, mas só grava na fila REAL
    // de pedidos quando quem simula é da equipe logada. Antes, qualquer
    // visitante podia injetar pedidos (com carrinho/preço vindos do próprio
    // body) direto na cozinha.
    const usuario = await autenticarRequisicao(req);
    if (exigirRole(usuario, ["admin", "dev", "atendente"])) {
      return NextResponse.json({ ...result, pedidoSimulado: true, aviso: "Simulação pública: pedido não enviado à loja." });
    }
    try {
      await salvarPedido(currentSession, phone);
    } catch (err) {
      // gerarIdPedidoUnico nunca devolve um id não reivindicado — se não for
      // possível garantir unicidade, prefere não criar o pedido do simulador
      // a arriscar colidir com um pedido real em criação simultânea.
      console.error("[ChefeBot] Simulador: não foi possível salvar o pedido:", err);
      return NextResponse.json({ ...result, erro: "Não foi possível salvar o pedido agora. Tente novamente." }, { status: 503 });
    }
  }

  return NextResponse.json(result);
}

// Fora do lock global de propósito: é um wipe incondicional (reset do
// simulador para desenvolvimento), não um read-modify-write — não há
// snapshot desatualizado a proteger, o resultado pretendido já é "nada
// sobrevive". Ver auditoria de lost update / ENTREGA para a lista completa
// de escritores fora de escopo e o motivo de cada um.
export async function DELETE(req: NextRequest) {
  // Apaga TODOS os pedidos: só a equipe dev pode chamar (antes era aberto).
  const negado = exigirRole(await autenticarRequisicao(req), ["dev"]);
  if (negado) return negado;
  await redis.del("pedidos");
  return NextResponse.json({ ok: true });
}
