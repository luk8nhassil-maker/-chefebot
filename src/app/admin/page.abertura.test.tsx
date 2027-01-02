// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminPage from './page'
import { chaveExpedienteOperacional } from '@/lib/expedienteOperacional'

const {router}=vi.hoisted(() => ({router:{push:vi.fn()}}))
vi.mock('next/navigation', () => ({useRouter:()=>router}))
vi.mock('next/image', () => ({default:()=>null}))
vi.mock('@/components/PanelShell', () => ({default:({children}:{children:React.ReactNode})=>children}))
vi.mock('@/components/TourGuiado', () => ({default:()=>null}))

const pedido={
  id:'qa',cliente:'Teste',telefone:'',itens:[],total:35,status:'entregue',horario:'16:00',
  endereco:'Retirada',expedienteOperacional:chaveExpedienteOperacional(Date.now()),
}
const rotas: Record<string,unknown> = {
  '/api/orders?historico=true':[pedido],
  '/api/whatsapp/state':{instance:{state:'open'}},
  '/api/ranking':[],
  '/api/avaliacoes':{total:0,media:0,ultimas:[]},
  '/api/cardapio?origem=configuracao':{saltyFlavors:[],sweetFlavors:[],bebidas:[],sucos:[],neighborhoods:[],sizes:[{code:'P',label:'Pequena',price:77.5}],borders:[]},
  '/api/configuracoes':{nomePizzaria:'Loja QA',horaAbertura:10,horaFechamento:21,chavePix:''},
  '/api/funcionarios':[],
  '/api/cardapio-imagens':{ativo:true},
  '/api/entregadores':[],
  '/api/admin/integracoes/mercadopago':{config:null},
}
function rede(excecao?:(rota:string)=>Promise<Response>|undefined){
  return vi.fn(async (rota:string, init?:RequestInit)=>{
    if (init?.method && init.method!=='GET') throw Error('A tela tentou escrever durante o teste')
    const outro=excecao?.(rota)
    if(outro)return outro
    if(rota.startsWith('/api/financeiro?mes='))return Response.json({custos:[],status:{fechado:false}})
    if(!(rota in rotas))throw Error('Rota inesperada: '+rota)
    return Response.json(rotas[rota])
  })
}
const aba=(nome:string)=>fireEvent.click(screen.getAllByRole('button',{name:nome})[0])

beforeEach(()=>{
  router.push.mockClear()
  document.cookie='auth-user='+encodeURIComponent(JSON.stringify({name:'QA',role:'admin'}))+'; path=/'
})
afterEach(()=>{
  cleanup()
  document.cookie='auth-user=; Max-Age=0; path=/'
  vi.unstubAllGlobals()
})

describe('Admin abre só o que usa',()=>{
  it('não espera ranking nem outras abas para mostrar vendas; solicita o cardápio só no primeiro acesso',async ()=>{
    let concluirRanking!: (resposta: Response) => void
    const ranking = new Promise<Response>(resolve => { concluirRanking = resolve })
    const fetch=rede(rota=>rota==='/api/ranking'?ranking:undefined)
    vi.stubGlobal('fetch',fetch)
    render(<AdminPage/>)
    expect((await screen.findAllByText(/R\$\s35,00/)).length).toBeGreaterThan(0)
    expect(fetch.mock.calls.map(([rota])=>rota).sort()).toEqual(
      ['/api/avaliacoes','/api/orders?historico=true','/api/ranking','/api/whatsapp/state'].sort(),
    )
    await act(async()=>{ concluirRanking(Response.json([])) })
    aba('Cardápio')
    await waitFor(()=>expect(fetch.mock.calls.filter(([r])=>r==='/api/cardapio?origem=configuracao')).toHaveLength(1))
    expect(await screen.findByDisplayValue('77.5')).toBeTruthy()
    aba('Painel')
    aba('Cardápio')
    expect(fetch.mock.calls.filter(([r])=>r==='/api/cardapio?origem=configuracao')).toHaveLength(1)
  })
  it.each([503,200])('distingue indisponibilidade (HTTP %i) de zero real e recupera sem refazer as outras consultas',async (status)=>{
    let tentativas=0
    const fetch=rede(rota=>rota==='/api/orders?historico=true'?
      Promise.resolve(++tentativas===1?Response.json({error:'fonte indisponível'},{status}):Response.json([])):undefined)
    vi.stubGlobal('fetch',fetch)
    render(<AdminPage/>)
    expect(await screen.findByText(/Dados de vendas indisponíveis/)).toBeTruthy()
    expect(screen.queryByText('Vendido nos pedidos entregues')).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Tentar novamente'}))
    expect(await screen.findByText('Vendido nos pedidos entregues')).toBeTruthy()
    expect(screen.getAllByText(/R\$\s0,00/).length).toBeGreaterThan(0)
    expect(fetch.mock.calls.filter(([r])=>r==='/api/whatsapp/state')).toHaveLength(1)
    expect(tentativas).toBe(2)
  })
  it('conta os pedidos de agora pelas situações reais, mesmo vendo as vendas de ontem',async ()=>{
    const p=(id:string,status:string)=>({...pedido,id,status})
    vi.stubGlobal('fetch',rede(rota=>rota==='/api/orders?historico=true'?Promise.resolve(Response.json([
      p('a','novo'),p('b','novo'),p('c','em_preparo'),p('d','saiu_entrega'),p('e','entregue'),p('f','cancelado'),
    ])):undefined))
    render(<AdminPage/>)
    const conferir=()=>{
      expect(screen.getByText('4 pedidos para cuidar agora')).toBeTruthy()
      expect(['Novos','Em preparo','Na entrega'].map(n=>screen.getByText(n).parentElement?.textContent)).toEqual(['2Novos','1Em preparo','1Na entrega'])
    }
    await screen.findByText('Vendas de hoje')
    conferir()
    fireEvent.click(screen.getByRole('button',{name:'Ontem'}))
    expect(screen.getByText('Vendas de ontem')).toBeTruthy()
    expect(screen.getAllByText(/Nenhum pedido neste período/).length).toBeGreaterThan(0)
    conferir()
  })
  it('mensagem de erro não aparece como sucesso',async ()=>{
    vi.stubGlobal('fetch',rede(rota=>rota==='/api/admin/integracoes/mercadopago'?Promise.resolve(new Response(null,{status:500})):undefined))
    render(<AdminPage/>)
    await screen.findByText('Vendas de hoje')
    aba('Configurações')
    expect((await screen.findByText('Erro ao carregar Mercado Pago.')).style.color).toBe('var(--danger-text)')
  })
  it('não exibe formulário de configuração se falhar e usa os valores reais ao repetir',async ()=>{
    let tentativas=0
    const fetch=rede(rota=>rota==='/api/configuracoes'&&++tentativas===1?Promise.resolve(new Response(null,{status:503})):undefined)
    vi.stubGlobal('fetch',fetch)
    render(<AdminPage/>)
    await screen.findByText('Vendido nos pedidos entregues')
    aba('Configurações')
    expect(await screen.findByText(/Não foi possível carregar os dados desta aba/)).toBeTruthy()
    expect(screen.queryByDisplayValue('Loja QA')).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Tentar novamente'}))
    expect(await screen.findByDisplayValue('Loja QA')).toBeTruthy()
    expect(fetch.mock.calls.filter(([r])=>r==='/api/admin/integracoes/mercadopago')).toHaveLength(1)
    expect(fetch.mock.calls.every(([,opts])=>!opts?.method || opts.method==='GET')).toBe(true)
  })
  it('financeiro mantém entradas e resultado indisponíveis se pedidos falharem',async ()=>{
    const fetch=rede(rota=>rota==='/api/orders?historico=true'?Promise.resolve(new Response(null,{status:503})):undefined)
    vi.stubGlobal('fetch',fetch)
    render(<AdminPage/>)
    await screen.findByText(/Dados de vendas indisponíveis/)
    aba('Financeiro')
    expect(await screen.findByText('Entradas')).toBeTruthy()
    expect(screen.getByText('Entradas').parentElement?.textContent).toBe('Entradas—')
    expect(screen.getByText(/Dados de vendas indisponíveis/)).toBeTruthy()
  })
  it('não consulta dados antes de confirmar um perfil de Admin ou Dev',async ()=>{
    document.cookie='auth-user='+encodeURIComponent(JSON.stringify({name:'QA',role:'atendente'}))+'; path=/'
    const fetch=rede()
    vi.stubGlobal('fetch',fetch)
    render(<AdminPage/>)
    await act(async()=>{})
    expect(router.push).toHaveBeenCalledWith('/login?callbackUrl=/admin')
    expect(fetch).not.toHaveBeenCalled()
  })
})
