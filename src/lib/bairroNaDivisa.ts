import { inferAddress, inside, margin } from "@/lib/delivery-local-fixtures/geo.mjs";

type Ponto = { lat: number; lon: number; accuracy?: number };
type Area = { bairro: string; points: { lat: number; lon: number }[] };
type Achado = { edge?: boolean; district?: string; street?: string; zone?: boolean } | null;

// Uma rua costuma ser a própria divisa: a casa fica a poucos metros da linha.
const LADO_DA_RUA_M = 12;

/**
 * Igual a `inferAddress`, mas resolve a divisa quando o CLIENTE pôs o pino no
 * mapa: vale o bairro onde o pino está (ou o mais perto, até 12 m da linha).
 * Leitura de GPS na divisa continua sem resposta, porque o erro do aparelho
 * pode trocar o lado. Checkout, pedido e destino usam esta mesma função, para
 * a taxa nunca sair de um bairro diferente do que o cliente viu.
 */
export function inferirPontoEntrega(
  p: Ponto, mapa: unknown, areas: readonly Area[], conhecido: (nome: string) => boolean, origem: unknown,
): Achado {
  const achado = inferAddress(p, mapa, areas, conhecido) as Achado;
  if (!achado?.edge || origem !== "mapa") return achado;
  const validas = areas.filter(a => Array.isArray(a.points) && a.points.length >= 3);
  const dentro = validas.filter(a => inside(p, a.points));
  // Contornos sobrepostos: não há como saber a taxa certa.
  if (dentro.length > 1) return achado;
  const dona = dentro[0] ?? validas
    .map(area => ({ area, distancia: margin(p, area.points) as number }))
    .filter(x => x.distancia <= LADO_DA_RUA_M)
    .sort((a, b) => a.distancia - b.distancia)[0]?.area;
  if (!dona) return achado;
  const rua = inferAddress(p, mapa, [], conhecido) as Achado;
  return { district: dona.bairro, street: rua?.district === dona.bairro ? rua.street ?? "" : "", zone: true };
}
