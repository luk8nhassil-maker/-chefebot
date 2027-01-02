'use server'
import { soDev } from '../../_painel/soDev.server'
import AnalyticsLocalizacao from './page'

/** A tela pronta para abrir dentro de outra. Só leitura; `null` = sem acesso. */
export async function abrirLocalizacao(busca: string) {
  if (!await soDev()) return null
  const q = new URLSearchParams(String(busca))
  return await AnalyticsLocalizacao({ searchParams: Promise.resolve({ periodo: q.get('periodo') ?? undefined }) })
}
