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
  try { await redis.set(chave(phone), true); await redis.del(`link_auto_contador:${normalizarTelefoneLink(phone)}`); } catch {}
}
export async function retomarLinkAutomatico(phone: string): Promise<void> {
  if (!normalizarTelefoneLink(phone)) return;
  try { await redis.del(chave(phone)); await redis.del(`link_auto_contador:${normalizarTelefoneLink(phone)}`); } catch {}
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

// Sequência enquanto a atendente não responde (Lucas 2026-12-30):
// 1ª: saudação + link rápido, sem falar de demanda.
// 2ª: alta demanda, atendente pode demorar, link mais rápido.
// 3ª+: atendente ocupada, link vai direto pra cozinha.
// Contador por número; reseta quando atendente responde ou pedido muda.
export function textoLinkPorEtapa(etapa: number, link: string): string {
  if (etapa <= 1) return `Olá! 😊 Pra fazer seu pedido bem mais rápido, toque no link do cardápio:\n${link}`;
  if (etapa === 2) return `Estamos com muitos pedidos agora e a atendente pode demorar pra responder. Pelo link seu pedido sai mais rápido:\n${link}`;
  return `A atendente ainda está ocupada com os pedidos. Pra não esperar, peça pelo link:\n${link}\nEle vai direto pra cozinha.`;
}
function chaveContador(phone: string): string {
  return `link_auto_contador:${normalizarTelefoneLink(phone)}`;
}
export async function proximaEtapaLink(phone: string): Promise<number> {
  try {
    const r = redis as unknown as { incr?: (k: string) => Promise<number> };
    if (r.incr) return Number(await r.incr(chaveContador(phone))) || 1;
    const atual = Number(await redis.get(chaveContador(phone))) || 0;
    await redis.set(chaveContador(phone), atual + 1);
    return atual + 1;
  } catch { return 1; }
}
export async function resetarEtapaLink(phone: string): Promise<void> {
  try { await redis.del(chaveContador(phone)); } catch {}
}
