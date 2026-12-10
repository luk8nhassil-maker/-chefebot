import { randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import mapa from '@/lib/delivery-local-fixtures/mapa-teste.json';
import { POST as localizar } from '../localizacao-endereco/route';
import { POST as enviar } from './route';
import { lerColaboracoes, idRevisaoMapa, revisarContribuicao } from '@/lib/mapaColaborativoStore';

const { hashes, navegadores } = vi.hoisted(() => ({
  hashes: new Map<string, Map<string, number>>(), navegadores: new Set<string>()
}));
vi.mock('@/lib/editorAreasMapaPublicacao.server', () => ({
  lerMapaEntregaPublicado: async () => ({ versao: mapa.revision, areas: mapa.areas }),
}));
vi.mock('@/lib/menu.server', () => ({
  getMENUDinamico: async () => ({ neighborhoods: [{ name: 'Tucum', fee: 4 }] }),
}));
vi.mock('@/lib/redis', () => {
  function hash(k: string) {
    if (!hashes.has(k)) hashes.set(k, new Map());
    return hashes.get(k)!;
  }
  return { redis: {
    hgetall: async (k: string) => hashes.has(k) ? Object.fromEntries(hash(k)) : null,
    hkeys: async (k: string) => [...hash(k).keys()],
    eval: async (_script: string, keys: string[], args: Array<string | number>) => {
      if (keys.length === 2) {
        if (args.some(k => hash(keys[1]).has(String(k)))) return 0;
        for (const k of args) hash(keys[0]).set(String(k), 1);
        return 1;
      }
      const [visitas, nomes, navegador] = keys;
      const [visita, nome, limite] = args;
      if (hash(visitas).has(String(visita)) || navegadores.has(navegador)) return 1;
      if (hash(visitas).size >= Number(limite)) return 0;
      navegadores.add(navegador);
      hash(visitas).set(String(visita), 1);
      hash(nomes).set(String(nome), (hash(nomes).get(String(nome)) ?? 0) + 1);
      return 1;
    },
  } };
});

function post(rota: string, payload: object) {
  const origin = 'http://127.0.0.1:3000';
  return new NextRequest(origin + '/api/' + rota, {
    method: 'POST', headers: { host: '127.0.0.1:3000', origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
afterEach(() => { vi.unstubAllEnvs(); hashes.clear(); navegadores.clear(); });

it('leva GPS de teste ao total, mapa e revisão sem repetir uma contribuição', async () => {
  vi.stubEnv('CHEFEBOT_ENDERECO_GPS', '1');
  vi.stubEnv('CHEFEBOT_MAPA_COLABORATIVO', '1');
  vi.stubEnv('AUTH_SECRET', 'segredo-apenas-do-teste-integrado-do-mapa');
  const ponto = { lat: -4.217051, lon: -44.45354 };
  async function comprovante(origem: 'gps' | 'mapa') {
    const res = await localizar(post('localizacao-endereco', { ...ponto, origem, ...(origem === "gps" ? { accuracy: 8 } : {}) }));
    expect(res.status).toBe(200);
    const dados = await res.json();
    expect(dados.bairro).toBe('Tucum');
    return dados.mapaColaborativo;
  }
  expect(await comprovante('mapa')).toBeUndefined();
  const primeiro = await comprovante('gps');
  expect(primeiro).toEqual(expect.any(String));
  expect(await lerColaboracoes()).toMatchObject({ recebidos: 0, areas: [], itens: [] });
  const rua = 'Rua de Teste';
  async function enviarSugestao(comprovante: string, colaborador: string) {
    return (await enviar(post('mapa-colaborativo', { comprovante, colaborador, rua }))).status;
  }
  const navegador = randomUUID();
  expect(await enviarSugestao(primeiro, navegador)).toBe(204);
  expect(await enviarSugestao(primeiro, randomUUID())).toBe(204);
  expect(await enviarSugestao(await comprovante('gps'), navegador)).toBe(204);
  expect(await lerColaboracoes()).toMatchObject({ recebidos: 1, areas: [], itens: [] });
  for (let i = 0; i < 2; i++) {
    expect(await enviarSugestao(await comprovante('gps'), randomUUID())).toBe(204);
  }
  const dados = await lerColaboracoes();
  expect(dados).toMatchObject({ recebidos: 3, totalGrupos: 1, areas: [{ pendentes: 1, total: 3 }],
    itens: [{ bairro: 'Tucum', rua, total: 3, aprovado: false }] });
  expect(await revisarContribuicao(idRevisaoMapa(dados.itens[0].chave), 'confirmar')).toBe(true);
  expect(await lerColaboracoes()).toMatchObject({ recebidos: 3, confirmados: 1,
    itens: [{ rua, aprovado: true }] });
});
