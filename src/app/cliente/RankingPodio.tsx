'use client'
import { type ReactNode, useId } from 'react'
import { Star } from 'lucide-react'

type Lugar = { posicao: number; nome: string; pontos: ReactNode; avatar?: ReactNode; selo?: ReactNode }

/** Recebe apenas as posições já autorizadas pelo servidor, sem renumerar a lista. */
export default function RankingPodio({ lugares }: { lugares: Lugar[] }) {
  const ouro = useId()
  return <section className="cf-ranking-podium-block" aria-label="Pódio da temporada">
    <h2 className="cf-ranking-podium-title">Pódio da temporada</h2>
    <div className="cf-ranking-podium pilot-takeoff-podium" role="list" aria-label="Melhores posições">
      {[2, 1, 3].map(posicao => {
        const lugar = lugares.find(e => e.posicao === posicao)
        return <div key={posicao} role="listitem" aria-label={`${posicao}º lugar`}
          className={`cf-ranking-podium-item cf-ranking-podium-${posicao}${lugar ? '' : ' pilot-rank-unfilled'}`}>
          {posicao === 1 && lugar && <svg className="pilot-takeoff-crown" viewBox="0 0 32 24" aria-hidden="true">
            <defs><linearGradient id={ouro} x1={7} y1={3} x2={23} y2={22} gradientUnits="userSpaceOnUse">
              <stop offset={0} stopColor="#fff0a1" /><stop offset={0.48} stopColor="#ffc83d" /><stop offset={1} stopColor="#e29a16" />
            </linearGradient></defs>
            <path d="M6 21Q4 21 3.6 18.8L1.9 9.1Q1.5 6.8 3.8 7.1L9.9 10Q11 10.5 11.7 9.3L14.2 4Q16 1 17.8 4L20.3 9.3Q21 10.5 22.1 10L28.2 7.1Q30.5 6.8 30.1 9.1L28.4 18.8Q28 21 26 21Z" fill={`url(#${ouro})`} stroke="#cc8b16" strokeWidth={1.1} strokeLinejoin="round" />
            <path d="M6.8 17.5H25.2M8.4 12.4L11 13.1" fill="none" stroke="#fff2b7" strokeWidth={1.5} strokeLinecap="round" />
          </svg>}
          <div className="cf-ranking-medal" aria-hidden="true">{posicao}</div>
          <div className="cf-ranking-avatar">{lugar?.avatar ?? <Star size={16} fill="currentColor" strokeWidth={1.8} aria-hidden="true" />}</div>
          <strong>{lugar?.nome ?? `Posição ${posicao}`} {lugar?.selo}</strong>
          <b>{lugar?.pontos ?? 'Vaga aberta'}</b>
        </div>
      })}
    </div>
  </section>
}
