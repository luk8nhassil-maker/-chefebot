'use client'
import { useCallback, useEffect, useState } from 'react'

/** Lê uma rota ao abrir e quando a pessoa pede. Sem repetição automática. */
export function useLeitura<T>(rota: string) {
  const [dados, setDados] = useState<T | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  const ler = useCallback((vivo: () => boolean) => {
    fetch(rota, { cache: 'no-store', credentials: 'same-origin' })
      .then(async r => {
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'Entre de novo com o acesso de desenvolvedor.' : 'O sistema não respondeu. Tente de novo em alguns minutos.')
        const d = await r.json() as T
        if (vivo()) { setDados(d); setErro(null) }
      })
      .catch(e => { if (vivo()) setErro(e instanceof Error && !(e instanceof TypeError) && !(e instanceof SyntaxError) ? e.message : 'Confira a internet deste aparelho.') })
      .finally(() => { if (vivo()) setCarregando(false) })
  }, [rota])

  useEffect(() => { let v = true; ler(() => v); return () => { v = false } }, [ler])

  return { dados, erro, carregando, atualizar: () => { setCarregando(true); ler(() => true) } }
}
