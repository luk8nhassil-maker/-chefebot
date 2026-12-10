import {beforeEach,describe,expect,it,vi} from 'vitest'
import {NextRequest} from 'next/server'
const {get,set}=vi.hoisted(()=>({get:vi.fn(),set:vi.fn()}))
vi.mock('@/lib/redis',()=>({redis:{get,set}}))
vi.mock('@/lib/auth',()=>({verifyToken:async(role:string)=>({role})}))
import {DELETE,GET,PATCH} from './route'

const origem='https://chefedapizza.com.br';
const req=(method:string,role:string,body?:object,origin=origem)=>new NextRequest(origem+'/api/padroes',{
  method,headers:{cookie:`auth-token=${role}`,origin,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),
})
const padrao={original:'sem cebola',interpretado:'retirar cebola',vezes:4,criadoEm:'2026-12-10T00:00:00Z'}
beforeEach(()=>{get.mockReset();set.mockReset().mockResolvedValue('OK')})
describe('Padrões aprendidos',()=>{
  it('carrega no Dev e separa indisponível de vazio',async()=>{
    get.mockResolvedValueOnce({'sem cebola':padrao}).mockResolvedValueOnce(null).mockRejectedValueOnce(Error('rede'))
    expect(await (await GET(req('GET','dev'))).json()).toEqual([padrao]);
    expect(await (await GET(req('GET','dev'))).json()).toEqual([]);
    expect((await GET(req('GET','dev'))).status).toBe(503);
  })
  it('edita com sessão Dev, preservando os usos e confirmando só após gravar',async()=>{
    get.mockResolvedValue({'sem cebola':padrao});
    const resp=await PATCH(req('PATCH','dev',{original:padrao.original,interpretado:'  sem cebola  '}));
    const editado={...padrao,interpretado:'sem cebola'};
    expect(await resp.json()).toEqual({ok:true,padrao:editado});
    expect(set).toHaveBeenCalledWith('padroes_aprendidos',{'sem cebola':editado});
  })
  it('funciona quando o Next vê um endereço interno diferente do navegador',async()=>{
    get.mockResolvedValue({'sem cebola':padrao});
    const interna=new NextRequest('http://localhost:3000/api/padroes',{method:'PATCH',headers:{cookie:'auth-token=dev',origin:origem,host:'chefedapizza.com.br','Content-Type':'application/json'},body:JSON.stringify({original:padrao.original,interpretado:'sem cebola'})});
    expect((await PATCH(interna)).status).toBe(200);
  })
  it('não finge salvar padrão ausente nem amplia exclusão para o Dev',async()=>{
    get.mockResolvedValue(null);
    expect((await PATCH(req('PATCH','dev',{original:'não existe',interpretado:'opção'}))).status).toBe(404);
    expect((await DELETE(req('DELETE','dev',{original:'não existe'}))).status).toBe(401);
    expect((await PATCH(req('PATCH','atendente',{original:'alvo',interpretado:'opção'}))).status).toBe(401);
    expect((await PATCH(req('PATCH','dev',{original:'alvo',interpretado:'opção'},'https://exemplo.invalid'))).status).toBe(403);
    expect(set).not.toHaveBeenCalled();
  })
})
