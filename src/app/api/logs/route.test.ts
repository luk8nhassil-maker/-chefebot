import {beforeEach,describe,expect,it,vi} from 'vitest'
import {NextRequest} from 'next/server'
const {get,del}=vi.hoisted(()=>({get:vi.fn(),del:vi.fn()}))
vi.mock('@/lib/redis',()=>({redis:{get,del}}))
vi.mock('@/lib/auth',()=>({verifyToken:async(role:string)=>({role})}))
import {DELETE,GET} from './route'
const origem='https://chefedapizza.com.br'
const req=(method:string,role:string,origin=origem)=>new NextRequest(origem+'/api/logs',{method,headers:{cookie:`auth-token=${role}`,origin}})
beforeEach(()=>{get.mockReset();del.mockReset()})
describe('Logs de diagnóstico',()=>{
  it('traz os 50 últimos, separando lista vazia de resposta inválida',async()=>{
    get.mockResolvedValueOnce(Array.from({length:55},(_,i)=>({nivel:'info',mensagem:`Evento ${i}`,data:'2026-12-10T13:00:00Z'})))
      .mockResolvedValueOnce(null).mockResolvedValueOnce([{nivel:'erro'}]);
    const recentes=await (await GET(req('GET','dev'))).json()
    expect(recentes).toHaveLength(50);expect(recentes[0].mensagem).toBe('Evento 54');
    expect(await (await GET(req('GET','dev'))).json()).toEqual([])
    expect((await GET(req('GET','dev'))).status).toBe(503)
  })
  it('não apaga logs sem sessão Dev da mesma origem',async()=>{
    expect((await DELETE(req('DELETE','admin'))).status).toBe(401)
    expect((await DELETE(req('DELETE','dev','https://exemplo.invalid'))).status).toBe(403)
    expect(del).not.toHaveBeenCalled()
  })
})
