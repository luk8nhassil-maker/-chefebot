'use client'
import { useCallback, useEffect, useState } from 'react'

/** Lê uma rota ao abrir e quando a pessoa pede. Sem repetição automática. */
export function useLeitura<T>(rota: string) {
  // Guarda de qual rota veio: ao trocar o período, o número antigo nunca passa por novo.
  const [lido, setLido] = useState<{ rota: string; dados: T } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  const ler = useCallback((vivo: () => boolean) => {
    fetch(rota, { cache: 'no-store', credentials: 'same-origin' })
      .then(async r => {
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'Entre de novo com o acesso de desenvolvedor.' : 'O sistema não respondeu. Tente de novo em alguns minutos.')
        const d = await r.json() as T
        if (vivo()) { setLido({ rota, dados: d }); setErro(null) }
      })
      .catch(e => { if (vivo()) setErro(e instanceof Error && !(e instanceof TypeError) && !(e instanceof SyntaxError) ? e.message : 'Confira a internet deste aparelho.') })
      .finally(() => { if (vivo()) setCarregando(false) })
  }, [rota])

  useEffect(() => { let v = true; ler(() => v); return () => { v = false } }, [ler])

  const trocando = lido !== null && lido.rota !== rota
  return { dados: trocando && erro ? null : lido?.dados ?? null, erro, carregando: carregando || (trocando && !erro), trocando: trocando && !erro, atualizar: () => { setCarregando(true); ler(() => true) } }
}
