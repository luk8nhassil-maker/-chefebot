export type PontoLinha = { x: number; y: number }

export function caminhoLinha(pontos: PontoLinha[]): string {
  return pontos.map((p, i) => {
    if (!i) return `M${p.x},${p.y}`
    const anterior = pontos[i - 1]
    const meio = (anterior.x + p.x) / 2
    // Os controles ficam entre as duas medições: a curva nunca inventa um pico.
    return `C${meio},${anterior.y} ${meio},${p.y} ${p.x},${p.y}`
  }).join(' ')
}
