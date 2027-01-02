import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
const { executar,lerHash,lerChaves }=vi.hoisted(()=>({executar:vi.fn(),lerHash:vi.fn(),lerChaves:vi.fn()}));
vi.mock('@/lib/redis',()=>({redis:{eval:executar,hgetall:lerHash,hkeys:lerChaves}}));
import {lerColaboracoes,registrarContribuicao} from './mapaColaborativoStore';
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


describe('leitura do indicador contribuições no mapa',()=>{
  const agora=new Date('2026-12-10T02:59:00.000Z'); // 09/12 no Maranhão
  const prefix='mapa-colab:{v2}:';
  const rua=JSON.stringify(['Tucum',109,190,'Rua de Exemplo']);
  beforeEach(()=>{lerHash.mockReset().mockResolvedValue(null);lerChaves.mockReset().mockResolvedValue([])});

  it('agrega somente os 30 dias locais, mesmo antes do mínimo de exibição no mapa',async()=>{
    lerHash.mockResolvedValueOnce({[rua]:'1'}).mockResolvedValueOnce({[rua]:1});
    const dados=await lerColaboracoes(agora);
    expect(lerHash).toHaveBeenCalledTimes(30);
    expect(lerHash.mock.calls[0]).toEqual([prefix+'2026-12-09:nomes']);
    expect(lerHash.mock.calls[29]).toEqual([prefix+'2026-11-10:nomes']);
    expect(dados).toMatchObject({recebidos:2,totalGrupos:0,areas:[]});
  });

  it('respeita confirmados e ignorados quando o Redis devolve a chave já aberta em lista',async()=>{
    const outra=JSON.stringify(['Centro',300,300,'Rua Ignorada']);
    lerHash.mockResolvedValueOnce({[rua]:3,[outra]:3});
    lerChaves.mockResolvedValueOnce([JSON.parse(rua)]).mockResolvedValueOnce([JSON.parse(outra)]);
    const dados=await lerColaboracoes(agora);
    expect(dados.itens.map(i=>[i.rua,i.aprovado])).toEqual([['Rua de Exemplo',true]]);
  });

  it('não confunde a contagem recebida com trechos ignorados ou aprovados em outro período',async()=>{
    const anterior=JSON.stringify(['Tucum',140,150,'Rua Anterior']);
    lerHash.mockResolvedValueOnce({[rua]:3});
    lerChaves.mockResolvedValueOnce([anterior]).mockResolvedValueOnce([rua]);
    const dados=await lerColaboracoes(agora);
    expect(dados.recebidos).toBe(3);
    expect(dados.confirmados).toBe(1);
    expect(dados.itens.map(i=>i.rua)).toEqual(['Rua Anterior']);
  });

  it('zero só significa consulta bem-sucedida sem contribuições; erro não vira zero',async()=>{
    expect((await lerColaboracoes(agora)).recebidos).toBe(0);
    lerHash.mockRejectedValueOnce(Error('sem conexão'));
    await expect(lerColaboracoes(agora)).rejects.toThrow('sem conexão');
  });

  it.each([NaN, -1, 0, '', 'erro', true, {}, 2.5, 451])('recusa contagem inválida %j',async(valor)=>{
    lerHash.mockResolvedValueOnce({[rua]:valor});
    await expect(lerColaboracoes(agora)).rejects.toThrow('Contador do mapa indisponível');
  });
});
