import { redis } from "./redis";

// Causa raiz (2026-12-31): o WhatsApp Business do celular da loja tem uma
// saudação automática própria ("Oi! Bem-vindo... Se demorar aqui, peça pelo
// cardápio"). Ela chega no webhook como fromMe, igual a uma mensagem digitada
// pela atendente. O robô achava que uma pessoa tinha assumido e ficava 2h
// quieto justamente no primeiro "Oi". Aqui se separa automática de humana.

const TTL_ULTIMO_CLIENTE_SEG = 120;
/** Ninguém digita um texto deste tamanho neste intervalo. */
const MIN_CARACTERES_INSTANTANEA = 40;
const MAX_SEGUNDOS_INSTANTANEA = 3;

function chaveUltimoCliente(phone: string): string {
  return `wa:cliente_ts:${phone}`;
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Boas-vindas + link oficial puro (o robô sempre anexa ?c=/?t= no dele). */
export function ehSaudacaoAutomaticaLoja(texto: unknown): boolean {
  if (typeof texto !== "string" || texto.length > 500) return false;
  const t = normalizar(texto);
  return /\bbem[- ]?vind[oa]s?\b/.test(t) && /chefedapizza\.com\.br\/cardapio(?![?\w-])/.test(t);
}

/** `messageTimestamp` da Evolution em segundos (número, string ou Long). */
export function segundosDaMensagem(valor: unknown): number | null {
  const bruto = valor && typeof valor === "object" ? (valor as { low?: unknown }).low : valor;
  const n = Number(bruto);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function marcarMensagemDoCliente(phone: string, timestamp: unknown): Promise<void> {
  const seg = segundosDaMensagem(timestamp);
  if (seg === null) return;
  await redis.set(chaveUltimoCliente(phone), seg, { ex: TTL_ULTIMO_CLIENTE_SEG }).catch(() => null);
}

export type OrigemFromMe = "automatica-saudacao" | "automatica-instantanea" | "humana";

/**
 * Classifica uma mensagem fromMe. O tempo cobre o dia em que a loja trocar o
 * texto da saudação. Na dúvida devolve "humana": o robô fica quieto.
 */
export async function classificarFromMe(
  phone: string,
  texto: string,
  timestamp: unknown,
  dormir: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<OrigemFromMe> {
  if (ehSaudacaoAutomaticaLoja(texto)) return "automatica-saudacao";
  const seg = segundosDaMensagem(timestamp);
  if (seg === null || texto.trim().length < MIN_CARACTERES_INSTANTANEA) return "humana";
  try {
    // Conversa já com atendente: resposta rápida salva dela continua humana.
    if ((await redis.get(`manual:${phone}`)) === true) return "humana";
    // Os dois webhooks correm em paralelo: dá um instante para o do cliente.
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const cliente = Number(await redis.get(chaveUltimoCliente(phone)));
      if (cliente > 0) {
        const diferenca = seg - cliente;
        return diferenca >= 0 && diferenca <= MAX_SEGUNDOS_INSTANTANEA ? "automatica-instantanea" : "humana";
      }
      if (tentativa < 2) await dormir(500);
    }
  } catch {}
  return "humana";
}
