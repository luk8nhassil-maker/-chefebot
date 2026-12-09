type Endereco = { bairro: string; rua: string; numero: string; referencia: string };
export type PinoCheckout = { lat: number; lng: number; bairro: string; ruaSugerida: string; medidoEm: number } &
  ({ origem?: "gps"; precisao: number } | { origem: "mapa" });
export type PinoConfirmadoCheckout = PinoCheckout & { endereco: string };
const validadeMs = 10 * 60_000;
const validadeRascunhoMs = 2 * 60 * 60_000;
const dentroDaValidade = (medidoEm: number, agora: number, validade: number) =>
  Number.isFinite(medidoEm) && medidoEm <= agora && agora - medidoEm <= validade;
const chaveEndereco = (e: Endereco) => JSON.stringify([e.bairro, e.rua, e.numero, e.referencia].map(v => v.trim()));
const recente = (p: PinoCheckout, agora: number) => dentroDaValidade(p.medidoEm, agora, p.origem === "mapa" ? validadeRascunhoMs : validadeMs);

// É o destino que o cliente já conferiu, não uma leitura ao vivo do GPS.
export function recuperarPinoConfirmadoCheckout(valor: unknown, endereco: Endereco, agora: number): PinoConfirmadoCheckout | null {
  if (!valor || typeof valor !== "object") return null;
  const pino = valor as Partial<PinoConfirmadoCheckout> & { precisao?: unknown };
  if (typeof pino.medidoEm !== "number" || !dentroDaValidade(pino.medidoEm, agora, validadeRascunhoMs) ||
      typeof pino.lat !== "number" || !Number.isFinite(pino.lat) || Math.abs(pino.lat) > 90 ||
      typeof pino.lng !== "number" || !Number.isFinite(pino.lng) || Math.abs(pino.lng) > 180 ||
      pino.bairro !== endereco.bairro.trim() || !pino.bairro || typeof pino.ruaSugerida !== "string" ||
      pino.endereco !== chaveEndereco(endereco) ||
      (pino.origem !== "mapa" && (!(typeof pino.precisao === "number" && pino.precisao > 0 && pino.precisao <= 35) ||
        (pino.origem !== "gps" && pino.origem !== undefined)))) return null;
  return pino as PinoConfirmadoCheckout;
}

export function criarConfirmacaoPinoCheckout(pino: PinoCheckout | null, endereco: Endereco, agora: number, aceitarCorrecaoRua = false): PinoConfirmadoCheckout | null {
  if (!pino || !recente(pino, agora) || ![pino.lat, pino.lng].every(Number.isFinite) ||
      (pino.origem !== "mapa" && (!Number.isFinite(pino.precisao) || pino.precisao <= 0 || pino.precisao > 35)) ||
      (!endereco.bairro.trim() || (pino.bairro !== endereco.bairro.trim() && !(aceitarCorrecaoRua && !pino.bairro))) ||
      (!aceitarCorrecaoRua && pino.origem !== "mapa" && pino.ruaSugerida && pino.ruaSugerida !== endereco.rua.trim())) return null;
  return { ...pino, bairro: endereco.bairro.trim(), endereco: chaveEndereco(endereco) };
}

export async function salvarPinoDoCheckout(pino: PinoConfirmadoCheckout, endereco: Endereco, pedido: { id: unknown; token: unknown }, agora: number): Promise<boolean> {
  if (!recuperarPinoConfirmadoCheckout(pino, endereco, agora) ||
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
