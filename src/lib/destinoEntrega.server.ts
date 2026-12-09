import { createHash } from "node:crypto";
import { pontoNaJanelaEndereco } from "@/lib/bairroPinoDeclarado";
import { toleranciaPontoEntrega } from "./toleranciaPontoEntrega";
import { redis } from "@/lib/redis";
import { pontoNoRecorte, type PontoEntrega } from "@/lib/trajetoEntrega";

export type PedidoDestinoFonte = {
  id: string;
  status?: string;
  tipoEntrega?: string;
  endereco?: string;
  enderecoNumero?: string;
  bairro?: string;
  referencia?: string;
  clienteId?: string;
  telefone?: string;
  revision?: number;
  isArchived?: boolean;
  editStatus?: string;
  editExpiresAt?: string;
};

export const chaveDestinoConfirmado = (id: string) => `destino-gps:pedido:${id}`;
type DestinoGuardado = PontoEntrega & { vinculo: string; validadoNoCheckout?: true };

export function elegivelParaDestino(pedido: PedidoDestinoFonte): boolean {
  return pedido.tipoEntrega === "delivery" && !pedido.isArchived &&
    !!pedido.endereco?.trim() && pedido.endereco !== "Retirada na loja" &&
    pedido.endereco !== "Consumo no local";
}

export function aceitaConfirmarDestino(pedido: PedidoDestinoFonte, agora = Date.now()): boolean {
  return elegivelParaDestino(pedido) && (pedido.status === "novo" || pedido.status === "em_preparo") &&
    !(pedido.editStatus === "editing" && Date.parse(pedido.editExpiresAt ?? "") > agora);
}

// Recuperação não autoriza mudar o endereço ou sobrescrever um pino vigente.
export async function aceitaGravarDestino(pedido: PedidoDestinoFonte): Promise<boolean> {
  if (aceitaConfirmarDestino(pedido)) return true;
  return pedido.status === "saiu_entrega" && elegivelParaDestino(pedido) &&
    !(pedido.editStatus === "editing" && Date.parse(pedido.editExpiresAt ?? "") > Date.now()) &&
    !await lerDestinoConfirmado(pedido);
}

export function marcaEndereco(pedido: PedidoDestinoFonte): string {
  return createHash("sha256").update(JSON.stringify([
    pedido.id, pedido.clienteId ?? null, pedido.telefone ?? null,
    pedido.endereco ?? null, pedido.enderecoNumero ?? null, pedido.bairro ?? null,
    pedido.referencia ?? null, pedido.revision ?? 1,
  ])).digest("hex");
}

export function lerPontoConfirmado(body: unknown, aceitaPonto = pontoNoRecorte): PontoEntrega | null {
  if (!body || typeof body !== "object") return null;
  const { lat, lng, confirmado } = body as Record<string, unknown>;
  if (confirmado !== true || typeof lat !== "number" || typeof lng !== "number" ||
      toleranciaPontoEntrega(body, 45) === null) return null;
  const ponto = { lat, lng };
  return aceitaPonto(ponto) ? ponto : null;
}

export async function gravarDestinoConfirmado(pedido: PedidoDestinoFonte, ponto: PontoEntrega): Promise<void> {
  await redis.set(chaveDestinoConfirmado(pedido.id), { lat: ponto.lat, lng: ponto.lng, vinculo: marcaEndereco(pedido) }, { ex: 21600 });
}

// O pedido ainda não existe: o mesmo hash de vínculo será derivado na leitura.
export async function gravarDestinoAntesDoPix(pedido: PedidoDestinoFonte, ponto: PontoEntrega): Promise<void> {
  const salvo = await redis.set(chaveDestinoConfirmado(pedido.id), {
    lat: ponto.lat, lng: ponto.lng, vinculo: marcaEndereco(pedido), validadoNoCheckout: true,
  }, { ex: 21600 });
  if (salvo !== "OK") throw new Error("pino_checkout_nao_confirmado");
}

async function lerPinoVinculado(pedido: PedidoDestinoFonte): Promise<PontoEntrega | null> {
  if (!elegivelParaDestino(pedido)) return null;
  const salvo = await redis.get<DestinoGuardado>(chaveDestinoConfirmado(pedido.id));
  if (!salvo || salvo.vinculo !== marcaEndereco(pedido) ||
      !(salvo.validadoNoCheckout === true ? pontoNaJanelaEndereco(salvo) : pontoNoRecorte(salvo))) return null;
  return { lat: salvo.lat, lng: salvo.lng };
}

export async function lerDestinoConfirmado(pedido: PedidoDestinoFonte): Promise<PontoEntrega | null> {
  if (!["novo", "em_preparo", "saiu_entrega"].includes(pedido.status ?? "")) return null;
  return lerPinoVinculado(pedido);
}

// A lista do entregador também exibe entregas recém-concluídas para permitir desfazer.
export async function temPinoConfirmadoNaFila(pedido: PedidoDestinoFonte): Promise<boolean> {
  if (pedido.status !== "saiu_entrega" && pedido.status !== "entregue") return false;
  return (await lerPinoVinculado(pedido)) !== null;
}
