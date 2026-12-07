import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const {cookies,verify,ler}=vi.hoisted(()=>({cookies:vi.fn(),verify:vi.fn(),ler:vi.fn()}))
vi.mock('next/headers',()=>({cookies}))
vi.mock('next/navigation',()=>({notFound:()=>{throw Error('NOT_FOUND')},redirect:()=>{throw Error('LOGIN')}}))
vi.mock('@/lib/auth',()=>({verifyToken:verify}))
vi.mock('@/lib/devResumoCustos',()=>({lerResumoCustos:ler}))
import CustosDev from './page'
beforeEach(()=>{
  vi.resetAllMocks()
  vi.stubEnv('AUTH_SECRET','segredo-exclusivo-e-ficticio-para-teste')
  cookies.mockResolvedValue({get:()=>({value:'sessao-ficticia'})})
})
describe('Painel de custos do ChefeBot',()=>{
  it('nega sem segredo e não consulta o armazenamento',async()=>{
    vi.stubEnv('AUTH_SECRET','')
    await expect(CustosDev()).rejects.toThrow('NOT_FOUND')
    expect(ler).not.toHaveBeenCalled()
  })
  it('nega visitante e admin sem consultar o armazenamento',async()=>{
    verify.mockResolvedValueOnce(null).mockResolvedValueOnce({role:'admin'})
    await expect(CustosDev()).rejects.toThrow('LOGIN')
    await expect(CustosDev()).rejects.toThrow('LOGIN')
    expect(ler).not.toHaveBeenCalled()
  })
  it('mostra ao Dev duas fontes separadas sem informar um total indevido',async()=>{
    verify.mockResolvedValue({role:'dev'})
    ler.mockResolvedValue({
      versao:1,consultadoEm:'2026-12-06T09:00:00Z',
      vercel:{inicio:'2026-12-01T00:00:00Z',fim:'2026-12-05T08:00:00Z',totais:[{moeda:'USD',centavos:600}]},
      upstash:{inicio:'2026-12-01T00:00:00Z',fim:'2027-01-01T00:00:00Z',atualizadoEm:'2026-12-06T08:00:00Z',centavosUsd:250}
    })
    const html=renderToStaticMarkup(React.createElement(React.Fragment,null,await CustosDev()))
    expect(html).toContain('6,00')
    expect(html).toContain('2,50')
    expect(html).not.toContain('8,50')
    expect(html).not.toContain('Railway')
    expect(html).toContain('Gasto informado')
    expect(html).toContain('Estimativa do mês')
    expect(html).toContain('Fatura fechada')
    expect(html).toContain('06/12/2026, 06:00')
  })
  it('não mostra zero quando a consulta está indisponível', async () => {
    verify.mockResolvedValue({role:'dev'})
    ler.mockResolvedValue(null)
    const html=renderToStaticMarkup(await CustosDev())
    expect(html).toContain('Nenhuma consulta recente disponível')
    expect(html.match(/Sem dados recentes/g)).toHaveLength(2)
    expect(html).not.toContain('0,00')
  })
})
