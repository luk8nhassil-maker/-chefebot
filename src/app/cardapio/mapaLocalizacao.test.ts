import { describe, expect, it } from 'vitest';
import { viewBoxLocalizacaoEntrega } from './mapaLocalizacao';

describe('mapa do endereço por GPS', () => {
  it('centraliza o ponto do celular sem arredondar para outra rua', () => {
    expect(viewBoxLocalizacaoEntrega(-4.211, -44.451)).toBe('62.00 309.00 270 152');
    const central = viewBoxLocalizacaoEntrega(-4.211, -44.451);
    expect(viewBoxLocalizacaoEntrega(-4.21102, -44.45103)).not.toBe(central);
  });
  it('não inventa localização fora da cidade ou quando faltam coordenadas', () => {
    expect(viewBoxLocalizacaoEntrega(0, 0)).toBeNull();
    expect(viewBoxLocalizacaoEntrega(NaN, -44.451)).toBeNull();
  });
});
