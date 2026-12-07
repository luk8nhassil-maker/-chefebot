import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resumirMapa, chaveContribuicao } from '@/lib/mapaColaborativo'
const { cookies, verify, ativo, ler } = vi.hoisted(() => ({cookies:vi.fn(),verify:vi.fn(),ativo:vi.fn(),ler:vi.fn()}))
vi.mock('next/headers', () => ({cookies}))
vi.mock('next/navigation', () => ({redirect:()=>{throw Error('LOGIN')}}))
vi.mock('next/cache', () => ({revalidatePath:vi.fn()}))
vi.mock('@/lib/auth', () => ({verifyToken:verify}))
vi.mock('@/lib/mapaColaborativoToken', () => ({mapaColaborativoAtivo:ativo}))
vi.mock('@/lib/mapaColaborativoStore', () => ({lerColaboracoes:ler,idRevisaoMapa:vi.fn(),revisarContribuicao:vi.fn()}))
import Mapa from './page'
const abrir=async (demo?:string)=>renderToStaticMarkup(await Mapa({searchParams:Promise.resolve({demo})}))

beforeEach(()=>{
  vi.resetAllMocks()
  cookies.mockResolvedValue({get:()=>({value:'qa'})})
  verify.mockResolvedValue({role:'dev'})
  ativo.mockReturnValue(true)
})

describe('Mapa no Dev',()=>{
  it('não consulta o mapa para outro cargo', async ()=>{
    verify.mockResolvedValue({role:'atendente'})
    await expect(abrir()).rejects.toThrow('LOGIN')
    expect(ler).not.toHaveBeenCalled()
  })
  it('distingue indisponibilidade de coleta desligada e ambas de zero',async ()=>{
    ler.mockRejectedValueOnce(Error('rede'))
    const erro=await abrir()
    expect(erro).toContain('Dados do mapa indisponíveis')
    expect(erro).not.toContain('0 contribuições')
    ativo.mockReturnValue(false)
    const desligado=await abrir()
    expect(desligado).toContain('Coleta desativada')
    expect(desligado).not.toContain('0 contribuições')
    expect(ler).toHaveBeenCalledTimes(1)
  })
  it('mostra vazio somente após leitura bem-sucedida e sem inventar cobertura',async ()=>{
    ler.mockResolvedValue(resumirMapa(new Map(),new Set(),new Set()))
    const html=await abrir()
    expect(html).toContain('Nenhuma contribuição recebida')
    expect(html).not.toContain('0% dos trechos')
    expect(html).not.toContain('Trechos por bairro')
  })
  it('mostra só trechos revisáveis por bairro e identifica o modo demo',async ()=>{
    const c=chaveContribuicao({bairro:'Tucum',x:500,y:400},'Rua de Exemplo')
    ler.mockResolvedValue(resumirMapa(new Map([[c,3]]),new Set([c]),new Set()))
    const html=await abrir()
    expect(html).toContain('Trechos por bairro')
    expect(html).toContain('Tucum')
    expect(html).toContain('1 de 1 confirmados')
    expect(html).not.toContain('dados fictícios')
    const demo=await abrir('1')
    expect(demo).toContain('Demonstração · dados fictícios')
    expect(ler).toHaveBeenCalledTimes(1)
  })
})
