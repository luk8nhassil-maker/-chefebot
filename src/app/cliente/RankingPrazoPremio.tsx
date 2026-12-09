'use client'
import { useId, useRef } from 'react'

type Premio = { descricao: string; quantidade?: number; comoGanhar?: string; comoRetirar?: string }

export function RankingPrazoPremio({ dias, duracao, premio, apurando = false }: {
  dias: number | null; duracao?: number | null; premio?: Premio | null; apurando?: boolean
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const botao = useRef<HTMLButtonElement>(null)
  const restantes = typeof dias === 'number' && Number.isFinite(dias) ? Math.max(0, Math.ceil(dias)) : null
  const fase = apurando || restantes === null ? 'neutral' : restantes <= 10 ? 'final'
    : duracao != null && Number.isFinite(duracao) && duracao > 0 ? restantes > duracao / 2 ? 'start' : 'middle' : 'neutral'
  const prazo = apurando ? 'Apurando resultado' : restantes === null ? 'Sem data de resultado'
    : restantes === 0 ? 'Resultado hoje' : restantes === 1 ? 'Resultado amanhã' : `Resultado em ${restantes} dias`
  const quemGanha = premio?.comoGanhar ?? (premio?.quantidade === 1
    ? 'Ganha quem terminar em 1º lugar.'
    : premio?.quantidade && premio.quantidade > 1
      ? `Ganham os ${premio.quantidade} primeiros colocados.`
      : 'A confirmação do resultado mostra quem ganhou.')
  return <>
    <div className="cf-ranking-season">
      <strong className="pilot-ranking-deadline" data-phase={fase}>
        <span className="pilot-ranking-deadline-dot" aria-hidden="true" />{prazo}
      </strong>
      <button ref={botao} type="button" className="pilot-rank-prize-button" aria-haspopup="dialog" aria-controls={id}
        onClick={() => { if (!dialog.current?.open) dialog.current?.showModal() }}>Ver prêmio</button>
    </div>
    <dialog ref={dialog} id={id} className="pilot-rank-prize-dialog" aria-labelledby={`${id}-titulo`}
      onClose={() => botao.current?.focus()} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close() }}>
      <div className="pilot-rank-prize-body">
        <header className="pilot-rank-prize-head">
          <h2 id={`${id}-titulo`}>Prêmio do Ranking</h2>
          <button autoFocus aria-label="Fechar prêmio" type="button" onClick={() => dialog.current?.close()}>×</button>
        </header>
        {premio ? <>
          <section className="pilot-rank-prize-hero" aria-label="O que você pode ganhar">
            <div><p className="pilot-rank-prize-kicker">Prêmio da temporada</p><h3>{premio.descricao}</h3></div>
          </section>
          <section className="pilot-rank-prize-info"><h3>Como ganhar</h3><p>{quemGanha}</p></section>
          <section className="pilot-rank-prize-info"><h3>Como retirar</h3>
            <p>{premio.comoRetirar ?? 'Se ganhar, aguarde a confirmação do resultado. As instruções de resgate aparecem no Ranking.'}</p>
          </section>
        </> : <p className="pilot-rank-prize-empty">Não há prêmio anunciado para esta etapa.</p>}
      </div>
    </dialog>
  </>
}
