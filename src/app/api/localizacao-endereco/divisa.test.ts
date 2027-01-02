import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import mapa from '@/lib/delivery-local-fixtures/mapa-teste.json';
import { verificarGpsCheckout } from '@/lib/gpsCheckoutToken.server';
import { validarPinoAntesDoPix } from '@/lib/pinoCheckoutAntesDoPix.server';
import { POST } from './route';

vi.mock('@/lib/redis', () => ({ redis: {} }));
vi.mock('@/lib/editorAreasMapaPublicacao.server', () => ({ lerMapaEntregaPublicado: async () => ({ versao: 1, areas: mapa.areas }) }));
vi.mock('@/lib/menu.server', () => ({ getMENUDinamico: async () => ({ neighborhoods: mapa.areas.map((a, i) => ({ name: a.bairro, fee: 3 + i })) }) }));
afterEach(() => vi.unstubAllEnvs());

async function conferir(corpo: object) {
  vi.stubEnv('CHEFEBOT_ENDERECO_GPS', '1');
  vi.stubEnv('NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2', '1');
  vi.stubEnv('AUTH_SECRET', 'segredo-apenas-do-teste-da-divisa-do-mapa');
  const origin = 'http://127.0.0.1:3000';
  return (await POST(new NextRequest(origin + '/api/localizacao-endereco', {
    method: 'POST', headers: { host: '127.0.0.1:3000', origin, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  }))).json();
}

it('na divisa, o GPS pede o mapa e o pino vira um bairro que o pedido também aceita', async () => {
  const p = mapa.areas[0].points[0];
  expect(await conferir({ ...p, accuracy: 12 })).toEqual({ status: 'manual', motivo: 'divisa' });
  const r = await conferir({ ...p, origem: 'mapa' });
  const ponto = { lat: p.lat, lng: p.lon };
  expect(verificarGpsCheckout(r.gpsConfirmacao, ponto, r.bairro, Date.now(), 'mapa')).toBe(true);
  expect(validarPinoAntesDoPix({ ...ponto, origem: 'mapa', confirmado: true }, r.bairro)).toEqual(ponto);
});
it('fora da área de entrega continua recusado, com o motivo', async () => {
  expect(await conferir({ lat: -4.16, lon: -44.54, origem: 'mapa' })).toEqual({ status: 'manual', motivo: 'fora' });
  expect(await conferir({ lat: -2.5, lon: -44.3, accuracy: 10 })).toEqual({ status: 'manual', motivo: 'fora' });
});
