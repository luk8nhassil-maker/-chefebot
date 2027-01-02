import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buscarFerramentasDev, gruposDisponiveisDev, navegacaoDev } from './devModulos'

describe('Atalhos de Ferramentas',()=>{
  it('não mostra atalhos de prévia na loja, mas mantém ranking real e ambiente de teste',()=>{
    const links=gruposDisponiveisDev().flatMap(g=>g.itens.map(i=>i.href))
    expect(links).toContain('/dev/ranking3')
    expect(links).not.toContain('/dev/ranking3-preview')
    expect(buscarFerramentasDev('ranking 3').map(i=>i.href)).not.toContain('/dev/ranking3-preview')
    expect(buscarFerramentasDev('ranking 3 previa',true).map(i=>i.href)).toContain('/dev/ranking3-preview')
    expect(buscarFerramentasDev('prévia',true).map(i=>i.href)).toContain('/dev/ranking3-preview')
  })
  it('a busca da Visão Geral encontra ferramentas que já existem no menu lateral',()=>{
    expect(buscarFerramentasDev(' custos de infraestrutura ').map(i=>i.href)).toContain('/dev/custos')
    expect(buscarFerramentasDev('simulacao').map(i=>i.href)).toContain('/dev/integracoes/mirofish')
    expect(buscarFerramentasDev('opencost').map(i=>i.href)).toContain('/dev/integracoes/opencost')
  })
  it('confere se cada destino da loja existe, sem chamar serviços nem ações internas',()=>{
    const home=readFileSync('src/app/dev/_painel/DevHome.tsx','utf8')
    for(const group of navegacaoDev())for(const {href} of group.itens){
      // Página que só existe na prévia dá "não encontrada" na loja.
      if(!href.startsWith('#'))expect(readFileSync(`src/app${href}/page.tsx`,'utf8'),href).not.toMatch(/VERCEL_ENV.*notFound\(\)/)
      expect(href.startsWith('#')?home.includes(`id="${href.slice(1)}"`)||home.includes(`'${href}': {`):existsSync(`src/app${href}/page.tsx`),href).toBe(true)
    }
  })
})
