'use client'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Aqui } from '@/components/TelaAqui'
import { botao, SemDados } from '@/components/TelaSimples'

/** Devolve a tela montada, ou `null` se a pessoa perdeu o acesso. */
export type Montar = (busca: string) => Promise<ReactNode | null>

/**
 * Abre aqui dentro uma tela montada no servidor; seus links trocam só esta parte.
 * `montar` tem que vir como prop de uma página do servidor: importado direto
 * daqui, o Next não acha os componentes de cliente que a tela usa.
 */
export default function TelaServidor({ montar, caminho, fixo = '' }: { montar: Montar; caminho: string; fixo?: string }) {
  const router = useRouter()
  const [conteudo, setConteudo] = useState<ReactNode>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [lendo, setLendo] = useState(true)
  const vez = useRef(0)
  // A página de fora pode se atualizar e mandar uma função nova: isso não pode
  // recomeçar esta parte e apagar o recado de "Nome confirmado".
  const atual = useRef(montar)
  useEffect(() => { atual.current = montar }, [montar])

  const abrir = useCallback(async (busca: string) => {
    const minha = ++vez.current
    try {
      const tela = await atual.current([busca, fixo].filter(Boolean).join('&'))
      if (minha !== vez.current) return
      if (tela) setConteudo(tela)
      setErro(tela ? null : 'Entre de novo como desenvolvedor.')
    } catch {
      if (minha === vez.current) setErro('Confira a internet e tente de novo.')
    } finally { if (minha === vez.current) setLendo(false) }
  }, [fixo])

  useEffect(() => {
    queueMicrotask(() => { void abrir('') })
    return () => { vez.current++ }
  }, [abrir])

  const trocar = (busca: string) => { setLendo(true); void abrir(busca) }
  const ir = (href: string) => {
    const alvo = new URL(href, 'http://x/')
    if (!href.startsWith('?') && alvo.pathname !== caminho) return false
    trocar(alvo.search.slice(1))
    // Conferir um nome muda também os números de fora.
    if (alvo.searchParams.has('revisao')) router.refresh()
    return true
  }

  if (erro || !conteudo) return <>
    <SemDados erro={erro} />
    {erro && <button type="button" disabled={lendo} onClick={() => trocar('')} style={{ ...botao, cursor: 'pointer' }}>{lendo ? 'Lendo…' : 'Tentar de novo'}</button>}
  </>
  return <div aria-busy={lendo} style={{ opacity: lendo ? 0.5 : 1 }}><Aqui ir={ir}>{conteudo}</Aqui></div>
}
