export async function consultarAdmin<T>(
  caminho: string,
  validar: (dados: unknown) => boolean,
  cancelamento?: AbortSignal,
): Promise<T> {
  const controle = new AbortController()
  const cancelar = () => controle.abort()
  if (cancelamento?.aborted) cancelar()
  else cancelamento?.addEventListener('abort', cancelar, { once: true })
  const limite = setTimeout(cancelar, 12000)
  try {
    const resposta = await fetch(caminho, { cache: 'no-store', signal: controle.signal })
    if (!resposta.ok) throw new Error('Consulta indisponível')
    const dados: unknown = await resposta.json()
    if (!validar(dados)) throw new Error('Resposta inválida')
    return dados as T
  } finally {
    clearTimeout(limite)
    cancelamento?.removeEventListener('abort', cancelar)
  }
}

export function registro(dados: unknown): dados is Record<string, unknown> {
  return dados !== null && typeof dados === 'object' && !Array.isArray(dados) && !('error' in dados)
}

export function temArrays(dados: unknown, chaves: string[]): boolean {
  return registro(dados) && chaves.every(chave => Array.isArray(dados[chave]))
}
