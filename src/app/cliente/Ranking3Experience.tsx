'use client'
import type { painelRanking3 } from '@/lib/ranking3/server'
import RankingPodio from './RankingPodio'
import { Star } from 'lucide-react'
import RankingLinha from './RankingLinha'
import { RankingPrazoPremio } from './RankingPrazoPremio'
import './rankingAprovado.css'
export type PainelRanking3 = NonNullable<Awaited<ReturnType<typeof painelRanking3>>>

export function Ranking3Experience({ painel, onClose, previewSeguro = false }: { painel: PainelRanking3; onClose: () => void; previewSeguro?: boolean }) {
  const disponiveis = painel.premios.filter((p) => p.estado === 'disponivel')
  const fim = Date.parse(painel.janela.fim)
  const inicio = Date.parse(painel.janela.inicio)
  const dia = 86400000
  const abaixoDoPodio = (painel.lista ?? []).filter(entrada => entrada.posicao > 3)
  return <section className="ranking3-card pilot-ranking-client pilot-ranking-takeoff" data-pilot-ranking-look="glow-1" aria-label="Ranking do Chefe">
    <style>{`.ranking3-card{width:100%;max-width:540px;margin:0 auto;padding:20px;background:var(--surface,#fff);border:1px solid var(--line,#ddd);border-radius:20px;color:var(--text,#1f2937)}.ranking3-card h1{font-size:24px;font-weight:800;margin:16px 0}.ranking3-card h2{font-size:20px;font-weight:750;margin:18px 0 10px}.ranking3-card p{line-height:1.5;margin:12px 0}.ranking3-card button,.ranking3-card a{display:inline-block;min-height:44px;padding:12px 16px;border-radius:12px;border:1px solid var(--line,#ddd);font-weight:700}.ranking3-card a{display:block;background:var(--brand,#ffcd00);color:#1f2937;text-align:center;text-decoration:none}.ranking3-card details{margin-top:16px}.ranking3-card summary{min-height:44px;padding:10px 0;cursor:pointer}.ranking3-card button:disabled{opacity:.6}`}</style>
    <div className="pilot-ranking-sticky">
      <header className="cf-ranking-header">
        <button type="button" aria-label="Voltar para Fidelidade" onClick={onClose}>‹</button>
        <div className="pilot-takeoff-title"><h1>Ranking do Chefe</h1></div>
        <RankingPrazoPremio dias={Number.isFinite(fim) ? (fim - Date.now()) / dia : null}
          duracao={(fim - inicio) / dia} apurando={painel.atualizando}
          premio={!painel.atualizando ? {
            descricao: 'Pizza Família',
            comoGanhar: 'Quem terminar em 1º lugar ganha a pizza. Todos jogam no mesmo ranking e começam do zero a cada temporada.',
            comoRetirar: 'Após a confirmação do resultado, resgate em Meus prêmios. Retirada grátis ou entrega com a taxa normal. Extras são opcionais e pagos.',
          } : null} />
      </header>
        {!previewSeguro && <a className="cf-ranking-champs-link" href="/cliente/ranking/campeoes">Campeões</a>}
    </div>
    {painel.atualizando ? <p role="status">Atualizando o resultado da temporada. Suas Estrelas e seus prêmios estão preservados.</p> : <>
      {(painel.posicao !== null || painel.lista.length > 0) && <RankingPodio lugares={painel.lista.filter(e => e.posicao >= 1 && e.posicao <= 3).map(e => ({
        posicao: e.posicao,
        nome: e.eVoce ? 'Você' : `Participante ${e.posicao}`,
        pontos: String(e.score),
      }))} />}
      {!disponiveis.length && (
        <details className="cf-ranking-roster-disclosure" open>
          <summary>Ver quem está no ranking</summary>
          {abaixoDoPodio.length > 0 ? (
            <ol className="cf-ranking-roster" aria-label="Classificação do ranking" role="list">
              {abaixoDoPodio.map((entrada) => (
                <RankingLinha
                  key={entrada.posicao}
                  posicao={entrada.posicao}
                  eVoce={entrada.eVoce}
                  nome={entrada.eVoce ? 'Você' : `Participante ${entrada.posicao}`}
                  avatar={entrada.eVoce ? 'V' : undefined}
                  pontos={<><Star size={13} fill="currentColor" aria-hidden="true" />{entrada.score}</>}
                  pontuacaoAcessivel={`${entrada.score} ${entrada.score === 1 ? 'estrela' : 'estrelas'}`}
                />
              ))}
            </ol>
          ) : <p className="cf-ranking-empty">Ainda não há mais participantes nesta temporada.</p>}
        </details>
      )}
      <div className="cf-ranking3-metrics"><h2>{painel.posicao ? `Você está em ${painel.posicao}º lugar` : 'Sua próxima conquista começa aqui'}</h2>
      <p><strong>{painel.score}</strong> Estrelas nesta temporada</p></div>
      <p>Quem terminar em 1º lugar ganha uma pizza Família. Na próxima temporada, todos começam do zero.</p>
      <p>Classificação em andamento. O resultado oficial é confirmado no fechamento.</p>
      {painel.conquistaAnterior && <p>🥇 {painel.conquistaAnterior}</p>}
    </>}
    {disponiveis.length > 0 && <><h2>🎁 Sua pizza Família está disponível</h2><p>Seu prêmio não vence. Retirada grátis ou entrega com a taxa normal. Extras são opcionais e pagos.</p>{previewSeguro ? <button disabled>Prévia — sem pedido real</button> : <a className="cf-mobile-button" href="/cliente/premios">Escolher sabores e resgatar</a>}</>}
  </section>
}
