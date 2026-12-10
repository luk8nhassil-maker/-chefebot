// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import DevHome from './DevHome'
import type {DadosPanorama} from './carregarPanorama'

vi.mock('next/navigation',()=>({useRouter:()=>({push:vi.fn(),refresh:vi.fn()})}))
const dados:DadosPanorama={gps:{ativo:false,visitas:null,tentaram:null,confirmaram:null,serie:[]},mapa:{ativo:false,disponivel:false,recebidos:null,emRevisao:null,confirmados:null,cobertura:null,marcas:[]},erro:false,atualizadoEm:null}
const padrao={original:'sem cebola',interpretado:'retirar cebola',vezes:4,criadoEm:'2026-12-10T00:00:00Z'}
const logs=[{nivel:'erro',mensagem:'Falha de teste',data:'2026-12-10T03:01:00Z'}]
const fake=vi.fn<typeof fetch>()
const painel=()=>within(screen.getByRole('region',{name:'Padrões e logs'}))
const json=(body:unknown,status=200)=>Response.json(body,{status})
beforeEach(()=>{fake.mockReset();vi.stubGlobal('fetch',fake)})
afterEach(()=>{cleanup();vi.unstubAllGlobals()})

describe('Padrões e logs da Visão Geral',()=>{
  it('uma falha nos padrões não derruba os logs e só repete a leitura que falhou',async()=>{
    let leituras=0
    fake.mockImplementation(async url=>url==='/api/padroes'?(++leituras===1?json({},503):json([padrao])):url==='/api/logs'?json(logs):json([]))
    render(<DevHome dados={dados}/>)
    await painel().findByText('Padrões indisponíveis.')
    fireEvent.click(painel().getByRole('button',{name:'Logs do Sistema'}));expect(await painel().findByText(/Falha de teste/)).toBeTruthy()
    expect(painel().getByText(/10\/12.*00:01/)).toBeTruthy()
    fireEvent.click(painel().getByRole('button',{name:'Padrões aprendidos'}));fireEvent.click(painel().getByRole('button',{name:'Tentar de novo'}))
    expect(await painel().findByText('retirar cebola')).toBeTruthy()
    expect(fake.mock.calls.filter(([url])=>url==='/api/logs')).toHaveLength(1)
  })
  it('não mostra sucesso de edição se a gravação falhar; mantém o texto para tentar de novo',async()=>{
    let edicoes=0
    fake.mockImplementation(async(url,init)=>url==='/api/padroes'?(init?.method==='PATCH'?(++edicoes===1?json({error:'rede'},503):json({ok:true,padrao:{...padrao,interpretado:'sem cebola mesmo'}})):json([padrao])):json([]))
    render(<DevHome dados={dados}/>)
    fireEvent.click(await painel().findByRole('button',{name:'Editar'}))
    fireEvent.change(painel().getByRole('textbox',{name:'Nova interpretação'}),{target:{value:'sem cebola mesmo'}})
    fireEvent.click(painel().getByRole('button',{name:'Salvar'}))
    expect(await painel().findByText(/Não foi possível confirmar que salvou/)).toBeTruthy()
    expect(painel().getByRole('textbox',{name:'Nova interpretação'})).toHaveValue('sem cebola mesmo')
    fireEvent.click(painel().getByRole('button',{name:'Salvar'}))
    expect(await painel().findByText('Padrão salvo!')).toBeTruthy()
    expect(painel().getByText('sem cebola mesmo')).toBeTruthy()
  })
  it('limpa somente com confirmação e não executa ao voltar',async()=>{
    fake.mockImplementation(async(url,init)=>url==='/api/logs'?(init?.method==='DELETE'?json({ok:true}):json(logs)):json([]))
    render(<DevHome dados={dados}/>)
    fireEvent.click(painel().getByRole('button',{name:'Logs do Sistema'}))
    await painel().findByText(/Falha de teste/)
    fireEvent.click(painel().getByRole('button',{name:'Limpar logs'}))
    fireEvent.click(painel().getByRole('button',{name:'Voltar'}))
    expect(fake.mock.calls.every(([,init])=>init?.method!=='DELETE')).toBe(true)
    fireEvent.click(painel().getByRole('button',{name:'Limpar logs'}))
    fireEvent.click(painel().getByRole('button',{name:'Confirmar limpeza'}))
    expect(await painel().findByText('Nenhum log registrado.')).toBeTruthy()
    await waitFor(()=>expect(fake.mock.calls.filter(([,init])=>init?.method==='DELETE')).toHaveLength(1))
  })
})
