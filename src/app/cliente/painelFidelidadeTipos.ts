// Tipos compartilhados entre a página do cliente (page.tsx) e a tela
// dedicada do ranking (FidelidadeRankingScreen.tsx) — extraídos para um
// módulo próprio para as duas partes importarem sem depender uma da outra
// (evita import circular entre page.tsx e FidelidadeRankingScreen.tsx).
import type { AlvoRankingAtual, DisputaRelativa } from "@/lib/rankingRetencao"

export type PainelFidelidade = {
  ranking3?: import('./Ranking3Experience').PainelRanking3 | null
  /** Só vem quando o admin desligou o ranking; aí os prêmios já ganhos chegam por fora dele. */
  rankingDesligado?: true
  premiosRanking?: { estado: string }[]
  temporada: {
    nome: string | null
    diasRestantes: number | null
    fimEm: string | null
    duracaoDias?: number | null
    estado: string
    // `null` sem aprovação explícita do admin — nunca promete prêmio.
    premio?: { descricao: string | null; quantidadePremiados: number } | null
  } | null
  ranking: {
    posicao: number
    score: number
    participaCampanha: boolean
    entorno: { posicao: number; eVoce: boolean }[]
    lista: {
      posicao: number
      score: number
      eVoce: boolean
      participaCampanha: boolean
      nomePublico?: string
      telefoneMascarado?: string
      codinomeSecreto?: string
    }[]
    variacaoPosicao: VariacaoPosicaoRanking | null
    participantes: {
      posicao: number | null
      total: number
      variacaoPosicao: VariacaoPosicaoRanking | null
      lista: {
        posicao: number
        score: number
        eVoce: boolean
        participaCampanha: true
        nomePublico?: string
        telefoneMascarado?: string
        codinomeSecreto?: string
        // Selo herdado do Top 10 da temporada ANTERIOR — de QUALQUER membro
        // da lista, não só do próprio cliente (`eVoce`).
        statusSocial?: StatusTemporadaSocial
      }[]
      // Alvo atual e disputa relativa (vizinho acima/abaixo), sempre entre
      // PARTICIPANTES — quem não autorizou não disputa o prêmio.
      alvo?: AlvoRankingAtual | null
      disputa?: DisputaRelativa | null
    }
  } | null
  // Regra oficial de indicação — nunca hardcoded no frontend.
  indicacao?: {
    ativa: boolean
    estrelasPrimeiraCompra: number | null
    // Só libera convites depois de um pedido confirmado pelo servidor.
    // Opcional para preservar fixtures antigas; ausência significa compatibilidade,
    // enquanto a API real sempre envia o valor explícito.
    compartilhamentoLiberado?: boolean
  } | null
  // Gamificação V2 — cada campo fica null/ausente quando o admin não
  // configurou aquela mecânica (fail-closed). Nunca renderizar um selo,
  // missão ou nível a partir de um valor "adivinhado" quando o campo é null.
  gamificacao?: PainelGamificacao | null
}

export type StatusTemporadaSocial = 'campeao' | 'prata' | 'bronze' | 'elite' | null

export type PainelGamificacao = {
  statusSocial: StatusTemporadaSocial
  // Já está somado dentro de ranking.score/ranking.participantes — exposto
  // aqui só para a UI conseguir mostrar "dos quais X são bônus de temporada".
  bonusCompeticao: number
  missaoSemanal: { status: 'inativa' | 'desbloqueada' | 'processando' | 'consumida' } | null
  missaoIndicacao: { concluida: boolean } | null
  missaoFotoPerfil?: { concluida: boolean; bonus: number } | null
  missaoDivulgacao?: { concluidaHoje: boolean; bonus: number; elegivel: boolean } | null
  nivelChef: { nivel: number; nome: string | null; xpAtual: number; xpProximoNivel: number | null } | null
  // Comparação contra a ÚLTIMA VISITA real deste cliente ao painel — conceito
  // separado do histórico diário (`ranking.variacaoPosicao`). `null` na
  // primeira visita ou sem posição entre participantes (nunca inventa dado).
  movimentoRecente: { variacao: VariacaoPosicaoRanking; desde: string } | null
  // Só true quando o admin configurou uma condição matemática real
  // (`ameacaPodioMaxGap`) E o líder está dentro dela — fail-closed.
  coroaAmeacada: boolean
}

export type VariacaoPosicaoRanking = { direcao: 'subiu' | 'desceu' | 'manteve'; casas: number }

export type FinalidadePrivacidadeRanking = 'ranking_primeiro_nome' | 'ranking_nome_completo' | 'ranking_telefone_mascarado' | 'ranking_foto_perfil'

export type PreferenciasPrivacidadeRanking = {
  participaCampanha: boolean
  rankingDesligado?: true
  regraJogo?: {
    versao: 'ranking-jogo-secreto-v1'
    aceitaRevelacao30d: boolean
    diasRevelacao: 30
  }
  finalidades: Array<{
    finalidade: FinalidadePrivacidadeRanking
    texto: string | null
    textoVersao: string | null
    disponivel: boolean
    motivoIndisponivel: 'texto_nao_aprovado' | 'infraestrutura_nao_configurada' | 'fonte_oficial_indisponivel' | null
    estado: 'concedido' | 'revogado'
    atualizadoEm: string | null
  }>
}


export type ResultadoRankingRevelado = {
  temporadaId: string
  encerradaEm: string
  revelacaoAte: string | null
  premioDescricao: string | null
  premio?: {
    descricao: string | null
    quantidadePremiados: number | null
    posicao: number | null
    souVencedor: boolean
    podeResgatar: boolean
    status: 'solicitado' | null
    codigoPublico: string | null
  }
  participantesTopo: Array<{
    posicao: number
    score: number
    identidade: {
      participaCampanha: boolean
      nomePublico: string | null
      telefoneMascarado: null
      fotoPerfilUrl: string | null
      codinomeSecreto: string
      revelado: boolean
    }
  }>
}
