import { IDADE_MAXIMA_GPS_MS, type RotaGpsAtiva } from './acessoGpsPedido.server';
import type { LocalizacaoEntregador, PedidoEntregador } from '@/types/entregador';

export function rotaCorresponde(rota: RotaGpsAtiva | null, pedidoId: string): rota is RotaGpsAtiva {
  return rota?.pedidoId === pedidoId && Number.isFinite(rota.iniciouEm) && !!rota.sessaoId;
}

export function coordenadaValida(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function gpsPodeSerExibido(
  fila: PedidoEntregador[] | null, ativa: RotaGpsAtiva | null, loc: LocalizacaoEntregador | null,
  pedidoId: string, entregadorId: string, agora: number,
): loc is LocalizacaoEntregador {
  return Boolean(Array.isArray(fila) && fila.some(p => p.pedidoId === pedidoId && p.status === 'em_rota') &&
    rotaCorresponde(ativa, pedidoId) && loc && loc.entregadorId === entregadorId && loc.pedidoId === pedidoId &&
    coordenadaValida(loc.lat, -90, 90) && coordenadaValida(loc.lng, -180, 180) &&
    Number.isFinite(loc.timestamp) && loc.timestamp >= ativa.iniciouEm && loc.sessaoGpsId === ativa.sessaoId &&
    loc.timestamp <= agora && agora - loc.timestamp < IDADE_MAXIMA_GPS_MS);
}
