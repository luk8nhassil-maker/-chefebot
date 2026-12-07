'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import './perfilAprovado.css'
import '../cardapio/navegacaoAprovada.css'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, Pencil, Clock3, Gift, Info, List, Phone, MessageCircle, Receipt, ShieldCheck, Sparkles, Pizza, Trophy, Users, Star } from 'lucide-react'
import { calcularMissaoAtual } from '@/lib/missoes'
import ClientBottomNav from '@/components/ClientBottomNav'
import PixPendenteBar, { usePixPendente } from '@/components/PixPendenteBar'
import { CF_OPEN_CART_KEY } from '@/lib/pedidoAtivoCliente'
import { destinoNextPermitido } from '@/lib/clientePedidos'
import { fetchCliente, guardarSessaoFallback, limparSessaoFallback, telemetria } from '@/lib/clienteSessaoFront'
import { installBehaviorPageExitTracking, trackBehavior } from '@/lib/behaviorClient'
import {
  detectarCreditoDoPedido,
  detectarConquistaRanking,
  textoConviteAmigoRanking,
  textoConviteRanking,
} from '@/lib/rankingRetencao'
import { NOME_STATUS_TEMPORADA, textoStatusSocialCompartilhavel } from '@/lib/rankingGamificacao'
import type {
  PainelFidelidade,
  VariacaoPosicaoRanking,
  FinalidadePrivacidadeRanking,
  PreferenciasPrivacidadeRanking,
  ResultadoRankingRevelado,
  StatusTemporadaSocial,
} from './painelFidelidadeTipos'
import { FidelidadeRankingScreen } from './FidelidadeRankingScreen'
import type { EventoRankingRetencao } from '@/lib/rankingRetencaoTelemetria'

type Movimento = {
  id: string
  pedidoId: string | null
  tipo: string
  pontos: number
  descricao: string
  criadoEm: string
  // Origem estruturada (classificada no servidor a partir do eventoId
  // interno) — nunca inferida no cliente a partir de `descricao`.
  origem?: 'indicacao' | 'apoio' | 'pedido' | 'outro'
}

type Recompensa = { recompensaId: string; status: string; criadoEm: string; descricao: string; bloqueadaPorFoto?: boolean }

type Jornada = {
  ativo: boolean
  metaPizzas: number
  pizzasNoCiclo: number
  faltam: number
  faseAtual: number
  mensagem: string
  totalJornadasConcluidas: number
  textos: { tituloTrilha: string; subtituloTrilha: string }
  caixasFechadas: { recompensaId: string }[]
}

type Fidelidade = {
  ativo: boolean
  unidade?: 'pontos' | 'estrelas'
  descricaoRecompensa: string
  saldoPontos: number
  pontosPrevistos: number
  metaPontos: number
  pontosFaltantes: number
  progressoPercentual: number
  metaAtingida: boolean
  extrato: Movimento[]
  recompensas: Recompensa[]
  missaoFotoPerfil?: { aplicavel: boolean; concluida: boolean; bloqueiaPrimeiroPresente: boolean }
}

type PedidoResumo = {
  id: string
  numero?: number
  data?: string
  total?: number
  status?: string
}

type Perfil = {
  cliente: {
    nome: string | null
    telefone: string
    fotoPerfilDisponivel?: boolean
    fotoPerfilAtualizadaEm?: string | null
    missaoFotoPerfilConcluida?: boolean
  }
  ultimosPedidos: PedidoResumo[]
}

function money(v?: number) {
  return `R$ ${(v ?? 0).toFixed(2).replace('.', ',')}`
}

function dataCurta(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  } catch {
    return ''
  }
}


async function prepararFotoPerfil(file: File): Promise<File> {
  const TIPOS = new Set(['image/jpeg', 'image/png', 'image/webp'])
  if (!TIPOS.has(file.type)) throw new Error('Escolha uma foto JPG, PNG ou WebP.')
  if (file.size > 8 * 1024 * 1024) throw new Error('A foto original deve ter no máximo 8 MB.')

  const bitmap = await createImageBitmap(file)
  const lado = Math.min(bitmap.width, bitmap.height)
  if (!lado) { bitmap.close(); throw new Error('Não conseguimos ler essa foto.') }

  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) { bitmap.close(); throw new Error('Não conseguimos preparar essa foto.') }

  const sx = Math.floor((bitmap.width - lado) / 2)
  const sy = Math.floor((bitmap.height - lado) / 2)
  ctx.drawImage(bitmap, sx, sy, lado, lado, 0, 0, 512, 512)
  bitmap.close()

  const gerar = (tipo: 'image/webp' | 'image/jpeg', qualidade: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, tipo, qualidade))

  let blob = await gerar('image/webp', 0.82)
  let tipo = 'image/webp'
  if (!blob || blob.size > 700 * 1024) {
    blob = await gerar('image/jpeg', 0.78)
    tipo = 'image/jpeg'
  }
  if (!blob || blob.size > 700 * 1024) throw new Error('Não conseguimos reduzir essa foto. Escolha outra imagem.')
  return new File([blob], tipo === 'image/webp' ? 'perfil.webp' : 'perfil.jpg', { type: tipo })
}

const cores = {
  fundo: 'var(--background)',
  moldura: 'var(--surface-secondary)',
  cardBg: 'var(--surface)',
  cardBorda: 'var(--border)',
  navy: 'var(--foreground)',
  navyCard: 'var(--secondary)',
  navyCardTexto: 'var(--secondary-foreground)',
  textoSecundario: 'var(--foreground-secondary)',
  textoTerciario: 'var(--foreground-muted)',
  amarelo: 'var(--primary)',
  amareloTexto: 'var(--primary-foreground)',
  sucesso: 'var(--success-text)',
  perigo: 'var(--danger-text)',
}

// Chaves compartilhadas com o cardápio (mesma sessão de navegador): o vínculo
// criado ao abrir o link do WhatsApp sobrevive à navegação entre as abas.
// Nunca guardam o número — só o token opaco e os 4 dígitos finais.
const WA_TOKEN_KEY = 'cf_wa_token'
const WA_FINAL_KEY = 'cf_wa_final'

// O Preview existe somente no bundle de desenvolvimento. Ele reutiliza a tela
// real com dados totalmente locais e nunca chama APIs, WhatsApp, Pix, Redis ou
// rotas de pedido. Em produção, nem o atalho nem o parâmetro têm efeito.
const PREVIEW_LOCAL_DISPONIVEL = process.env.NODE_ENV !== 'production'

const PERFIL_PREVIEW: Perfil = {
  cliente: { nome: 'Lucas', telefone: 'preview-local' },
  ultimosPedidos: [],
}

const FIDELIDADE_PREVIEW: Fidelidade = {
  ativo: true,
  unidade: 'estrelas',
  descricaoRecompensa: 'Recompensa configurada pela loja',
  saldoPontos: 20,
  pontosPrevistos: 0,
  metaPontos: 50,
  pontosFaltantes: 30,
  progressoPercentual: 40,
  metaAtingida: false,
  extrato: [],
  recompensas: [],
}

const PAINEL_PREVIEW: PainelFidelidade = {
  temporada: {
    nome: 'Temporada Preview',
    diasRestantes: 30,
    fimEm: null,
    estado: 'ativa',
    premio: { descricao: '1 Pizza Família', quantidadePremiados: 3 },
  },
  ranking: {
    posicao: 8,
    score: 20,
    participaCampanha: true,
    entorno: [
      { posicao: 7, eVoce: false },
      { posicao: 8, eVoce: true },
      { posicao: 9, eVoce: false },
    ],
    lista: [
      { posicao: 4, score: 28, eVoce: false, participaCampanha: true, codinomeSecreto: 'Chef Fantasma 42' },
      { posicao: 5, score: 26, eVoce: false, participaCampanha: true, codinomeSecreto: 'Mestre Brasa 17' },
      { posicao: 6, score: 24, eVoce: false, participaCampanha: true, codinomeSecreto: 'Ninja Fatia 63' },
      { posicao: 7, score: 22, eVoce: false, participaCampanha: true, codinomeSecreto: 'Guardião Forno 28' },
      { posicao: 8, score: 20, eVoce: true, participaCampanha: true, codinomeSecreto: 'Chef Secreto 91' },
      { posicao: 9, score: 18, eVoce: false, participaCampanha: true, codinomeSecreto: 'Lenda Molho 51' },
      { posicao: 10, score: 16, eVoce: false, participaCampanha: false },
    ],
    variacaoPosicao: { direcao: 'subiu', casas: 2 },
    participantes: {
      posicao: 5,
      total: 6,
      variacaoPosicao: { direcao: 'manteve', casas: 0 },
      lista: [
        { posicao: 1, score: 28, eVoce: false, participaCampanha: true, codinomeSecreto: 'Chef Fantasma 42' },
        { posicao: 2, score: 26, eVoce: false, participaCampanha: true, codinomeSecreto: 'Mestre Brasa 17' },
        { posicao: 3, score: 24, eVoce: false, participaCampanha: true, codinomeSecreto: 'Ninja Fatia 63' },
        { posicao: 4, score: 22, eVoce: false, participaCampanha: true, codinomeSecreto: 'Guardião Forno 28' },
        { posicao: 5, score: 20, eVoce: true, participaCampanha: true, codinomeSecreto: 'Chef Secreto 91' },
        { posicao: 6, score: 18, eVoce: false, participaCampanha: true, codinomeSecreto: 'Lenda Molho 51' },
      ],
      alvo: { estado: 'alcancar', alvoPosicao: 4, necessario: 3, scoreAlvo: 22 },
      disputa: {
        acima: { posicao: 4, score: 22, eVoce: false, nomePublico: 'Guardião Forno 28', telefoneMascarado: null },
        voce: { posicao: 5, score: 20, eVoce: true, nomePublico: 'Chef Secreto 91', telefoneMascarado: null },
        abaixo: { posicao: 6, score: 18, eVoce: false, nomePublico: 'Lenda Molho 51', telefoneMascarado: null },
        sozinho: false,
      },
    },
  },
  indicacao: { ativa: true, estrelasPrimeiraCompra: 6, compartilhamentoLiberado: true },
  gamificacao: {
    statusSocial: null,
    bonusCompeticao: 0,
    missaoSemanal: { status: 'desbloqueada' },
    missaoIndicacao: { concluida: false },
    missaoFotoPerfil: { concluida: false, bonus: 5 },
    missaoDivulgacao: { concluidaHoje: false, bonus: 2, elegivel: true },
    nivelChef: { nivel: 2, nome: 'Cozinheiro', xpAtual: 240, xpProximoNivel: 500 },
    movimentoRecente: null,
    coroaAmeacada: false,
  },
}

// Cenários fixture do selo social (Caçada ao Pódio + os 4 status herdados do
// Top 10 anterior) — só existem no Preview local, para permitir a validação
// visual dos 5 estados exigidos sem depender de dados reais de temporada.
const CENARIOS_STATUS_SOCIAL_PREVIEW: { rotulo: string; valor: StatusTemporadaSocial }[] = [
  { rotulo: 'Caçada ao Pódio', valor: null },
  { rotulo: 'Campeão', valor: 'campeao' },
  { rotulo: 'Prata', valor: 'prata' },
  { rotulo: 'Bronze', valor: 'bronze' },
  { rotulo: 'Elite Top 10', valor: 'elite' },
]

type PreviewFidelidadeMobileProps = {
  aviso: string
  onAviso: (mensagem: string) => void
  onClose: () => void
}

function PreviewFidelidadeMobile({ aviso, onAviso, onClose }: PreviewFidelidadeMobileProps) {
  const [modalCompartilhar, setModalCompartilhar] = useState(false)
  const [modalPresenteFoto, setModalPresenteFoto] = useState(false)
  const [modalRankingConsentimento, setModalRankingConsentimento] = useState(false)
  const [mostrarRanking, setMostrarRanking] = useState(false)
  const [rankingAtivadoPreview, setRankingAtivadoPreview] = useState(false)
  const [statusSocialPreview, setStatusSocialPreview] = useState<StatusTemporadaSocial>(null)
  const progresso = Math.max(0, Math.min(100, FIDELIDADE_PREVIEW.progressoPercentual))
  const nome = PERFIL_PREVIEW.cliente.nome ?? 'Cliente'
  const primeiroNome = nome.split(' ')[0]
  const inicial = primeiroNome.slice(0, 1).toUpperCase()

  // No Preview, o aviso confirma a participação simulada no mesmo ciclo em
  // que o estado local libera o ranking. Usar os dois sinais evita que uma
  // atualização do contêiner do Preview esconda a tela recém-liberada.
  if ((mostrarRanking || aviso.startsWith('Participação simulada no Preview')) && PAINEL_PREVIEW.ranking) {
    return (
      <FidelidadeRankingScreen
        ranking={PAINEL_PREVIEW.ranking}
        temporada={PAINEL_PREVIEW.temporada}
        indicacao={PAINEL_PREVIEW.indicacao}
        gamificacao={PAINEL_PREVIEW.gamificacao}
        privacidade={null}
        privacidadeCarregando={false}
        privacidadeSalvando={null}
        privacidadeErro=""
        onAlterarPrivacidade={() => undefined}
        onRevogarTodas={() => undefined}
        onIndicarAmigo={() => onAviso('Indicação simulada no Preview. Nenhum link real foi criado.')}
        onCompartilharConquista={() => onAviso('Compartilhamento simulado no Preview. Nenhum link real foi criado.')}
        onAdicionarFoto={() => onAviso('Missão de foto simulada no Preview. Nenhuma foto real foi enviada e nenhum ponto foi creditado.')}
        onCompartilharDivulgacao={() => onAviso('Story do Dia simulado no Preview. Nenhum link real foi criado e nenhum ponto foi creditado.')}
        compartilhandoDivulgacao={false}
        onNovoPedido={() => onAviso('No Preview, um novo pedido não é criado de verdade.')}
        onTelemetria={() => undefined}
        onClose={() => {
          setMostrarRanking(false)
          onAviso('')
        }}
      />
    )
  }

  function simularCompartilhamento(canal: string) {
    setModalCompartilhar(false)
    onAviso(`${canal}: ação simulada. Nenhum link real foi criado ou enviado.`)
  }

  return (
    <div className="cf-preview-phone">
      <div className="cf-preview-safety" role="status">
        Preview local seguro · dados fictícios · nenhuma integração real é acionada.
      </div>

      <header className="cf-preview-header">
        <div className="cf-preview-avatar" aria-hidden="true">{inicial}</div>
        <div className="cf-preview-greeting"><span>Olá,</span><strong>{primeiroNome}</strong></div>
        <button type="button" onClick={onClose}>Sair</button>
      </header>

      {aviso && <div className="cf-preview-notice" role="status">{aviso}</div>}

      <div role="group" aria-label="Cenário do selo social (Preview)" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '0 0 12px' }}>
        {CENARIOS_STATUS_SOCIAL_PREVIEW.map((cenario) => (
          <button
            key={cenario.rotulo}
            type="button"
            onClick={() => setStatusSocialPreview(cenario.valor)}
            style={{
              border: `1px solid ${cores.cardBorda}`,
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              background: statusSocialPreview === cenario.valor ? cores.amarelo : 'transparent',
              color: statusSocialPreview === cenario.valor ? cores.amareloTexto : cores.textoSecundario,
            }}
          >
            {cenario.rotulo}
          </button>
        ))}
      </div>

      {statusSocialPreview && (
        <div style={{ margin: '0 0 14px' }}>
          <StatusSocialFidelidadeBadge
            status={statusSocialPreview}
            onCompartilhar={() => onAviso('Compartilhamento do status simulado no Preview. Nenhum link real foi criado ou enviado.')}
            compartilhando={false}
          />
        </div>
      )}

      <section className="cf-preview-stars" aria-label="Resumo das Estrelas">
        <p className="cf-preview-kicker">SUAS ESTRELAS</p>
        <strong className="cf-preview-balance">{FIDELIDADE_PREVIEW.saldoPontos}</strong>
        <div className="cf-preview-progress-title"><strong>Próximo presente</strong><strong>{progresso}%</strong></div>
        <div className="cf-preview-progress" aria-label={`${progresso}% do próximo presente`}>
          <span style={{ width: `${progresso}%` }}><i /></span><b aria-hidden="true">🔥</b>
        </div>
        <div className="cf-preview-progress-copy">
          <strong>{FIDELIDADE_PREVIEW.saldoPontos} de {FIDELIDADE_PREVIEW.metaPontos} Estrelas</strong>
          <span>Faltam {FIDELIDADE_PREVIEW.pontosFaltantes}</span>
        </div>
        <div className="cf-preview-season"><Clock3 size={14} /> Temporada atual · {PAINEL_PREVIEW.temporada?.diasRestantes} dias restantes</div>
        <div className="cf-preview-rule"><Info size={18} /><span>Juntou {FIDELIDADE_PREVIEW.metaPontos} Estrelas = ganha 1 presente.</span></div>
        <div className="cf-preview-actions">
          <button type="button" onClick={() => setModalPresenteFoto(true)}><Gift size={18} /> Meus presentes</button>
          <button type="button" onClick={() => onAviso('Extrato demonstrativo aberto. Nenhuma movimentação real foi consultada ou alterada.')}><List size={18} /> Extrato</button>
        </div>
      </section>

      <button
        type="button"
        className="cf-preview-ranking"
        onClick={() => rankingAtivadoPreview ? setMostrarRanking(true) : setModalRankingConsentimento(true)}
        aria-label={rankingAtivadoPreview ? "Abrir Ranking do Chefe" : "Participar do Ranking do Chefe"}
      >
        <div className="cf-preview-ranking-top">
          <span className="cf-preview-trophy pilot-ranking-podium" aria-hidden="true"><Image src="/cardapio/ilustracoes/perfil/podio-toy.webp" width={36} height={36} alt="" loading="lazy" decoding="async" unoptimized /></span>
          <span className="cf-preview-ranking-title">
            <small>RANKING DO CHEFE</small>
            <strong>{rankingAtivadoPreview ? "Sua posição" : "Entre na disputa"}</strong>
            {rankingAtivadoPreview && <b>#{PAINEL_PREVIEW.ranking?.participantes.posicao ?? PAINEL_PREVIEW.ranking?.posicao}</b>}
          </span>
          {rankingAtivadoPreview && PAINEL_PREVIEW.ranking && (
            <span
              className="cf-preview-ranking-faces"
              aria-label={`3 perfis em destaque e +${Math.max(PAINEL_PREVIEW.ranking.participantes.total - Math.min(3, PAINEL_PREVIEW.ranking.participantes.lista.length), 0)} participantes restantes`}
            >
              {PAINEL_PREVIEW.ranking.participantes.lista.slice(0, 3).map((participante, index) => (
                <i key={participante.posicao} className={`cf-preview-ranking-face cf-preview-ranking-face-${index + 1}`} aria-hidden="true">
                  <span>{participante.nomePublico?.trim().slice(0, 1).toUpperCase() || "•"}</span>
                </i>
              ))}
              <i className="cf-preview-ranking-face cf-preview-ranking-face-more" aria-hidden="true">
                +{Math.max(PAINEL_PREVIEW.ranking.participantes.total - Math.min(3, PAINEL_PREVIEW.ranking.participantes.lista.length), 0)}
              </i>
            </span>
          )}
          <ChevronRight size={21} className="cf-preview-ranking-chevron" />
        </div>
        {!rankingAtivadoPreview && (
          <div className="cf-preview-ranking-copy">
            <ShieldCheck size={20} /><span>Participe para ver sua posição, rivais e próximo passo.</span>
          </div>
        )}
      </button>

      <section className="cf-preview-referral">
        <div className="cf-preview-gift" aria-hidden="true">🎁</div>
        <p className="cf-preview-kicker">INDICAÇÃO</p>
        <h2>Fortaleça sua posição</h2>
        <p>Convide alguém conhecido para conhecer o ChefeBot e fortalecer sua jornada.</p>
        <button type="button" onClick={() => setModalCompartilhar(true)}>Fortalecer minha posição</button>
      </section>

      {modalPresenteFoto && (
        <div className="cf-preview-modal-backdrop" role="presentation" onClick={() => setModalPresenteFoto(false)}>
          <div className="cf-preview-modal" role="dialog" aria-modal="true" aria-label="Presente bloqueado pela missão de foto" onClick={(event) => event.stopPropagation()}>
            <p className="cf-preview-kicker">MEUS PRESENTES</p>
            <div className="cf-photo-mission" style={{ marginTop: 0 }}>
              <strong>🎁 Seu presente está garantido</strong>
              <p>Adicione uma foto ao seu perfil para desbloquear. Você faz esta missão só uma vez.</p>
              <button
                type="button"
                className="cf-mobile-sheet-primary"
                onClick={() => {
                  setModalPresenteFoto(false)
                  onAviso('Foto simulada no Preview. Nenhum arquivo foi enviado e nenhum presente real foi liberado.')
                }}
              >
                Adicionar foto e desbloquear
              </button>
            </div>
            <button type="button" className="cf-preview-modal-cancel" onClick={() => setModalPresenteFoto(false)}>Voltar</button>
          </div>
        </div>
      )}

      {modalCompartilhar && (
        <div className="cf-preview-modal-backdrop" role="presentation" onClick={() => setModalCompartilhar(false)}>
          <div className="cf-preview-modal" role="dialog" aria-modal="true" aria-label="Compartilhar indicação" onClick={(event) => event.stopPropagation()}>
            <h2>Indicar amigo</h2>
            <p>Escolha onde deseja compartilhar. No Preview, nenhuma mensagem será enviada.</p>
            {['WhatsApp', 'Instagram', 'Telegram', 'Facebook', 'Copiar link'].map((canal) => (
              <button type="button" key={canal} onClick={() => simularCompartilhamento(canal)}>{canal}</button>
            ))}
            <button type="button" className="cf-preview-modal-cancel" onClick={() => setModalCompartilhar(false)}>Cancelar</button>
          </div>
        </div>
      )}

      {modalRankingConsentimento && (
        <RankingConsentModal
          privacidade={{
            participaCampanha: false,
            finalidades: [
              { finalidade: 'ranking_primeiro_nome', texto: 'Nome', textoVersao: 'preview-v1', disponivel: true, motivoIndisponivel: null, estado: 'revogado', atualizadoEm: null },
              { finalidade: 'ranking_telefone_mascarado', texto: 'Telefone', textoVersao: 'preview-v1', disponivel: true, motivoIndisponivel: null, estado: 'revogado', atualizadoEm: null },
            ],
          }}
          carregando={false}
          salvando={null}
          erro=""
          onAceitar={() => {
            setModalRankingConsentimento(false)
            setRankingAtivadoPreview(true)
            setMostrarRanking(true)
            onAviso('Participação simulada no Preview. Nenhuma autorização real foi salva.')
          }}
          onRecusar={() => setModalRankingConsentimento(false)}
        />
      )}
    </div>
  )
}

// Selo do status social (Campeão/Prata/Bronze/Elite) herdado do Top 10 da
// temporada anterior — concentrado no card de Fidelidade/Ranking da área
// autenticada /cliente (nunca no checkout/cardápio). Campeão ganha um
// acabamento premium (fundo navy sólido + coroa); Prata/Bronze/Elite têm um
// selo compacto próprio, nas mesmas cores já usadas em FidelidadeRankingScreen.
const CORES_SELO_STATUS_SOCIAL: Record<Exclude<StatusTemporadaSocial, null | 'campeao'>, { bg: string; fg: string }> = {
  prata: { bg: 'linear-gradient(110deg, #eef2f6, #d9e1e8)', fg: '#4a5568' },
  bronze: { bg: 'linear-gradient(110deg, #f3ded0, #e6b58b)', fg: '#7b4322' },
  elite: { bg: 'linear-gradient(110deg, #e7f0ff, #d5e6ff)', fg: '#2a548f' },
}
const ICONE_STATUS_SOCIAL: Record<Exclude<StatusTemporadaSocial, null>, string> = {
  campeao: '👑', prata: '🥈', bronze: '🥉', elite: '✦',
}

type StatusSocialFidelidadeBadgeProps = {
  status: StatusTemporadaSocial
  onCompartilhar: () => void
  compartilhando: boolean
}

function StatusSocialFidelidadeBadge({ status, onCompartilhar, compartilhando }: StatusSocialFidelidadeBadgeProps) {
  if (!status) return null
  if (status === 'campeao') {
    return (
      <div style={{ background: cores.navyCard, color: cores.navyCardTexto, borderRadius: 16, padding: '16px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 30 }} aria-hidden="true">👑</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ display: 'block', fontSize: 14.5, color: cores.amarelo }}>Campeão da temporada anterior</strong>
          <span style={{ fontSize: 11.5, opacity: 0.85 }}>Sua vantagem de largada já está aplicada nesta temporada.</span>
        </div>
        <button
          type="button"
          onClick={onCompartilhar}
          disabled={compartilhando}
          style={{ flex: 'none', border: 0, borderRadius: 10, padding: '8px 12px', background: cores.amarelo, color: cores.amareloTexto, fontWeight: 700, fontSize: 11.5, cursor: 'pointer', opacity: compartilhando ? 0.6 : 1 }}
        >
          {compartilhando ? '...' : 'Compartilhar'}
        </button>
      </div>
    )
  }
  const estilo = CORES_SELO_STATUS_SOCIAL[status]
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 999, background: estilo.bg, color: estilo.fg, fontWeight: 800, fontSize: 12 }}>
        <span aria-hidden="true">{ICONE_STATUS_SOCIAL[status]}</span>
        {NOME_STATUS_TEMPORADA[status]} · temporada anterior
      </span>
      <button
        type="button"
        onClick={onCompartilhar}
        disabled={compartilhando}
        style={{ flex: 'none', border: `1px solid ${cores.cardBorda}`, borderRadius: 10, padding: '6px 10px', background: 'transparent', color: cores.textoSecundario, fontWeight: 700, fontSize: 11, cursor: 'pointer', opacity: compartilhando ? 0.6 : 1 }}
      >
        {compartilhando ? '...' : 'Compartilhar'}
      </button>
    </div>
  )
}

type FidelidadeMobileScreenProps = {
  nome: string
  saldo: number
  meta: number
  faltam: number
  progresso: number
  diasRestantes: number | null
  ranking: PainelFidelidade['ranking']
  statusSocial: StatusTemporadaSocial
  aviso: string
  onSair: () => void
  onPresentes: () => void
  onExtrato: () => void
  onRanking: () => void
  onIndicacao: () => void
  onCompartilharStatus: () => void
  compartilhandoStatus: boolean
  indicando: boolean
  compartilhamentoLiberado: boolean
  fotoPerfilUrl?: string | null
  onEditarFoto?: () => void
}

/** Tela oficial de Fidelidade usada pelo cliente autenticado e pelo Preview.
 * O componente só recebe dados já calculados pelo servidor; não cria regra,
 * pontuação, recompensa ou posição localmente. */
function FidelidadeMobileScreen({
  nome, saldo, meta, faltam, progresso, diasRestantes, ranking, statusSocial, aviso,
  onSair, onPresentes, onExtrato, onRanking, onIndicacao, onCompartilharStatus, compartilhandoStatus, indicando, compartilhamentoLiberado, fotoPerfilUrl = null, onEditarFoto,
}: FidelidadeMobileScreenProps) {
  const primeiroNome = nome.split(' ')[0] || 'Cliente'
  const inicial = primeiroNome.slice(0, 1).toUpperCase()
  const participantesDestaque = ranking?.participantes.lista.slice(0, 3) ?? []
  const participantesRestantes = Math.max((ranking?.participantes.total ?? 0) - participantesDestaque.length, 0)
  const progressoSeguro = Math.max(0, Math.min(100, progresso))

  return (
    <main className="cf-preview-phone" aria-label="Minha fidelidade">
      <header className="cf-preview-header">
        <div className="pilot-profile-photo">
          <div className="cf-preview-avatar" aria-hidden="true">{fotoPerfilUrl ? <img src={fotoPerfilUrl} alt="" /> : inicial}</div>
          {onEditarFoto && <button type="button" className="pilot-profile-avatar-edit" onClick={onEditarFoto} aria-label="Editar foto do perfil"><Pencil size={15} aria-hidden="true" /></button>}
        </div>
        <div className="cf-preview-greeting"><span>Olá,</span><strong>{primeiroNome}</strong></div>
        <button type="button" onClick={onSair} aria-label="Sair da conta">Sair</button>
      </header>

      {aviso && <div className="cf-preview-notice" role="status">{aviso}</div>}

      {statusSocial && (
        <div style={{ margin: '0 0 14px' }}>
          <StatusSocialFidelidadeBadge status={statusSocial} onCompartilhar={onCompartilharStatus} compartilhando={compartilhandoStatus} />
        </div>
      )}

      <section className="cf-preview-stars" aria-label="Resumo das Estrelas">
        <div className="pilot-stars-balance"><p className="cf-preview-kicker">Suas Estrelas</p>
          <strong className="cf-preview-balance">{saldo}</strong></div>
        <div className="cf-preview-progress-title"><strong>Próximo presente</strong><strong>{progressoSeguro}%</strong></div>
        <div className="cf-preview-progress" aria-label={`${progressoSeguro}% do próximo presente`}>
          <span style={{ width: `${progressoSeguro}%` }}><i /></span><b aria-hidden="true">🔥</b>
        </div>
        <div className="cf-preview-progress-copy">
          <strong>{saldo} de {meta} Estrelas</strong><span>Faltam {faltam}</span>
        </div>
        <div className="cf-preview-season"><Clock3 size={14} /> Temporada atual · {diasRestantes === null ? 'em andamento' : `${diasRestantes} dias restantes`}</div>
        <div className="cf-preview-rule"><Info size={18} /><span>Juntou {meta} Estrelas = ganha 1 presente.</span></div>
        <div className="cf-preview-actions">
          <button type="button" onClick={onPresentes}><Gift size={18} /> Meus presentes</button>
          <button type="button" onClick={onExtrato}><List size={18} /> Extrato</button>
        </div>
      </section>

      <button type="button" className="cf-preview-ranking" onClick={onRanking} aria-label={ranking?.participaCampanha ? 'Abrir Ranking do Chefe' : 'Ativar Ranking do Chefe'}>
        <div className="cf-preview-ranking-top">
          <span className="cf-preview-trophy"><Trophy size={24} /></span>
          <span className="cf-preview-ranking-title"><small>RANKING DO CHEFE</small><strong>{ranking?.participaCampanha ? 'Sua posição' : 'Entre na disputa'}</strong>{ranking?.participaCampanha && <b>#{ranking.participantes.posicao ?? ranking.posicao}</b>}</span>
          {ranking?.participaCampanha && (
            <span
              className="cf-preview-ranking-faces"
              aria-label={`${participantesDestaque.length} perfis em destaque e +${participantesRestantes} participantes restantes`}
            >
              {participantesDestaque.map((participante, index) => {
                const inicialParticipante = (participante.codinomeSecreto || participante.nomePublico)?.trim().slice(0, 1).toUpperCase() || ''
                const mostrarFotoDoProprioCliente = participante.eVoce && !!fotoPerfilUrl
                return (
                  <i key={participante.posicao} className={`cf-preview-ranking-face cf-preview-ranking-face-${index + 1}`} aria-hidden="true">
                    {mostrarFotoDoProprioCliente
                      ? <img src={fotoPerfilUrl!} alt="" />
                      : inicialParticipante
                        ? <span>{inicialParticipante}</span>
                        : <span className="cf-preview-ranking-face-silhouette"><b /></span>}
                  </i>
                )
              })}
              <i className="cf-preview-ranking-face cf-preview-ranking-face-more" aria-hidden="true">
                +{participantesRestantes}
              </i>
            </span>
          )}
          <ChevronRight size={21} className="cf-preview-ranking-chevron" />
        </div>
        {!ranking?.participaCampanha && (
          <div className="cf-preview-ranking-copy"><ShieldCheck size={20} /><span>Ative para ver sua disputa e o próximo passo.</span></div>
        )}
      </button>

      <section className="cf-preview-referral">
        <div className="cf-preview-gift" aria-hidden="true">🎁</div>
        <p className="cf-preview-kicker">INDICAÇÃO</p>
        <h2>{compartilhamentoLiberado ? 'Fortaleça sua posição' : 'Libere seus convites'}</h2>
        <p>{compartilhamentoLiberado
          ? 'Convide alguém conhecido para conhecer o ChefeBot e fortalecer sua jornada.'
          : 'Faça seu primeiro pedido confirmado para liberar convites e começar a fortalecer sua posição.'}</p>
        <button type="button" onClick={compartilhamentoLiberado ? onIndicacao : () => { window.location.href = '/pedido' }} disabled={indicando}>
          {indicando ? 'Aguarde...' : compartilhamentoLiberado ? 'Fortalecer minha posição' : 'Fazer primeiro pedido'}
        </button>
      </section>
    </main>
  )
}

type PrivacidadeRankingControlsProps = {
  privacidade: PreferenciasPrivacidadeRanking | null
  carregando: boolean
  salvando: FinalidadePrivacidadeRanking | 'todas' | null
  erro: string
  onAlterar: (
    finalidade: FinalidadePrivacidadeRanking,
    estado: 'concedido' | 'revogado',
    textoVersao: string | null,
  ) => void
  onRevogarTodas: () => void
}

function PrivacidadeRankingControls({ privacidade, carregando, salvando, erro, onAlterar, onRevogarTodas }: PrivacidadeRankingControlsProps) {
  const opcoesDisponiveis = privacidade?.finalidades.filter((item) => item.disponivel && item.texto && item.textoVersao) ?? []
  const haConsentimentoAtivo = privacidade?.finalidades.some((item) => item.estado === 'concedido') ?? false

  return (
    <section className="cf-ranking-privacy" aria-label="Privacidade no ranking">
      <h2>Suas autorizações</h2>
      <p className="cf-ranking-privacy-hint">Você pode alterar sua participação quando quiser.</p>
      {carregando && <p>Carregando suas preferências…</p>}
      {!carregando && opcoesDisponiveis.length === 0 && (
        <p>Você controla como aparece no ranking.</p>
      )}
      {opcoesDisponiveis.map((opcao) => (
        <label key={opcao.finalidade}>
          <input
            type="checkbox"
            checked={opcao.estado === 'concedido'}
            disabled={salvando !== null}
            onChange={(event) => onAlterar(
              opcao.finalidade,
              event.target.checked ? 'concedido' : 'revogado',
              opcao.textoVersao,
            )}
          />
          <span>{opcao.texto}</span>
        </label>
      ))}
      <p>A foto de perfil não é utilizada enquanto não existir uma fonte oficial autorizada e integrada.</p>
      {haConsentimentoAtivo && (
        <button type="button" disabled={salvando !== null} onClick={onRevogarTodas}>
          {salvando === 'todas' ? 'Revogando…' : 'Revogar todas as autorizações do ranking'}
        </button>
      )}
      {erro && <p role="alert">{erro}</p>}
    </section>
  )
}

type RankingConsentModalProps = {
  privacidade: PreferenciasPrivacidadeRanking | null
  carregando: boolean
  salvando: FinalidadePrivacidadeRanking | 'todas' | null
  erro: string
  onAceitar: () => void
  onRecusar: () => void
}

function RankingConsentModal({ privacidade, carregando, salvando, erro, onAceitar, onRecusar }: RankingConsentModalProps) {
  const podeAceitar = !carregando && privacidade !== null && salvando === null

  return (
    <div className="cf-ranking-consent-backdrop" role="presentation">
      <section className="cf-ranking-consent-modal" role="dialog" aria-modal="true" aria-labelledby="ranking-consent-title">
        <div className="cf-ranking-consent-visual" aria-hidden="true">
          <div className="cf-ranking-consent-icon-row">
            <span className="cf-ranking-consent-spark cf-ranking-consent-spark-one">✦</span>
            <img className="cf-ranking-consent-emoji" src="/assets/ranking/pizza-3d.webp" alt="" aria-hidden="true" />
            <span className="cf-ranking-consent-spark cf-ranking-consent-spark-two">✦</span>
            <img className="cf-ranking-consent-gift" src="/assets/ranking/presente-3d.webp" alt="" aria-hidden="true" />
            <img className="cf-ranking-consent-burger" src="/assets/ranking/hamburguer-3d.webp" alt="" aria-hidden="true" />
            <img className="cf-ranking-consent-soda" src="/assets/ranking/refrigerante-3d.webp" alt="" aria-hidden="true" />
          </div>
          <span className="cf-ranking-consent-people">
            <i className="cf-ranking-consent-person person-one">👩🏻</i>
            <i className="cf-ranking-consent-person person-two">🧑🏽</i>
            <i className="cf-ranking-consent-person person-three">👨🏾</i>
            <b>+8</b>
          </span>
          <div className="cf-ranking-consent-tour">
            <div className="cf-ranking-consent-tour-step tour-step-one"><span>⭐</span><small>Acumule</small></div>
            <i aria-hidden="true">→</i>
            <div className="cf-ranking-consent-tour-step tour-step-two"><span>📈</span><small>Suba</small></div>
            <i aria-hidden="true">→</i>
            <div className="cf-ranking-consent-tour-step tour-step-three"><span>🏆</span><small>Dispute</small></div>
          </div>
          <h2 id="ranking-consent-title">Entre no Ranking do Chefe</h2>
        </div>
        <div className="cf-ranking-consent-info-card">
          <p className="cf-ranking-consent-lead"><strong>Ative para disputar posições.</strong> Veja quem está acima, quanto falta para subir e as missões disponíveis. Bônus do Ranking não alteram suas Estrelas da fidelidade.</p>
          <div className="cf-ranking-consent-privacy"><span className="cf-ranking-consent-privacy-icon" aria-hidden="true">🎭</span><span className="cf-ranking-consent-privacy-copy"><strong>Jogo secreto durante a temporada.</strong><span> Você aparece com um codinome. No encerramento, seu primeiro nome e sua foto de perfil (se cadastrada) ficam visíveis no Ranking por 30 dias para manter sua colocação pública.</span></span></div>
          <div className="cf-ranking-consent-privacy"><span className="cf-ranking-consent-privacy-icon" aria-hidden="true">✓</span><span className="cf-ranking-consent-privacy-copy"><strong>Você continua no controle.</strong><span> Pode sair do Ranking a qualquer momento; ao sair, o perfil deixa de ser revelado e a colocação não é mantida publicamente.</span></span></div>
        </div>
        {carregando && <p>Carregando sua autorização…</p>}
        {!carregando && privacidade === null && (
          <p>Não foi possível carregar o Ranking agora. Tente novamente pela página de Fidelidade.</p>
        )}
        {erro && <p className="cf-ranking-consent-error" role="alert">{erro}</p>}
        {privacidade !== null && (
          <button
            type="button"
            className="cf-ranking-consent-primary"
            disabled={!podeAceitar}
            onClick={onAceitar}
          >
            {salvando ? 'Ativando…' : <span>Aceitar regra e entrar no Ranking</span>}
          </button>
        )}
        <button type="button" className="cf-ranking-consent-secondary" onClick={onRecusar} disabled={salvando !== null}>Talvez depois</button>
        <small>Ao entrar, você aceita a regra oficial do jogo secreto e da revelação final por 30 dias.</small>
        <style>{`.cf-ranking-consent-info-card{margin:12px 0 10px;padding:11px 12px 10px;border:1px solid #e7eefb;border-radius:14px;background:#f7faff}.cf-ranking-consent-lead{margin:0!important}.cf-ranking-consent-lead strong{color:#2d4262;font-weight:800}.cf-ranking-consent-info-card .cf-ranking-consent-privacy{margin:9px 0 0;padding:9px 0 0;border-top:1px solid #e5edf9;background:transparent}.cf-ranking-consent-people{position:absolute;left:0;bottom:0;display:flex;align-items:center;gap:2px;padding:3px 5px 3px 3px;border-radius:20px;background:rgba(255,255,255,.9);box-shadow:0 4px 12px rgba(47,67,98,.12);animation:cf-ranking-consent-people-float 2.8s ease-in-out infinite}.cf-ranking-consent-person{display:flex;width:23px;height:23px;align-items:center;justify-content:center;border:2px solid #fff;border-radius:50%;background:#f8d8d5;font-size:13px;font-style:normal;line-height:1}.cf-ranking-consent-person+.cf-ranking-consent-person{margin-left:-7px}.cf-ranking-consent-people b{display:flex;width:23px;height:23px;align-items:center;justify-content:center;border-radius:50%;background:#4f86ed;color:#fff;font-size:9px}.person-two{background:#f8e5bd}.person-three{background:#d6e7f7}.person-two{animation:cf-ranking-consent-person-bob 2s ease-in-out .2s infinite}.person-three{animation:cf-ranking-consent-person-bob 2s ease-in-out .45s infinite}@keyframes cf-ranking-consent-people-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}@keyframes cf-ranking-consent-person-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}@media (prefers-reduced-motion:reduce){.cf-ranking-consent-people,.cf-ranking-consent-person{animation:none}}`}</style>
        <style>{`.cf-ranking-consent-modal{padding:30px 22px 24px}.cf-ranking-consent-visual{width:200px;height:122px;margin:0 auto 8px;border-radius:30px;background:radial-gradient(circle at 50% 25%,rgba(255,247,219,.9),rgba(255,255,255,0) 56%),linear-gradient(145deg,#fff6f3,#f6f9ff);box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 10px 24px rgba(62,84,119,.1)}.cf-ranking-consent-emoji{left:78px;top:18px;font-size:45px;filter:drop-shadow(0 7px 6px rgba(205,135,48,.22));animation:cf-ranking-consent-bob-premium 1.8s ease-in-out infinite}.cf-ranking-consent-gift{right:31px;bottom:47px;font-size:29px;filter:drop-shadow(0 5px 5px rgba(211,151,35,.3));animation:cf-ranking-consent-gift-premium 2.1s ease-in-out .2s infinite}.cf-ranking-consent-spark{font-size:22px;text-shadow:0 0 10px rgba(246,185,25,.4)}.cf-ranking-consent-spark-one{left:33px;top:23px}.cf-ranking-consent-spark-two{right:55px;top:12px;font-size:15px}.cf-ranking-consent-people{left:50%;bottom:10px;transform:translateX(-50%);gap:4px;padding:5px 8px 5px 5px;border:1px solid rgba(255,255,255,.95);border-radius:24px;background:rgba(255,255,255,.92);box-shadow:0 7px 18px rgba(47,67,98,.16);animation:cf-ranking-consent-people-premium 2.8s ease-in-out infinite}.cf-ranking-consent-person{width:31px;height:31px;border-width:2px;font-size:18px;box-shadow:0 2px 6px rgba(36,53,79,.12)}.cf-ranking-consent-person+.cf-ranking-consent-person{margin-left:-9px}.cf-ranking-consent-people b{width:31px;height:31px;font-size:11px;box-shadow:0 3px 8px rgba(79,134,237,.25)}.cf-ranking-consent-eyebrow{margin-bottom:9px!important}.cf-ranking-consent-modal h2{font-size:25px}.cf-ranking-consent-info-card{margin-top:16px;padding:14px 14px 12px}.cf-ranking-consent-lead{font-size:13.5px;line-height:1.55}.cf-ranking-consent-privacy{margin-top:11px!important;padding-top:10px!important}@keyframes cf-ranking-consent-bob-premium{0%,100%{transform:translateY(0) rotate(-3deg) scale(1)}50%{transform:translateY(-8px) rotate(3deg) scale(1.06)}}@keyframes cf-ranking-consent-gift-premium{0%,100%{transform:translateY(0) rotate(0) scale(1)}50%{transform:translateY(-7px) rotate(-7deg) scale(1.08)}}@keyframes cf-ranking-consent-people-premium{0%,100%{transform:translateX(-50%) translateY(0)}50%{transform:translateX(-50%) translateY(-5px)}}@media (prefers-reduced-motion:reduce){.cf-ranking-consent-emoji,.cf-ranking-consent-gift,.cf-ranking-consent-people{animation:none}}`}</style>
        <style>{`.cf-ranking-consent-visual{height:auto;min-height:142px;padding:14px 0 12px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:space-between}.cf-ranking-consent-icon-row{display:flex;align-items:center;justify-content:center;gap:20px;width:100%;height:78px}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji,.cf-ranking-consent-icon-row .cf-ranking-consent-gift,.cf-ranking-consent-icon-row .cf-ranking-consent-spark{position:static}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{font-size:48px}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{font-size:31px}.cf-ranking-consent-icon-row .cf-ranking-consent-spark-one{font-size:22px}.cf-ranking-consent-icon-row .cf-ranking-consent-spark-two{font-size:16px}.cf-ranking-consent-people{position:static;transform:none;margin:0 auto;animation-name:cf-ranking-consent-people-static-float}@keyframes cf-ranking-consent-people-static-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}`}</style>
        <style>{`.cf-ranking-consent-info-card{text-align:center}.cf-ranking-consent-info-card .cf-ranking-consent-privacy{justify-content:center}.cf-ranking-consent-visual{width:100%}.cf-ranking-consent-people{align-self:center;margin-left:auto;margin-right:auto}`}</style>
        <style>{`.cf-ranking-consent-icon-row{gap:15px}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{position:static;font-size:29px;line-height:1;filter:drop-shadow(0 5px 5px rgba(176,106,38,.22));animation:cf-ranking-consent-burger-premium 2.4s ease-in-out .35s infinite}@keyframes cf-ranking-consent-burger-premium{0%,100%{transform:translateY(0) rotate(0) scale(1)}50%{transform:translateY(-7px) rotate(6deg) scale(1.08)}}@media (prefers-reduced-motion:reduce){.cf-ranking-consent-burger{animation:none}}`}</style>
        <style>{`.cf-ranking-consent-primary{position:relative;display:flex;align-items:center;justify-content:center}.cf-ranking-consent-badge{position:absolute;top:-9px;right:12px;display:inline-flex;align-items:center;padding:4px 7px;border:2px solid #fff;border-radius:999px;background:#f5b719;color:#5b4100;font-size:8px;font-weight:800;letter-spacing:.05em;line-height:1;box-shadow:0 4px 9px rgba(185,132,18,.25)}`}</style>
        <style>{`.cf-ranking-consent-modal{padding-top:72px}.cf-ranking-consent-visual{min-height:340px;padding:44px 0 38px;margin-bottom:28px;justify-content:flex-start}.cf-ranking-consent-icon-row{height:130px}.cf-ranking-consent-people{margin-top:10px}`}</style>
        <style>{`.cf-ranking-consent-modal h2{font-weight:800;letter-spacing:-.035em;color:#233452;text-wrap:balance}`}</style>
        <style>{`.cf-ranking-consent-visual{min-height:190px;padding:20px 0 15px;margin-bottom:17px;border-radius:28px;background:radial-gradient(circle at 50% 42%,rgba(255,239,186,.9) 0,rgba(255,247,222,.52) 28%,rgba(247,250,255,0) 69%),linear-gradient(145deg,#fffaf7,#f7faff);box-shadow:inset 0 1px 0 rgba(255,255,255,.95),0 8px 22px rgba(62,84,119,.07)}.cf-ranking-consent-icon-row{height:92px;align-items:flex-start;padding-top:4px}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{transform:translateY(8px)}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{transform:translateY(13px)}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{transform:translateY(17px)}.cf-ranking-consent-people{margin-top:0}`}</style>
        <style>{`.cf-ranking-consent-tour{display:flex;align-items:center;justify-content:center;gap:7px;margin-top:13px;padding:6px 10px;border:1px solid rgba(255,255,255,.9);border-radius:18px;background:rgba(255,255,255,.7);box-shadow:0 4px 12px rgba(67,86,116,.08)}.cf-ranking-consent-tour-step{display:flex;align-items:center;gap:4px;color:#53647a;font-size:9px;font-weight:700;animation:cf-ranking-consent-tour-pulse 3.6s ease-in-out infinite}.cf-ranking-consent-tour-step span{font-size:15px;line-height:1}.cf-ranking-consent-tour-step small{font-size:9px}.cf-ranking-consent-tour>i{color:#9aa9bc;font-size:13px;font-style:normal;animation:cf-ranking-consent-tour-arrow 3.6s ease-in-out infinite}.tour-step-two{animation-delay:1.2s}.tour-step-three{animation-delay:2.4s}.cf-ranking-consent-tour>i:nth-of-type(2){animation-delay:1.8s}@keyframes cf-ranking-consent-tour-pulse{0%,100%{opacity:.45;transform:translateY(0) scale(.95)}14%,30%{opacity:1;transform:translateY(-3px) scale(1.06)}45%{opacity:.45;transform:translateY(0) scale(.95)}}@keyframes cf-ranking-consent-tour-arrow{0%,100%{opacity:.35}20%,45%{opacity:1;transform:translateX(2px)}}@media (prefers-reduced-motion:reduce){.cf-ranking-consent-tour-step,.cf-ranking-consent-tour>i{animation:none}}`}</style>
        <style>{`.cf-ranking-consent-visual{perspective:none;transform:none;transform-style:flat}.cf-ranking-consent-icon-row{perspective:none;transform:none;transform-style:flat}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{animation:cf-ranking-consent-bob-premium 1.8s ease-in-out infinite}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{animation:cf-ranking-consent-gift-premium 2.1s ease-in-out .2s infinite}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{animation:cf-ranking-consent-burger-premium 2.4s ease-in-out .35s infinite}.cf-ranking-consent-icon-row .cf-ranking-consent-spark{animation:cf-ranking-consent-twinkle 1.4s ease-in-out infinite}.cf-ranking-consent-people{transform-style:flat;animation:cf-ranking-consent-people-static-float 2.8s ease-in-out infinite}.cf-ranking-consent-tour{transform:none;transform-style:flat}`}</style>
        <style>{`.cf-ranking-consent-icon-row img{display:block;object-fit:contain}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{width:62px;height:62px}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{width:53px;height:53px}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{width:56px;height:56px}`}</style>
        <style>{`.cf-ranking-consent-icon-row{gap:22px}.cf-ranking-consent-icon-row img{will-change:transform;animation-timing-function:ease-in-out!important}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{width:82px;height:82px;animation-duration:4.8s!important}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{width:104px;height:104px;animation-duration:5.6s!important}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{width:76px;height:76px;animation-duration:5.1s!important}`}</style>
        <style>{`.cf-ranking-consent-icon-row{gap:7px}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{width:140px;height:140px}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{width:132px;height:132px}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{width:128px;height:128px}.cf-ranking-consent-icon-row .cf-ranking-consent-soda{width:124px;height:124px;object-fit:contain;filter:drop-shadow(0 8px 7px rgba(112,39,22,.22));animation:cf-ranking-consent-soda-float 5.4s ease-in-out .5s infinite}@keyframes cf-ranking-consent-soda-float{0%,100%{transform:translateY(12px) rotate(-3deg)}50%{transform:translateY(-3px) rotate(4deg) scale(1.04)}}`}</style>
        <style>{`.cf-ranking-consent-visual{width:100%!important;min-height:248px!important;height:auto!important;padding:10px 0 16px;margin-bottom:24px;overflow:visible}.cf-ranking-consent-icon-row{position:relative;display:block;width:100%!important;height:164px;overflow:visible}.cf-ranking-consent-icon-row .cf-ranking-consent-spark{position:absolute}.cf-ranking-consent-icon-row img{position:absolute!important;display:block}.cf-ranking-consent-icon-row .cf-ranking-consent-spark-one{left:7%;top:57px}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{left:4%;top:20px}.cf-ranking-consent-icon-row .cf-ranking-consent-spark-two{left:47%;right:auto;top:13px}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{left:35%;top:-90px}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{right:2%;top:2px}.cf-ranking-consent-icon-row .cf-ranking-consent-soda{right:28%;top:74px}.cf-ranking-consent-people{margin-top:0}.cf-ranking-consent-tour{margin-top:15px}`}</style>
        <style>{`.cf-ranking-consent-visual{padding-top:12px;padding-bottom:14px;margin-bottom:26px}.cf-ranking-consent-people{margin-top:4px}.cf-ranking-consent-tour{margin-top:18px}.cf-ranking-consent-modal h2{margin-bottom:18px}.cf-ranking-consent-info-card{margin-top:0;padding:16px 16px 14px}.cf-ranking-consent-info-card .cf-ranking-consent-lead{margin-top:0!important;margin-bottom:0!important}.cf-ranking-consent-info-card .cf-ranking-consent-privacy{margin-top:14px!important;margin-bottom:0}.cf-ranking-consent-primary{margin-top:4px}.cf-ranking-consent-secondary{margin-top:10px}`}</style>
        <style>{`.cf-ranking-consent-modal{--consent-space-1:8px;--consent-space-2:12px;--consent-space-3:16px;--consent-space-4:24px}.cf-ranking-consent-icon-row{margin-bottom:var(--consent-space-1)}.cf-ranking-consent-people{margin-top:var(--consent-space-1)}.cf-ranking-consent-tour{margin-top:var(--consent-space-3)}.cf-ranking-consent-visual{margin-bottom:var(--consent-space-4)!important}.cf-ranking-consent-modal h2{margin:0 0 var(--consent-space-3)!important}.cf-ranking-consent-info-card{margin:0 0 var(--consent-space-3)!important;padding:var(--consent-space-3) var(--consent-space-3) var(--consent-space-2)!important}.cf-ranking-consent-info-card .cf-ranking-consent-lead{margin:0!important}.cf-ranking-consent-info-card .cf-ranking-consent-privacy{margin:var(--consent-space-2) 0 0!important}.cf-ranking-consent-primary{margin-top:0!important}.cf-ranking-consent-secondary{margin-top:var(--consent-space-2)!important}.cf-ranking-consent-modal>small{margin-top:var(--consent-space-2)!important}`}</style>
        <style>{`.cf-ranking-consent-backdrop{padding:10px!important}.cf-ranking-consent-modal{width:min(calc(100vw - 20px),420px)!important}`}</style>
        <style>{`@media(max-width:420px){.cf-ranking-consent-privacy{white-space:normal!important;align-items:flex-start!important;text-align:left!important}.cf-ranking-consent-privacy-copy{white-space:normal!important;flex-direction:column;align-items:flex-start;line-height:1.25!important}.cf-ranking-consent-privacy-copy>span{margin-top:2px}}`}</style>
        <style>{`.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{filter:drop-shadow(0 17px 12px rgba(92,55,20,.3))}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{filter:drop-shadow(0 19px 14px rgba(173,112,19,.34))}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{filter:drop-shadow(0 18px 13px rgba(72,39,18,.31))}.cf-ranking-consent-icon-row .cf-ranking-consent-soda{filter:drop-shadow(0 18px 14px rgba(74,28,20,.33))}`}</style>
        <style>{`.cf-ranking-consent-modal{background:linear-gradient(145deg,rgba(255,253,248,.98) 0%,rgba(249,251,255,.98) 54%,rgba(238,246,255,.98) 100%)!important;border:1px solid rgba(255,255,255,.92)!important;box-shadow:0 28px 80px rgba(24,43,76,.32),0 8px 24px rgba(79,134,237,.1),inset 0 1px 0 rgba(255,255,255,.95)!important;backdrop-filter:blur(14px)}.cf-ranking-consent-visual{background:radial-gradient(circle at 50% 44%,rgba(255,226,126,.2),rgba(255,255,255,0) 58%),linear-gradient(145deg,rgba(255,250,244,.78),rgba(242,248,255,.72))!important;border:1px solid rgba(255,255,255,.86);box-shadow:inset 0 1px 0 rgba(255,255,255,.98),0 12px 28px rgba(62,84,119,.11)!important}.cf-ranking-consent-info-card{background:rgba(246,250,255,.78)!important;border:1px solid rgba(199,216,244,.7)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.85)}`}</style>
        <style>{`.cf-ranking-consent-info-card{background:transparent!important;border:0!important;box-shadow:none!important;padding:0!important}.cf-ranking-consent-modal h2{font-size:27px!important;font-weight:800!important;letter-spacing:-.035em;color:#172945;line-height:1.08!important}.cf-ranking-consent-lead{max-width:310px;margin-left:auto!important;margin-right:auto!important;color:#536781!important;font-size:14px!important;line-height:1.55!important}.cf-ranking-consent-lead strong{color:#20395e;font-weight:800}.cf-ranking-consent-privacy{background:rgba(255,255,255,.55)!important;border-color:rgba(191,208,235,.7)!important;color:#61738b!important}`}</style>
        <style>{`.cf-ranking-consent-info-card{width:100%;text-align:center!important}.cf-ranking-consent-lead{display:block;width:100%;max-width:none!important;text-align:center!important}`}</style>
        <style>{`.cf-ranking-consent-privacy{display:flex!important;align-items:center;justify-content:center;gap:8px;min-height:38px;padding:7px 12px!important;text-align:left;white-space:nowrap}.cf-ranking-consent-privacy-icon{font-size:16px;line-height:1}.cf-ranking-consent-privacy-copy{display:inline-flex;align-items:center;gap:0;line-height:1;white-space:nowrap}.cf-ranking-consent-privacy-copy strong{color:#415a7c;font-size:11px;font-weight:800}.cf-ranking-consent-privacy-copy>span{color:#718199;font-size:10px}`}</style>
        <style>{`.cf-ranking-consent-privacy-copy strong{font-size:11.5px}.cf-ranking-consent-privacy-copy>span{font-size:10.5px}.cf-ranking-consent-badge{top:-7px!important;right:10px!important;padding:3px 6px!important;font-size:7px!important;box-shadow:0 3px 7px rgba(185,132,18,.2)!important}.cf-ranking-consent-icon-row .cf-ranking-consent-emoji{animation-duration:5.8s!important}.cf-ranking-consent-icon-row .cf-ranking-consent-gift{animation-duration:6.6s!important}.cf-ranking-consent-icon-row .cf-ranking-consent-burger{animation-duration:6.2s!important}.cf-ranking-consent-icon-row .cf-ranking-consent-soda{animation-duration:6.5s!important}`}</style>
        <style>{`.cf-ranking-consent-privacy{min-height:0!important;margin-top:12px!important;padding:6px 0!important;border:0!important;background:transparent!important;box-shadow:none!important}.cf-ranking-consent-privacy-icon{font-size:14px}.cf-ranking-consent-privacy-copy strong{font-size:11.5px}.cf-ranking-consent-privacy-copy>span{font-size:10.5px}`}</style>
        <style>{`.cf-ranking-consent-visual{margin-bottom:24px!important}.cf-ranking-consent-info-card{margin-bottom:20px!important}.cf-ranking-consent-privacy{margin-top:16px!important;margin-bottom:0!important;padding-top:12px!important;border-top:1px solid rgba(176,196,226,.58)!important;border-radius:0!important}.cf-ranking-consent-primary{margin-top:0!important}`}</style>
        <style>{`.cf-ranking-consent-info-card{margin-bottom:24px!important}.cf-ranking-consent-privacy{position:relative;width:100%!important;margin-left:0!important;margin-right:0!important;justify-content:center!important;align-items:center!important;gap:8px!important;flex-wrap:nowrap;border-top:0!important;padding-top:16px!important;white-space:nowrap;text-align:center}.cf-ranking-consent-privacy::before{content:"";position:absolute;top:0;left:11%;right:11%;height:1px;background:rgba(176,196,226,.58)}.cf-ranking-consent-privacy-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 23px;width:23px;height:23px;border:1px solid rgba(79,134,237,.24);border-radius:50%;background:#e9f1ff;color:#3972d7;font-size:13px;font-weight:900;line-height:1;box-shadow:0 2px 5px rgba(67,107,169,.12)}.cf-ranking-consent-privacy-copy{display:inline-flex;align-items:center;white-space:nowrap;line-height:1.2}.cf-ranking-consent-privacy-copy strong{font-size:11.5px;color:#304d77}.cf-ranking-consent-privacy-copy>span{font-size:10.5px;color:#718199}`}</style>
              <style>{`
          @media(max-width:560px){
            .cf-ranking-consent-backdrop{align-items:center!important;padding:8px!important;overflow:auto!important}
            .cf-ranking-consent-modal{
              width:min(calc(100vw - 16px),390px)!important;
              max-height:calc(100dvh - 16px)!important;
              overflow-y:auto!important;
              overflow-x:hidden!important;
              box-sizing:border-box!important;
              padding:18px 16px 16px!important;
              border-radius:22px!important;
              overscroll-behavior:contain;
            }
            .cf-ranking-consent-visual{
              min-height:178px!important;
              height:auto!important;
              margin:0 0 12px!important;
              padding:6px 0 10px!important;
              overflow:hidden!important;
              border-radius:24px!important;
            }
            .cf-ranking-consent-icon-row{height:112px!important;overflow:hidden!important}
            .cf-ranking-consent-icon-row .cf-ranking-consent-emoji{width:92px!important;height:92px!important;left:2%!important;top:17px!important}
            .cf-ranking-consent-icon-row .cf-ranking-consent-gift{width:88px!important;height:88px!important;left:37%!important;top:-34px!important}
            .cf-ranking-consent-icon-row .cf-ranking-consent-burger{width:86px!important;height:86px!important;right:1%!important;top:13px!important}
            .cf-ranking-consent-icon-row .cf-ranking-consent-soda{width:75px!important;height:75px!important;right:31%!important;top:61px!important}
            .cf-ranking-consent-people{bottom:6px!important}
            .cf-ranking-consent-tour{margin-top:8px!important;padding:5px 8px!important}
            .cf-ranking-consent-modal h2{font-size:23px!important;line-height:1.12!important;margin-bottom:12px!important}
            .cf-ranking-consent-info-card{width:100%!important;margin-bottom:14px!important}
            .cf-ranking-consent-lead{font-size:12.5px!important;line-height:1.45!important;text-align:left!important}
            .cf-ranking-consent-privacy{
              width:100%!important;
              display:flex!important;
              align-items:flex-start!important;
              justify-content:flex-start!important;
              white-space:normal!important;
              text-align:left!important;
              gap:8px!important;
              margin-top:10px!important;
              padding:10px 0 0!important;
            }
            .cf-ranking-consent-privacy::before{left:0!important;right:0!important}
            .cf-ranking-consent-privacy-copy{
              min-width:0!important;
              display:block!important;
              white-space:normal!important;
              line-height:1.35!important;
              overflow-wrap:anywhere!important;
            }
            .cf-ranking-consent-privacy-copy strong{display:block!important;font-size:11px!important;line-height:1.3!important}
            .cf-ranking-consent-privacy-copy>span{display:block!important;margin-top:2px!important;font-size:10px!important;line-height:1.35!important}
            .cf-ranking-consent-primary,.cf-ranking-consent-secondary{min-height:44px!important}
            .cf-ranking-consent-modal>small{font-size:9.5px!important;line-height:1.35!important;overflow-wrap:anywhere}
          }
        `}</style>
</section>
    </div>
  )
}

export default function ClientePage() {
  const router = useRouter()
  // Etapas: carregando → (perfil | confirmar | telefone) → otp → (nome) → perfil.
  // "confirmar" é a experiência de número reconhecido pelo link do WhatsApp:
  // mostra só o número mascarado (produzido no servidor) e nunca pede digitação.
  const [step, setStep] = useState<'carregando' | 'confirmar' | 'telefone' | 'otp' | 'nome' | 'perfil'>('carregando')
  const { pendente: pixPendente } = usePixPendente()
  const [telefone, setTelefone] = useState('')
  const [codigo, setCodigo] = useState('')
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [fidelidade, setFidelidade] = useState<Fidelidade | null>(null)
  const [jornada, setJornada] = useState<Jornada | null>(null)
  const [painel, setPainel] = useState<PainelFidelidade | null>(null)
  const [resultadoRankingAnterior, setResultadoRankingAnterior] = useState<ResultadoRankingRevelado | null>(null)
  const [privacidadeRanking, setPrivacidadeRanking] = useState<PreferenciasPrivacidadeRanking | null>(null)
  const [privacidadeCarregando, setPrivacidadeCarregando] = useState(false)
  const [privacidadeSalvando, setPrivacidadeSalvando] = useState<FinalidadePrivacidadeRanking | 'todas' | null>(null)
  const [privacidadeErro, setPrivacidadeErro] = useState('')
  const [indicacaoToken, setIndicacaoToken] = useState<string | null>(null)
  const [compartilhandoIndicacao, setCompartilhandoIndicacao] = useState(false)
  const [compartilhandoConquista, setCompartilhandoConquista] = useState(false)
  const [compartilhandoDivulgacao, setCompartilhandoDivulgacao] = useState(false)
  const [compartilhandoStatus, setCompartilhandoStatus] = useState(false)
  // Feedback pós-pedido para quem já participa: começa "pendente" ao chegar
  // de um pedido concluído e só vira "creditado" com dado confirmado real do
  // extrato (nunca promete crédito antes da confirmação do servidor).
  const [posPedido, setPosPedido] = useState<{ estado: 'pendente' | 'creditado'; estrelasGanhas?: number; pedidoId: string | null } | null>(null)
  const [resgatando, setResgatando] = useState(false)
  const [resgateErro, setResgateErro] = useState('')
  const [resgatandoPremioTemporada, setResgatandoPremioTemporada] = useState(false)
  const [fotoEnviando, setFotoEnviando] = useState(false)
  const [fotoErro, setFotoErro] = useState('')
  const [mobilePanel, setMobilePanel] = useState<'presentes' | 'extrato' | 'ranking' | null>(null)
  const [rankingConsentModal, setRankingConsentModal] = useState(false)
  const convitePosPedidoRef = useRef(false)
  // Pedido exato que trouxe o cliente de volta (query ?pedido=), usado para o
  // feedback pós-pedido nunca inferir crédito por proximidade de tempo — só
  // pelo pedidoId real (ver detectarCreditoDoPedido).
  const pedidoPosPedidoRef = useRef<string | null>(null)
  // Vínculo reconhecido: token opaco + máscaras vindas do servidor.
  const [waToken, setWaToken] = useState('')
  const [waMascarado, setWaMascarado] = useState('')
  const [waFinal, setWaFinal] = useState('')
  // O OTP em andamento foi enviado pelo vínculo (servidor decide o destino)
  // ou pelo telefone digitado no fluxo manual?
  const [otpViaVinculo, setOtpViaVinculo] = useState(false)
  const [reenvioEm, setReenvioEm] = useState(0)
  // Código de suporte da tentativa atual (P3-XXXXXX): sem PII, correlaciona a
  // telemetria de UMA tentativa; exibido discretamente na tela do código.
  const [traceId, setTraceId] = useState<string | null>(null)
  // Erros LOCAIS de carregamento — nunca viram logout nem troca de etapa.
  const [perfilErro, setPerfilErro] = useState(false)
  const [fidelidadeErro, setFidelidadeErro] = useState(false)
  const [modoPreview, setModoPreview] = useState(false)
  const [previewAviso, setPreviewAviso] = useState('')
  const codigoRef = useRef<HTMLInputElement>(null)
  const fotoInputRef = useRef<HTMLInputElement>(null)
  const fotoOrigemRef = useRef<'presente' | 'ranking' | 'perfil'>('presente')
  const [editandoFotoPerfil, setEditandoFotoPerfil] = useState(false)

  useEffect(() => {
    trackBehavior('app_open', { source: 'cliente', screen: 'cliente' })
    return installBehaviorPageExitTracking('cliente')
  }, [])

  useEffect(() => {
    if (modoPreview) return
    trackBehavior('screen_view', { source: 'cliente', screen: step })
    if (step === 'perfil') {
      trackBehavior('fidelity_open', { source: 'cliente', screen: 'perfil', target: 'fidelity' })
    }
  }, [step, modoPreview])

  useEffect(() => {
    if (modoPreview || mobilePanel !== 'ranking') return
    trackBehavior('ranking_open', { source: 'ranking', screen: 'ranking', target: 'ranking' })
  }, [mobilePanel, modoPreview])

  function entrarPreview() {
    if (!PREVIEW_LOCAL_DISPONIVEL) return
    setModoPreview(true)
    setPreviewAviso('')
    setPerfil(PERFIL_PREVIEW)
    setFidelidade(FIDELIDADE_PREVIEW)
    setJornada(null)
    setPainel(PAINEL_PREVIEW)
    setIndicacaoToken('preview-local')
    setPerfilErro(false)
    setFidelidadeErro(false)
    setErro('')
    setStep('perfil')
  }

  // Retorno seguro pós-login (ex.: veio de "Pedido" no menu inferior sem
  // sessão ativa): só aceita destinos de uma allowlist explícita, nunca uma
  // URL externa/absoluta vinda do navegador — evita open redirect.
  function nextPermitidoAtual(): string | null {
    try {
      const params = new URLSearchParams(window.location.search)
      return destinoNextPermitido(params.get('next'))
    } catch {
      return null
    }
  }

  function abrirSacola() {
    if (modoPreview) {
      setPreviewAviso('A sacola não é aberta no Preview para impedir qualquer pedido real.')
      return
    }
    try { sessionStorage.setItem(CF_OPEN_CART_KEY, '1') } catch {}
    router.push('/pedido')
  }

  // ==========================================================================
  // MÁQUINA DE ESTADOS PÓS-OTP (determinística)
  // Depois de um OTP válido, o SERVIDOR é a fonte da verdade da próxima tela
  // (resposta atômica do verificar: next = "name" | "points"). Nenhuma
  // consulta a perfil/fidelidade participa dessa decisão, e nenhuma falha de
  // carregamento devolve o cliente para "Encontramos seu WhatsApp".
  // ==========================================================================

  // Sessão recém-criada vive PRIMEIRO em memória (funciona mesmo com
  // sessionStorage bloqueado); o storage é só persistência best-effort.
  const sessaoMemRef = useRef<string | null>(null)
  // Depois de um OTP validado nesta página, iniciarSemSessao é proibido.
  const otpValidadoRef = useRef(false)
  // Ticket de ativação do perfil (opaco, uso único, só para o PATCH do nome
  // quando cookie/JWE falharem) — nunca persiste em storage, nunca reenviado
  // depois de consumido (êxito ou falha). Ver clienteAuth.ts.
  const ativacaoTicketRef = useRef<string | null>(null)

  async function carregarIdentidade(): Promise<void> {
    setPerfilErro(false)
    try {
      const res = await fetchCliente('/api/cliente/perfil', { cache: 'no-store' }, sessaoMemRef.current)
      telemetria('profile_request_status', { status: res.status, trace: traceId })
      if (res.ok) { setPerfil(await res.json()); return }
    } catch {}
    // Falha (inclusive 401 transitório) NUNCA desloga nem muda de etapa —
    // só marca o erro local com "Tentar novamente".
    setPerfilErro(true)
  }

  // Reconhece indicações convertidas em pedido válido a partir do extrato já
  // confirmado no servidor — nunca client-side "acha" que converteu; só
  // confirma um movimento de crédito que já existe no ledger. O marcador
  // local evita repetir o evento a cada recarregamento da tela.
  async function carregarFidelidade(): Promise<void> {
    setFidelidadeErro(false)
    try {
      const res = await fetchCliente('/api/cliente/fidelidade', { cache: 'no-store' }, sessaoMemRef.current)
      telemetria('fidelity_request_status', { status: res.status, trace: traceId })
      if (res.ok) {
        const data = await res.json()
        setFidelidade(data)
        if (Array.isArray(data?.extrato)) {
          // "Indicação convertida" agora é um fato registrado no servidor no
          // exato instante do crédito (fidelidadeEfeitos.ts), nunca inferido
          // aqui por regex/diff de extrato + localStorage (correção do #445).
          setPosPedido((atual) => {
            if (atual?.estado !== 'pendente') return atual
            const credito = detectarCreditoDoPedido(data.extrato as Movimento[], atual.pedidoId)
            return credito ? { ...atual, estado: 'creditado', estrelasGanhas: credito.pontos } : atual
          })
        }
        return
      }
    } catch {}
    setFidelidadeErro(true)
  }

  async function carregarJornada(): Promise<void> {
    // Best-effort, nunca bloqueia nem afeta o card de pontos: a Jornada do
    // Chef é uma camada separada, opcional (feature flag), sem estado de
    // erro próprio na tela — ausência de dados só oculta o card.
    try {
      const res = await fetchCliente('/api/cliente/jornada-chef', { cache: 'no-store' }, sessaoMemRef.current)
      if (res.ok) setJornada(await res.json())
    } catch {}
  }

  async function carregarPainel(): Promise<PainelFidelidade | null> {
    try {
      const res = await fetchCliente('/api/cliente/fidelidade/painel', { cache: 'no-store' }, sessaoMemRef.current)
      if (res.ok) { const dados = await res.json() as PainelFidelidade; setPainel(dados); return dados }
    } catch {}
    return null
  }

  async function carregarResultadoRankingRecente(): Promise<void> {
    if (modoPreview) return
    try {
      const res = await fetchCliente('/api/cliente/ranking/resultado-recente', { cache: 'no-store' }, sessaoMemRef.current)
      if (!res.ok) return
      const data = await res.json().catch(() => ({}))
      setResultadoRankingAnterior(data?.resultado ?? null)
    } catch {}
  }

  async function carregarPrivacidadeRanking(): Promise<PreferenciasPrivacidadeRanking | null> {
    setPrivacidadeCarregando(true)
    setPrivacidadeErro('')
    try {
      const res = await fetchCliente('/api/cliente/privacidade/ranking', { cache: 'no-store' }, sessaoMemRef.current)
      if (res.ok) {
        const data = await res.json() as PreferenciasPrivacidadeRanking
        setPrivacidadeRanking(data)
        setPrivacidadeCarregando(false)
        return data
      }
      setPrivacidadeErro('Não conseguimos carregar suas preferências agora.')
    } catch {
      setPrivacidadeErro('Não conseguimos carregar suas preferências agora.')
    }
    setPrivacidadeCarregando(false)
    return null
  }

  async function abrirRanking() {
    setRankingConsentModal(true)
    const preferencias = await carregarPrivacidadeRanking()
    const jaParticipa = preferencias?.participaCampanha === true
    const regraAceita = preferencias?.regraJogo?.aceitaRevelacao30d === true
    if (jaParticipa && regraAceita) {
      setRankingConsentModal(false)
      const rankingAtual = painel?.ranking ?? (await carregarPainel())?.ranking
      if (rankingAtual) {
        setMobilePanel('ranking')
        void carregarResultadoRankingRecente()
      }
      else setPreviewAviso('Você já participa. Sua posição aparece quando houver uma temporada ativa.')
    }
  }

  async function alterarPrivacidadeRanking(
    finalidade: FinalidadePrivacidadeRanking,
    estado: 'concedido' | 'revogado',
    textoVersao: string | null,
  ): Promise<boolean> {
    setPrivacidadeSalvando(finalidade)
    setPrivacidadeErro('')
    try {
      const res = await fetchCliente('/api/cliente/privacidade/ranking', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ finalidade, estado, textoVersao }),
      }, sessaoMemRef.current)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.finalidades) throw new Error('preferencia_nao_salva')
      setPrivacidadeRanking({
        finalidades: data.finalidades,
        participaCampanha: data.participaCampanha === true,
        regraJogo: data.regraJogo,
      })
      await carregarPainel()
      setPrivacidadeSalvando(null)
      return true
    } catch {
      setPrivacidadeErro('Não conseguimos salvar. O ranking continua sem ampliar a exposição.')
      setPrivacidadeSalvando(null)
      return false
    }
  }

  async function aceitarRanking() {
    if (privacidadeSalvando !== null) return
    setPrivacidadeSalvando('todas')
    setPrivacidadeErro('')
    try {
      const res = await fetchCliente('/api/cliente/privacidade/ranking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aceitaRegraRevelacao30d: true }),
      }, sessaoMemRef.current)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.participaCampanha !== true) throw new Error('ativacao_nao_salva')
      setPrivacidadeRanking({ finalidades: data.finalidades, participaCampanha: true, regraJogo: data.regraJogo })
      setRankingConsentModal(false)
      const painelAtual = await carregarPainel()
      if (painelAtual?.ranking) {
        setMobilePanel('ranking')
        void carregarResultadoRankingRecente()
      }
      else setPreviewAviso(painelAtual
        ? 'Ranking ativado. Sua posição aparece quando houver uma temporada ativa.'
        : 'Ranking ativado. Não foi possível carregar sua posição agora; tente abrir novamente.')
    } catch {
      setPrivacidadeErro('Não conseguimos ativar seu Ranking agora. Tente novamente.')
    } finally {
      setPrivacidadeSalvando(null)
    }
  }

  async function revogarTodasPrivacidadesRanking() {
    setPrivacidadeSalvando('todas')
    setPrivacidadeErro('')
    try {
      const res = await fetchCliente('/api/cliente/privacidade/ranking', { method: 'DELETE' }, sessaoMemRef.current)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.finalidades) throw new Error('preferencias_nao_revogadas')
      setPrivacidadeRanking({
        finalidades: data.finalidades,
        participaCampanha: data.participaCampanha === true,
        regraJogo: data.regraJogo,
      })
      await carregarPainel()
      setMobilePanel(null)
      // O fato "participação revogada" agora é registrado no próprio
      // endpoint DELETE (servidor), nunca a partir do clique no navegador.
    } catch {
      setPrivacidadeErro('Não conseguimos concluir a revogação. Tente novamente.')
    }
    setPrivacidadeSalvando(null)
  }

  async function compartilharIndicacao() {
    if (modoPreview) {
      setPreviewAviso('O compartilhamento foi simulado. Nenhum link real foi criado ou enviado.')
      return
    }
    setCompartilhandoIndicacao(true)
    try {
      let token = indicacaoToken
      if (!token) {
        const res = await fetchCliente('/api/cliente/indicacao', { cache: 'no-store' }, sessaoMemRef.current)
        if (res.ok) {
          const data = await res.json()
          token = typeof data.token === 'string' ? data.token : null
          if (token) setIndicacaoToken(token)
        }
      }
      if (!token) { setCompartilhandoIndicacao(false); return }
      const url = `${window.location.origin}/pedido?ref=${token}`
      const textoConvite = textoConviteAmigoRanking()
      if (navigator.share) {
        await navigator.share({ title: 'Convite do Ranking do Chefe', text: textoConvite, url })
      } else {
        await navigator.clipboard.writeText(`${textoConvite} ${url}`)
      }
      if (!indicacaoToken) telemetriaRanking('link_indicacao_gerado')
    } catch {}
    setCompartilhandoIndicacao(false)
  }

  // Telemetria da experiência de retenção do ranking — best-effort, nunca em
  // Preview (nenhuma chamada real deve sair de dados fictícios) e sem
  // qualquer identificador ou dado pessoal do cliente (ver
  // rankingRetencaoTelemetria.ts).
  function telemetriaRanking(tipo: EventoRankingRetencao) {
    if (modoPreview) return
    try {
      fetchCliente('/api/cliente/ranking/evento', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo }),
      }, sessaoMemRef.current).catch(() => {})
    } catch {}
  }

  async function compartilharDivulgacaoDiaria() {
    if (modoPreview) {
      setPreviewAviso('Story do Dia simulado. Nenhum link real foi criado e nenhum ponto foi creditado.')
      return
    }
    setCompartilhandoDivulgacao(true)
    try {
      const res = await fetchCliente('/api/cliente/marketing-organico', { cache: 'no-store' }, sessaoMemRef.current)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.url || !data?.mensagem) {
        if (data?.concluidaHoje) setPreviewAviso('Seu bônus de divulgação de hoje já foi confirmado.')
        else if (data?.motivoBloqueio === 'sem_pedido_confirmado') setPreviewAviso('Faça seu primeiro pedido confirmado para liberar o Story do Dia.')
        else setPreviewAviso('Não conseguimos preparar seu link do dia agora.')
        return
      }

      const texto = String(data.mensagem)
      const url = String(data.url)
      if (navigator.share) {
        await navigator.share({ title: 'Story do Dia · Chefe da Pizza', text: texto, url })
      } else {
        await navigator.clipboard.writeText(`${texto} ${url}`)
      }
      setPreviewAviso('Link do dia compartilhado. Seu bônus entra quando outra pessoa abrir esse link hoje.')
    } catch {}
    finally {
      setCompartilhandoDivulgacao(false)
    }
  }

  async function compartilharConquistaRanking() {
    if (modoPreview) {
      setPreviewAviso('O compartilhamento foi simulado. Nenhum link real foi criado ou enviado.')
      return
    }
    const conquista = painel?.ranking
      ? detectarConquistaRanking({
          posicao: painel.ranking.participantes.posicao ?? painel.ranking.posicao,
          variacao: painel.ranking.participantes.variacaoPosicao,
        })
      : null
    const posicao = painel?.ranking?.participantes.posicao ?? painel?.ranking?.posicao ?? null
    if (posicao === null) return
    setCompartilhandoConquista(true)
    try {
      let token = indicacaoToken
      if (!token) {
        const res = await fetchCliente('/api/cliente/indicacao', { cache: 'no-store' }, sessaoMemRef.current)
        if (res.ok) {
          const data = await res.json()
          token = typeof data.token === 'string' ? data.token : null
          if (token) { setIndicacaoToken(token); telemetriaRanking('link_indicacao_gerado') }
        }
      }
      const texto = textoConviteRanking(conquista, posicao)
      const url = token ? `${window.location.origin}/pedido?ref=${token}` : undefined
      if (navigator.share) {
        await navigator.share({ title: 'Ranking do Chefe', text: texto, ...(url ? { url } : {}) })
      } else {
        await navigator.clipboard.writeText(url ? `${texto} ${url}` : texto)
      }
    } catch {}
    setCompartilhandoConquista(false)
  }

  // Compartilhamento VOLUNTÁRIO do status social (Campeão/Prata/Bronze/
  // Elite) herdado da temporada anterior — conceito distinto da "conquista"
  // acima (que é sobre movimento recente). Nunca expõe telefone, nome de
  // terceiros ou clienteId; anexa o link de indicação só quando disponível.
  async function compartilharStatusSocial() {
    const status = painel?.gamificacao?.statusSocial
    if (!status) return
    if (modoPreview) {
      setPreviewAviso('O compartilhamento foi simulado. Nenhum link real foi criado ou enviado.')
      return
    }
    setCompartilhandoStatus(true)
    try {
      let token = indicacaoToken
      if (!token) {
        const res = await fetchCliente('/api/cliente/indicacao', { cache: 'no-store' }, sessaoMemRef.current)
        if (res.ok) {
          const data = await res.json()
          token = typeof data.token === 'string' ? data.token : null
          if (token) { setIndicacaoToken(token); telemetriaRanking('link_indicacao_gerado') }
        }
      }
      const texto = textoStatusSocialCompartilhavel(status)
      const url = token ? `${window.location.origin}/pedido?ref=${token}` : undefined
      if (navigator.share) {
        await navigator.share({ title: 'Ranking do Chefe', text: texto, ...(url ? { url } : {}) })
      } else {
        await navigator.clipboard.writeText(url ? `${texto} ${url}` : texto)
      }
    } catch {}
    setCompartilhandoStatus(false)
  }

  function abrirPontos() {
    setStep('perfil')
    telemetria('points_step_opened', { trace: traceId })
    carregarIdentidade()
    carregarFidelidade()
    carregarJornada()
    const painelPromise = carregarPainel()

    // Privacidade do Ranking não bloqueia a home de Fidelidade. Só carregamos
    // aqui quando o cliente realmente veio do fluxo pós-pedido, que pode abrir
    // o Ranking automaticamente. No uso normal ela é lida apenas ao tocar no
    // Ranking — uma requisição a menos em toda abertura da aba Fidelidade.
    if (convitePosPedidoRef.current) {
      carregarPrivacidadeRanking().then(async (preferencias) => {
        convitePosPedidoRef.current = false
        if (preferencias?.participaCampanha === true) {
          const painelAtual = await painelPromise
          if (!painelAtual?.ranking) {
            setPreviewAviso('Você já participa. Sua posição aparece quando houver uma temporada ativa.')
            return
          }
          setMobilePanel('ranking')
          // Cliente que já participa chega direto no ranking depois do pedido.
          // Começa "pendente" — só vira "creditado" quando o extrato confirmado
          // do servidor mostrar o crédito do pedido EXATO (pedidoPosPedidoRef),
          // nunca por proximidade de tempo. Sem pedidoId na URL (link antigo em
          // cache), fica "pendente" indefinidamente — nunca inventa crédito.
          setPosPedido({ estado: 'pendente', pedidoId: pedidoPosPedidoRef.current })
        } else {
          setRankingConsentModal(true)
        }
      })
    }
    // Processa indicação capturada antes do login (cf_ref)
    try {
      const ref = sessionStorage.getItem('cf_ref')
      if (ref) {
        sessionStorage.removeItem('cf_ref')
        fetchCliente('/api/cliente/indicacao', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ref }),
        }, sessaoMemRef.current).catch(() => {})
      }
    } catch {}
  }

  function limparVinculo() {
    setWaToken('')
    setWaMascarado('')
    setWaFinal('')
    try { sessionStorage.removeItem(WA_TOKEN_KEY); sessionStorage.removeItem(WA_FINAL_KEY) } catch {}
  }

  // Sem sessão de cliente: tenta reconhecer o WhatsApp do link (token opaco da
  // URL ?t= ou o já validado pelo cardápio nesta sessão do navegador). O token
  // é sempre revalidado no servidor; inválido/expirado cai no fluxo manual.
  // PROIBIDO depois de um OTP validado nesta página — nunca voltar ao início.
  async function iniciarSemSessao() {
    if (otpValidadoRef.current) {
      telemetria('unexpected_return_to_confirm', { motivo: 'erro_inesperado', trace: traceId })
      setErro('Não conseguimos abrir seus pontos agora. Toque em "Tentar novamente".')
      return
    }
    let token = ''
    try {
      const params = new URLSearchParams(window.location.search)
      const t = params.get('t')
      if (t) {
        // Remove o token da URL (evita vazar em prints/compartilhamentos) —
        // mesmo comportamento já validado no cardápio.
        params.delete('t')
        const qs = params.toString()
        window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
        token = t
      } else {
        token = sessionStorage.getItem(WA_TOKEN_KEY) || ''
      }
    } catch {}
    if (!token) { setStep('telefone'); return }
    try {
      const r = await fetch(`/api/cardapio-whatsapp-session?t=${encodeURIComponent(token)}`, { cache: 'no-store' })
      const data = await r.json()
      if (data?.ok && data.phoneMascarado) {
        setWaToken(token)
        setWaMascarado(String(data.phoneMascarado))
        setWaFinal(String(data.phoneFinal || ''))
        try {
          sessionStorage.setItem(WA_TOKEN_KEY, token)
          sessionStorage.setItem(WA_FINAL_KEY, String(data.phoneFinal || ''))
        } catch {}
        setStep('confirmar')
        return
      }
      limparVinculo()
    } catch {}
    setStep('telefone')
  }

  useEffect(() => {
    // Limpa a marca de retomada de versões anteriores — a decisão de etapa é
    // sempre do estado-sessao, nunca da URL.
    try {
      const params = new URLSearchParams(window.location.search)
      if (params.get('fromOrder') === '1') {
        convitePosPedidoRef.current = true
        const pedidoParam = params.get('pedido')
        pedidoPosPedidoRef.current = pedidoParam && pedidoParam.trim() ? pedidoParam.trim() : null
        params.delete('fromOrder')
        params.delete('pedido')
        const qs = params.toString()
        window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
      }
      if (params.get('cadastro')) {
        params.delete('cadastro')
        const qs = params.toString()
        window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
      }
      // Captura ?ref= de indicação antes do login; removido da URL imediatamente.
      const refParam = params.get('ref')
      if (refParam) {
        params.delete('ref')
        const qs = params.toString()
        window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
        try { sessionStorage.setItem('cf_ref', refParam) } catch {}
      }
    } catch {}
    // ÚNICA fonte de "estou autenticado?": /api/cliente/estado-sessao (valida
    // só a sessão, sem tocar em dados secundários). Só um 401 DELE leva ao
    // fluxo de confirmação.
    fetchCliente('/api/cliente/estado-sessao', { cache: 'no-store' })
      .then(async (res) => {
        if (res.ok) {
          const dados = await res.json()
          const destino = nextPermitidoAtual()
          if (destino) { window.location.href = destino; return }
          if (dados?.next === 'name') { setNome(''); setStep('nome'); telemetria('name_step_opened') } else { abrirPontos() }
          return
        }
        iniciarSemSessao()
      })
      .catch(() => { iniciarSemSessao() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Contador de reenvio do código (60s, alinhado ao cooldown do servidor).
  useEffect(() => {
    if (step !== 'otp' || reenvioEm <= 0) return
    const id = setTimeout(() => setReenvioEm((s) => (s > 0 ? s - 1 : 0)), 1000)
    return () => clearTimeout(id)
  }, [step, reenvioEm])

  // Foco automático no campo de código ao entrar na etapa.
  useEffect(() => {
    if (step === 'otp') codigoRef.current?.focus()
  }, [step])

  // Fluxo de número reconhecido: o body leva SÓ o token opaco — o servidor
  // resolve o destino do OTP; nenhum telefone sai do navegador.
  async function pedirCodigoVinculo() {
    setErro('')
    setEnviando(true)
    try {
      const res = await fetch('/api/cliente/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waToken }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        if (data?.vinculoInvalido) {
          limparVinculo()
          setErro('Não conseguimos confirmar seu WhatsApp. Digite seu número.')
          setStep('telefone')
        } else {
          setErro(data.error || 'Não foi possível enviar o código')
        }
        setEnviando(false)
        return
      }
      setOtpViaVinculo(true)
      setCodigo('')
      setTraceId(typeof data.traceId === 'string' ? data.traceId : null)
      setReenvioEm(60)
      setStep('otp')
    } catch { setErro('Erro de conexão. Tente novamente.') }
    setEnviando(false)
  }

  async function pedirCodigo() {
    setErro('')
    if (telefone.replace(/\D/g, '').length < 10) { setErro('Digite um WhatsApp válido com DDD'); return }
    setEnviando(true)
    try {
      const res = await fetch('/api/cliente/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefone }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) { setErro(data.error || 'Não foi possível enviar o código'); setEnviando(false); return }
      setOtpViaVinculo(false)
      setCodigo('')
      setTraceId(typeof data.traceId === 'string' ? data.traceId : null)
      setReenvioEm(60)
      setStep('otp')
    } catch { setErro('Erro de conexão. Tente novamente.') }
    setEnviando(false)
  }

  async function reenviarCodigo() {
    if (reenvioEm > 0 || enviando) return
    if (otpViaVinculo) { await pedirCodigoVinculo(); return }
    await pedirCodigo()
  }

  // ETAPA CRÍTICA: código válido → transição IMEDIATA para a tela que o
  // servidor mandou (next). Sessão vai para a memória antes de qualquer coisa;
  // storage é best-effort; nenhum retry/sondagem/navegação decide a etapa.
  async function confirmarCodigo() {
    setErro('')
    if (!codigo.trim()) { setErro('Digite o código recebido no WhatsApp'); return }
    setEnviando(true)
    try {
      const res = await fetch('/api/cliente/verificar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(otpViaVinculo ? { waToken, codigo, traceId } : { telefone, codigo, traceId }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        if (data?.vinculoInvalido) {
          limparVinculo()
          setErro('Não conseguimos confirmar seu WhatsApp. Digite seu número.')
          setStep('telefone')
        } else {
          setErro(data.error || 'Código inválido')
        }
        setEnviando(false)
        return
      }
      otpValidadoRef.current = true
      telemetria('otp_verified', { trace: traceId })
      const sessao = typeof data.sessao === 'string' ? data.sessao : null
      if (sessao) {
        telemetria('session_created', { trace: traceId })
        sessaoMemRef.current = sessao
        telemetria('session_in_memory', { trace: traceId })
        const guardou = guardarSessaoFallback(sessao)
        telemetria(guardou ? 'session_storage_ok' : 'session_storage_failed', { trace: traceId })
      }
      // Ticket de ativação do perfil (uso único, só para o PATCH do nome se
      // cookie/JWE falharem) — só em memória, nunca em sessionStorage.
      ativacaoTicketRef.current = typeof data.ativacaoToken === 'string' ? data.ativacaoToken : null
      const next = data.next === 'points' ? 'points' : 'name'
      if (next === 'name') {
        setNome('')
        setStep('nome')
        telemetria('name_step_opened', { trace: traceId })
      } else {
        abrirPontos()
      }
    } catch { setErro('Erro de conexão. Tente novamente.') }
    setEnviando(false)
  }

  async function salvarNome() {
    setErro('')
    if (nome.trim().length < 2) { setErro('Digite seu nome'); return }
    setEnviando(true)
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (traceId && /^P3-[A-Z0-9]{6}$/.test(traceId)) headers['X-ChefeBot-Trace'] = traceId
      let res = await fetchCliente('/api/cliente/perfil', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ nome }),
      }, sessaoMemRef.current)
      // Reenviar a MESMA sessão rejeitada não a torna válida — não é uma
      // correção comprovada. Se cookie/JWE falharem (401) e ainda houver o
      // ticket de ativação (uso único, emitido junto com a sessão), a única
      // nova tentativa usa essa credencial DIFERENTE — nunca a mesma sessão.
      // Sem ticket disponível, não há nova tentativa automática.
      const ticket = ativacaoTicketRef.current
      if (res.status === 401 && ticket) {
        ativacaoTicketRef.current = null // uso único: nunca reenviado de novo
        telemetria('name_save_retry_ticket', { trace: traceId })
        res = await fetchCliente('/api/cliente/perfil', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ nome, ativacaoToken: ticket }),
        }, sessaoMemRef.current)
      }
      const data = await res.json().catch(() => ({}))
      telemetria('name_save_request_status', { status: res.status, trace: traceId })
      if (!res.ok || !data.ok) {
        // Se a gravação falhou DEPOIS do ticket original ter sido consumido
        // (500 com ticket novo devolvido pelo backend), guarda o ticket novo
        // para o próximo clique em "Ativar meus pontos" funcionar sem exigir
        // um OTP novo. Uso único: cada ticket só serve para uma tentativa.
        if (typeof data.ativacaoToken === 'string') {
          ativacaoTicketRef.current = data.ativacaoToken
        }
        // Falha (inclusive 401 persistente) mantém a tela do nome com retry —
        // NUNCA pede novo código nem volta para a confirmação.
        setErro(res.status === 400 ? (data.error || 'Digite seu nome') : 'Não conseguimos salvar agora. Tente de novo.')
        setEnviando(false)
        return
      }
      telemetria('name_saved', { trace: traceId })
      abrirPontos()
    } catch { setErro('Erro de conexão. Tente novamente.') }
    setEnviando(false)
  }

  async function sair() {
    if (modoPreview) {
      setModoPreview(false)
      setPreviewAviso('')
      setPerfil(null)
      setFidelidade(null)
      setJornada(null)
      setPainel(null)
      setPrivacidadeRanking(null)
      setIndicacaoToken(null)
      setStep('telefone')
      return
    }
    try { await fetchCliente('/api/cliente/logout', { method: 'POST' }, sessaoMemRef.current) } catch {}
    limparSessaoFallback()
    sessaoMemRef.current = null
    otpValidadoRef.current = false
    setPerfil(null)
    setFidelidade(null)
    setJornada(null)
    setPainel(null)
    setPrivacidadeRanking(null)
    setIndicacaoToken(null)
    setPerfilErro(false)
    setFidelidadeErro(false)
    setTelefone('')
    setCodigo('')
    setNome('')
    setErro('')
    // Mantém o vínculo do link (se ainda válido) — sair da conta não apaga o
    // reconhecimento do WhatsApp desta sessão de navegação.
    if (waToken && waMascarado) { setStep('confirmar'); return }
    setStep('telefone')
  }

  // CTA de resgate só aparece quando a meta atual (recalculada no servidor,
  // não um snapshot antigo) bate, a fidelidade está ativa e existe pelo menos
  // uma recompensa aberta de verdade — nunca confia só na existência de um
  // texto de "próxima recompensa".
  const presenteBloqueadoPorFoto = !!fidelidade?.missaoFotoPerfil?.bloqueiaPrimeiroPresente
  const podeResgatar = !!fidelidade && fidelidade.ativo && fidelidade.metaAtingida && fidelidade.recompensas.length > 0 && !presenteBloqueadoPorFoto

  function abrirSeletorFoto(origem: 'presente' | 'ranking' | 'perfil') {
    fotoOrigemRef.current = origem
    setEditandoFotoPerfil(origem === 'perfil')
    setFotoErro('')
    fotoInputRef.current?.click()
  }

  async function enviarFotoPerfil(file: File) {
    if (modoPreview) {
      setPreviewAviso('Foto simulada no Preview. Nenhum arquivo foi enviado e nenhum presente real foi liberado.')
      return
    }
    setFotoErro('')
    setFotoEnviando(true)
    try {
      const preparada = await prepararFotoPerfil(file)
      const form = new FormData()
      form.set('foto', preparada)
      const res = await fetchCliente('/api/cliente/perfil/foto', { method: 'POST', body: form }, sessaoMemRef.current)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok !== true) {
        const mensagens: Record<string, string> = {
          arquivo_muito_grande: 'A foto ficou grande demais. Escolha outra imagem.',
          tipo_nao_permitido: 'Use uma foto JPG, PNG ou WebP.',
          conteudo_invalido: 'Esse arquivo não parece ser uma foto válida.',
          storage_nao_configurado: 'A foto de perfil ainda não está disponível. Tente novamente mais tarde.',
          storage_indisponivel: 'Não conseguimos salvar sua foto agora. Tente novamente.',
        }
        throw new Error(mensagens[data.error] || 'Não conseguimos salvar sua foto agora.')
      }
      const origemFoto = fotoOrigemRef.current
      await Promise.all([carregarIdentidade(), carregarFidelidade(), carregarPainel()])

      if (origemFoto === 'ranking') {
        const bonus = data?.rankingBonus
        if (bonus && (bonus.status === 'creditado' || bonus.status === 'ja_creditado') && Number(bonus.pontos) > 0) {
          setPreviewAviso(`Missão de foto concluída: +${bonus.pontos} pontos no Ranking.`)
        } else if (data?.rankingBonusPendente) {
          setFotoErro('Sua foto foi salva, mas o bônus do Ranking ainda não foi confirmado. Tente novamente mais tarde.')
        } else {
          setPreviewAviso('Foto salva. O Ranking foi atualizado com o estado confirmado pelo servidor.')
        }
        setMobilePanel('ranking')
      } else if (origemFoto === 'perfil') {
        setPreviewAviso('Foto do perfil atualizada.')
      } else {
        setPreviewAviso('Missão concluída: seu presente foi desbloqueado.')
        setMobilePanel('presentes')
      }
    } catch (erroFoto) {
      setFotoErro(erroFoto instanceof Error ? erroFoto.message : 'Não conseguimos salvar sua foto agora.')
    } finally {
      setFotoEnviando(false)
      if (fotoInputRef.current) fotoInputRef.current.value = ''
    }
  }

  const missaoAtual = (!podeResgatar && fidelidade)
    ? calcularMissaoAtual({
        presentesDisponiveis: 0,
        estrelasAtivas: fidelidade.ativo && fidelidade.unidade === 'estrelas',
        saldoEstrelas: fidelidade.saldoPontos,
        metaEstrelas: fidelidade.metaPontos,
      })
    : null

  const estrelasDeIndicacao = fidelidade?.extrato.filter(
    (m) => m.descricao.toLowerCase().includes('indicaç')
  ).reduce((acc, m) => acc + m.pontos, 0) ?? 0

  async function resgatar() {
    if (modoPreview) {
      setPreviewAviso('O resgate foi simulado. Nenhuma recompensa real foi reservada.')
      return
    }
    if (!fidelidade || fidelidade.recompensas.length === 0) return
    setResgateErro('')
    setResgatando(true)
    try {
      const res = await fetchCliente('/api/cliente/fidelidade/resgate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recompensaId: fidelidade.recompensas[0].recompensaId }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) { setResgateErro(data.error || 'Não foi possível reservar o resgate agora.'); setResgatando(false); return }
      try {
        sessionStorage.setItem('cf_resgate_pontos', JSON.stringify({
          resgateId: data.resgateId,
          valorDescontoMaximo: data.valorDescontoMaximo,
          expiraEm: data.expiraEm,
        }))
      } catch {}
      window.location.href = '/pedido'
    } catch {
      setResgateErro('Erro de conexão. Tente novamente.')
      setResgatando(false)
    }
  }

  async function resgatarPremioTemporada() {
    const temporadaId = resultadoRankingAnterior?.temporadaId
    if (!temporadaId || resultadoRankingAnterior?.premio?.souVencedor !== true) return
    if (resultadoRankingAnterior.premio.status === 'solicitado') return
    setResgatandoPremioTemporada(true)
    try {
      const res = await fetchCliente('/api/cliente/fidelidade/premio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ temporadaId }),
      }, sessaoMemRef.current)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok || !data.resgate) {
        const mensagens: Record<string, string> = {
          resultado_indisponivel: 'O resultado ainda não está disponível. Tente novamente em instantes.',
          premio_nao_aprovado: 'Este prêmio ainda não foi liberado pela pizzaria.',
          nao_elegivel: 'Este prêmio não está vinculado à sua colocação.',
        }
        setPreviewAviso(mensagens[data.codigo] ?? 'Não foi possível solicitar o prêmio agora.')
        return
      }
      setResultadoRankingAnterior((atual) => atual ? {
        ...atual,
        premio: atual.premio ? {
          ...atual.premio,
          status: 'solicitado',
          podeResgatar: false,
          codigoPublico: data.resgate.codigoPublico ?? atual.premio.codigoPublico,
        } : atual.premio,
      } : atual)
      setPreviewAviso(`Resgate solicitado. Código: ${data.resgate.codigoPublico}`)
    } catch {
      setPreviewAviso('Erro de conexão. Tente novamente.')
    } finally {
      setResgatandoPremioTemporada(false)
    }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '14px 16px',
    borderRadius: 12,
    border: `1px solid ${cores.cardBorda}`,
    background: cores.cardBg,
    color: cores.navy,
    fontSize: 16,
    fontFamily: 'Archivo, sans-serif',
  }

  const botaoPrimario: React.CSSProperties = {
    width: '100%',
    padding: 14,
    borderRadius: 12,
    background: cores.amarelo,
    color: cores.amareloTexto,
    fontSize: 15,
    fontWeight: 700,
    border: 'none',
    cursor: 'pointer',
    fontFamily: 'Archivo, sans-serif',
  }

  const botaoTextoDiscreto: React.CSSProperties = {
    background: 'none',
    border: 'none',
    color: cores.textoSecundario,
    fontSize: 13,
    cursor: 'pointer',
    fontFamily: 'Archivo, sans-serif',
  }

  const iconeCirculo = (icone: React.ReactNode) => (
    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
      <div style={{ background: cores.navyCard, borderRadius: 999, width: 64, height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {icone}
      </div>
    </div>
  )

  return (
    <div className={!modoPreview ? "wrap-cliente-visual" : undefined} style={{ background: step === 'perfil' ? 'linear-gradient(180deg, #f8f9fb 0%, #f0f2f5 100%)' : cores.fundo, minHeight: '100dvh', fontFamily: 'Archivo, sans-serif', color: cores.navy, display: 'flex', flexDirection: 'column' }}>
      {!modoPreview && step === 'perfil' && mobilePanel !== 'ranking' && (
        <header className="pilot-profile-header">
          <Link href="/pedido" aria-label="Voltar ao cardápio"><ChevronLeft size={24} aria-hidden="true" /></Link>
          <h1>Perfil</h1>
        </header>
      )}
      {!modoPreview && step !== 'perfil' && <div style={{ background: cores.cardBg, borderBottom: `1px solid ${cores.cardBorda}`, padding: '12px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Pizza size={22} color={cores.navy} />
          <div style={{ fontSize: 15, fontWeight: 700, color: cores.navy }}>Minha fidelidade</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }} />
      </div>}

      <div
        className={`cliente-conteudo ${step === 'perfil' && !modoPreview ? 'cliente-conteudo-fidelidade' : ''}`}
        style={{
          flex: 1,
          padding: '28px 20px calc(env(safe-area-inset-bottom) + 96px)',
          maxWidth: modoPreview ? 430 : step === 'perfil' ? 760 : 1180,
          width: '100%',
          margin: '0 auto',
          boxSizing: 'border-box',
        }}
      >
        {step === 'carregando' && (
          <p style={{ textAlign: 'center', color: cores.textoSecundario, fontSize: 14 }}>Carregando...</p>
        )}

        {step === 'confirmar' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 420, margin: '0 auto' }}>
            <div style={{ textAlign: 'center', marginBottom: 4 }}>
              {iconeCirculo(<ShieldCheck size={30} color={cores.amarelo} />)}
              <h1 style={{ fontSize: 18, fontWeight: 800, margin: '0 0 6px' }}>Encontramos seu WhatsApp</h1>
              <p style={{ fontSize: 13.5, color: cores.textoSecundario, margin: 0, lineHeight: 1.5 }}>
                Este é o número usado para abrir seu cardápio:
              </p>
            </div>
            <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 12, padding: '14px 16px', textAlign: 'center', fontSize: 20, fontWeight: 800, letterSpacing: 1, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
              {waMascarado}
            </div>
            <p style={{ fontSize: 13.5, color: cores.textoSecundario, margin: 0, lineHeight: 1.5, textAlign: 'center' }}>
              Confirme seu WhatsApp para ativar sua fidelidade, acompanhar suas recompensas e não perder nenhuma vantagem.
            </p>
            {erro && <p style={{ color: cores.perigo, fontSize: 13, margin: 0, textAlign: 'center' }}>{erro}</p>}
            <button onClick={pedirCodigoVinculo} disabled={enviando} style={{ ...botaoPrimario, opacity: enviando ? 0.6 : 1 }}>
              {enviando ? 'Enviando...' : 'Confirmar e receber código'}
            </button>
            <p style={{ fontSize: 12.5, color: cores.textoTerciario, margin: 0, textAlign: 'center' }}>
              Vamos enviar um código de segurança para este WhatsApp.
            </p>
            <button onClick={() => { setErro(''); setStep('telefone') }} style={{ ...botaoTextoDiscreto, textAlign: 'center' }}>
              Este número não é meu
            </button>
          </div>
        )}

        {step === 'telefone' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 420, margin: '0 auto' }}>
            <div style={{ textAlign: 'center', marginBottom: 4 }}>
              {iconeCirculo(<Gift size={30} color={cores.amarelo} />)}
              <h1 style={{ fontSize: 18, fontWeight: 800, margin: '0 0 6px' }}>Entre com seu WhatsApp</h1>
              <p style={{ fontSize: 13.5, color: cores.textoSecundario, margin: 0, lineHeight: 1.5 }}>
                Suas pizzas começam a contar rumo à sua recompensa.
              </p>
            </div>
            <input
              type="tel"
              inputMode="numeric"
              placeholder="(99) 99999-9999"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              style={inputStyle}
            />
            {erro && <p style={{ color: cores.perigo, fontSize: 13, margin: 0 }}>{erro}</p>}
            <button onClick={pedirCodigo} disabled={enviando} style={{ ...botaoPrimario, opacity: enviando ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Phone size={16} /> {enviando ? 'Enviando...' : 'Receber código no WhatsApp'}
            </button>
            {waToken && waMascarado && (
              <button onClick={() => { setErro(''); setStep('confirmar') }} style={{ ...botaoTextoDiscreto, textAlign: 'center' }}>
                Voltar para o número encontrado
              </button>
            )}
            <a href="/pedido" style={{ textAlign: 'center', fontSize: 13, color: cores.textoSecundario, textDecoration: 'none' }}>
              Prefiro pedir sem entrar agora
            </a>
            {PREVIEW_LOCAL_DISPONIVEL && (
              <button onClick={entrarPreview} style={{ ...botaoTextoDiscreto, textAlign: 'center' }}>
                Abrir Preview local seguro
              </button>
            )}
          </div>
        )}

        {step === 'otp' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 420, margin: '0 auto' }}>
            <div style={{ textAlign: 'center', marginBottom: 4 }}>
              {iconeCirculo(<MessageCircle size={28} color={cores.amarelo} />)}
              <h1 style={{ fontSize: 18, fontWeight: 800, margin: '0 0 6px' }}>Confira seu WhatsApp</h1>
              <p style={{ fontSize: 13.5, color: cores.textoSecundario, margin: 0, lineHeight: 1.5 }}>
                {otpViaVinculo && waFinal
                  ? `Enviamos um código para o número final ${waFinal}.`
                  : 'Enviamos um código de 6 dígitos pro seu WhatsApp.'}
              </p>
            </div>
            <input
              ref={codigoRef}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              value={codigo}
              // Sem maxLength no atributo: colar "12 34 56" não pode ser
              // truncado pelo navegador antes do filtro de dígitos abaixo.
              // Editar o código limpa o erro anterior na hora.
              onChange={(e) => { if (erro) setErro(''); setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6)) }}
              style={{ ...inputStyle, textAlign: 'center', letterSpacing: 4, fontSize: 20 }}
            />
            {erro && <p style={{ color: cores.perigo, fontSize: 13, margin: 0 }}>{erro}</p>}
            <button onClick={confirmarCodigo} disabled={enviando} style={{ ...botaoPrimario, opacity: enviando ? 0.6 : 1 }}>
              {enviando ? 'Confirmando...' : 'Confirmar código'}
            </button>
            <button
              onClick={reenviarCodigo}
              disabled={reenvioEm > 0 || enviando}
              style={{ ...botaoTextoDiscreto, opacity: reenvioEm > 0 ? 0.6 : 1, cursor: reenvioEm > 0 ? 'default' : 'pointer' }}
            >
              {reenvioEm > 0 ? `Reenviar código em ${reenvioEm}s` : 'Reenviar código'}
            </button>
            <button onClick={() => { setErro(''); setCodigo(''); setStep('telefone') }} style={botaoTextoDiscreto}>
              Usar outro número
            </button>
            {traceId && (
              <p style={{ fontSize: 11, color: cores.textoTerciario, margin: 0, textAlign: 'center' }}>
                Código de suporte: {traceId}
              </p>
            )}
          </div>
        )}

        {step === 'nome' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 420, margin: '0 auto' }}>
            <div style={{ textAlign: 'center', marginBottom: 4 }}>
              {iconeCirculo(<Sparkles size={28} color={cores.amarelo} />)}
              <h1 style={{ fontSize: 18, fontWeight: 800, margin: '0 0 6px' }}>Como podemos chamar você?</h1>
              <p style={{ fontSize: 13.5, color: cores.textoSecundario, margin: 0, lineHeight: 1.5 }}>
                Seu WhatsApp já está confirmado. Falta só seu nome para ativar suas vantagens.
              </p>
            </div>
            <input
              type="text"
              autoComplete="name"
              placeholder="Seu nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={60}
              style={inputStyle}
              autoFocus
            />
            {erro && <p style={{ color: cores.perigo, fontSize: 13, margin: 0 }}>{erro}</p>}
            <button onClick={salvarNome} disabled={enviando} style={{ ...botaoPrimario, opacity: enviando ? 0.6 : 1 }}>
              {enviando ? 'Ativando...' : 'Ativar minha fidelidade'}
            </button>
            {erro && traceId && (
              <p style={{ fontSize: 11, color: cores.textoTerciario, margin: 0, textAlign: 'center' }}>
                Código de suporte: {traceId}
              </p>
            )}
          </div>
        )}

        {step === 'perfil' && modoPreview && (
          <PreviewFidelidadeMobile aviso={previewAviso} onAviso={setPreviewAviso} onClose={() => void sair()} />
        )}

        {step === 'perfil' && !modoPreview && (
          <>
            {fotoErro && editandoFotoPerfil && <p className="cf-mobile-empty" role="alert">{fotoErro}</p>}
            {!fidelidade && !fidelidadeErro && <p style={{ color: cores.textoSecundario, fontSize: 14, textAlign: 'center' }}>Carregando suas Estrelas...</p>}
            {fidelidadeErro && <div className="cf-mobile-empty" role="alert">Não conseguimos carregar suas Estrelas agora. <button type="button" onClick={carregarFidelidade}>Tentar novamente</button></div>}
            {fidelidade && !fidelidade.ativo && <div className="cf-mobile-empty">O programa de pontos ainda não está ativo por aqui. Volte em breve!</div>}
            {fidelidade && fidelidade.ativo && mobilePanel === 'ranking' && painel?.ranking && (
              <FidelidadeRankingScreen
                ranking3={painel.ranking3}
                ranking={painel.ranking}
                temporada={painel.temporada}
                indicacao={painel.indicacao}
                gamificacao={painel.gamificacao}
                resultadoAnterior={resultadoRankingAnterior}
                onResgatarPremio={resgatarPremioTemporada}
                premioResgatando={resgatandoPremioTemporada}
                privacidade={privacidadeRanking}
                privacidadeCarregando={privacidadeCarregando}
                privacidadeSalvando={privacidadeSalvando}
                privacidadeErro={privacidadeErro}
                indicando={compartilhandoIndicacao}
                compartilhando={compartilhandoConquista}
                posPedido={posPedido}
                onAlterarPrivacidade={(finalidade, estado, textoVersao) => void alterarPrivacidadeRanking(finalidade, estado, textoVersao)}
                onRevogarTodas={() => void revogarTodasPrivacidadesRanking()}
                onIndicarAmigo={() => void compartilharIndicacao()}
                onCompartilharConquista={() => void compartilharConquistaRanking()}
                onAdicionarFoto={() => abrirSeletorFoto('ranking')}
                fotoEnviando={fotoEnviando}
                onCompartilharDivulgacao={() => void compartilharDivulgacaoDiaria()}
                compartilhandoDivulgacao={compartilhandoDivulgacao}
                onNovoPedido={abrirSacola}
                onTelemetria={telemetriaRanking}
                onClose={() => { setMobilePanel(null); setPosPedido(null) }}
              />
            )}
            {fidelidade && fidelidade.ativo && mobilePanel !== 'ranking' && (
              <>
                <FidelidadeMobileScreen
                  nome={perfil?.cliente.nome ?? 'Cliente'}
                  saldo={fidelidade.saldoPontos}
                  meta={fidelidade.metaPontos}
                  faltam={fidelidade.pontosFaltantes}
                  progresso={fidelidade.progressoPercentual}
                  diasRestantes={painel?.temporada?.diasRestantes ?? null}
                  ranking={painel?.ranking ?? null}
                  statusSocial={painel?.ranking?.participaCampanha ? (painel?.gamificacao?.statusSocial ?? null) : null}
                  aviso={previewAviso}
                  onSair={() => void sair()}
                  onPresentes={() => setMobilePanel('presentes')}
                  onExtrato={() => setMobilePanel('extrato')}
                  onRanking={abrirRanking}
                  onIndicacao={() => void compartilharIndicacao()}
                  onCompartilharStatus={() => void compartilharStatusSocial()}
                  compartilhandoStatus={compartilhandoStatus}
                  indicando={compartilhandoIndicacao}
                  compartilhamentoLiberado={painel?.indicacao?.compartilhamentoLiberado === true}
                  onEditarFoto={fotoEnviando ? undefined : () => abrirSeletorFoto('perfil')}
                  fotoPerfilUrl={perfil?.cliente.fotoPerfilDisponivel ? `/api/cliente/perfil/foto?v=${encodeURIComponent(perfil.cliente.fotoPerfilAtualizadaEm ?? '')}` : null}
                />
              </>
            )}

            {rankingConsentModal && (
              <RankingConsentModal
                privacidade={privacidadeRanking}
                carregando={privacidadeCarregando}
                salvando={privacidadeSalvando}
                erro={privacidadeErro}
                onAceitar={() => void aceitarRanking()}
                onRecusar={() => { setRankingConsentModal(false); setMobilePanel(null); setPrivacidadeErro('') }}
              />
            )}

            {mobilePanel && mobilePanel !== 'ranking' && (
              <div className="cf-mobile-sheet-backdrop" role="presentation" onClick={() => setMobilePanel(null)}>
                <section className="cf-mobile-sheet" role="dialog" aria-modal="true" aria-label={mobilePanel} onClick={(event) => event.stopPropagation()}>
                  <button type="button" className="cf-mobile-sheet-close" onClick={() => setMobilePanel(null)} aria-label="Fechar">×</button>
                  {mobilePanel === 'presentes' && (
                    <>
                      <p className="cf-preview-kicker">MEUS PRESENTES</p>
                      {fidelidade?.recompensas.length ? fidelidade.recompensas.map((recompensa) => (
                        <div key={recompensa.recompensaId} className="cf-mobile-sheet-row">
                          <span>{recompensa.descricao}<small>{recompensa.bloqueadaPorFoto ? 'Presente garantido · falta uma missão' : recompensa.status}</small></span>
                        </div>
                      )) : <p>Seu próximo presente vai aparecer aqui.</p>}
                      {presenteBloqueadoPorFoto && (
                        <div className="cf-photo-mission">
                          <strong>🎁 Seu presente está garantido</strong>
                          <p>Adicione uma foto ao seu perfil para desbloquear. Você faz esta missão só uma vez.</p>
                          {fotoErro && <small role="alert">{fotoErro}</small>}
                          <button type="button" className="cf-mobile-sheet-primary" disabled={fotoEnviando} onClick={() => abrirSeletorFoto('presente')}>
                            {fotoEnviando ? 'Preparando foto…' : 'Adicionar foto e desbloquear'}
                          </button>
                        </div>
                      )}
                      {podeResgatar && <button type="button" className="cf-mobile-sheet-primary" onClick={() => void resgatar()}>Resgatar meu presente</button>}
                    </>
                  )}
                  {mobilePanel === 'extrato' && (
                    <>
                      <p className="cf-preview-kicker">EXTRATO DE ESTRELAS</p>
                      {fidelidade?.extrato.length ? fidelidade.extrato.map((movimento) => (
                        <div key={movimento.id} className="cf-mobile-sheet-row"><span>{movimento.descricao}<small>{dataCurta(movimento.criadoEm)}</small></span><strong>{movimento.pontos > 0 ? '+' : ''}{movimento.pontos}</strong></div>
                      )) : <p>Nenhuma movimentação ainda — seu primeiro pedido entra aqui.</p>}
                    </>
                  )}
                </section>
              </div>
            )}

          <div className="cliente-grid" style={{ display: 'none' }} aria-hidden="true">
            <div className="cliente-col-esquerda" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {modoPreview && (
                <div role="status" style={{ background: 'var(--info-surface)', border: '1px solid var(--info-border)', borderRadius: 12, padding: '11px 14px', color: 'var(--info-text)', fontSize: 12.5, lineHeight: 1.45 }}>
                  <strong>Preview local:</strong> dados fictícios; nenhum pedido, Pix, WhatsApp, estoque, Redis ou fidelidade real será alterado.
                  {previewAviso && <div style={{ marginTop: 6 }}>{previewAviso}</div>}
                </div>
              )}
              <div style={{ fontSize: 15, color: cores.textoSecundario }}>
                Olá{perfil?.cliente.nome ? `, ${perfil.cliente.nome.split(' ')[0]}` : ''}!
              </div>

              {/* Erros de carregamento são LOCAIS: a sessão continua válida e
                  a tela continua aqui — nunca volta para a confirmação. */}
              {perfilErro && (
                <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 14, padding: 18, textAlign: 'center' }}>
                  <p style={{ color: cores.textoSecundario, fontSize: 14, margin: '0 0 12px' }}>Não conseguimos carregar seu perfil agora.</p>
                  <button onClick={carregarIdentidade} style={{ ...botaoPrimario, width: 'auto', padding: '10px 18px' }}>Tentar novamente</button>
                </div>
              )}

              {fidelidadeErro && (
                <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 14, padding: 18, textAlign: 'center' }}>
                  <p style={{ color: cores.textoSecundario, fontSize: 14, margin: '0 0 12px' }}>Não conseguimos carregar seus pontos agora.</p>
                  <button onClick={carregarFidelidade} style={{ ...botaoPrimario, width: 'auto', padding: '10px 18px' }}>Tentar novamente</button>
                </div>
              )}

              {!fidelidade && !fidelidadeErro && (
                <p style={{ color: cores.textoSecundario, fontSize: 14, margin: 0 }}>Carregando seus pontos...</p>
              )}

              {fidelidade && !fidelidade.ativo && (
                <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 14, padding: 18, textAlign: 'center' }}>
                  <p style={{ color: cores.textoSecundario, fontSize: 14, margin: 0 }}>O programa de pontos ainda não está ativo por aqui. Volte em breve!</p>
                </div>
              )}

              {fidelidade && fidelidade.ativo && (
                <>
                  {/* Hero de saldo — maior peso visual, sem transparência excessiva */}
                  <div className="cf-glass cf-glass-hero" style={{ borderRadius: 16, padding: 22 }}>
                    <div style={{ fontSize: 13, color: cores.textoSecundario, marginBottom: 4 }}>Seu saldo de {fidelidade.unidade === 'estrelas' ? 'Estrelas' : 'pontos'}</div>
                    <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                      {fidelidade.saldoPontos}
                    </div>
                  </div>

                  {presenteBloqueadoPorFoto ? (
                    <div style={{ background: cores.navyCard, borderRadius: 16, padding: 22, color: cores.navyCardTexto }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <Gift size={20} color={cores.amarelo} />
                        <span style={{ fontSize: 13, fontWeight: 700, color: cores.amarelo, textTransform: 'uppercase', letterSpacing: 0.5 }}>Presente garantido</span>
                      </div>
                      <p style={{ fontSize: 15, margin: '0 0 6px' }}>Adicione uma foto ao perfil para desbloquear este presente.</p>
                      <p style={{ fontSize: 12, opacity: .78, margin: '0 0 14px' }}>Esta missão é feita apenas uma vez.</p>
                      {fotoErro && <p style={{ color: 'var(--danger-border)', fontSize: 13 }}>{fotoErro}</p>}
                      <button type="button" onClick={() => abrirSeletorFoto('presente')} disabled={fotoEnviando} style={{ ...botaoPrimario, opacity: fotoEnviando ? .6 : 1 }}>
                        {fotoEnviando ? 'Preparando foto…' : 'Adicionar foto e desbloquear'}
                      </button>
                    </div>
                  ) : podeResgatar ? (
                    // Meta atingida: card de resgate com fundo sólido — máximo peso visual para CTA.
                    <div style={{ background: cores.navyCard, borderRadius: 16, padding: 22, color: cores.navyCardTexto }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <Sparkles size={20} color={cores.amarelo} />
                        <span style={{ fontSize: 13, fontWeight: 700, color: cores.amarelo, textTransform: 'uppercase', letterSpacing: 0.5 }}>Recompensa disponível</span>
                      </div>
                      <p style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>{fidelidade.recompensas[0]?.descricao ?? fidelidade.descricaoRecompensa}</p>
                      {resgateErro && <p style={{ color: 'var(--danger-border)', fontSize: 13, margin: '0 0 12px' }}>{resgateErro}</p>}
                      <button
                        onClick={resgatar}
                        disabled={resgatando}
                        style={{ ...botaoPrimario, opacity: resgatando ? 0.6 : 1 }}
                      >
                        {resgatando ? 'Preparando resgate...' : 'Resgatar minha Pizza Família'}
                      </button>
                    </div>
                  ) : (
                    <div className="cf-glass" style={{ borderRadius: 16, padding: 22 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>
                        {fidelidade.saldoPontos} de {fidelidade.metaPontos} {fidelidade.unidade === 'estrelas' ? 'Estrelas' : 'pontos'}
                      </div>
                      <div style={{ background: cores.moldura, borderRadius: 999, height: 12, overflow: 'hidden' }}>
                        <div style={{
                          width: `${Math.min(100, fidelidade.progressoPercentual)}%`,
                          height: '100%',
                          background: cores.amarelo,
                          borderRadius: 999,
                        }} />
                      </div>
                      <p style={{ fontSize: 13, color: cores.textoSecundario, margin: '10px 0 0' }}>
                        Faltam {fidelidade.pontosFaltantes} {fidelidade.unidade === 'estrelas' ? 'Estrelas' : 'pontos'} para seu próximo presente
                      </p>
                    </div>
                  )}

                  {/* Etapa 2: nenhum card de estado operacional (pedido em
                      andamento, lembrete, pagamento) na home/Pontos —
                      informações de pedido ficam em Pedido/Pedidos, no
                      rastreamento e na barra global de Pix pendente. */}
                </>
              )}

              {/* Jornada do Chef: segunda camada de fidelidade (recorrência),
                  sempre ABAIXO do card de pontos — nunca substitui ou some com
                  ele. Card só aparece quando a feature está ativa. */}
              {jornada && jornada.ativo && (
                <a
                  href="/cliente/jornada"
                  style={{
                    background: cores.cardBg,
                    border: `1px solid ${cores.cardBorda}`,
                    borderRadius: 16,
                    padding: 22,
                    textDecoration: 'none',
                    color: cores.navy,
                    display: 'block',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                    <Gift size={18} color={cores.amarelo} />
                    <span style={{ fontSize: 13, fontWeight: 700, color: cores.textoSecundario, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      {jornada.textos.tituloTrilha}
                    </span>
                  </div>
                  {jornada.caixasFechadas.length > 0 ? (
                    <p style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>
                      Você tem {jornada.caixasFechadas.length} presente{jornada.caixasFechadas.length === 1 ? '' : 's'} esperando 🎁
                    </p>
                  ) : (
                    <>
                      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>
                        {jornada.pizzasNoCiclo} de {jornada.metaPizzas} pizzas
                      </div>
                      <div style={{ background: cores.moldura, borderRadius: 999, height: 12, overflow: 'hidden' }}>
                        <div style={{
                          width: `${Math.min(100, (jornada.pizzasNoCiclo / jornada.metaPizzas) * 100)}%`,
                          height: '100%',
                          background: cores.amarelo,
                          borderRadius: 999,
                        }} />
                      </div>
                    </>
                  )}
                  <p style={{ fontSize: 13, color: cores.textoSecundario, margin: '10px 0 0' }}>{jornada.mensagem}</p>
                </a>
              )}

              {/* Missão: próxima melhor ação — só quando não há resgate disponível */}
              {missaoAtual && (
                <div className="cf-glass" style={{ borderRadius: 16, padding: 20 }}>
                  <div style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Sua missão</div>
                  <p style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{missaoAtual.mensagem}</p>
                </div>
              )}

              {/* Temporada ativa */}
              {painel?.temporada && (
                <div className="cf-glass" style={{ borderRadius: 16, padding: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <Star size={16} color={cores.amarelo} />
                    <span style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      {painel.temporada.nome ?? 'Temporada ativa'}
                    </span>
                  </div>
                  {painel.temporada.diasRestantes !== null && painel.temporada.diasRestantes > 0 && (
                    <p style={{ fontSize: 14, color: cores.textoSecundario, margin: 0 }}>
                      {painel.temporada.diasRestantes} {painel.temporada.diasRestantes === 1 ? 'dia restante' : 'dias restantes'}
                    </p>
                  )}
                  {painel.temporada.diasRestantes === 0 && (
                    <p style={{ fontSize: 14, color: cores.textoSecundario, margin: 0 }}>Temporada encerrada</p>
                  )}
                </div>
              )}

              {/* Posição no ranking — sempre visível quando há temporada ativa */}
              {painel?.temporada && (
                <div className="cf-glass" style={{ borderRadius: 16, padding: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <Trophy size={16} color={cores.amarelo} />
                    <span style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.5 }}>Ranking da temporada</span>
                  </div>
                  {painel.ranking ? (
                    <>
                      <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums', marginBottom: 4 }}>
                        #{painel.ranking.posicao}
                      </div>
                      <div style={{ fontSize: 13, color: cores.textoSecundario, marginBottom: 12 }}>
                        {painel.ranking.score} {fidelidade?.unidade === 'estrelas' ? 'Estrelas' : 'pontos'} acumulados
                      </div>
                      {painel.ranking.entorno.length > 0 && (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {painel.ranking.entorno.map((e) => (
                            <div
                              key={e.posicao}
                              style={{
                                padding: '4px 10px',
                                borderRadius: 999,
                                fontSize: 12,
                                fontWeight: e.eVoce ? 800 : 400,
                                background: e.eVoce ? cores.amarelo : cores.moldura,
                                color: e.eVoce ? cores.amareloTexto : cores.textoSecundario,
                              }}
                            >
                              #{e.posicao}{e.eVoce ? ' (você)' : ''}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p style={{ fontSize: 14, color: cores.textoSecundario, margin: 0 }}>
                      O ranking começa a aparecer conforme a temporada avança.
                    </p>
                  )}
                </div>
              )}

              {/* Indicação: convite amigável, liberado somente após primeiro pedido confirmado. */}
              {fidelidade && fidelidade.ativo && painel?.indicacao?.ativa === true && (
                <div className="cf-glass" style={{ borderRadius: 16, padding: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <Users size={16} color={cores.textoTerciario} />
                    <span style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.5 }}>{painel?.indicacao?.compartilhamentoLiberado === true ? 'FORTALEÇA SUA POSIÇÃO' : 'CONVITES BLOQUEADOS'}</span>
                  </div>
                  <p style={{ fontSize: 14, color: cores.textoSecundario, margin: '0 0 12px' }}>
                    {painel?.indicacao?.compartilhamentoLiberado === true
                      ? 'Convide alguém conhecido para conhecer o ChefeBot. No primeiro pedido válido do convidado, você recebe +6 Estrelas.'
                      : 'Faça seu primeiro pedido confirmado para liberar convites e começar a fortalecer sua posição.'}
                    {painel?.indicacao?.compartilhamentoLiberado === true && estrelasDeIndicacao > 0 && ` Você já ganhou ${estrelasDeIndicacao} ${fidelidade.unidade === 'estrelas' ? 'Estrelas' : 'pontos'} por indicações.`}
                  </p>
                  <button
                    onClick={painel?.indicacao?.compartilhamentoLiberado === true ? compartilharIndicacao : abrirSacola}
                    disabled={compartilhandoIndicacao}
                    style={{ ...botaoPrimario, opacity: compartilhandoIndicacao ? 0.6 : 1 }}
                  >
                    {compartilhandoIndicacao ? 'Preparando...' : painel?.indicacao?.compartilhamentoLiberado === true ? 'Fortalecer minha posição' : 'Fazer primeiro pedido'}
                  </button>
                </div>
              )}

              <a
                onClick={(event) => {
                  if (!modoPreview) return
                  event.preventDefault()
                  setPreviewAviso('A compra não é aberta no Preview para impedir qualquer pedido real.')
                }}
                style={{ ...botaoPrimario, textDecoration: 'none', textAlign: 'center', boxSizing: 'border-box', display: 'block' }}
                href="/pedido"
              >
                Continuar comprando
              </a>
            </div>

            <div className="cliente-col-direita" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Meus presentes: sempre visível quando ativo — coberturaEconomicaAprovada controla no servidor */}
              {fidelidade && fidelidade.ativo && (
                <div className="cf-glass" style={{ borderRadius: 14, padding: 18 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <Gift size={16} color={cores.amarelo} />
                    <p style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.5, margin: 0 }}>Meus presentes</p>
                  </div>
                  {fidelidade.recompensas.length === 0 ? (
                    <p style={{ fontSize: 13, color: cores.textoSecundario, margin: 0 }}>Seu próximo presente vai aparecer aqui.</p>
                  ) : (
                    fidelidade.recompensas.map((r) => (
                      <div key={r.recompensaId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13.5, padding: '8px 0', borderTop: `1px solid ${cores.moldura}` }}>
                        <span style={{ color: cores.navy }}>{r.descricao}</span>
                        <span style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase' }}>{r.status}</span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {perfil && perfil.ultimosPedidos.length > 0 && (
                <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 14, padding: 18 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <Receipt size={16} color={cores.textoTerciario} />
                    <p style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.5, margin: 0 }}>Últimos pedidos</p>
                  </div>
                  {perfil.ultimosPedidos.map((p) => (
                    <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, color: cores.navy, padding: '8px 0', borderTop: `1px solid ${cores.moldura}` }}>
                      <span>{p.numero ? `#${p.numero}` : p.id} · {p.data}</span>
                      <span>{money(p.total)}</span>
                    </div>
                  ))}
                </div>
              )}

              {fidelidade && fidelidade.ativo && (
                <div style={{ background: cores.cardBg, border: `1px solid ${cores.cardBorda}`, borderRadius: 14, padding: 18 }}>
                  <p style={{ fontSize: 11, color: cores.textoTerciario, textTransform: 'uppercase', letterSpacing: 0.5, margin: '0 0 12px' }}>Extrato de {fidelidade.unidade === 'estrelas' ? 'Estrelas' : 'pontos'}</p>
                  {fidelidade.extrato.length === 0 && (
                    <p style={{ fontSize: 13, color: cores.textoSecundario, margin: 0 }}>Nenhuma movimentação ainda — seu primeiro pedido entra aqui.</p>
                  )}
                  {fidelidade.extrato.map((m) => {
                    const positivo = m.tipo === 'confirmado' || m.tipo === 'ajuste' && m.pontos > 0
                    const negativo = m.tipo === 'resgatado' || m.tipo === 'estornado' || (m.tipo === 'ajuste' && m.pontos < 0)
                    const semPontos = m.tipo === 'cancelado' || m.tipo === 'previsto'
                    const delta = semPontos ? '—' : `${positivo ? '+' : negativo ? '−' : ''}${Math.abs(m.pontos)}`
                    const corDelta = semPontos ? cores.textoTerciario : positivo ? cores.sucesso : cores.navy
                    return (
                      <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13.5, padding: '8px 0', borderTop: `1px solid ${cores.moldura}` }}>
                        <div>
                          <div style={{ color: cores.navy }}>{m.descricao}</div>
                          <div style={{ color: cores.textoTerciario, fontSize: 11.5 }}>{dataCurta(m.criadoEm)}</div>
                        </div>
                        <span style={{ color: corDelta, fontWeight: 700 }}>{delta}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
          </>
        )}
      </div>

      <input
        ref={fotoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(event) => {
          const arquivo = event.currentTarget.files?.[0]
          if (arquivo) void enviarFotoPerfil(arquivo)
        }}
      />
      {!modoPreview && <PixPendenteBar pendente={pixPendente} />}
        {/* Compatibilidade estrutural: onClick={sair}; loyaltyLabel={modoPreview ? 'Fidelidade' : 'Pontos'}.
            A UI aprovada usa Fidelidade e o logout oficial permanece em onSair. */}
        <ClientBottomNav
        active="pontos"
        onSacolaClick={abrirSacola}
        pixPendente={!!pixPendente}
        onInicioClick={modoPreview ? () => setPreviewAviso('Início: navegação simulada. Nenhum pedido real foi aberto.') : undefined}
        onPedidoClick={modoPreview ? () => setPreviewAviso('Pedido: navegação simulada. Nenhum pedido real foi consultado ou criado.') : undefined}
        onPontosClick={modoPreview ? () => setPreviewAviso('Você já está na tela de Fidelidade do Preview.') : undefined}
        loyaltyLabel="Fidelidade"
        loyaltyIcon="star"
        compactMobile
      />

      <style>{`
        .cliente-conteudo-fidelidade { padding: 18px 16px calc(env(safe-area-inset-bottom) + 102px)!important; max-width: 760px!important; }
        .cliente-conteudo-fidelidade .cf-preview-phone { max-width: 390px; }
        .cf-ranking-screen { width: 100%; max-width: 720px; margin: -4px auto 0; color: #1e2a3b; }
        .cf-ranking-header { display: grid; grid-template-columns: 52px 1fr auto; align-items: start; gap: 8px; margin-bottom: 16px; }
        .cf-ranking-header>button { width: 48px; height: 48px; border: 0; border-radius: 50%; background: rgba(255,255,255,.9); color: #182337; font-size: 39px; line-height: 38px; cursor: pointer; box-shadow: 0 8px 20px rgba(39,68,100,.08); }
        .cf-ranking-header h1 { margin: 4px 0 3px; font-size: 28px; line-height: 1.1; letter-spacing: -.7px; text-align: center; }
        .cf-ranking-header p { margin: 0; color: #6c7788; font-size: 12.5px; text-align: center; white-space: nowrap; }
        .cf-ranking-season { min-width: 112px; padding: 10px 11px; border: 1px solid rgba(216,170,44,.25); border-radius: 22px; background: rgba(255,250,235,.92); color: #9c6a0b; font-size: 10px; }
        .cf-ranking-season strong,.cf-ranking-season small { display: block; white-space: nowrap; }.cf-ranking-season small { color: #667284; font-size: 11px; margin-top: 3px; }
        .cf-ranking-podium { display: grid; grid-template-columns: 1fr 1.18fr 1fr; align-items: end; gap: 5px; min-height: 220px; padding: 18px 5px 0; border-radius: 24px 24px 0 0; background: radial-gradient(circle at 50% 25%, rgba(255,230,131,.6), transparent 45%), linear-gradient(180deg, rgba(255,250,237,.88), rgba(255,255,255,.58)); }
        .cf-ranking-podium-item { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; min-width: 0; padding: 0 4px 15px; border-radius: 18px 18px 0 0; background: linear-gradient(180deg, rgba(255,255,255,.84), rgba(244,247,250,.96)); box-shadow: 0 -2px 12px rgba(88,111,137,.08); text-align: center; }
        .cf-ranking-podium-1 { min-height: 180px; background: linear-gradient(180deg, rgba(255,243,176,.95), rgba(255,255,255,.96)); }.cf-ranking-podium-2,.cf-ranking-podium-3 { min-height: 145px; }
        .cf-ranking-medal { width: 28px; height: 28px; margin-top: -14px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: #e1e8ef; color: #4f5d70; font-weight: 800; box-shadow: 0 2px 0 rgba(41,59,82,.15); }.cf-ranking-podium-1 .cf-ranking-medal { background: #f5bd20; color: #8a5c00; }.cf-ranking-podium-3 .cf-ranking-medal { background: #e6b58b; color: #7b4322; }
        .cf-ranking-avatar { width: 56px; height: 56px; margin: 6px 0 6px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 4px solid #c9d4df; background: #f5f8fb; color: #53647a; font-size: 18px; font-weight: 800; }.cf-ranking-podium-1 .cf-ranking-avatar { width: 70px; height: 70px; border-color: #f1b92e; background: #fff3c4; color: #9d6900; }.cf-ranking-podium-3 .cf-ranking-avatar { border-color: #dda16e; }
        .cf-ranking-podium-item strong { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 12px; }.cf-ranking-podium-item b { margin-top: 4px; color: #ae7109; font-size: 11px; }
        .cf-ranking-current { display: grid; grid-template-columns: .78fr 1.15fr 1.15fr; align-items: center; gap: 10px; margin-top: -1px; padding: 16px 15px; border: 1px solid rgba(107,164,245,.32); border-radius: 22px; background: linear-gradient(110deg, rgba(247,252,255,.98), rgba(230,243,255,.95)); box-shadow: 0 10px 22px rgba(62,117,180,.08); }
        .cf-ranking-current small { display: block; color: #69798d; font-size: 10px; line-height: 1.25; }.cf-ranking-current>div>strong { display: block; margin-top: 3px; color: #17263d; font-size: 30px; line-height: 1; }.cf-ranking-current-user { display: flex; align-items: center; gap: 8px; border-left: 1px solid rgba(88,133,192,.22); border-right: 1px solid rgba(88,133,192,.22); padding: 0 8px; }.cf-ranking-current-user>span { width: 37px; height: 37px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: #4f86ed; color: white; font-weight: 800; }.cf-ranking-current-user b { display: flex; flex-direction: column; font-size: 14px; }.cf-ranking-current-user em { margin-top: 3px; color: #b27108; font-size: 11px; font-style: normal; white-space: nowrap; }.cf-ranking-current>div:last-child strong { font-size: 15px; color: #40536f; }
        .cf-ranking-tabs { display: grid; grid-template-columns: repeat(3,1fr); gap: 2px; margin: 17px 0 11px; padding: 3px; border-radius: 24px; background: rgba(222,227,234,.75); }.cf-ranking-tabs button { min-height: 39px; border: 0; border-radius: 21px; background: transparent; color: #687488; font: 700 12px inherit; cursor: pointer; }.cf-ranking-tabs button.ativo { color: #1f63d6; background: rgba(255,255,255,.98); box-shadow: 0 3px 10px rgba(48,75,108,.1); }
        .cf-ranking-list { display: flex; flex-direction: column; gap: 7px; }.cf-ranking-row { display: grid; grid-template-columns: 30px 34px 1fr auto; align-items: center; gap: 7px; min-height: 48px; padding: 6px 11px; border: 1px solid rgba(255,255,255,.85); border-radius: 24px; background: rgba(255,255,255,.84); box-shadow: 0 5px 14px rgba(58,78,101,.05); }.cf-ranking-row.voce { border-color: rgba(88,151,247,.4); background: linear-gradient(90deg, rgba(234,244,255,.98), rgba(248,252,255,.9)); }.cf-ranking-row>strong { font-size: 17px; text-align: center; }.cf-ranking-row-avatar { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: #e8eef5; color: #61738a; font-size: 12px; font-weight: 800; }.cf-ranking-row.voce .cf-ranking-row-avatar { background: #4f86ed; color: #fff; }.cf-ranking-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }.cf-ranking-row-name small{display:block;margin-top:2px;color:#758296;font-size:10px}.cf-ranking-row>b { color: #ae7109; font-size: 12px; white-space: nowrap; }.cf-ranking-empty,.cf-ranking-footnote { margin: 7px 2px; color: #6d7a8c; font-size: 12px; line-height: 1.45; text-align: center; }.cf-ranking-note { display: flex; gap: 12px; align-items: center; margin-top: 17px; padding: 14px 15px; border: 1px solid rgba(226,180,55,.38); border-radius: 18px; background: linear-gradient(110deg, rgba(255,252,239,.96), rgba(255,247,218,.75)); }.cf-ranking-note>span { font-size: 25px; }.cf-ranking-note strong { font-size: 13px; }.cf-ranking-note p { margin: 4px 0 0; color: #697588; font-size: 11.5px; line-height: 1.35; }.cf-ranking-privacy{margin-top:17px;padding:15px;border:1px solid rgba(93,115,145,.2);border-radius:18px;background:rgba(255,255,255,.76)}.cf-ranking-privacy h2{margin:0 0 10px;font-size:14px}.cf-ranking-privacy>p{margin:8px 0;color:#697588;font-size:11.5px;line-height:1.4}.cf-ranking-privacy label{display:flex;align-items:flex-start;gap:9px;margin:10px 0;color:#33445b;font-size:12px;line-height:1.4}.cf-ranking-privacy input{margin-top:2px}.cf-ranking-privacy button{width:100%;margin-top:8px;padding:10px;border:1px solid rgba(191,73,73,.28);border-radius:12px;background:#fff8f8;color:#a33b3b;font-weight:700;cursor:pointer}.cf-ranking-privacy button:disabled{opacity:.55;cursor:wait}
        .cf-mobile-empty { width: 100%; box-sizing: border-box; padding: 18px; border-radius: 19px; background: rgba(255,255,255,.75); border: 1px solid rgba(255,255,255,.82); color: #697588; font-size: 14px; text-align: center; }
        .cf-mobile-empty button { margin-top: 10px; border: 0; border-radius: 12px; padding: 10px 14px; background: #ffc900; color: #252a30; font-weight: 700; cursor: pointer; }
        .cf-mobile-sheet-backdrop { position: fixed; inset: 0; z-index: 80; display: flex; align-items: flex-end; justify-content: center; padding: 18px; background: rgba(20,27,37,.38); }
        .cf-mobile-sheet { position: relative; width: 100%; max-width: 390px; max-height: min(560px, 80dvh); overflow: auto; box-sizing: border-box; padding: 24px 20px 20px; border-radius: 22px; background: #fff; color: #414851; box-shadow: 0 24px 60px rgba(0,0,0,.22); }
        .cf-mobile-sheet-close { position: absolute; top: 8px; right: 12px; border: 0; background: none; color: #7b8490; font-size: 28px; line-height: 1; cursor: pointer; }
        .cf-mobile-sheet-row { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0; border-top: 1px solid #edf0f4; font-size: 13px; }
        .cf-mobile-sheet-row span { display: flex; flex-direction: column; gap: 4px; }
        .cf-mobile-sheet-row small { color: #7b8490; font-size: 11px; }
        .cf-mobile-sheet-row strong { color: #2f9a65; }
        .cf-mobile-sheet-primary { width: 100%; min-height: 44px; margin-top: 14px; border: 0; border-radius: 13px; background: #ffc900; color: #252a30; font-weight: 700; cursor: pointer; }.cf-mobile-sheet-primary:disabled{opacity:.58;cursor:wait}.cf-photo-mission{margin-top:14px;padding:14px;border:1px solid rgba(245,189,32,.38);border-radius:15px;background:#fff9e8}.cf-photo-mission strong{display:block;color:#3d4653;font-size:14px}.cf-photo-mission p{margin:6px 0 0;color:#687487;font-size:12px;line-height:1.45}.cf-photo-mission small{display:block;margin-top:8px;color:var(--danger-text);font-size:11px}
        .cf-ranking-consent-backdrop{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(24,35,55,.52);backdrop-filter:blur(4px);animation:cf-ranking-consent-fade .22s ease-out both}.cf-ranking-consent-modal{width:min(100%,370px);padding:22px 20px 18px;border:1px solid rgba(255,255,255,.8);border-radius:24px;background:#fff;box-shadow:0 24px 70px rgba(25,39,65,.28);color:#1e2a3b;animation:cf-ranking-consent-pop .32s cubic-bezier(.2,.8,.2,1) both}.cf-ranking-consent-visual{position:relative;width:112px;height:58px;margin:0 auto 2px}.cf-ranking-consent-emoji{position:absolute;left:39px;top:8px;font-size:31px;line-height:1;transform-origin:center;animation:cf-ranking-consent-bob 1.8s ease-in-out infinite}.cf-ranking-consent-gift{position:absolute;right:2px;bottom:2px;font-size:20px;filter:drop-shadow(0 3px 4px rgba(211,151,35,.25));animation:cf-ranking-consent-gift 2.1s ease-in-out .2s infinite}.cf-ranking-consent-spark{position:absolute;color:#f5b719;font-size:16px;line-height:1;animation:cf-ranking-consent-twinkle 1.4s ease-in-out infinite}.cf-ranking-consent-spark-one{left:7px;top:8px}.cf-ranking-consent-spark-two{right:23px;top:2px;font-size:11px;animation-delay:.55s}.cf-ranking-consent-eyebrow{margin:0 0 7px!important;color:#4f86ed!important;font-size:10px!important;font-weight:800;letter-spacing:.13em;line-height:1.2!important;text-align:center}.cf-ranking-consent-modal h2{margin:0;text-align:center;font-size:23px;line-height:1.12}.cf-ranking-consent-lead{margin:12px 0 14px!important;color:#607086;font-size:13px;line-height:1.5}.cf-ranking-consent-privacy{display:flex;align-items:center;gap:7px;margin:0 0 13px;padding:9px 11px;border:1px solid #e7eefb;border-radius:12px;background:#f7faff;color:#63738a;font-size:11px;line-height:1.25}.cf-ranking-consent-privacy span:first-child{font-size:14px}.cf-ranking-consent-option{display:flex;align-items:flex-start;gap:9px;margin:11px 0;color:#33445b;font-size:13px;line-height:1.4}.cf-ranking-consent-option input{margin-top:3px;accent-color:#4f86ed}.cf-ranking-consent-primary,.cf-ranking-consent-secondary{width:100%;padding:12px;border-radius:14px;font:700 13px inherit;cursor:pointer}.cf-ranking-consent-primary{margin-top:2px;border:0;background:#4f86ed;color:#fff;transition:transform .16s ease,box-shadow .16s ease}.cf-ranking-consent-primary:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 8px 18px rgba(79,134,237,.28)}.cf-ranking-consent-primary:disabled{opacity:.5;cursor:not-allowed}.cf-ranking-consent-secondary{margin-top:8px;border:1px solid rgba(94,112,138,.25);background:#fff;color:#53647a}.cf-ranking-consent-modal>small{display:block;margin-top:12px;color:#8792a1;font-size:10px;text-align:center}.cf-ranking-consent-error{color:#b33e3e!important;font-size:12px!important}@keyframes cf-ranking-consent-fade{from{opacity:0}to{opacity:1}}@keyframes cf-ranking-consent-pop{from{opacity:0;transform:translateY(12px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes cf-ranking-consent-bob{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-5px) rotate(2deg)}}@keyframes cf-ranking-consent-gift{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-4px) rotate(-4deg)}}@keyframes cf-ranking-consent-twinkle{0%,100%{opacity:.35;transform:scale(.8) rotate(0)}50%{opacity:1;transform:scale(1.2) rotate(18deg)}}@media (prefers-reduced-motion:reduce){.cf-ranking-consent-backdrop,.cf-ranking-consent-modal,.cf-ranking-consent-emoji,.cf-ranking-consent-gift,.cf-ranking-consent-spark{animation:none}.cf-ranking-consent-primary{transition:none}}
        .cf-mobile-sheet-position { display: block; margin: 8px 0; font-size: 44px; line-height: 1; color: #252a30; }
        .cliente-grid { display: flex; flex-direction: column; }
        @media (min-width: 1024px) { .cliente-grid { display: grid; grid-template-columns: 1.35fr 1fr; gap: 24px; align-items: start; } }
        @media (min-width: 768px) and (max-width: 1023.98px) { .cliente-conteudo { padding: 32px 32px calc(env(safe-area-inset-bottom) + 96px); } }
        .cf-glass {
          background: rgba(255,255,255,0.6);
          border: 1px solid rgba(255,255,255,0.4);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
        }
        @supports not (backdrop-filter: blur(1px)) {
          .cf-glass { background: var(--surface); border: 1px solid var(--border); }
          .cf-glass-hero { background: var(--surface); }
        }
        .cf-glass-hero {
          background: rgba(255,255,255,0.82);
          border: 1px solid rgba(255,255,255,0.6);
          backdrop-filter: blur(20px) saturate(1.4);
          -webkit-backdrop-filter: blur(20px) saturate(1.4);
        }
        @media (prefers-color-scheme: dark) {
          :root:not([data-theme="light"]) .cf-glass {
            background: rgba(30,30,40,0.55);
            border: 1px solid rgba(255,255,255,0.12);
          }
          :root:not([data-theme="light"]) .cf-glass-hero {
            background: rgba(20,20,32,0.82);
            border: 1px solid rgba(255,255,255,0.18);
          }
        }
        :root[data-theme="dark"] .cf-glass {
          background: rgba(30,30,40,0.55);
          border: 1px solid rgba(255,255,255,0.12);
        }
        :root[data-theme="dark"] .cf-glass-hero {
          background: rgba(20,20,32,0.82);
          border: 1px solid rgba(255,255,255,0.18);
        }
        .cf-preview-phone{display:flex;flex-direction:column;gap:11px;width:100%;max-width:390px;margin:0 auto;color:#414851;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",sans-serif}
        .cf-preview-safety{padding:9px 12px;border:1px solid rgba(57,124,246,.28);border-radius:12px;background:rgba(235,244,255,.88);color:#315d9d;font-size:11px;line-height:1.35;text-align:center}
        .cf-preview-header{display:flex;align-items:center;padding:4px 5px 7px;min-height:52px}
        .cf-preview-avatar{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#e1efff,#bfd9f7);color:#5b6c83;font-size:20px;font-weight:700;flex:none;overflow:hidden}.cf-preview-avatar img{width:100%;height:100%;object-fit:cover;display:block}
        .cf-preview-greeting{display:flex;flex-direction:column;justify-content:center;margin-left:12px;line-height:1.08}.cf-preview-greeting span{font-size:13px;color:#7b8490}.cf-preview-greeting strong{font-size:22px;font-weight:760;color:#343a43;margin-top:4px}
        .cf-preview-header button{margin-left:auto;border:0;background:none;color:#6d7684;font:600 13px inherit;cursor:pointer;padding:10px}
        .cf-preview-notice{border-radius:12px;padding:9px 12px;background:#fff8db;border:1px solid rgba(230,187,53,.3);font-size:11.5px;line-height:1.35;color:#6e5a1d}
        .cf-preview-stars,.cf-preview-ranking,.cf-preview-referral{border:1px solid rgba(255,255,255,.82);border-radius:19px;backdrop-filter:blur(20px) saturate(1.12);-webkit-backdrop-filter:blur(20px) saturate(1.12)}
        .cf-preview-stars{padding:22px;background:linear-gradient(145deg,rgba(255,255,255,.93) 18%,rgba(225,242,255,.9) 100%);box-shadow:0 12px 34px rgba(50,116,190,.11)}
        .cf-preview-kicker{margin:0 0 7px;color:#747f8f;font-size:12px;font-weight:700;letter-spacing:.3px}
        .cf-preview-balance{display:block;font-size:51px;font-weight:840;line-height:.95;color:#252a30;margin-bottom:18px}
        .cf-preview-progress-title,.cf-preview-progress-copy{display:flex;justify-content:space-between;align-items:center}.cf-preview-progress-title{font-size:14px;margin-bottom:12px}.cf-preview-progress-title strong:last-child{font-size:21px}
        .cf-preview-progress{height:24px;display:flex;align-items:center;position:relative;margin-right:2px}.cf-preview-progress:before{content:"";position:absolute;left:0;right:34px;height:7px;border-radius:999px;background:rgba(208,218,229,.72)}
        .cf-preview-progress>span{height:7px;border-radius:999px;background:linear-gradient(90deg,#22c7d6,#397cf6 55%,#efb62d);position:relative;z-index:1;max-width:calc(100% - 34px)}.cf-preview-progress>span i{position:absolute;right:-9px;top:50%;transform:translateY(-50%);width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 0 0 5px rgba(107,164,245,.28)}
        .cf-preview-progress>b{position:absolute;right:0;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#fff3bf;font-size:16px}
        .cf-preview-progress-copy{font-size:12px;margin-top:7px;color:#6f7987}.cf-preview-progress-copy strong{color:#47505c}.cf-preview-season{display:flex;align-items:center;gap:5px;font-size:11px;color:#7a8493;margin-top:16px;padding-bottom:15px;border-bottom:1px solid rgba(126,157,192,.23)}
        .cf-preview-rule{display:flex;gap:9px;align-items:center;color:#697588;font-size:12.5px;padding:15px 0}.cf-preview-rule svg{color:#3d4f67;flex:none}
        .cf-preview-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}.cf-preview-actions button{min-height:40px;border:1px solid rgba(144,178,218,.45);border-radius:12px;background:rgba(255,255,255,.38);color:#4e5968;font:700 12px inherit;display:flex;align-items:center;justify-content:center;gap:7px;cursor:pointer}
        .cf-preview-ranking{width:100%;padding:15px clamp(12px,4.2vw,17px);background:linear-gradient(135deg,rgba(255,255,255,.82),rgba(255,246,214,.88));box-shadow:0 10px 30px rgba(159,125,24,.10),inset 0 1px 0 rgba(255,255,255,.72);color:#59616a;text-align:left;cursor:pointer;font-family:inherit}
        .cf-preview-ranking-top{display:grid;grid-template-columns:clamp(44px,13vw,52px) minmax(72px,1fr) auto 18px;align-items:center;column-gap:clamp(6px,2.4vw,11px)}.cf-preview-trophy{width:clamp(44px,13vw,52px);height:clamp(44px,13vw,52px);border-radius:clamp(13px,3.8vw,15px);display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,rgba(255,244,184,.99),rgba(241,209,92,.96));box-shadow:0 5px 14px rgba(169,126,14,.12),inset 0 1px 0 rgba(255,255,255,.78);color:#896818}.cf-preview-ranking-title{display:flex;flex-direction:column;min-width:0;line-height:1.05}.cf-preview-ranking-title small{font-size:clamp(8px,2.35vw,9.5px);line-height:1.1;color:#7f8996;font-weight:750;letter-spacing:.15px}.cf-preview-ranking-title strong{font-size:clamp(14px,4vw,16px);line-height:1.05;font-weight:750;margin-top:4px;white-space:nowrap}.cf-preview-ranking-title b{font-size:clamp(18px,5vw,20px);line-height:1;font-weight:850;color:#252a30;margin-top:4px}.cf-preview-ranking-chevron{justify-self:end;color:#59616a}
        .cf-preview-ranking-faces{display:flex;align-items:center;justify-content:flex-end;min-width:0;padding:0;background:transparent;border:0;box-shadow:none}.cf-preview-ranking-face{--cf-ranking-face-size:clamp(35px,9.7vw,44px);width:var(--cf-ranking-face-size);height:var(--cf-ranking-face-size);border-radius:50%;display:flex;align-items:center;justify-content:center;margin-left:clamp(-12px,-2.8vw,-9px);border:2.5px solid rgba(255,255,255,.98);box-shadow:0 4px 12px rgba(41,53,72,.19),0 0 0 1px rgba(151,118,34,.08);overflow:hidden;font-style:normal;font-size:clamp(10px,3vw,13px);font-weight:850;letter-spacing:-.1px;color:#fff;flex:none}.cf-preview-ranking-face:first-child{margin-left:0}.cf-preview-ranking-face img{width:100%;height:100%;object-fit:cover;display:block}.cf-preview-ranking-face>span:not(.cf-preview-ranking-face-silhouette){display:flex;width:100%;height:100%;align-items:center;justify-content:center}.cf-preview-ranking-face-1{z-index:4;background:linear-gradient(145deg,#23344d,#7189a8)}.cf-preview-ranking-face-2{z-index:3;background:linear-gradient(145deg,#21697e,#72b5c7)}.cf-preview-ranking-face-3{z-index:2;background:linear-gradient(145deg,#66487f,#b59cca)}.cf-preview-ranking-face-more{z-index:1;background:linear-gradient(145deg,#fff8dc,#efd06b);color:#73570c;text-shadow:0 1px 0 rgba(255,255,255,.45);font-size:clamp(9px,2.7vw,12px)}.cf-preview-ranking-face-silhouette{position:relative;width:100%;height:100%;display:block;background:linear-gradient(145deg,#dfe5ec,#aeb9c7)}.cf-preview-ranking-face-silhouette:before{content:"";position:absolute;left:50%;top:24%;width:28%;height:28%;border-radius:50%;background:rgba(83,96,112,.68);transform:translateX(-50%)}.cf-preview-ranking-face-silhouette b{position:absolute;left:50%;bottom:13%;width:52%;height:32%;border-radius:999px 999px 60% 60%;background:rgba(83,96,112,.68);transform:translateX(-50%)}
        .cf-preview-ranking-copy{border-top:1px solid rgba(189,166,82,.25);margin-top:12px;padding-top:12px;display:flex;align-items:center;gap:8px;font-size:12.5px;color:#7a828e}.cf-preview-ranking-copy svg{color:#5f7390;flex:none}
        .cf-preview-referral{position:relative;overflow:hidden;padding:19px 17px 17px;background:rgba(255,255,255,.56);min-height:188px}.cf-preview-referral h2{position:relative;z-index:2;font-size:18px;font-weight:800;line-height:1.2;margin:0 0 7px;max-width:88%}.cf-preview-referral>p:not(.cf-preview-kicker){position:relative;z-index:2;font-size:12.5px;line-height:1.45;color:#737d8b;max-width:86%;margin:0 0 17px}.cf-preview-referral>button{position:relative;z-index:3;width:100%;min-height:46px;border:1px solid rgba(255,255,255,.38);border-radius:13px;background:linear-gradient(135deg,rgba(67,134,247,.82),rgba(31,91,204,.8));color:#fff;font:700 15px inherit;backdrop-filter:blur(18px) saturate(1.45);box-shadow:0 8px 22px rgba(31,91,204,.18),inset 0 1px 0 rgba(255,255,255,.4);cursor:pointer}
        .cf-preview-gift{position:absolute;right:-36px;top:48%;transform:translateY(-50%) rotate(-7deg) scale(2.2);font-size:54px;opacity:.9;z-index:1;filter:drop-shadow(0 15px 22px rgba(233,80,126,.22))}
        .cf-preview-modal-backdrop{position:fixed;inset:0;z-index:80;background:rgba(20,27,37,.38);display:flex;align-items:flex-end;justify-content:center;padding:18px}.cf-preview-modal{width:100%;max-width:390px;background:#fff;border-radius:22px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,.22)}.cf-preview-modal h2{margin:0 0 5px;font-size:20px}.cf-preview-modal p{margin:0 0 14px;font-size:12.5px;line-height:1.4;color:#6d7684}.cf-preview-modal button{width:100%;min-height:42px;border:0;border-top:1px solid #edf0f4;background:#fff;color:#285fb9;font:700 14px inherit;cursor:pointer}.cf-preview-modal .cf-preview-modal-cancel{margin-top:7px;border-radius:11px;border:0;background:#f2f4f7;color:#59616a}
        /* Ranking: hierarquia curta e foco no progresso do cliente (mobile-first). */
        @media (max-width:420px){
        .cliente-conteudo{padding:14px 12px calc(env(safe-area-inset-bottom) + 102px)!important}
        .cliente-conteudo-fidelidade{max-width:430px!important}
        .cf-preview-phone{max-width:390px}
        .cf-ranking-screen{max-width:390px;margin:0 auto;color:#1d2b42}
        .cf-ranking-header{grid-template-columns:44px 1fr;gap:7px;margin-bottom:12px;align-items:center}
        .cf-ranking-header>button{width:42px;height:42px;font-size:34px;line-height:34px}
        .cf-ranking-header h1{margin:0;font-size:23px;letter-spacing:-.5px}
        .cf-ranking-header p{margin-top:4px;font-size:11px;white-space:normal;line-height:1.25}
        .cf-ranking-season{min-width:98px;padding:8px 9px;border-radius:16px;font-size:10px}
        .cf-ranking-season small{font-size:11px;margin-top:2px}
        .cf-ranking-podium{min-height:174px;padding:12px 4px 0;gap:4px;border-radius:20px 20px 0 0}
        .cf-ranking-podium-item{padding:0 3px 11px;border-radius:15px 15px 0 0}
        .cf-ranking-podium-1{min-height:145px}.cf-ranking-podium-2,.cf-ranking-podium-3{min-height:116px}
        .cf-ranking-medal{width:25px;height:25px;margin-top:-12px;font-size:13px}
        .cf-ranking-avatar{width:44px;height:44px;margin:5px 0;border-width:3px;font-size:15px}
        .cf-ranking-podium-1 .cf-ranking-avatar{width:56px;height:56px}
        .cf-ranking-podium-item strong{font-size:12px}.cf-ranking-podium-item b{margin-top:3px;font-size:11px}
        .cf-ranking-current{grid-template-columns:.72fr 1.08fr 1.2fr;gap:7px;padding:12px 11px;border-radius:17px}
        .cf-ranking-current small{font-size:11px}.cf-ranking-current>div>strong{font-size:27px}
        .cf-ranking-current-user{gap:6px;padding:0 6px}.cf-ranking-current-user>span{width:33px;height:33px}.cf-ranking-current-user b{font-size:13px}.cf-ranking-current-user em{font-size:11px}
        .cf-ranking-current>div:last-child strong{font-size:13px;line-height:1.15}
        .cf-ranking-tabs{margin:12px 0 9px;padding:2px;border-radius:19px}.cf-ranking-tabs button{min-height:35px;font-size:12px}
        .cf-ranking-current{display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:13px 12px}.cf-ranking-current-main{display:grid;grid-template-columns:.8fr 1.2fr;align-items:center;gap:8px}.cf-ranking-current-next{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:10px;border-top:1px solid rgba(107,164,245,.24)}.cf-ranking-current-next strong{font-size:13px;color:#2d609f;text-align:right}.cf-ranking-score{display:inline-flex;align-items:center;justify-content:flex-end;gap:4px;white-space:nowrap}.cf-ranking-list{gap:5px}.cf-ranking-row{grid-template-columns:27px 30px 1fr auto;gap:6px;min-height:43px;padding:12px;border-radius:18px}.cf-ranking-row>strong{font-size:15px}.cf-ranking-row-avatar{width:29px;height:29px;font-size:12px}.cf-ranking-row-name{display:flex;flex-direction:column;justify-content:center;align-self:stretch;font-size:13px;line-height:1.15}.cf-ranking-row-name small{font-size:10px;line-height:1.15}.cf-ranking-row>b{align-self:center;font-size:11px}.cf-ranking-row>b .cf-ranking-score{min-height:32px;font-size:15px}.cf-ranking-current-user em.cf-ranking-score{justify-content:flex-start}
        .cf-ranking-empty,.cf-ranking-footnote{margin:6px 2px;font-size:12px;line-height:1.35}
        .cf-ranking-note{gap:9px;margin-top:12px;padding:11px 12px;border-radius:15px}.cf-ranking-note>span{font-size:22px}.cf-ranking-note strong{font-size:12px}.cf-ranking-note p{margin-top:3px;font-size:11px}
        .cf-ranking-privacy{margin-top:12px;padding:12px;border-radius:15px}.cf-ranking-privacy h2{margin-bottom:7px;font-size:13px}.cf-ranking-privacy>p{margin:6px 0;font-size:11px}.cf-ranking-privacy label{gap:7px;margin:8px 0;font-size:12px}.cf-ranking-privacy button{margin-top:6px;padding:8px;font-size:12px}
        }
        @media (min-width:421px){.cf-ranking-podium{min-height:270px;padding-left:24px;padding-right:24px}.cf-ranking-podium-1{min-height:230px}.cf-ranking-podium-2,.cf-ranking-podium-3{min-height:190px}.cf-ranking-current{padding-left:24px;padding-right:24px}.cf-ranking-list{max-width:680px;margin-left:auto;margin-right:auto}}
      `}</style>
    </div>
  )
}
