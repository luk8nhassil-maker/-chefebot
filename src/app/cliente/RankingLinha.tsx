import type { ReactNode } from 'react'
import { Star } from 'lucide-react'

type Props = {
  posicao: number
  eVoce: boolean
  nome: ReactNode
  avatar?: ReactNode
  pontos: ReactNode
  pontuacaoAcessivel: string
}

/** Presentation only: names, avatars and scores are already safe for display. */
export default function RankingLinha({ posicao, eVoce, nome, avatar, pontos, pontuacaoAcessivel }: Props) {
  return (
    <li className={`cf-ranking-roster-row${eVoce ? ' cf-ranking-roster-row-self' : ''}`} value={posicao}>
      <span className="cf-ranking-roster-avatar" aria-hidden="true">
        {avatar ?? <Star size={16} fill="currentColor" strokeWidth={1.8} />}
      </span>
      <span className="cf-ranking-roster-name">{nome}</span>
      <strong className="cf-ranking-roster-score">
        <span aria-hidden="true">{pontos}</span>
        <span className="cf-ranking-roster-sr">{pontuacaoAcessivel}</span>
      </strong>
      <strong className="cf-ranking-roster-position">
        <span aria-hidden="true">{posicao}º</span>
        <span className="cf-ranking-roster-sr">{posicao}º lugar</span>
      </strong>
    </li>
  )
}
