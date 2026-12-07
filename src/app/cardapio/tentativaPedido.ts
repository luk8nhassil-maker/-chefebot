// Keep the same opaque ID until the checkout succeeds or the payload changes.
// Only the request digest (not the address or contact) stays in session storage.
export const CHAVE_TENTATIVA = "cf_checkout_tentativa";
export type Tentativa = { id: string; digest: string };

export async function identificarTentativa(
  payload: unknown,
  anterior: Tentativa | null,
  storage: Pick<Storage, "getItem" | "setItem"> | null,
  webCrypto = globalThis.crypto,
): Promise<Tentativa> {
  const serial = JSON.stringify(payload);
  const hash = await webCrypto.subtle.digest("SHA-256", new TextEncoder().encode(serial));
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  if (anterior?.digest === digest) return anterior;
  try {
    const saved = JSON.parse(storage?.getItem(CHAVE_TENTATIVA) ?? "null");
    if (saved?.digest === digest && typeof saved.id === "string" && /^web-checkout-[a-f0-9]{32}$/.test(saved.id)) return { id: saved.id, digest };
  } catch { /* Storage can be unavailable. */ }
  const id = "web-checkout-" + Array.from(webCrypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  const atual = { id, digest };
  try { storage?.setItem(CHAVE_TENTATIVA, JSON.stringify(atual)); } catch { /* In-memory retry still works. */ }
  return atual;
}
