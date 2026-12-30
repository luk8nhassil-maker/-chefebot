import { redis } from "./redis";

// Regra do Lucas (2026-12-30), estado por número do cliente:
// 1. Automático: cliente manda qualquer mensagem -> bot responde com o link.
// 2. Atendente humano respondeu (celular ou painel) -> pausa o link p/ esse número.
// 3. Pedido concluído (entregue) com aviso do sistema no WhatsApp -> volta ao automático.
// Estado durável no Redis, sem TTL: só sai da pausa no passo 3.
export function normalizarTelefoneLink(phone: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  return digits ? "55" + digits : "";
}
function chave(phone: string): string {
  return `link_auto_pausado:${normalizarTelefoneLink(phone)}`;
}
export async function pausarLinkAutomatico(phone: string): Promise<void> {
  if (!normalizarTelefoneLink(phone)) return;
  try { await redis.set(chave(phone), true); } catch {}
}
export async function retomarLinkAutomatico(phone: string): Promise<void> {
  if (!normalizarTelefoneLink(phone)) return;
  try { await redis.del(chave(phone)); } catch {}
}
export async function linkAutomaticoPausado(phone: string): Promise<boolean> {
  if (!normalizarTelefoneLink(phone)) return false;
  try { return !!(await redis.get(chave(phone))); } catch { return false; }
}
// Remove o bloco do link de uma resposta do bot quando pausado.
export function removerLinkCardapio(message: string, link: string): string {
  return message
    .replace(new RegExp(`\\n*Se preferir ver o cardápio digital, é só acessar:\\n${link.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\?[^\\s]*)?`, "g"), "")
    .replace(new RegExp(`\\n*[^\\n]*${link.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\?[^\\s]*)?`, "g"), "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Status real do pedido -> resposta ao cliente (regra Lucas 2026-12-30):
// em_preparo (foi pra cozinha, não entregue): só aviso de preparo, sem link.
// saiu_entrega (não entregue): só aviso a caminho, sem link.
// entregue/cancelado/novo/sem pedido: modo automático (link), respeitada a
// pausa do atendente até a entrega retomar.
export function mensagemPorStatusPedido(status?: string): string | null {
  if (status === "em_preparo") return "Seu pedido está na cozinha sendo preparado. 🍕";
  if (status === "saiu_entrega") return "Seu pedido saiu para entrega. 🛵";
  return null;
}
