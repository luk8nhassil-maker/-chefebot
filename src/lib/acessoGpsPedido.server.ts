import { createHmac, timingSafeEqual } from "node:crypto";

const VALIDADE_SEGUNDOS = 6 * 60 * 60;
export const IDADE_MAXIMA_GPS_MS = 30_000;

export type RotaGpsAtiva = {
  pedidoId: string;
  iniciouEm: number;
  sessaoId: string;
  destinoConfirmado?: { lat: number; lng: number; vinculo: string };
};

export function chaveRotaGpsAtiva(entregadorId: string): string {
  return `entregador:rota-gps-ativa:${entregadorId}`;
}

function assinatura(id: string, entregadorId: string, expira: number): string | null {
  const segredo = process.env.AUTH_SECRET?.trim();
  if (!segredo) return null;
  return createHmac("sha256", segredo)
    .update(JSON.stringify(["chefebot-gps-visualizacao-v1", id, entregadorId, expira]))
    .digest("base64url");
}

export function emitirAcessoGpsPedido(id: string, entregadorId: string, agora = Date.now()): string | null {
  const expira = Math.floor(agora / 1000) + VALIDADE_SEGUNDOS;
  const sig = assinatura(id, entregadorId, expira);
  return sig ? `${expira}.${sig}` : null;
}

export function compararAcessosGps(a?: string | null, b?: string | null): boolean {
  if (!a || !b || a.length > 256 || b.length > 256) return false;
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

export function validarAcessoGpsPedido(token: string | null, id: string, entregadorId: string, agora = Date.now()): boolean {
  const m = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  if (!m) return false;
  const expira = Number(m[1]);
  const segundos = Math.floor(agora / 1000);
  return expira > segundos && expira <= segundos + VALIDADE_SEGUNDOS &&
    compararAcessosGps(assinatura(id, entregadorId, expira), m[2]);
}
