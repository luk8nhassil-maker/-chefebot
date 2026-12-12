export type CasaEntrega = {
  bairro: string; rua: string; numero: string; referencia: string;
  lat: number; lng: number;
};

export function numeroCasaPadrao(n:string):string {
  const v=n.trim();
  return ["s/n","sn","semnumero"].includes(v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s/g,"")) ? "S/N" : v;
}
export function mesmaCasa(a:CasaEntrega|null|false,b:CasaEntrega|null):boolean {
  return !!a&&!!b&&a.lat===b.lat&&a.lng===b.lng&&a.bairro===b.bairro&&a.rua===b.rua&&a.numero===b.numero&&a.referencia===b.referencia;
}
const CHAVE = "cf_casa_entrega_v1";

export function validarCasaEntrega(valor: unknown): CasaEntrega | null {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return null;
  const { bairro, rua, numero, referencia, lat, lng } = valor as Record<string, unknown>;
  if (typeof bairro !== "string" || !bairro.trim() || bairro.length > 100 ||
      typeof rua !== "string" || !rua.trim() || rua.length > 160 ||
      typeof numero !== "string" || !numero.trim() || numero.length > 30 ||
      typeof referencia !== "string" || referencia.length > 240 ||
      typeof lat !== "number" || lat < -4.30 || lat > -4.15 || !Number.isFinite(lat) ||
      typeof lng !== "number" || lng < -44.55 || lng > -44.36 || !Number.isFinite(lng)) return null;
  return { bairro: bairro.trim(), rua: rua.trim(), numero: numeroCasaPadrao(numero), referencia: referencia.trim(), lat, lng };
}

export function lerCasaEntrega(storage: Pick<Storage, "getItem">): CasaEntrega | null {
  try { return validarCasaEntrega(JSON.parse(storage.getItem(CHAVE) ?? "null")); } catch { return null; }
}

export function salvarCasaEntrega(storage: Pick<Storage, "setItem">, casa: CasaEntrega): CasaEntrega | null {
  const validada = validarCasaEntrega(casa);
  if (!validada) return null;
  try { storage.setItem(CHAVE, JSON.stringify(validada)); return validada; } catch { return null; }
}

export function removerCasaEntrega(storage: Pick<Storage, "removeItem">): boolean {
  try { storage.removeItem(CHAVE); return true; } catch { return false; }
}
