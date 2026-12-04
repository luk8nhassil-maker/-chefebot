import "server-only";
import { ErroNfce } from "./config.server";
import type { AmbienteSefaz } from "./modelo";

export const hostPainelLocalNfce = "127.0.0.1:16400";
export const redisLocalNfce = "http://127.0.0.1:16398";
export const pedidoLocalNfceId = "nfce-homologacao-local-001";

export function modoHomologacaoLocal(): boolean {
  return process.env.NFCE_HOMOLOGACAO_LOCAL === "1";
}

export function validarInstalacaoLocal(): void {
  if (!modoHomologacaoLocal()) return;
  if (process.env.NODE_ENV !== "development" || process.env.VERCEL || process.env.VERCEL_ENV ||
      process.env.KV_REST_API_URL !== redisLocalNfce ||
      (process.env.KV_REST_API_TOKEN?.length ?? 0) < 32 ||
      (process.env.AUTH_SECRET?.length ?? 0) < 32)
    throw new ErroNfce("Homologação local requer ambiente de desenvolvimento, sessão isolada e Redis local.", 503);
}

export function podeTransmitirNfce(ambiente: AmbienteSefaz): boolean {
  if (modoHomologacaoLocal()) {
    validarInstalacaoLocal();
    return ambiente === "homologacao";
  }
  return process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview";
}
