import type { MenuType } from './page'
import type { SimpleCatalog } from '@/lib/catalog/simpleProducts'

export type Produto = { id?: string; nome: string; categoria: string; preco?: number; arteId?: string; estoqueCompartilhado?: boolean }

const categorias: Record<keyof SimpleCatalog, string> = {
  lanches: 'Lanches', hamburgueres: 'Hambúrguer', calzone: 'Calzone',
  pastelForno: 'Pastel de Forno', macarronadas: 'Macarronada',
  sucos: 'Sucos', vitaminas: 'Vitaminas', bebidas: 'Bebidas',
}

// Use o payload comercial do cliente, inclusive itens indisponíveis.
// Não crie um segundo cadastro para a tela de estoque.
export function listarEstoqueDoCardapio(menu: Pick<MenuType, 'pizzaCatalog' | 'catalog' | 'saltyFlavors' | 'sweetFlavors' | 'lanches' | 'bebidas' | 'sucos' | 'borders'>): Produto[] {
  if (!menu.catalog && !menu.pizzaCatalog) {
    return [
      ...(menu.saltyFlavors ?? []).map(nome => ({ nome, categoria: 'Salgados' })),
      ...(menu.sweetFlavors ?? []).map(nome => ({ nome, categoria: 'Doces' })),
      ...(menu.lanches ?? []).map(l => ({ nome: l.name, categoria: 'Lanches', preco: l.price })),
      ...(menu.bebidas ?? []).map(b => ({ nome: b.name, categoria: 'Bebidas', preco: b.price })),
      ...(menu.sucos ?? []).map(s => ({ nome: s.name, categoria: 'Sucos', preco: s.price })),
      ...(menu.borders ?? []).map(b => ({ nome: b.label, categoria: 'Bordas' })),
    ]
  }
  const itens: Produto[] = [
    ...(menu.pizzaCatalog?.flavors ?? []).map(f => ({
      id: f.id, nome: f.name,
      categoria: f.category === 'tradicional' ? 'Tradicionais' : f.category === 'especial' ? 'Especiais' : 'Doces',
    })),
    ...(menu.pizzaCatalog?.borders ?? []).map(b => ({ id: b.id, nome: b.label, categoria: 'Bordas' })),
    ...(menu.pizzaCatalog?.addOns ?? []).map(a => ({ id: a.id, nome: a.label, categoria: 'Adicionais' })),
  ]
  for (const chave of Object.keys(categorias) as (keyof SimpleCatalog)[]) {
    for (const p of menu.catalog?.[chave] ?? []) {
      const categoria = p.id === 'product-pastel-de-feira' ? 'Pastel de Feira' : categorias[chave]
      itens.push({ id: p.id, nome: p.name, categoria, preco: p.priceCents > 0 ? p.priceCents / 100 : undefined })
      for (const f of p.flavors ?? []) {
        itens.push({ id: f.id, nome: f.name, categoria, arteId: p.id, preco: typeof f.priceCents === 'number' ? f.priceCents / 100 : undefined })
      }
      for (const extra of p.addOnGroup?.options ?? []) {
        itens.push({ id: extra.id, nome: extra.label, categoria: 'Adicionais' })
      }
    }
  }
  // Um sabor pode ser reaproveitado por mais de uma família. Mostre a linha
  // em cada categoria, mas mantenha o ID compartilhado para a mutação.
  // Extras compartilhados dentro da mesma categoria aparecem apenas uma vez.
  const linhas = [...new Map(itens.map(item => [`${item.categoria}:${item.id}`, item])).values()]
  const usos = new Map<string, number>()
  for (const item of linhas) if (item.id) usos.set(item.id, (usos.get(item.id) ?? 0) + 1)
  return linhas.map(item => item.id && (usos.get(item.id) ?? 0) > 1
    ? { ...item, estoqueCompartilhado: true }
    : item)

}

/** Aceita a escrita que o cliente vê no seletor de bebidas (ex.: «1 L», «Antarctica»). */
export function normalizarBuscaEstoque(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\bguarana\s+antarctica\b/g, 'guarana')
    .replace(/(\d)\s+(ml|l)\b/g, '$1$2')
    .replace(/\s+/g, ' ').trim()
}
