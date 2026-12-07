import { createHash } from "node:crypto";

const PREFIXO = "salao-envio-v1-";

export function chaveEnvioPedidoSalao(comandaId: string, rodadaId: string): string {
  return PREFIXO + createHash("sha256").update(JSON.stringify([comandaId, rodadaId])).digest("hex");
}

export function ehChaveEnvioPedidoSalao(valor: unknown): boolean {
  return typeof valor === "string" && valor.startsWith(PREFIXO);
}
