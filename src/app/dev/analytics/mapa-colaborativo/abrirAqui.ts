'use server'
import { soDev } from '../../_painel/soDev.server'
import MapaColaborativo from './page'

/** A tela pronta para abrir dentro de outra. Só leitura; `null` = sem acesso. */
export async function abrirMapa(busca: string) {
  if (!await soDev()) return null
  const q = new URLSearchParams(String(busca))
  const p = (nome: string) => q.get(nome) ?? undefined
  return await MapaColaborativo({ searchParams: Promise.resolve({ demo: p('demo'), revisao: p('revisao'), desenho: p('desenho'), aqui: '1' }) })
}
