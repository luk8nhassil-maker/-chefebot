import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
const { executar }=vi.hoisted(()=>({executar:vi.fn()}));
vi.mock('@/lib/redis',()=>({redis:{eval:executar}}));
import {registrarContribuicao} from './mapaColaborativoStore';
beforeEach(()=>{vi.stubEnv('AUTH_SECRET','segredo-exclusivo-para-teste-local-mais-de-32');executar.mockClear();executar.mockResolvedValue(1);});
afterEach(()=>vi.unstubAllEnvs());
describe('contagem de navegador do mapa colaborativo',()=>{
  it('usa a mesma chave protegida para o mesmo navegador, mesmo em outro ponto',async()=>{
    const navegador='94a83139-b181-40d5-bf4c-17adc02eb818';
    const z={bairro:'Tucum',x:109,y:190,inicio:1796568400000,id:'recibo-1'};
    await registrarContribuicao(z,'Rua de Exemplo',navegador);
    await registrarContribuicao({...z,x:110,id:'recibo-2'},'Rua de Exemplo',navegador);
    const [regra,a,ra]=executar.mock.calls[0];
    const [,b,rb]=executar.mock.calls[1];
    expect(a[2]).toEqual(b[2]);
    expect(a[2]).not.toContain(navegador);
    expect(ra[0]).not.toEqual(rb[0]);
    expect(regra.indexOf("redis.call('EXISTS',KEYS[3])")).toBeLessThan(regra.indexOf("redis.call('HINCRBY'"));
  });
});
