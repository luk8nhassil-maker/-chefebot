import { NextRequest, NextResponse } from 'next/server'
import { pedidoNasceuPacote, statusPedidoPacote } from '@/lib/chefbot-pacote/integracao/hooks'
import { verifyToken } from '@/lib/auth'
import { redis } from '@/lib/redis'
import { lerDestinoConfirmado } from '@/lib/destinoEntrega.server'
import { gerarIdPedidoUnico, proximoNumeroPedido } from '@/lib/numeracao'
import { criarPixMetadata, sanitizarPedidoPixResposta, type PixMetadata } from '@/lib/pix'
import type { EntregadorCadastro, PedidoEntregador } from '@/types/entregador'
import { processarEfeitosPedidoEntregue, processarEfeitosPedidoCancelado } from '@/lib/fidelidadeEfeitos'
import { sincronizarPremioDoPedido } from '@/lib/ranking3/pedido'
import type { ItemElegibilidadeJornada } from '@/lib/jornadaChef'
import type { ItemApp } from '@/lib/pedidoAppItens'
import type { PedidoSnapshotOficial } from '@/lib/pedidoSnapshot'
import {
  classificarPendencia,
  registrarResolucao,
  sanitizarEntradaLimpeza,
  type RegistroLimpeza,
} from '@/lib/limpezaOperacionalPedidos'
import { enviarTextoWhatsApp } from '@/lib/whatsappMensagem'
import { retomarLinkAutomatico } from '@/lib/linkAutomatico'
import { lerRoboNovoAtivo } from '@/lib/roboNovo'
import {
  criarTicketAcessoEntregador,
  invalidarTicketAcesso,
  montarLinkAcessoEntregador,
  normalizarTelefoneEntregador,
} from '@/lib/entregadorAuth'
import {
  adquirirMutexEdicao,
  liberarMutexEdicao,
  lockEdicaoAtivo,
  limparEdicaoExpiradaSeNecessario,
  sanitizarPedidoParaPainel,
  type PedidoComEdicao,
} from '@/lib/pedidoEdicao'
import { pedidoReservadoPeloEntregador } from '@/lib/pedidosPainelOperacional'
import { limparEscalonamentoExpiradoSeNecessario } from '@/lib/escalonamento'
import { edicaoOficialSalaoHabilitada } from '@/lib/salaoAmbiente'
import { ehPedidoSalaoParaInicioAutomatico } from '@/lib/salaoCozinhaAutomatica'
import { persistirStatusCozinhaSalao } from '@/lib/salaoCozinhaFence.server'
import { PAGAMENTO_COMANDA_EM_ABERTO } from '@/lib/comandas'
import { reivindicarImpressaoAutomatica } from '@/lib/impressaoAutomatica'
import { CHAVE_MUTEX_PEDIDOS, CHAVE_REVISAO_PEDIDOS, MutexPedidosIndisponivelError, adquirirMutexPedidos, liberarMutexPedidos, mutarPedidos, persistirPedidosComRevisao } from '@/lib/pedidosConcorrencia'
import { listarComandas } from '@/lib/comandas'
import { enriquecerPedidosComComanda } from '@/lib/pedidoComandaPainel.server'
import { conflitoNaAcaoAtendente, ehStatusAtendimento, parseEstadoVisto, type PedidoEstadoVisto } from '@/lib/pedidoAcaoAtendente'
import { classificarFalhaDatastore } from '@/lib/datastoreDiagnostico'
import { lerComRetry } from '@/lib/datastoreRetry'
import { chaveExpedienteOperacional, chaveExpedienteDoPedido } from '@/lib/expedienteOperacional'
import { registrarContatoPesquisaConfirmado } from '@/lib/pesquisaPreferenciaContatosRedis'
import { confirmarConviteRankingWhatsapp, prepararConviteRankingWhatsapp } from '@/lib/rankingConviteWhatsapp'

type Status = 'novo' | 'em_preparo' | 'saiu_entrega' | 'entregue' | 'cancelado'
type Pedido = PedidoComEdicao & {
  id: string
  numero?: number
  cliente: string
  telefone: string
  itens: string[]
  total: number
  status: Status
  horario: string
  endereco: string
  pagamento?: string
  troco?: string
  pixConfirmado?: boolean
  salaoPagamentoConfirmadoEm?: string
  pix?: PixMetadata
  entregador?: { id: string; nome: string; telefone: string }
  tipoEntrega?: string
  taxaEntrega?: number
  bairro?: string
  referencia?: string
  observacao?: string
  horarioInicio?: string
  /** Carimbos ISO exclusivos da etapa de cozinha. Não substituem horarioInicio,
   * que continua existindo para compatibilidade visual com pedidos antigos. */
  preparoIniciadoEm?: string
  preparoConcluidoEm?: string
  reservaCozinhaEm?: string
  saidaSemPino?: true
  entregueEm?: string
  clienteId?: string
  whatsappVinculado?: boolean
  pizzasCount?: number
  resgateId?: string
  descontoFidelidade?: number
  origem?: string
  itensDetalhados?: ItemApp[]
  snapshotOficial?: PedidoSnapshotOficial
  itensJornada?: ItemElegibilidadeJornada[]
  recompensaJornadaId?: string
  premioRankingId?: string
  premioRankingEntregueEm?: string
  entregaEfetivarDepoisDe?: number
  // Campos de arquivamento
  isArchived?: boolean
  archivedAt?: string
  archivedBy?: string
  archivedReason?: string
  /** Carimbo ISO da última mudança de status — permite medir a idade da ETAPA
   * atual, e não a do pedido inteiro (ver src/lib/limpezaOperacionalPedidos.ts).
   * Opcional: pedidos anteriores a este campo caem na cadeia de fallback. */
  statusAtualizadoEm?: string
  /** Por que uma pendência operacional deste pedido foi resolvida. É o que
   * fecha o alerta de forma durável e preserva o histórico da decisão. */
  limpezaOperacional?: RegistroLimpeza
  /** Pedido escalonado para atendimento humano (ver src/lib/escalonamento.ts) */
  escalonado?: boolean
  horarioEscalonado?: number
}

function pedidoSalaoPago(pedido: Pedido): boolean {
  return pedido.tipoEntrega === "dine_in" && typeof pedido.salaoPagamentoConfirmadoEm === "string" && !!pedido.salaoPagamentoConfirmadoEm
}

const FILA_ENTREGADOR_TTL_SEGUNDOS = 86400

const SALVAR_ATRIBUICAO_LUA = `
if redis.call("GET", KEYS[5]) ~= ARGV[6] then return 0 end
local function lerFila(key)
  local raw = redis.call("GET", key)
  if not raw then return {} end
  return cjson.decode(raw)
end

local function semPedido(fila, pedidoId)
  local resultado = {}
  for _, pedido in ipairs(fila) do
    if pedido.pedidoId ~= pedidoId then
      table.insert(resultado, pedido)
    end
  end
  return resultado
end

-- cjson.encode de uma tabela Lua vazia produz "{}" (objeto), nunca "[]"
-- (array) — tabelas vazias são ambíguas em Lua. Sem este guard, a última
-- remoção de uma fila (esvaziando-a) corrompe a chave no Redis: ela deixa
-- de ser um array JSON válido para quem lê com JSON.parse (ex.: GET
-- /api/entregador-pedidos), quebrando ".filter"/".map" no consumidor.
local function encodeArray(fila)
  if #fila == 0 then return "[]" end
  return cjson.encode(fila)
end

local pedidoId = ARGV[2]
local filaAtual = semPedido(lerFila(KEYS[2]), pedidoId)
table.insert(filaAtual, cjson.decode(ARGV[3]))

local mudouEntregador = ARGV[4] == "1"
local filaAnterior = nil
local ttlAnterior = -1
if mudouEntregador then
  ttlAnterior = redis.call("PTTL", KEYS[3])
  filaAnterior = semPedido(lerFila(KEYS[3]), pedidoId)
end

local filaAtualJson = encodeArray(filaAtual)
local filaAnteriorJson = nil
if mudouEntregador then filaAnteriorJson = encodeArray(filaAnterior) end
redis.call("INCR", KEYS[4])
redis.call("SET", KEYS[1], ARGV[1])
redis.call("SET", KEYS[2], filaAtualJson, "EX", ARGV[5])
if mudouEntregador then
  redis.call("SET", KEYS[3], filaAnteriorJson)
  if ttlAnterior > 0 then
    redis.call("PEXPIRE", KEYS[3], ttlAnterior)
  else
    redis.call("EXPIRE", KEYS[3], ARGV[5])
  end
end
return 1
`

async function salvarAtribuicaoComFilas(
  pedidos: Pedido[],
  pedidoEntregador: PedidoEntregador,
  tokenGlobal: string,
  entregadorAnteriorId?: string
): Promise<void> {
  const entregadorAtualId = pedidoEntregador.entregadorId
  const filaAtualKey = `entregador:pedidos:${entregadorAtualId}`
  const mudouEntregador = Boolean(
    entregadorAnteriorId && entregadorAnteriorId !== entregadorAtualId
  )
  const filaAnteriorKey = mudouEntregador
    ? `entregador:pedidos:${entregadorAnteriorId}`
    : filaAtualKey
  const gravou = await redis.eval(
    SALVAR_ATRIBUICAO_LUA,
    ['pedidos', filaAtualKey, filaAnteriorKey, CHAVE_REVISAO_PEDIDOS, CHAVE_MUTEX_PEDIDOS],
    [
      JSON.stringify(pedidos),
      pedidoEntregador.pedidoId,
      JSON.stringify(pedidoEntregador),
      mudouEntregador ? '1' : '0',
      String(FILA_ENTREGADOR_TTL_SEGUNDOS),
      tokenGlobal,
    ]
  )
  if (gravou !== 1) throw new MutexPedidosIndisponivelError('o lock expirou antes de atribuir o entregador')
}


type ClassificacaoEntrega = 'delivery' | 'retirada' | 'dine_in'

// Mesma convenção de classificação já usada no cupom impresso e no painel
// (ver src/app/pedidos/[id]/imprimir/page.tsx e src/app/pedidos/page.tsx):
// tipoEntrega é a fonte principal, endereco é o fallback pra pedidos antigos
// que não tinham esse campo.
function classificarEntrega(tipoEntrega: string | undefined, endereco: string | undefined): ClassificacaoEntrega {
  if (tipoEntrega === 'dine_in' || endereco === 'Consumo no local') return 'dine_in'
  if (tipoEntrega === 'retirada' || tipoEntrega === 'pickup' || endereco === 'Retirada na loja') return 'retirada'
  return 'delivery'
}

// "Pedido pronto" do consumo no local — mesmo texto nos dois pontos de
// disparo possíveis (ver getMensagemStatus abaixo): o fluxo normal do painel
// pula "saiu_entrega" pra consumo no local (em_preparo -> entregue direto),
// mas o status interno "saiu_entrega" continua existindo e ainda pode ser
// usado manualmente — nenhum dos dois caminhos duplica a regra, os dois
// apontam pra esta única string.
function mensagemProntoDineIn(firstName: string): string {
  return `*${firstName}*, seu pedido está pronto! 🍽️\n\nBom apetite!`;
}

function getMensagemStatus(status: Status, nomeCliente: string, entrega: ClassificacaoEntrega, statusAnterior?: Status): string | null {
  const firstName = nomeCliente.split(' ')[0];

  // Repetir o mesmo PATCH não pode repetir mensagem para o cliente.
  if (statusAnterior === status) return null;

  if (status === 'em_preparo') {
    return `*${firstName}*, seu pedido foi enviado para a cozinha! 👨‍🍳🍕\n\nJá começamos o preparo e avisaremos você a cada etapa.`;
  }

  if (status === 'saiu_entrega') {
    if (entrega === 'retirada') {
      return `*${firstName}*, seu pedido está pronto! 🍕\n\nPode vir buscar.`;
    }
    if (entrega === 'dine_in') {
      return mensagemProntoDineIn(firstName);
    }
    return `*${firstName}*, seu pedido saiu para entrega! 🛵\n\nJá está a caminho.`;
  }

  if (status === 'entregue') {
    if (entrega === 'dine_in' && statusAnterior === 'em_preparo') {
      return mensagemProntoDineIn(firstName);
    }
    return `*${firstName}*, seu pedido foi finalizado! ✅🍕\n\nObrigado pela preferência. Bom apetite!`;
  }

  if (status === 'cancelado') {
    return `*${firstName}*, seu pedido foi cancelado conforme solicitado.\n\nQualquer dúvida é só chamar. 😊`;
  }

  return null;
}

function sanitizePhone(telefone: string): string {
  const digits = telefone.replace(/\D/g, '')
  if (digits.startsWith('55') && digits.length >= 12) return digits
  return '55' + digits
}

async function notificarCliente(telefone: string, status: Status, nomeCliente: string, tipoEntrega: string | undefined, endereco: string | undefined, statusAnterior?: Status): Promise<{ ok: boolean; motivo?: string } | null> {
  const mensagem = getMensagemStatus(status, nomeCliente, classificarEntrega(tipoEntrega, endereco), statusAnterior)
  if (!mensagem) return null
  const digitos = String(telefone || '').replace(/\D/g, '')
  // Pedidos de mesa do Salão são criados sem telefone. Nunca tente disparar
  // uma mensagem para um número sintético (ex.: apenas "55").
  if (digitos.length < 10) return null
  const phone = sanitizePhone(telefone)
  try {
    const resultado = await enviarTextoWhatsApp(phone, mensagem)
    if (!resultado.ok) {
      console.error('[ChefeBot] Notificação de status não enviada.', { status, motivo: resultado.motivo })
      return { ok: false, motivo: resultado.motivo }
    }
    if (status === 'entregue') await retomarLinkAutomatico(phone)
    return { ok: true }
  } catch (err) {
    console.error('[ChefeBot] Erro ao notificar cliente:', err)
    return { ok: false, motivo: 'erro_inesperado' }
  }
}

/** Convite contextual do Ranking enviado SOMENTE depois que a mensagem
 * operacional "pedido foi para a cozinha" foi confirmada pelo provider.
 * O motor central decide elegibilidade, frequência, opt-out e copy factual. */
async function notificarConviteRankingComMotor(pedido: Pedido): Promise<{ ok: boolean; motivo?: string } | null> {
  const digitos = String(pedido.telefone || '').replace(/\D/g, '')
  if (digitos.length < 10) return null

  try {
    // O aviso de cozinha é transacional; o convite não é. Com o robô
    // pausado, não reserva exposição nem envia comunicação promocional.
    if (await redis.get<boolean>('bot_ativo').catch(() => false) === false) return null
    const preparado = await prepararConviteRankingWhatsapp({
      telefone: sanitizePhone(pedido.telefone),
      triggerEventId: `cozinha:${pedido.id}`,
    })
    if (preparado.status !== 'pronto') return null

    const resultado = await enviarTextoWhatsApp(sanitizePhone(pedido.telefone), preparado.mensagem)
    if (!resultado.ok) {
      console.error('[ChefeBot] Convite do Ranking não enviado.', { pedidoId: pedido.id, motivo: resultado.motivo })
      return { ok: false, motivo: resultado.motivo }
    }

    try {
      await confirmarConviteRankingWhatsapp({ exposureId: preparado.exposureId })
    } catch (err) {
      // A exposição já foi reservada antes do provider; falha aqui não permite
      // duplicar o convite no mesmo evento, então só registramos para auditoria.
      console.error('[ChefeBot] Convite do Ranking enviado, mas confirmação local falhou.', {
        pedidoId: pedido.id,
        erro: err instanceof Error ? err.message : 'erro_inesperado',
      })
    }
    return { ok: true }
  } catch (err) {
    console.error('[ChefeBot] Motor de convite do Ranking falhou fechado.', {
      pedidoId: pedido.id,
      erro: err instanceof Error ? err.message : 'erro_inesperado',
    })
    return null
  }
}

async function checkAuth(req: NextRequest) {
  const token = req.cookies.get('auth-token')?.value ?? null
  if (!token) return null
  const payload = await verifyToken(token)
  if (!payload || !['atendente', 'admin'].includes(payload.role as string)) return null
  return payload
}

function limparPedidosExpirados(pedidos: Pedido[], agora: number = Date.now()): { pedidos: Pedido[]; mudou: boolean } {
  let mudou = false
  const limpos = pedidos.map(p => {
    const edicao = limparEdicaoExpiradaSeNecessario(p, agora)
    const escalonamento = limparEscalonamentoExpiradoSeNecessario(edicao.pedido, agora)
    if (edicao.mudou || escalonamento.mudou) mudou = true
    return escalonamento.pedido as Pedido
  })
  return { pedidos: limpos, mudou }
}

// Pedidos terminais (entregue/cancelado) de expedientes anteriores são
// arquivados automaticamente na virada das 03:00, sem intervenção manual.
// Pedidos não-terminais (novo, em_preparo, saiu_entrega) atravessam a virada
// visíveis até que alguém registre uma resolução — comportamento intencional.
function autoArquivarTerminaisDeExpedienteAnterior(
  pedidos: Pedido[],
  agora: number = Date.now(),
): { pedidos: Pedido[]; mudou: boolean } {
  const expedienteAtual = chaveExpedienteOperacional(agora)
  const isoAgora = new Date(agora).toISOString()
  let mudou = false
  const atualizados = pedidos.map(p => {
    if (p.isArchived) return p
    if (p.status !== 'entregue' && p.status !== 'cancelado') return p
    const chave = chaveExpedienteDoPedido(p, agora)
    if (chave === null || chave === expedienteAtual) return p
    mudou = true
    return {
      ...p,
      isArchived: true,
      archivedAt: isoAgora,
      archivedBy: 'auto_virada',
      archivedReason: 'expediente_anterior',
    }
  })
  return { pedidos: atualizados, mudou }
}

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req)
  if (!auth) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  try {
    return await listarPedidosDoPainel(req, auth.role === 'atendente')
  } catch (err) {
    // Antes desta guarda, qualquer exceção aqui (datastore fora, cota,
    // credencial recusada) virava um 500 opaco do Next, sem corpo. O painel
    // engolia esse 500 e ficava eternamente em "Carregando...", e ninguém
    // conseguia dizer POR QUE sem acesso ao painel da Vercel.
    //
    // Agora a rota falha de forma legível: corpo JSON com uma classe de erro
    // já higienizada (nunca URL/token do datastore) e um log de servidor com
    // a mesma classificação. O painel distingue isso de "não há pedidos".
    const falha = classificarFalhaDatastore(err)
    console.error(
      '[ChefeBot] GET /api/orders falhou ao ler os pedidos:',
      falha.classe,
      falha.statusProvedor ?? 'sem status',
      falha.mensagem
    )
    return NextResponse.json(
      { error: 'Nao foi possivel ler os pedidos agora.', code: 'DATASTORE_INDISPONIVEL', classe: falha.classe },
      { status: 503, headers: { 'Retry-After': '10' } }
    )
  }
}

async function listarPedidosDoPainel(req: NextRequest, ocultarReservas: boolean) {
  const url = new URL(req.url)
  if (url.searchParams.get('revisao') === 'true') {
    const revisao = (await redis.get<number>(CHAVE_REVISAO_PEDIDOS)) ?? 0
    return NextResponse.json(
      { revisao },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    )
  }

  // Caminho quente do painel: leitura é barata e NÃO disputa o mutex global.
  // Só promovemos a requisição para leitura-modificação-escrita quando o
  // snapshot realmente contém edição/escalonamento expirado. Nesse caso,
  // relê FRESCO dentro de mutarPedidos antes de persistir — a garantia contra
  // lost update continua exatamente no ponto em que existe escrita.
  // Leitura (idempotente) com retentativa curta: em produção o datastore
  // falhava de forma INTERMITENTE — chamadas seguidas davam erro, erro,
  // sucesso. Sem isto, uma falha transitória deixava o painel sem pedidos.
  // Só a LEITURA é repetida; nenhuma escrita passa por aqui.
  const snapshotPedidos = (await lerComRetry(() => redis.get<Pedido[]>('pedidos'), {
    aoFalhar: (err, tentativa) => {
      const falha = classificarFalhaDatastore(err)
      console.warn(`[ChefeBot] Leitura de "pedidos" falhou (tentativa ${tentativa}):`, falha.classe, falha.mensagem)
    },
  })) || []
  const limpezaInicial = limparPedidosExpirados(snapshotPedidos)
  const arquivamentoInicial = autoArquivarTerminaisDeExpedienteAnterior(limpezaInicial.pedidos)
  let limpos = snapshotPedidos

  if (limpezaInicial.mudou || arquivamentoInicial.mudou) {
    limpos = await mutarPedidos<Pedido, Pedido[]>((pedidosFrescos) => {
      const limpezaAtual = limparPedidosExpirados(pedidosFrescos)
      const arquivamentoAtual = autoArquivarTerminaisDeExpedienteAnterior(limpezaAtual.pedidos)
      const mudou = limpezaAtual.mudou || arquivamentoAtual.mudou
      return mudou
        ? { persistir: true, pedidos: arquivamentoAtual.pedidos, resultado: arquivamentoAtual.pedidos }
        : { persistir: false, resultado: pedidosFrescos }
    })
  }

  // Enriquecimento SOMENTE de leitura para a apresentação do Salão. A fonte
  // continua sendo o pedidoId oficial de cada rodada da comanda; nada é
  // persistido no pedido e nenhuma regra de status/preço/impressão muda.
  // Se a leitura das comandas falhar, o painel mantém o comportamento antigo
  // (pedidos individuais) em vez de derrubar a operação.
  let pedidosPainel = ocultarReservas || url.searchParams.get('operacional') === 'true' ? limpos.filter(p => !pedidoReservadoPeloEntregador(p)) : limpos
  const precisaVinculoSalao = pedidosPainel.some(
    p => !p.isArchived && classificarEntrega(p.tipoEntrega, p.endereco) === 'dine_in'
  )
  if (precisaVinculoSalao) {
    try {
      pedidosPainel = enriquecerPedidosComComanda(pedidosPainel, await listarComandas())
    } catch (err) {
      console.error('[ChefeBot] Não foi possível agrupar pedidos do Salão por comanda; mantendo lista individual.', err)
    }
  }

  const soArquivados = url.searchParams.get('arquivados') === 'true'
  const incluirHistorico = url.searchParams.get('historico') === 'true'

  // Dashboard/relatórios precisam enxergar o histórico ainda retido no Redis,
  // inclusive pedidos arquivados. É somente leitura e passa pelas mesmas
  // sanitizações da rota normal; não muda a área operacional de /pedidos.
  if (incluirHistorico) {
    return NextResponse.json([...pedidosPainel].reverse().map(sanitizarPedidoPixResposta).map(sanitizarPedidoParaPainel))
  }

  if (soArquivados) {
    const arquivados = pedidosPainel.filter(p => p.isArchived)
    return NextResponse.json([...arquivados].reverse().map(sanitizarPedidoPixResposta).map(sanitizarPedidoParaPainel))
  }

  // Padrão: exclui arquivados da área de trabalho principal
  const ativos = pedidosPainel.filter(p => !p.isArchived)
  return NextResponse.json([...ativos].reverse().map(sanitizarPedidoPixResposta).map(sanitizarPedidoParaPainel))
}

type ResultadoAplicarStatus =
  | { tipo: 'erro'; resposta: NextResponse }
  | { tipo: 'inalterado'; pedido: Pedido }
  | {
      tipo: 'ok'
      pedidos: Pedido[]
      index: number
      statusAnterior: Status
      entregadorCanonico?: EntregadorCadastro
      podeImprimirAutomaticamente: boolean
    }

// Seção crítica de PATCH /api/orders: leitura FRESCA de "pedidos" + validação
// + mutação + persistência, tudo sob o lock GLOBAL (src/lib/pedidosConcorrencia.ts)
// — nunca segura o lock além disto (nenhuma chamada HTTP externa acontece
// aqui dentro). O caso do entregador precisa combinar a escrita de "pedidos"
// com a fila do entregador na MESMA operação atômica (SALVAR_ATRIBUICAO_LUA,
// já existente) — por isso usa adquirirMutexPedidos/liberarMutexPedidos
// diretamente; o Lua valida a posse antes de gravar a fila, os pedidos e a revisão.
async function aplicarMudancaDeStatus(
  id: string,
  status: Status,
  entregador: unknown,
  limpezaResolvida: ReturnType<typeof sanitizarEntradaLimpeza>,
  authName: string | undefined,
  estadoVisto: PedidoEstadoVisto | null,
  avancar: boolean,
  tokenEdicao: string,
  inicioAutomaticoLegado: boolean,
  avisarAoIniciarRota: boolean,
): Promise<ResultadoAplicarStatus> {
  const globalToken = await adquirirMutexPedidos()
  try {
    const pedidos = (await redis.get<Pedido[]>('pedidos')) || []
    const index = pedidos.findIndex(p => p.id === id)
    if (index === -1) {
      return { tipo: 'erro', resposta: NextResponse.json({ error: 'Pedido nao encontrado' }, { status: 404 }) }
    }

    const original = pedidos[index]
    const regressaoCozinha = (original.status === 'entregue' && status !== 'entregue') ||
      (original.status === 'saiu_entrega' && status === 'em_preparo')
    if (pedidoSalaoPago(original) && (status === 'cancelado' || status === 'novo' || regressaoCozinha || entregador)) {
      return { tipo: 'erro', resposta: NextResponse.json(
        { error: 'A comanda está paga. Registre a ocorrência no histórico do Salão, sem cancelar a venda.', code: 'salao_pago' },
        { status: 409 }
      ) }
    }
    if (pedidoReservadoPeloEntregador(original)) {
      return { tipo: 'erro', resposta: NextResponse.json(
        { error: 'O motoboy já pegou esse pedido. Confirme a saída pelo painel dele.', code: 'reserva_entregador' },
        { status: 409 }
      ) }
    }
    // Uma aba aberta antes da atualização ainda pode rodar o polling antigo.
    // O polling faz o aceite silencioso sem estado observado. O botão do
    // atendente envia o estado observado, mesmo em uma ação silenciosa.
    if (inicioAutomaticoLegado && edicaoOficialSalaoHabilitada() && ehPedidoSalaoParaInicioAutomatico(original)) {
      return { tipo: 'erro', resposta: NextResponse.json(
        { error: 'A comanda aguarda confirmação. Clique em Começar a preparar no painel.', code: 'salao_aguarda_aceite' },
        { status: 409 },
      ) }
    }
    const statusComandaSalao = original.tipoEntrega === 'dine_in' && original.pagamento === PAGAMENTO_COMANDA_EM_ABERTO
    const respostaBloqueio = () => ({ tipo: 'erro' as const, resposta: NextResponse.json(
      { error: 'O pedido mudou ou a atualização expirou. Confira o status antes de tentar de novo.' }, { status: 409 }
    ) })
    const gravarSalao = (solicitarImpressao: boolean) => persistirStatusCozinhaSalao({
      pedidos, pedidoId: id, statusAnterior: original.status, revisaoAnterior: original.revision,
      tokenGlobal: globalToken, tokenEdicao, solicitarImpressao,
    })
    async function gravarLimpeza() {
      if (statusComandaSalao) return (await gravarSalao(false)).ok
      await persistirPedidosComRevisao(pedidos, globalToken)
      return true
    }

    let entregadorCanonico: EntregadorCadastro | undefined
    if (entregador) {
      if (statusComandaSalao) return { tipo: 'erro', resposta: NextResponse.json({ error: 'Comandas do Salão não têm entregador.' }, { status: 409 }) }
      if (avancar && (status !== 'saiu_entrega' || classificarEntrega(pedidos[index].tipoEntrega, pedidos[index].endereco) !== 'delivery')) {
        return { tipo: 'erro', resposta: NextResponse.json({ error: 'Esta etapa não permite atribuir entregador.' }, { status: 409 }) }
      }
      const entregadorId = typeof (entregador as { id?: unknown })?.id === 'string' ? (entregador as { id: string }).id : ''
      const cadastrados = await redis.get<EntregadorCadastro[]>('entregadores') || []
      entregadorCanonico = cadastrados.find(e => e.id === entregadorId && e.ativo)
      if (!entregadorCanonico) {
        return { tipo: 'erro', resposta: NextResponse.json({ error: 'Entregador indisponível' }, { status: 409 }) }
      }
    }

    const limpeza = limparEdicaoExpiradaSeNecessario(pedidos[index])
    if (limpeza.mudou) pedidos[index] = limpeza.pedido as Pedido

    if (lockEdicaoAtivo(pedidos[index])) {
      if (limpeza.mudou && !await gravarLimpeza()) return respostaBloqueio()
      return {
        tipo: 'erro',
        resposta: NextResponse.json(
          { error: 'O cliente está editando este pedido. Aguarde ele concluir ou o tempo de edição expirar.' },
          { status: 409 }
        ),
      }
    }

    const statusAnterior = pedidos[index].status
    const entregadorAnteriorId = pedidos[index].entregador?.id
    const conflito = conflitoNaAcaoAtendente(pedidos[index], status, estadoVisto, avancar)
    if (conflito) {
      if (limpeza.mudou && !await gravarLimpeza()) return respostaBloqueio()
      return { tipo: 'erro', resposta: NextResponse.json({ error: conflito }, { status: 409 }) }
    }

    // Não antecipe os efeitos de uma confirmação do motoboy ainda reversível.
    if (status === 'entregue' && statusAnterior === 'entregue' &&
        pedidos[index].entregaEfetivarDepoisDe !== undefined) {
      return { tipo: 'inalterado', pedido: pedidos[index] }
    }

    // Repetição de uma etapa não terminal não reinscreve a mesma atribuição,
    // não reinicia seu relógio e não envia a mesma notificação novamente.
    // Limpeza e troca explícita de entregador continuam válidas; entrega e
    // cancelamento preservam seus reprocessamentos idempotentes de recuperação.
    if (status === statusAnterior && status !== 'entregue' && status !== 'cancelado'
        && !limpezaResolvida && (!entregadorCanonico || entregadorCanonico.id === entregadorAnteriorId)) {
      if (limpeza.mudou && !await gravarLimpeza()) return respostaBloqueio()
      return { tipo: 'inalterado', pedido: pedidos[index] }
    }

    if (entregadorCanonico && status === 'saiu_entrega' && !await lerDestinoConfirmado(pedidos[index])) {
      return { tipo: 'erro', resposta: NextResponse.json(
        { error: 'O cliente precisa confirmar o pino no mapa antes de escolher um entregador.' }, { status: 409 }
      ) }
    }

    const agoraMs = Date.now()

    // O navegador só propõe a resolução. A fonte da verdade é sempre o pedido
    // FRESCO lido sob o mutex global. Se a tela envelheceu, falha fechado em
    // vez de aplicar uma decisão que já não corresponde ao estado real.
    if (limpezaResolvida) {
      const pendenciaAtual = classificarPendencia(pedidos[index], agoraMs)
      if (!pendenciaAtual || pendenciaAtual.motivo !== limpezaResolvida.motivo) {
        return {
          tipo: 'erro',
          resposta: NextResponse.json(
            { error: 'Este pedido não está mais pendente. Atualize o painel antes de continuar.' },
            { status: 409 }
          ),
        }
      }

      // A ação também é revalidada contra a transição real. O cliente não
      // pode rotular uma mudança arbitrária como "avançou"/"cancelou" e
      // poluir o histórico operacional. Verificação de Pix nunca muda status
      // por este PATCH — ela usa o conciliador dedicado.
      const acaoEsperada = status === statusAnterior
        ? 'adiou'
        : status === 'cancelado' && statusAnterior === 'novo'
          ? 'cancelou'
          : 'avancou'
      const statusEsperadoAoAvancar = pendenciaAtual.status === 'novo'
        ? 'em_preparo'
        : pendenciaAtual.status === 'em_preparo'
          ? 'saiu_entrega'
          : pendenciaAtual.status === 'saiu_entrega'
            ? 'entregue'
            : null
      const transicaoCompativel = limpezaResolvida.acao === 'adiou'
        ? status === statusAnterior
        : limpezaResolvida.acao === 'cancelou'
          ? statusAnterior === 'novo' && status === 'cancelado'
          : limpezaResolvida.acao === 'avancou'
            ? statusEsperadoAoAvancar === status
            : false
      if (limpezaResolvida.acao !== acaoEsperada || !transicaoCompativel) {
        return {
          tipo: 'erro',
          resposta: NextResponse.json(
            { error: 'A ação informada não corresponde à etapa atual deste pedido.' },
            { status: 409 }
          ),
        }
      }
    }

    // Proteção contra impressão automática duplicada (ver
    // src/lib/impressaoAutomatica.ts): entre este PATCH e qualquer outra aba
    // ou dispositivo tentando aceitar o MESMO pedido ao mesmo tempo, só um
    // recebe o direito de disparar a impressão silenciosa — decidido aqui,
    // dentro do mesmo lock já usado por esta rota, nunca em memória no
    // navegador. Isto não é a impressão em si (a rota /pedidos/[id]/imprimir
    // e o botão de reimpressão manual continuam exatamente iguais), só quem
    // tem permissão de disparar o gatilho automático deste evento específico.
    const solicitarImpressao = statusAnterior === 'novo' && status === 'em_preparo'
    let podeImprimirAutomaticamente = !statusComandaSalao && solicitarImpressao
      ? await reivindicarImpressaoAutomatica(id)
      : false

    // A confirmação manual de Pix não passa mais por aqui: ela exige senha e
    // checklist de segurança e vive em /api/orders/confirmar-pix-manual, que
    // reaproveita confirmarPixMetadata (mesma idempotência de sempre).

    const agoraData = new Date(agoraMs)
    const agoraIso = agoraData.toISOString()
    const agora = agoraData.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })
    const iniciouPreparoAgora = status === 'em_preparo' && statusAnterior !== 'em_preparo'
    const concluiuPreparoAgora = statusAnterior === 'em_preparo' && status !== 'em_preparo'
    const inicioPreparoAnterior = pedidos[index].preparoIniciadoEm || pedidos[index].statusAtualizadoEm
    pedidos[index] = {
      ...pedidos[index],
      status,
      statusAtualizadoEm: agoraIso,
      ...(status === 'entregue' ? { entregueEm: statusAnterior === 'entregue'
        ? (pedidos[index].entregueEm ?? pedidos[index].statusAtualizadoEm ?? agoraIso) : agoraIso }
        : { entregueEm: undefined }),
      ...(pedidos[index].premioRankingId && (status === 'entregue' || (statusAnterior === 'entregue' && pedidos[index].entregaEfetivarDepoisDe === undefined)) ? { premioRankingEntregueEm: pedidos[index].premioRankingEntregueEm ?? agoraIso } : {}),
      ...(status === 'cancelado' ? { cancelamentoSolicitado: false } : {}),
      ...(status === 'em_preparo' && !pedidos[index].horarioInicio ? { horarioInicio: agora } : {}),
      ...(iniciouPreparoAgora ? { preparoIniciadoEm: agoraIso, preparoConcluidoEm: undefined } : {}),
      ...(concluiuPreparoAgora ? {
        preparoIniciadoEm: inicioPreparoAnterior || agoraIso,
        preparoConcluidoEm: agoraIso,
      } : {}),
      ...(limpezaResolvida
        ? {
            limpezaOperacional: registrarResolucao(
              limpezaResolvida.motivo,
              limpezaResolvida.acao,
              agoraMs,
              authName
            ),
          }
        : {}),
    }

    // Salva entregador no pedido se informado
    if (entregadorCanonico) {
      pedidos[index] = { ...pedidos[index], entregador: entregadorCanonico, reservaCozinhaEm: undefined, saidaSemPino: undefined }
    }
    if (entregadorCanonico && status === 'saiu_entrega') {
      const pedido = pedidos[index]
      const pedidoEntregador: PedidoEntregador = {
        pedidoId: pedido.id,
        entregadorId: entregadorCanonico.id,
        entregadorNome: entregadorCanonico.nome,
        entregadorTelefone: entregadorCanonico.telefone,
        clienteNome: pedido.cliente,
        clienteTelefone: pedido.telefone,
        endereco: pedido.endereco,
        total: pedido.total,
        itens: pedido.itens,
        status: 'pendente',
        avisarAoIniciarRota,
        horarioSaida: agora,
      }
      // Snapshot FRESCO (lido dentro deste mesmo lock, nunca um array obtido
      // antes de adquirir) passado para a Lua existente, que continua sendo
      // a operação atômica entre "pedidos" e a fila do entregador.
      await salvarAtribuicaoComFilas(
        pedidos,
        pedidoEntregador,
        globalToken,
        entregadorAnteriorId
      )
    } else if (statusComandaSalao) {
      try {
        const resultado = await gravarSalao(solicitarImpressao)
        if (!resultado.ok) return respostaBloqueio()
        podeImprimirAutomaticamente = resultado.podeImprimir
      } catch {
        return { tipo: 'erro', resposta: NextResponse.json(
          { error: 'Não consegui confirmar a atualização. Confira o status antes de tentar de novo.' }, { status: 503 }
        ) }
      }
    } else {
      await persistirPedidosComRevisao(pedidos, globalToken)
    }

    return { tipo: 'ok', pedidos, index, statusAnterior, entregadorCanonico, podeImprimirAutomaticamente }
  } catch (erro) {
    if (erro instanceof MutexPedidosIndisponivelError) {
      return { tipo: 'erro', resposta: NextResponse.json(
        { error: 'O pedido mudou ou a atualização expirou. Confira o status antes de tentar de novo.' }, { status: 409 },
      ) }
    }
    throw erro
  } finally {
    await liberarMutexPedidos(globalToken)
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await checkAuth(req)
  if (!auth) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  const corpo: unknown = await req.json().catch(() => null)
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    return NextResponse.json({ error: 'Atualização de pedido inválida.' }, { status: 400 })
  }
  const { id, status, entregador, silent, limpeza, estadoVisto, modo } = corpo as Record<string, unknown>
  if (typeof id !== 'string' || id.length > 160 || !id.trim() || !ehStatusAtendimento(status)
      || (silent !== undefined && typeof silent !== 'boolean')
      || (modo !== undefined && modo !== 'avancar')) {
    return NextResponse.json({ error: 'Atualização de pedido inválida.' }, { status: 400 })
  }
  const estado = estadoVisto === undefined ? null : parseEstadoVisto(estadoVisto)
  if ((!estado && estadoVisto !== undefined) || (modo === 'avancar' && !estado)) {
    return NextResponse.json({ error: 'Estado atual do pedido inválido. Atualize o painel.' }, { status: 400 })
  }
  const avisosOperacionais: string[] = []
  // Resolução de pendência operacional: chega junto com a própria transição de
  // status que a resolve, para não abrir uma segunda escrita concorrente no
  // array "pedidos". Entrada malformada é ignorada (o status muda mesmo assim),
  // nunca gravada como veio.
  const limpezaResolvida = sanitizarEntradaLimpeza(limpeza)
  if (limpeza !== undefined && !limpezaResolvida) {
    return NextResponse.json({ error: 'Resolução operacional inválida.' }, { status: 400 })
  }

  // Toda transição de status (inclusive o aceite, novo → em_preparo) passa
  // pelo mesmo mutex curto usado pela edição do cliente: garante que a
  // Kellyne nunca aceita/altera um pedido no exato instante em que o
  // cliente acabou de adquirir (ou está adquirindo) o lock de edição. Esse
  // mutex é POR pedidoId — o lock global de "pedidos" (dentro de
  // aplicarMudancaDeStatus) é quem protege contra qualquer OUTRO escritor,
  // de qualquer outro id, sobrescrever esta mudança.
  const mutexToken = await adquirirMutexEdicao(id)
  if (!mutexToken) {
    return NextResponse.json({ error: 'Não foi possível atualizar agora. Tente de novo.' }, { status: 409 })
  }

  try {
    const resultado = await aplicarMudancaDeStatus(
      id,
      status,
      entregador,
      limpezaResolvida,
      typeof auth.name === 'string' ? auth.name : undefined,
      estado,
      modo === 'avancar',
      mutexToken,
      status === 'em_preparo' && silent === true && estado === null,
      silent !== true,
    )
    if (resultado.tipo === 'erro') return resultado.resposta
    if (resultado.tipo === 'inalterado') return NextResponse.json(sanitizarPedidoPixResposta(resultado.pedido))

    const { pedidos, index, statusAnterior, entregadorCanonico, podeImprimirAutomaticamente } = resultado
    // Pacote ChefBot: sessão do link/silêncio acompanham o status real.
    if (await lerRoboNovoAtivo(redis as never)) await statusPedidoPacote(redis as never, pedidos[index].telefone, status).catch(() => {})

  // Com entregador atribuído, o cliente só é avisado quando a rota dele começar.
  const pedidoAtual = pedidos[index]
  if (!silent && !pedidoSalaoPago(pedidoAtual) && !(status === 'saiu_entrega' && entregadorCanonico)) {
    const notificacao = await notificarCliente(
      pedidoAtual.telefone,
      status,
      pedidoAtual.cliente,
      pedidoAtual.tipoEntrega,
      pedidoAtual.endereco,
      statusAnterior,
    )
    if (notificacao && !notificacao.ok) {
      avisosOperacionais.push('Status atualizado, mas a mensagem ao cliente não foi enviada. Tente novamente pelo WhatsApp.')
    }

    // O convite só vem DEPOIS da confirmação da mensagem de cozinha. Assim o
    // cliente recebe primeiro a informação operacional e, em seguida, uma
    // chamada curta do Ranking. Se a mensagem de status falhar, não enviamos
    // marketing isolado.
    if (status === 'em_preparo' && statusAnterior === 'novo' && notificacao?.ok) {
      const convite = await notificarConviteRankingComMotor(pedidoAtual)
      if (convite && !convite.ok) {
        avisosOperacionais.push('Pedido enviado à cozinha, mas o convite do Ranking não foi enviado ao cliente.')
      }
    }
  }

  // Na atribuição, só o entregador recebe o acesso à sua lista.
  if (!silent && status === 'saiu_entrega' && entregadorCanonico?.telefone) {
    const pedido = pedidos[index]
    const phoneFormatado = normalizarTelefoneEntregador(entregadorCanonico.telefone)
    let ticketAcesso: string | null = null
    let acessoEntregadorEnviado = false
    try {
      const acesso = await criarTicketAcessoEntregador(entregadorCanonico.id)
      ticketAcesso = acesso.ticket
      const resultadoMotoboy = await enviarTextoWhatsApp(
        phoneFormatado,
        `🛵 *Novo pedido para entregar!*\n👤 Cliente: ${pedido.cliente}\n📍 Endereço: ${pedido.endereco}\n💰 Total: R$ ${pedido.total.toFixed(2).replace('.', ',')}\nAcesse: ${montarLinkAcessoEntregador(acesso.ticket)}`
      )
      if (!resultadoMotoboy.ok) {
        await invalidarTicketAcesso(acesso.ticket)
        avisosOperacionais.push('Pedido atribuído, mas o acesso seguro do entregador não foi enviado.')
        console.error('[ChefeBot] Atribuição salva sem envio do acesso seguro ao entregador.', {
          pedidoId: pedido.id,
          entregadorId: entregadorCanonico.id,
          motivo: resultadoMotoboy.motivo,
        })
      } else {
        acessoEntregadorEnviado = true
      }
    } catch {
      if (ticketAcesso && !acessoEntregadorEnviado) {
        await invalidarTicketAcesso(ticketAcesso).catch(() => {})
      }
      avisosOperacionais.push('Pedido atribuído, mas o acesso seguro do entregador não foi enviado.')
      console.error('[ChefeBot] Atribuição salva sem envio do acesso seguro ao entregador.', {
        pedidoId: pedido.id,
        entregadorId: entregadorCanonico.id,
      })
    }

  }

  if (status === 'entregue') {
    if (!silent && !pedidoSalaoPago(pedidoAtual)) {
    const phone = sanitizePhone(pedidos[index].telefone)
    const chaveAvaliacao = `avaliacao_enviada:${id}`
    const jaEnviou = await redis.get(chaveAvaliacao)
    // A pesquisa é proativa, separada da confirmação de entrega acima.
    // Não consome a reserva de pesquisa enquanto o robô está pausado.
    const botPausado = await redis.get<boolean>('bot_ativo').catch(() => false) === false
    if (!botPausado && !jaEnviou) {
      await redis.set(chaveAvaliacao, true, { ex: 86400 })
      await redis.set(`avaliacao:${phone}`, true, { ex: 3600 })
      const firstName = pedidos[index].cliente.split(' ')[0]
      try {
        const respostaAvaliacao = await enviarTextoWhatsApp(
          phone,
          `*${firstName}*, como foi sua experiência hoje? 😊\n\nAvalia nossa pizza de 1 a 5:\n\n  ⭐ 1 — Ruim\n  ⭐⭐ 2 — Regular\n  ⭐⭐⭐ 3 — Bom\n  ⭐⭐⭐⭐ 4 — Muito bom\n  ⭐⭐⭐⭐⭐ 5 — Excelente\n\nÉ só digitar o número! 😄`,
          { prioridade: 'promocional', maxAttempts: 1, idempotencyKey: `avaliacao:${id}` },
        )
        if (respostaAvaliacao.ok) {
          try {
            await registrarContatoPesquisaConfirmado({
              telefone: pedidos[index].telefone,
              origem: 'avaliacao_pos_entrega',
              eventId: id,
            })
          } catch (err) {
            console.error('[ChefeBot] Avaliação enviada, mas orçamento de pesquisa não foi registrado:', err)
          }
        }
      } catch (err) {
        console.error('[ChefeBot] Erro ao enviar pesquisa:', err)
      }
    }

    }

    // Todos os efeitos de fidelidade passam pela autoridade única. O estado
    // de cada consumidor é persistido separadamente para que retry retome
    // após falha parcial sem bloquear a atualização do pedido.
    try {
      await processarEfeitosPedidoEntregue(pedidos[index])
    } catch (err) {
      console.error('[ChefeBot] Efeitos de fidelidade pendentes após entrega (retry necessário):', err)
    }
  }

  if (status === 'cancelado') {
    try {
      await processarEfeitosPedidoCancelado({ ...pedidos[index], statusAnterior })
    } catch (err) {
      console.error('[ChefeBot] Efeitos de cancelamento de fidelidade pendentes (retry necessário):', err)
    }
  }

    if (pedidos[index].premioRankingId) {
      try {
        await sincronizarPremioDoPedido({ ...pedidos[index], statusAnterior })
      } catch {
        // O pedido já está persistido. Não instruir o atendente a refazer a aprovação.
        // O vínculo continua indexado e o processo de recuperação pode retomá-lo.
        console.error("[ChefeBot] Status do presente pendente de sincronização.")
        avisosOperacionais.push("Pedido atualizado, mas o status do presente ainda está sendo sincronizado.")
      }
    }
    const resposta = sanitizarPedidoPixResposta(pedidos[index])
    return NextResponse.json({
      ...resposta,
      ...(avisosOperacionais.length > 0
        ? { avisoOperacional: avisosOperacionais.join(' '), avisosOperacionais }
        : {}),
      ...(podeImprimirAutomaticamente ? { podeImprimirAutomaticamente: true } : {}),
    })
  } finally {
    await liberarMutexEdicao(id, mutexToken)
  }
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req)
  if (!auth) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  const body = await req.json()
  const { cliente, telefone, itens, total, endereco, bairro, referencia, tipoEntrega, taxaEntrega, pagamento, troco, observacao } = body

  if (!cliente || !itens || itens.length === 0) {
    return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 })
  }

  const numeroPedido = await proximoNumeroPedido()
  const agora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
  // gerarIdPedidoUnico nunca devolve um id não reivindicado — se o Redis não
  // conseguir garantir unicidade, prefere falhar aqui (nenhum pedido criado,
  // nada gravado) a arriscar colidir com outro pedido em criação simultânea.
  let pedidoId: string
  try {
    pedidoId = await gerarIdPedidoUnico()
  } catch (err) {
    console.error('[ChefeBot] Não foi possível gerar id de pedido único:', err)
    return NextResponse.json({ error: 'Não foi possível criar o pedido agora. Tente novamente.' }, { status: 503 })
  }
  const pix = criarPixMetadata(pedidoId, pagamento ? String(pagamento) : undefined, Number(total) || 0)

  const novoPedido: Pedido = {
    id: pedidoId,
    numero: numeroPedido,
    cliente: String(cliente),
    telefone: String(telefone || ''),
    itens: Array.isArray(itens) ? itens.filter(Boolean) : [String(itens)],
    total: Number(total) || 0,
    status: 'novo',
    origem: 'painel',
    horario: agora,
    endereco: String(endereco || (tipoEntrega === 'pickup' || tipoEntrega === 'retirada' ? 'Retirada na loja' : tipoEntrega === 'dine_in' ? 'Consumo no local' : '')),
    ...(bairro ? { bairro: String(bairro) } : {}),
    ...(referencia ? { referencia: String(referencia) } : {}),
    ...(tipoEntrega ? { tipoEntrega: String(tipoEntrega) } : {}),
    ...(taxaEntrega ? { taxaEntrega: Number(taxaEntrega) } : {}),
    ...(pagamento ? { pagamento: String(pagamento) } : {}),
    ...(pix ? { pix } : {}),
    ...(troco ? { troco: String(troco) } : {}),
    ...(observacao ? { observacao: String(observacao) } : {}),
  }

  try {
    await mutarPedidos<Pedido, void>((pedidosFrescos) => ({
      persistir: true,
      pedidos: [...pedidosFrescos, novoPedido],
      resultado: undefined,
    }))
  } catch (err) {
    console.error('[ChefeBot] Não foi possível persistir o novo pedido:', err)
    return NextResponse.json({ error: 'Não foi possível criar o pedido agora. Tente novamente.' }, { status: 503 })
  }
  if (await lerRoboNovoAtivo(redis as never)) await pedidoNasceuPacote(redis as never, novoPedido.telefone, novoPedido.id).catch(() => {})
  return NextResponse.json(novoPedido, { status: 201 })
}

export async function DELETE(req: NextRequest) {
  const auth = await checkAuth(req)
  if (!auth) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')

  const bloqueioExclusao = await mutarPedidos<Pedido, 'reserva_entregador' | 'salao_pago' | 'cliente_editando' | null>((pedidosFrescos) => {
    // Exclusão explícita por id mantém a semântica histórica da rota. O botão
    // "Limpar histórico", porém, chama DELETE sem id e NUNCA mais pode apagar
    // vendas concluídas: apenas as tira da área operacional via soft-archive.
    if (id) {
      const pedido = pedidosFrescos.find(p => p.id === id)
      if (pedido && lockEdicaoAtivo(pedido)) return { persistir: false, resultado: 'cliente_editando' }
      if (pedido && pedidoSalaoPago(pedido)) return { persistir: false, resultado: 'salao_pago' }
      if (pedido && pedidoReservadoPeloEntregador(pedido)) return { persistir: false, resultado: 'reserva_entregador' }
      return {
        persistir: true,
        pedidos: pedidosFrescos.filter(p => p.id !== id),
        resultado: null,
      }
    }

    const agora = new Date().toISOString()
    let mudou = false
    const atualizados = pedidosFrescos.map(p => {
      if (p.status !== 'entregue' || p.isArchived) return p
      mudou = true
      return {
        ...p,
        isArchived: true,
        archivedAt: agora,
        archivedBy: 'manual',
        archivedReason: 'limpar_historico',
      }
    })

    return mudou
      ? { persistir: true, pedidos: atualizados, resultado: null }
      : { persistir: false, resultado: null }
  })
  if (bloqueioExclusao === 'cliente_editando') return NextResponse.json({ error: 'O cliente está editando este pedido. Aguarde ele concluir ou o tempo de edição expirar.', code: bloqueioExclusao }, { status: 409 })
  if (bloqueioExclusao === 'reserva_entregador') return NextResponse.json({ error: 'O motoboy já pegou esse pedido.', code: bloqueioExclusao }, { status: 409 })
  if (bloqueioExclusao === 'salao_pago') return NextResponse.json({ error: 'A comanda está paga. Use Excluir da tela no Salão para preservar a venda.', code: bloqueioExclusao }, { status: 409 })
  return NextResponse.json({ ok: true })
}
