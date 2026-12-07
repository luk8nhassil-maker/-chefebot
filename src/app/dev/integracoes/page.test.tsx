import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const {cookies,verify,ler}=vi.hoisted(()=>({cookies:vi.fn(),verify:vi.fn(),ler:vi.fn()}))
vi.mock('next/headers',()=>({cookies}))
vi.mock('next/navigation',()=>({notFound:()=>{throw Error('NOT_FOUND')},redirect:()=>{throw Error('LOGIN')}}))
vi.mock('@/lib/auth',()=>({verifyToken:verify}))
vi.mock('@/lib/devResumoCustos',()=>({lerResumoCustos:ler}))
import Integracoes from './page'

beforeEach(()=>{
  vi.resetAllMocks()
  vi.stubEnv('AUTH_SECRET','segredo-exclusivo-para-qa-sem-acesso-real')
  cookies.mockResolvedValue({get:()=>({value:'qa'})})
})
describe('Integrações Dev',()=>{
  it('bloqueia sem segredo válido, sem ler a fonte',async ()=>{
    vi.stubEnv('AUTH_SECRET','')
    await expect(Integracoes()).rejects.toThrow('NOT_FOUND')
    expect(ler).not.toHaveBeenCalled()
  })
  it('não disponibiliza os dados para outros cargos',async ()=>{
    verify.mockResolvedValueOnce(null).mockResolvedValueOnce({role:'admin'}).mockResolvedValueOnce({role:'atendente'})
    for(let i=0;i<3;i++) await expect(Integracoes()).rejects.toThrow('LOGIN')
    expect(ler).not.toHaveBeenCalled()
  })
  it('identifica dados parciais sem afirmar saúde nem divulgar valores',async ()=>{
    verify.mockResolvedValue({role:'dev'})
    ler.mockResolvedValue({consultadoEm:'2026-12-06T09:00:00Z',vercel:{totais:[{moeda:'USD',centavos:7890}]},upstash:null})
    const html=renderToStaticMarkup(await Integracoes())
    expect(html).toContain('Dados recentes recebidos')
    expect(html).toContain('Aguardando dados recentes')
    expect(html).toContain('não confirma que o serviço está funcionando agora')
    expect(html).toContain('06/12/2026, 06:00')
    expect(html).not.toContain('7890')
    expect(html).toContain('href="/dev/custos"')
    expect(html).toContain('href="/dev/whatsapp/monitoramento"')
    expect(html).toContain('href="/dev/redis-status"')
    expect(ler).toHaveBeenCalledTimes(1)
  })
  it('não esconde os atalhos se o resumo estiver fora do ar',async ()=>{
    verify.mockResolvedValue({role:'dev'})
    ler.mockResolvedValue(null)
    const html=renderToStaticMarkup(await Integracoes())
    expect(html.match(/Aguardando dados recentes/g)).toHaveLength(2)
    expect(html).toContain('Nenhuma consulta recente disponível')
    expect(html).toContain('Abrir monitor')
    expect(html).not.toContain('Railway')
  })
})
