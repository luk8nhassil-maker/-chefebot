import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { NextRequest } from 'next/server';
const { registrarContribuicao }=vi.hoisted(()=>({registrarContribuicao:vi.fn().mockResolvedValue(1)}));
vi.mock('@/lib/mapaColaborativoStore',()=>({registrarContribuicao}));
import { criarComprovanteMapa } from '@/lib/mapaColaborativoToken';
import { POST } from './route';

const colaborador='94a83139-b181-40d5-bf4c-17adc02eb818';
const segredo='chave-de-teste-somente-local-nao-e-da-loja';
function request(p:Record<string,unknown>,origin='https://chefedapizza.com.br'){
  return new NextRequest('https://chefedapizza.com.br/api/mapa-colaborativo',{method:'POST',headers:{host:'chefedapizza.com.br',origin,'Content-Type':'application/json'},body:JSON.stringify({colaborador,...p})});
}
const token=()=>criarComprovanteMapa({bairro:'Tucum',x:52,y:47},segredo);
beforeEach(()=>{vi.stubEnv('AUTH_SECRET',segredo);vi.stubEnv('CHEFEBOT_MAPA_COLABORATIVO','1');registrarContribuicao.mockClear();});
afterEach(()=>vi.unstubAllEnvs());
describe('recebimento opcional de sugestões de nome',()=>{
  it('vem desligado e não escreve',async()=>{
    vi.stubEnv('CHEFEBOT_MAPA_COLABORATIVO','0');
    expect((await POST(request({comprovante:token(),rua:'Rua de Exemplo'}))).status).toBe(404);
    expect(registrarContribuicao).not.toHaveBeenCalled();
  });
  it('recusa coordenada adicional, número de casa e token não assinado',async()=>{
    for(const p of [{comprovante:token(),rua:'Rua de Exemplo',lat:-4.2},{comprovante:token(),rua:'Rua de Exemplo 24'},{comprovante:'falso',rua:'Rua de Exemplo'}]){
      expect((await POST(request(p))).status).toBe(400);
    }
    expect(registrarContribuicao).not.toHaveBeenCalled();
  });
  it('recusa origem de fora',async()=>expect((await POST(request({comprovante:token(),rua:'Rua de Exemplo'},'https://example.com'))).status).toBe(403));
  it('entrega somente região aproximada e nome normalizado ao contador',async()=>{
    expect((await POST(request({comprovante:token(),rua:'RUA DE EXEMPLO'}))).status).toBe(204);
    expect(registrarContribuicao).toHaveBeenCalledOnce();
    const [zona,nome,navegador]=registrarContribuicao.mock.calls[0];
    expect(navegador).toBe(colaborador);
    expect(zona).toMatchObject({bairro:'Tucum',x:52,y:47});
    expect(Object.keys(zona).sort()).toEqual(['bairro','id','inicio','x','y']);
    expect(nome).toBe('Rua de Exemplo');
  });
});
