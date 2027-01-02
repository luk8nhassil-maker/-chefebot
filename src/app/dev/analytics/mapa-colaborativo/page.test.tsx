import { renderToStaticMarkup } from 'react-dom/server'
import { Children, isValidElement, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resumirMapa, chaveContribuicao } from '@/lib/mapaColaborativo'
const { cookies, verify, ativo, ler, gravar, revalidar } = vi.hoisted(() => ({
  cookies:vi.fn(),verify:vi.fn(),ativo:vi.fn(),ler:vi.fn(),gravar:vi.fn(),revalidar:vi.fn(),
}))
vi.mock('next/headers', () => ({cookies}))
vi.mock('next/navigation', () => ({redirect:(url:string)=>{throw Error(url==='/login'?'LOGIN':url)}}))
vi.mock('next/cache', () => ({revalidatePath:revalidar}))
vi.mock('@/lib/auth', () => ({verifyToken:verify}))
vi.mock('@/lib/mapaColaborativoToken', () => ({mapaColaborativoAtivo:ativo}))
vi.mock('@/lib/mapaColaborativoStore', () => ({lerColaboracoes:ler,idRevisaoMapa:vi.fn(),revisarContribuicao:gravar}))
import Mapa from './page'
const abrir=async (demo?:string,revisao?:string)=>renderToStaticMarkup(await Mapa({searchParams:Promise.resolve({demo,revisao})}))
const forms=(no:ReactNode):Array<(dados:FormData)=>Promise<void>>=>Children.toArray(no).flatMap(n=>{
  if(!isValidElement<{children?:ReactNode;action?:(dados:FormData)=>Promise<void>}>(n))return [];
  return n.type==='form'&&n.props.action?[n.props.action]:forms(n.props.children);
});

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
    expect(erro).toContain('Não consegui abrir as sugestões')
    expect(erro).not.toContain('Nenhuma sugestão')
    expect(erro).not.toContain('Nada para conferir')
    ativo.mockReturnValue(false)
    const desligado=await abrir()
    expect(desligado).toContain('As sugestões estão desligadas')
    expect(desligado).not.toContain('Nenhuma sugestão')
    expect(ler).toHaveBeenCalledTimes(1)
  })
  it('mostra vazio somente após leitura bem-sucedida e sem inventar cobertura',async ()=>{
    ler.mockResolvedValue(resumirMapa(new Map(),new Set(),new Set()))
    const html=await abrir()
    expect(html).toContain('Nenhuma sugestão nos últimos 30 dias')
    expect(html).not.toContain('trechos confirmados')
    expect(html).not.toContain('Por bairro')
  })
  it('mostra só trechos revisáveis por bairro e identifica o modo demo',async ()=>{
    const c=chaveContribuicao({bairro:'Tucum',x:500,y:400},'Rua de Exemplo')
    ler.mockResolvedValue(resumirMapa(new Map([[c,3]]),new Set([c]),new Set()))
    const html=await abrir()
    expect(html).toContain('Por bairro')
    expect(html).toContain('Tucum')
    expect(html).toContain('1 de 1 trecho confirmado')
    expect(html).toContain('Nada para conferir agora')
    expect(html).not.toContain('os dados são inventados')
    const demo=await abrir('1')
    expect(demo).toContain('Isto é um exemplo: os dados são inventados.')
    expect(demo).not.toContain('<form')
    expect(ler).toHaveBeenCalledTimes(1)
  })
  it('explica mapa com status mistos e mantém nome pendente acionável na fila',async ()=>{
    const p={bairro:'Tucum',x:500,y:400}
    const a=chaveContribuicao(p,'Rua de Exemplo')
    const b=chaveContribuicao(p,'Rua do Lago')
    ler.mockResolvedValue(resumirMapa(new Map([[a,4],[b,3]]),new Set([a]),new Set()))
    const html=await abrir()
    expect(html).toContain('<title>Confirmado e para conferir: 7 sugestões, 1 nome confirmado, 1 para conferir</title>')
    expect(html).toContain('1 nome de rua para conferir')
    expect(html).toContain('Rua do Lago')
    expect(html).toContain('aria-label="Confirmar Rua do Lago"')
    expect(html).not.toContain('Rua de Exemplo')
  })
  it('mostra recado útil se uma tentativa de revisão não pôde ser salva',async ()=>{
    ler.mockResolvedValue(resumirMapa(new Map(),new Set(),new Set()))
    const html=await abrir(undefined,'indisponivel')
    expect(html).toContain('Não consegui salvar. Veja se o nome ainda está na lista')
  })
  it('distingue sucesso, ação que não salvou e perda de permissão na fila real',async ()=>{
    const c=chaveContribuicao({bairro:'Tucum',x:500,y:400},'Rua de Exemplo')
    ler.mockResolvedValue(resumirMapa(new Map([[c,3]]),new Set(),new Set()))
    const [revisar]=forms(await Mapa({searchParams:Promise.resolve({})}))
    const dados=new FormData()
    dados.set('acao','confirmar')
    dados.set('chave','a'.repeat(64))
    gravar.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await expect(revisar(dados)).rejects.toThrow('?revisao=indisponivel#revisar-nomes')
    await expect(revisar(dados)).rejects.toThrow('?revisao=confirmada#revisar-nomes')
    expect(gravar).toHaveBeenCalledWith('a'.repeat(64),'confirmar')
    expect(revalidar).toHaveBeenCalledTimes(2)
    verify.mockResolvedValue({role:'atendente'})
    await expect(revisar(dados)).rejects.toThrow('LOGIN')
    expect(gravar).toHaveBeenCalledTimes(2)
  })
})
