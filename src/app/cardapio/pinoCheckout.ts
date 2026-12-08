type Endereco = { bairro: string; rua: string; numero: string; referencia: string };
export type PinoCheckout = { lat: number; lng: number; bairro: string; ruaSugerida: string; medidoEm: number } &
  ({ origem?: "gps"; precisao: number } | { origem: "mapa" });
export type PinoConfirmadoCheckout = PinoCheckout & { endereco: string };
const validadeMs = 10 * 60_000;
const chaveEndereco = (e: Endereco) => JSON.stringify([e.bairro, e.rua, e.numero, e.referencia].map(v => v.trim()));
const recente = (p: PinoCheckout, agora: number) => Number.isFinite(p.medidoEm) && p.medidoEm <= agora && agora - p.medidoEm <= validadeMs;

export function criarConfirmacaoPinoCheckout(pino: PinoCheckout | null, endereco: Endereco, agora: number, aceitarCorrecaoRua = false): PinoConfirmadoCheckout | null {
  if (!pino || !recente(pino, agora) || ![pino.lat, pino.lng].every(Number.isFinite) ||
      (pino.origem !== "mapa" && (!Number.isFinite(pino.precisao) || pino.precisao <= 0 || pino.precisao > 35)) ||
      (!endereco.bairro.trim() || (pino.bairro !== endereco.bairro.trim() && !(aceitarCorrecaoRua && !pino.bairro))) ||
      (!aceitarCorrecaoRua && pino.origem !== "mapa" && pino.ruaSugerida && pino.ruaSugerida !== endereco.rua.trim())) return null;
  return { ...pino, bairro: endereco.bairro.trim(), endereco: chaveEndereco(endereco) };
}

export async function salvarPinoDoCheckout(pino: PinoConfirmadoCheckout, endereco: Endereco, pedido: { id: unknown; token: unknown }, agora: number): Promise<boolean> {
  if (!recente(pino, agora) || pino.endereco !== chaveEndereco(endereco) ||
      typeof pedido.id !== "string" || !pedido.id || typeof pedido.token !== "string" || !pedido.token) return false;
  const c = new AbortController();
  const timeout = setTimeout(() => c.abort(), 2800);
  try {
    const r = await fetch(`/api/destino-entrega?pedidoId=${encodeURIComponent(pedido.id)}`, {
      method: "POST", signal: c.signal, cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Chefe-Pedido": pedido.token },
      body: JSON.stringify({ lat: pino.lat, lng: pino.lng, ...(pino.origem === "mapa" ? { origem: "mapa" } : { precisao: pino.precisao }), confirmado: true }),
    });
    return r.ok && (await r.json()).confirmado === true;
  } catch { return false; }
  finally { clearTimeout(timeout); }
}
