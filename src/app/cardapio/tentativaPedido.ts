import type { MotivoIdentificacao } from "@/lib/identificacaoPremio";

// Keep the same opaque ID until the checkout succeeds or the payload changes.
// Only the request digest (not the address or contact) stays in session storage.
export const CHAVE_TENTATIVA = "cf_checkout_tentativa";
export type Tentativa = { id: string; digest: string; pendente?: boolean };
type StorageTentativa = Pick<Storage, "getItem" | "setItem"> | null;
export class TentativaPendente extends Error {}

export function guardarEstadoTentativa(tentativa: Tentativa, pendente: boolean, storage: StorageTentativa): Tentativa {
  const atual = { ...tentativa, pendente };
  try { storage?.setItem(CHAVE_TENTATIVA, JSON.stringify(atual)); } catch { /* Preservada em memória. */ }
  return atual;
}

export function lerTentativaCheckout(storage: StorageTentativa): Tentativa | null {
  try {
    const salva = JSON.parse(storage?.getItem(CHAVE_TENTATIVA) ?? "null");
    if (!salva || !/^web-checkout-[a-f0-9]{32}$/.test(salva.id) || !/^[a-f0-9]{64}$/.test(salva.digest)) return null;
    return { id: salva.id, digest: salva.digest, ...(salva.pendente === true ? { pendente: true } : {}) };
  } catch { return null; }
}

type RespostaCheckout<Pix> = { ok: true; pedidoId: string; numero: number; total: number; pix?: Pix; statusToken?: string; memoriaEndereco?: { tipo: "conta"|"dispositivo"; ordem:number } }
  | { ok: false; error?: unknown; unresolved?: unknown; code?: unknown; motivo?: MotivoIdentificacao };

export async function enviarCheckout<Pix = unknown>(
  enviar: (url: string, init: RequestInit) => Promise<Response>,
  payload: unknown,
  prazoMs = 12_000,
): Promise<{ resposta: Response; dados: RespostaCheckout<Pix> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), prazoMs);
  try {
    const resposta = await enviar("/api/pedido-app", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: controller.signal,
    });
    const dados = await resposta.json();
    if (!dados || typeof dados !== "object" || Array.isArray(dados) || typeof dados.ok !== "boolean") throw new Error("Resposta de pedido incompleta");
    if (dados.ok && (!resposta.ok || typeof dados.pedidoId !== "string" || !Number.isFinite(dados.numero) || !Number.isFinite(dados.total))) {
      throw new Error("Pedido recebido sem dados completos");
    }
    return { resposta, dados: dados as RespostaCheckout<Pix> };
  } finally { clearTimeout(timer); }
}

export async function identificarTentativa(
  payload: unknown,
  anterior: Tentativa | null,
  storage: Pick<Storage, "getItem" | "setItem"> | null,
  webCrypto = globalThis.crypto,
): Promise<Tentativa> {
  const serial = JSON.stringify(payload);
  const hash = await webCrypto.subtle.digest("SHA-256", new TextEncoder().encode(serial));
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  const previa = anterior ?? lerTentativaCheckout(storage);
  if (previa?.digest === digest) return previa;
  if (previa?.pendente) throw new TentativaPendente("Ainda não sabemos se o pedido anterior entrou. Confira no Atendimento antes de enviar um pedido diferente.");
  const id = "web-checkout-" + Array.from(webCrypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  const atual = { id, digest };
  try { storage?.setItem(CHAVE_TENTATIVA, JSON.stringify(atual)); } catch { /* In-memory retry still works. */ }
  return atual;
}
