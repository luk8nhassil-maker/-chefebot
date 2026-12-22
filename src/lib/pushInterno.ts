import { createHmac, timingSafeEqual } from "node:crypto";
import { obterAuthSecret } from "./authSecret";

// Prova de origem interna para POST /api/push {action:"notify"}.
// As próprias rotas do servidor (WhatsApp e pedido do site) avisam a equipe
// por push; um visitante qualquer não pode mais disparar notificações com
// texto arbitrário para os aparelhos da loja.
export const CABECALHO_PUSH_INTERNO = "x-chefebot-push-interno";

function assinatura(): string {
  return createHmac("sha256", obterAuthSecret()).update("chefebot:push:notify:v1").digest("hex");
}

export function cabecalhoPushInterno(): Record<string, string> {
  try {
    return { [CABECALHO_PUSH_INTERNO]: assinatura() };
  } catch {
    return {};
  }
}

export function pushInternoValido(recebido: string | null): boolean {
  if (!recebido) return false;
  let esperado: string;
  try { esperado = assinatura(); } catch { return false; }
  const a = Buffer.from(esperado);
  const b = Buffer.from(recebido);
  return a.length === b.length && timingSafeEqual(a, b);
}
