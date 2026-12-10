// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DevPanorama from './DevPanorama'
import type { DadosPanorama } from './carregarPanorama'

const { refresh } = vi.hoisted(() => ({ refresh:vi.fn() }))
vi.mock('next/navigation', () => ({useRouter:()=>({refresh})}))
afterEach(() => { cleanup(); refresh.mockClear() })

const dados:DadosPanorama={
  erro:false, atualizadoEm:null,
  gps:{ativo:true,visitas:18,tentaram:12,confirmaram:9,serie:[]},
  mapa:{ativo:true,disponivel:true,recebidos:4,emRevisao:1,confirmados:0,cobertura:null,marcas:[]},
}
const nomes=['Visitas no endereço','Tentaram usar o GPS','Confirmaram pelo GPS','Contribuições no mapa']
const card=(i:number)=>within(screen.getByRole('heading',{name:nomes[i]}).closest('article')!)

describe('Indicadores da Visão Geral',()=>{
  it('mostra a contagem correspondente e o período de cada um dos quatro cards',()=>{
    render(<DevPanorama dados={dados}/>)
    ;['18','12','9','4'].forEach((valor,i)=>{
      expect(card(i).getByText(valor)).toBeTruthy()
      expect(card(i).getByText(i===3?/Últimos 30 dias/:/Últimos 7 dias/)).toBeTruthy()
    })
  })
  it('distingue zero real de erro, sem apagar dados da outra fonte, e oferece nova tentativa',()=>{
    render(<DevPanorama dados={{...dados,erro:true,gps:{...dados.gps,visitas:null,tentaram:null,confirmaram:null},mapa:{...dados.mapa,recebidos:0}}}/>)
    for(let i=0;i<3;i++){
      expect(card(i).getByText('—')).toBeTruthy()
      expect(card(i).getByText('Dados indisponíveis')).toBeTruthy()
    }
    expect(card(3).getByText('0')).toBeTruthy()
    fireEvent.click(screen.getByRole('button',{name:'Tentar de novo'}))
    expect(refresh).toHaveBeenCalledOnce()
  })
  it('avisa quando a coleta foi desligada, sem mostrar números fictícios',()=>{
    render(<DevPanorama dados={{...dados,gps:{...dados.gps,ativo:false,visitas:null,tentaram:null,confirmaram:null},mapa:{...dados.mapa,ativo:false,disponivel:false,recebidos:null}}}/>)
    for(let i=0;i<4;i++){
      expect(card(i).getByText('Coleta desativada')).toBeTruthy()
      expect(card(i).getByText('—')).toBeTruthy()
    }
  })
  it('mostra visitas sem tentativas e não perde um dia zerado no gráfico',()=>{
    render(<DevPanorama dados={{...dados,gps:{...dados.gps,visitas:18,tentaram:0,confirmaram:0,serie:[
      {dia:'2026-12-08',visitas:8,tentaram:0,confirmaram:0},
      {dia:'2026-12-09',visitas:0,tentaram:0,confirmaram:0},
      {dia:'2026-12-10',visitas:10,tentaram:0,confirmaram:0},
    ]}}}/>)
    expect(screen.getByRole('group',{name:/Uso do GPS por dia/})).toBeTruthy()
    expect(screen.getByText('09/12: 0 visitas, 0 tentaram, 0 confirmaram')).toBeTruthy()
    expect(card(0).getByText('18')).toBeTruthy()
    expect(card(1).getByText('0')).toBeTruthy()
    expect(card(2).getByText('0')).toBeTruthy()
  })
  it('não esconde pendências num ponto misto e abre direto a fila real',()=>{
    render(<DevPanorama dados={{...dados,mapa:{...dados.mapa,marcas:[{x:240,y:390,total:7,pendentes:1,confirmados:1}]}}}/>)
    fireEvent.click(screen.getByRole('button',{name:'7 contribuições, Confirmado e a revisar'}))
    expect(screen.getByText('1 para revisar · 1 confirmadas')).toBeTruthy()
    expect(screen.getByRole('link',{name:'Revisar sugestões'}).getAttribute('href')).toBe('/dev/analytics/mapa-colaborativo#revisar-nomes')
  })
})
