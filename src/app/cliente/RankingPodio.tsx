import type { ReactNode } from 'react'
import { Star } from 'lucide-react'

type Lugar = { posicao: number; nome: string; pontos: ReactNode; avatar?: ReactNode; selo?: ReactNode }

/** Recebe apenas as posições já autorizadas pelo servidor, sem renumerar a lista. */
export default function RankingPodio({ lugares }: { lugares: Lugar[] }) {
  return <section className="cf-ranking-podium-block" aria-label="Pódio da temporada">
    <h2 className="cf-ranking-podium-title">Pódio da temporada</h2>
    <div className="cf-ranking-podium" role="list" aria-label="Melhores posições">
      {[2, 1, 3].map(posicao => {
        const lugar = lugares.find(e => e.posicao === posicao)
        return <div key={posicao} role="listitem" aria-label={`${posicao}º lugar`}
          className={`cf-ranking-podium-item cf-ranking-podium-${posicao}${lugar ? '' : ' pilot-rank-unfilled'}`}>
          <div className="cf-ranking-medal" aria-hidden="true">{posicao}</div>
          <div className="cf-ranking-avatar">{lugar?.avatar ?? <Star size={16} fill="currentColor" strokeWidth={1.8} aria-hidden="true" />}</div>
          <strong>{lugar?.nome ?? `Posição ${posicao}`} {lugar?.selo}</strong>
          <b>{lugar?.pontos ?? 'Vaga aberta'}</b>
        </div>
      })}
    </div>
  </section>
}
