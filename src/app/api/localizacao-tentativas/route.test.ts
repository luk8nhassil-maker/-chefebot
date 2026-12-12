import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const backend=vi.hoisted(()=>({gravar:vi.fn(async()=>true)}));
vi.mock('@/lib/localizacaoTentativasStore.server',()=>({
 medicaoTentativasAtiva:()=>true,criarVisitaTentativas:()=> 'comprovante-de-teste',gravarTentativa:backend.gravar,
}));
import {GET,POST} from './route';

const host='chefedapizza.com.br',url='https://'+host+'/api/localizacao-tentativas';
const post=(data:unknown,origin='https://'+host)=>POST(new NextRequest(url,{method:'POST',headers:{host,origin,'content-type':'application/json'},body:JSON.stringify(data)}));
beforeEach(()=>backend.gravar.mockClear());
afterEach(()=>vi.restoreAllMocks());
describe('coleta das tentativas',()=>{
 it('emite token de visita apenas para a origem e etapa autorizadas',async()=>{
  expect(GET(new NextRequest(url,{headers:{host,'x-chefe-etapa':'localizacao'}})).status).toBe(200);
  expect(GET(new NextRequest(url,{headers:{host,'x-chefe-etapa':'localizacao','sec-fetch-site':'cross-site'}})).status).toBe(403);
  expect(GET(new NextRequest(url,{headers:{host}})).status).toBe(403);
 });
 it('aceita evento de ação mas recusa que o navegador se declare um sucesso',async()=>{
  const medicao={visita:'token',tentativa:1};
  expect((await post({evento:'gps_clique',medicao})).status).toBe(204);
  expect((await post({evento:'gps_validado',medicao})).status).toBe(400);
  expect((await post({evento:'mapa_validado_arrastando',medicao})).status).toBe(400);
  expect((await post({evento:'gps_clique',medicao},'https://outro.test')).status).toBe(403);
  expect((await post({evento:'gps_clique',medicao,nome:'x'.repeat(500)})).status).toBe(413);
  expect(backend.gravar).toHaveBeenCalledTimes(1);
 });
});
