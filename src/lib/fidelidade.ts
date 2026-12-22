import { redis } from "./redis";
import { calcularEstrelasPorValorElegivel, META_ESTRELAS_V1, PREFIXO_REVERSAO_RESGATE, REGRA_ESTRELAS_V1, TETO_PIZZA_ESTRELAS_REAIS } from "./estrelas";
import { sanitizeTelefoneCliente, clienteIdDoTelefone } from "./clientes";
import type { PedidoSnapshotOficial } from "./pedidoSnapshot";
import { obterRecomendacaoPresente, type RecomendacaoPresente } from "./recompensaInteligente";
import { obterTemporadaAtiva } from "./temporadas";
import { calcularScoreDaTemporada } from "./rankingClientes";
import { FONTE_DEVE_MUDAR_LUA, ultimaDataDaFonte } from "./ranking3/source";
import { projetarScoreRankingComBonus } from "./rankingScoreTemporada";
import { comBloqueioGamificacao, chaveLockScoreRanking } from "./rankingGamificacaoLock";

export type TipoRecompensa = "pizza_gratis" | "desconto_fixo" | "desconto_percentual";

export type ConfigFidelidade = {
  ativo: boolean;
  pizzasParaPremio: number;
  tipoRecompensa: TipoRecompensa;
  descricaoRecompensa: string;
  validadeDias?: number;
};

export const CONFIG_FIDELIDADE_PADRAO: ConfigFidelidade = {
  ativo: false,
  pizzasParaPremio: 10,
  tipoRecompensa: "pizza_gratis",
  descricaoRecompensa: "Pizza grátis",
};

const CHAVE_CONFIG = "config:fidelidade";

export async function obterConfigFidelidade(): Promise<ConfigFidelidade> {
  const salva = await redis.get<ConfigFidelidade>(CHAVE_CONFIG);
  return salva ?? CONFIG_FIDELIDADE_PADRAO;
}

export async function salvarConfigFidelidade(config: ConfigFidelidade): Promise<void> {
  await redis.set(CHAVE_CONFIG, config);
}

export type TipoMovimentoFidelidade = "credito" | "resgate" | "ajuste" | "recompensa";

export type MovimentoFidelidade = {
  movimentoId: string;
  clienteId: string;
  pedidoId?: string;
  tipo: TipoMovimentoFidelidade;
  quantidade: number;
  motivo: string;
  createdAt: string;
};

export type StatusRecompensa = "disponivel" | "usada" | "expirada";

export type Recompensa = {
  recompensaId: string;
  clienteId: string;
  status: StatusRecompensa;
  tipo: TipoRecompensa;
  descricao: string;
  pedidoOrigemId: string;
  createdAt: string;
  expiresAt?: string;
};

type SaldoFidelidade = {
  progresso: number;
};

function chaveExtrato(clienteId: string): string {
  return `fidelidade:extrato:${clienteId}`;
}

function chaveSaldo(clienteId: string): string {
  return `fidelidade:saldo:${clienteId}`;
}

function chaveRecompensas(clienteId: string): string {
  return `fidelidade:recompensas:${clienteId}`;
}

function chaveIdempotencia(pedidoId: string): string {
  return `fidelidade:creditado:${pedidoId}`;
}

function chaveProcessamentoLegado(pedidoId: string): string {
  return `fidelidade:creditado:estado:${pedidoId}`;
}

function chaveLockLegado(clienteId: string): string {
  return `fidelidade:creditado:lock:${clienteId}`;
}

const LOCK_LEGADO_TTL_SEGUNDOS = 8;

const LIBERAR_LOCK_LEGADO_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

type PlanoCreditoLegado = {
  movimentoCreditoId: string;
  movimentoRecompensaIds: string[];
  recompensaIds: string[];
  progressoDepois: number;
  createdAt: string;
};

type EstadoProcessamentoLegado = {
  status: "processando" | "concluido";
  pedidoId: string;
  clienteId: string;
  pizzas: number;
  plano: PlanoCreditoLegado;
  atualizadoEm: string;
};

function novoId(prefixo: string): string {
  return `${prefixo}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Conta apenas pizzas (kind === "pizza"); bebidas/sucos/lanches nao contam para fidelidade. */
export function contarPizzas(itens: Array<{ kind?: string; qty?: number }>): number {
  if (!Array.isArray(itens)) return 0;
  return itens
    .filter((item) => item?.kind === "pizza")
    .reduce((soma, item) => soma + (Number(item.qty) || 0), 0);
}

async function comLockLegado<T>(clienteId: string, fn: () => Promise<T>): Promise<T> {
  const token = novoId("lock");
  const chave = chaveLockLegado(clienteId);
  const adquirido = await redis.set(chave, token, { nx: true, ex: LOCK_LEGADO_TTL_SEGUNDOS });
  if (!adquirido) throw new Error("fidelidade_legada_lock_indisponivel");
  try {
    return await fn();
  } finally {
    const clienteComEval = redis as typeof redis & {
      eval?: (script: string, keys: string[], args: string[]) => Promise<unknown>;
    };
    if (clienteComEval.eval) {
      await clienteComEval.eval(LIBERAR_LOCK_LEGADO_LUA, [chave], [token]);
    } else if ((await redis.get<string>(chave)) === token) {
      await redis.del(chave);
    }
  }
}

async function garantirMovimentoLegado(
  clienteId: string,
  movimento: MovimentoFidelidade
): Promise<void> {
  const chave = chaveExtrato(clienteId);
  const extrato = (await redis.get<MovimentoFidelidade[]>(chave)) ?? [];
  if (extrato.some((item) => item.movimentoId === movimento.movimentoId)) return;
  await redis.set(chave, [...extrato, movimento]);
}

async function garantirRecompensaLegada(clienteId: string, recompensa: Recompensa): Promise<void> {
  const chave = chaveRecompensas(clienteId);
  const recompensas = (await redis.get<Recompensa[]>(chave)) ?? [];
  if (recompensas.some((item) => item.recompensaId === recompensa.recompensaId)) return;
  await redis.set(chave, [...recompensas, recompensa]);
}

/**
 * Credita fidelidade para um pedido finalizado. O estado do processamento é
 * um plano reprocessável: a marca antiga continua sendo reconhecida para
 * compatibilidade, mas a nova marca só vira concluída depois de movimento,
 * recompensas e saldo terem sido garantidos. Uma falha intermediária deixa o
 * plano em `processando`; o retry repete apenas o que estiver faltando.
 */
export async function creditarFidelidadePedido(params: {
  pedidoId: string;
  clienteId?: string;
  pizzas: number;
}): Promise<void> {
  const { pedidoId, clienteId, pizzas } = params;
  if (!clienteId || !pedidoId || pizzas <= 0) return;

  const config = await obterConfigFidelidade();
  if (!config.ativo || config.pizzasParaPremio <= 0) return;

  await comLockLegado(clienteId, async () => {
    const marcadorAntigo = await redis.get<boolean>(chaveIdempotencia(pedidoId));
    if (marcadorAntigo === true) return;

    const chaveEstado = chaveProcessamentoLegado(pedidoId);
    let estado = await redis.get<EstadoProcessamentoLegado>(chaveEstado);
    if (estado?.status === "concluido") return;

    if (!estado) {
      const saldo = (await redis.get<SaldoFidelidade>(chaveSaldo(clienteId))) ?? { progresso: 0 };
      const progressoTotal = saldo.progresso + pizzas;
      const quantidadeRecompensas = Math.floor(progressoTotal / config.pizzasParaPremio);
      const agora = new Date().toISOString();
      const plano: PlanoCreditoLegado = {
        movimentoCreditoId: `mov_legacy_${pedidoId}_credito`,
        movimentoRecompensaIds: Array.from({ length: quantidadeRecompensas }, (_, indice) =>
          `mov_legacy_${pedidoId}_recompensa_${indice + 1}`
        ),
        recompensaIds: Array.from({ length: quantidadeRecompensas }, (_, indice) =>
          `rec_legacy_${pedidoId}_${indice + 1}`
        ),
        progressoDepois: progressoTotal % config.pizzasParaPremio,
        createdAt: agora,
      };
      estado = {
        status: "processando",
        pedidoId,
        clienteId,
        pizzas,
        plano,
        atualizadoEm: agora,
      };
      await redis.set(chaveEstado, estado);
    }

    const { plano } = estado;
    await garantirMovimentoLegado(clienteId, {
      movimentoId: plano.movimentoCreditoId,
      clienteId,
      pedidoId,
      tipo: "credito",
      quantidade: estado.pizzas,
      motivo: `Credito por pedido ${pedidoId}`,
      createdAt: plano.createdAt,
    });

    for (let indice = 0; indice < plano.recompensaIds.length; indice++) {
      const recompensaId = plano.recompensaIds[indice];
      await garantirRecompensaLegada(clienteId, {
        recompensaId,
        clienteId,
        status: "disponivel",
        tipo: config.tipoRecompensa,
        descricao: config.descricaoRecompensa,
        pedidoOrigemId: pedidoId,
        createdAt: plano.createdAt,
        ...(config.validadeDias
          ? { expiresAt: new Date(new Date(plano.createdAt).getTime() + config.validadeDias * 86400000).toISOString() }
          : {}),
      });
      await garantirMovimentoLegado(clienteId, {
        movimentoId: plano.movimentoRecompensaIds[indice],
        clienteId,
        pedidoId,
        tipo: "recompensa",
        quantidade: config.pizzasParaPremio,
        motivo: "Meta de fidelidade atingida",
        createdAt: plano.createdAt,
      });
    }

    await redis.set(chaveSaldo(clienteId), { progresso: plano.progressoDepois });
    await redis.set(chaveEstado, { ...estado, status: "concluido", atualizadoEm: new Date().toISOString() });
    await redis.set(chaveIdempotencia(pedidoId), true);
  });
}

export type ProgressoFidelidade = {
  ativo: boolean;
  progresso: number;
  meta: number;
  faltam: number;
  tipoRecompensa: TipoRecompensa;
  descricaoRecompensa: string;
  recompensasDisponiveis: Recompensa[];
};

export async function obterProgressoFidelidade(clienteId: string): Promise<ProgressoFidelidade> {
  const config = await obterConfigFidelidade();
  const saldo = (await redis.get<SaldoFidelidade>(chaveSaldo(clienteId))) ?? { progresso: 0 };
  const recompensas = (await redis.get<Recompensa[]>(chaveRecompensas(clienteId))) ?? [];
  const recompensasDisponiveis = recompensas.filter((r) => r.status === "disponivel");

  return {
    ativo: config.ativo,
    progresso: saldo.progresso,
    meta: config.pizzasParaPremio,
    faltam: Math.max(config.pizzasParaPremio - saldo.progresso, 0),
    tipoRecompensa: config.tipoRecompensa,
    descricaoRecompensa: config.descricaoRecompensa,
    recompensasDisponiveis,
  };
}

// ============================================================================
// MODELO NOVO — FIDELIDADE POR PONTOS (fundação, Etapa 1 do plano aprovado)
//
// Tudo abaixo é aditivo e isolado do modelo antigo (pizzas) acima: chaves de
// Redis próprias, com o prefixo "fidelidade:pontos:", nunca sobrescrevem ou
// leem as chaves antigas (`fidelidade:saldo:`, `fidelidade:extrato:`,
// `fidelidade:creditado:`). Nada aqui é chamado por nenhuma rota de pedido
// real ainda — é só a fundação de tipos/dados/helpers puros para a próxima
// etapa conectar ao fluxo de `/api/orders` (crédito) e ao checkout (resgate).
//
// Unidades não são conversíveis automaticamente: o saldo antigo é em
// "pizzas" (unidade), o novo é em "pontos" (1 ponto = R$1 gasto). Por isso
// não existe aqui nenhuma função de migração — decisão de negócio em aberto,
// documentada na auditoria técnica aprovada.
// ============================================================================

/**
 * Estado de um movimento de pontos. Distinção explícita exigida pelo modelo:
 * - previsto: calculado na criação do pedido, ainda não é saldo real (é a
 *   estimativa "este pedido renderá X pontos"). Nunca afeta o saldo.
 * - confirmado: pedido chegou a "entregue" — pontos passam a valer no saldo.
 * - cancelado: pedido previsto que não virou confirmado (pedido cancelado
 *   antes da entrega); fica registrado no extrato para transparência, nunca
 *   some silenciosamente. Nunca afeta o saldo (nunca havia sido somado).
 * - estornado: reverte um crédito que **já tinha sido confirmado** (ex.:
 *   pedido marcado "entregue" por engano e depois corrigido para
 *   "cancelado"). Diferente de "cancelado": aqui os pontos já estavam no
 *   saldo e precisam ser retirados. O extrato nunca é reescrito ou apagado —
 *   o estorno é sempre um novo movimento (subtrai no cálculo do saldo, como
 *   "resgatado"), referenciando o mesmo `pedidoId` do crédito original, mas
 *   com um `eventoId` próprio (ver `registrarMovimentoPontosIdempotente`).
 * - resgatado: débito de pontos por resgate de recompensa.
 * - ajuste: correção manual (positiva ou negativa), fora do fluxo automático.
 */
export type TipoMovimentoPontos = "previsto" | "confirmado" | "cancelado" | "estornado" | "resgatado" | "ajuste";

export type MovimentoPontos = {
  movimentoId: string;
  clienteId: string;
  pedidoId?: string;
  tipo: TipoMovimentoPontos;
  pontos: number;
  motivo: string;
  createdAt: string;
  /** Chave de idempotência usada para gravar este movimento (ver registrarMovimentoPontosIdempotente). */
  eventoId?: string;
  /** Valor em R$ que originou os pontos (antes da conversão R$1=1 ponto), quando aplicável. */
  valorElegivel?: number;
  /** Saldo confirmado logo após este movimento — snapshot para auditoria, recalculável a qualquer momento a partir do extrato completo. */
  saldoApos?: number;
  /** Regra que originou o movimento. Ausente significa movimento histórico. */
  regraVersao?: string;
  /** Unidade apresentada ao cliente quando a regra estiver ativa. */
  unidade?: "pontos" | "estrelas";
};

export type SaldoPontos = {
  /** Pontos confirmados e ainda não resgatados/estornados. Nunca inclui "previstos". */
  disponivel: number;
};

export type ConfigFidelidadePontos = {
  ativo: boolean;
  /** Ativação explícita da nova experiência; ausência preserva o modelo legado. */
  regraVersao?: typeof REGRA_ESTRELAS_V1;
  /** Meta visual da V1. O presente só é liberável com cobertura aprovada. */
  metaEstrelas?: number;
  /** Metas menores que já valeram e até quando: valem na primeira pizza de quem começou a juntar a tempo. */
  metasEstrelasAnteriores?: { meta: number; ate: string }[];
  coberturaEconomicaAprovada?: boolean;
  /** Valor máximo (R$) coberto pelo presente de Estrelas. Ausente = TETO_PIZZA_ESTRELAS_REAIS. */
  tetoPizzaEstrelas?: number;
  /**
   * Meta em pontos — fonte principal e explícita da configuração. Quando
   * definida (> 0), sempre vence sobre o cálculo derivado das referências de
   * Pizza Família abaixo.
   */
  metaPontos?: number;
  /**
   * Referência opcional, só para documentar/derivar a meta quando
   * `metaPontos` não é informado (compatibilidade com a forma como a meta
   * foi originalmente descrita: "equivalente a N Pizzas Família"). Nunca é
   * obrigatória para o modelo por pontos funcionar.
   */
  valorPizzaFamiliaReferencia?: number;
  /** Referência opcional, ver `valorPizzaFamiliaReferencia`. */
  metaPizzasFamilia?: number;
  descricaoRecompensa: string;
  validadeDias?: number;
};

export const CONFIG_FIDELIDADE_PONTOS_PADRAO: ConfigFidelidadePontos = {
  ativo: false,
  metaPontos: 720,
  valorPizzaFamiliaReferencia: 60,
  metaPizzasFamilia: 12,
  descricaoRecompensa: "1 Pizza Família",
};

export function estrelasV1Ativa(config: Pick<ConfigFidelidadePontos, "ativo" | "regraVersao">): boolean {
  return config.ativo === true && config.regraVersao === REGRA_ESTRELAS_V1;
}

export function metaEstrelasDaConfig(config: Pick<ConfigFidelidadePontos, "metaEstrelas">): number {
  const meta = Number(config.metaEstrelas);
  return Number.isFinite(meta) && meta > 0 ? Math.round(meta) : META_ESTRELAS_V1;
}

/**
 * Troca a meta. Ao AUMENTAR, guarda a meta antiga com a data, para que
 * quem já estava juntando termine o primeiro presente pela regra antiga.
 */
export function comNovaMetaEstrelas<T extends Pick<ConfigFidelidadePontos, "metaEstrelas" | "metasEstrelasAnteriores">>(config: T, novaMeta: number, agora = new Date()): T {
  const atual = metaEstrelasDaConfig(config);
  if (novaMeta === atual) return { ...config, metaEstrelas: novaMeta };
  const anteriores = config.metasEstrelasAnteriores ?? [];
  return {
    ...config,
    metaEstrelas: novaMeta,
    metasEstrelasAnteriores: novaMeta > atual ? [...anteriores, { meta: atual, ate: agora.toISOString() }] : anteriores,
  };
}

/** Saldo que sobra só das Estrelas ganhas até `ate`, já descontados resgates e estornos feitos depois. */
function saldoEstrelasGanhasAte(extrato: MovimentoPontos[], ate: string): number {
  const limite = Date.parse(ate);
  const antes = (m: MovimentoPontos) => Date.parse(m.createdAt) <= limite;
  const pedidosAntes = new Set(extrato.filter((m) => m.tipo === "confirmado" && antes(m)).map((m) => m.pedidoId));
  return calcularSaldoEstrelas(extrato.filter((m) =>
    antes(m)
    || m.tipo === "resgatado"
    || m.eventoId?.startsWith(PREFIXO_REVERSAO_RESGATE)
    || (m.tipo === "estornado" && pedidosAntes.has(m.pedidoId))));
}

/** Já usou um presente depois de `ate` (resgate cancelado não conta)? */
function usouPresenteDepoisDe(extrato: MovimentoPontos[], ate: string): boolean {
  const devolvidos = new Set(extrato.flatMap((m) =>
    m.eventoId?.startsWith(PREFIXO_REVERSAO_RESGATE) ? [m.eventoId.slice(PREFIXO_REVERSAO_RESGATE.length)] : []));
  return extrato.some((m) => m.tipo === "resgatado" && m.regraVersao === REGRA_ESTRELAS_V1
    && Date.parse(m.createdAt) > Date.parse(ate) && !devolvidos.has(m.eventoId?.split(":").pop() ?? ""));
}

/**
 * Meta que vale para ESTE cliente. Quem tinha Estrelas quando a meta subiu
 * termina a primeira pizza pela meta antiga; se já tinha o bastante para
 * mais de uma, as que já estavam completas também valem. Depois, a atual.
 */
export function metaEstrelasDoCliente(config: ConfigFidelidadePontos, extrato: MovimentoPontos[]): number {
  const atual = metaEstrelasDaConfig(config);
  const garantidas = (config.metasEstrelasAnteriores ?? [])
    .filter(({ meta, ate }) => {
      if (!(meta > 0 && meta < atual)) return false;
      const ganhasAntes = saldoEstrelasGanhasAte(extrato, ate);
      return ganhasAntes >= meta || (ganhasAntes > 0 && !usouPresenteDepoisDe(extrato, ate));
    })
    .map(({ meta }) => meta);
  return Math.min(atual, ...garantidas);
}

export function tetoPizzaEstrelasDaConfig(config: Pick<ConfigFidelidadePontos, "tetoPizzaEstrelas">): number {
  const teto = Number(config.tetoPizzaEstrelas);
  return Number.isFinite(teto) && teto > 0 ? teto : TETO_PIZZA_ESTRELAS_REAIS;
}

/**
 * Regra de resgate vigente: saldo, meta e valor coberto sempre da MESMA
 * unidade. Estrelas nunca usam `metaPontos`/`valorPizzaFamiliaReferencia`
 * (modelo legado por R$), e seguem fechadas sem cobertura aprovada.
 */
function regraDeResgate(config: ConfigFidelidadePontos, extrato: MovimentoPontos[]) {
  if (!estrelasV1Ativa(config)) {
    return {
      regraVersao: undefined,
      meta: calcularMetaPontos(config),
      valorMaximo: Math.max(Number(config.valorPizzaFamiliaReferencia) || 0, 0),
      saldo: calcularSaldoDoExtrato,
    };
  }
  if (config.coberturaEconomicaAprovada !== true) {
    throw new Error("Resgate de Estrelas bloqueado ate existir presente e cobertura economica aprovados");
  }
  return {
    regraVersao: REGRA_ESTRELAS_V1,
    meta: metaEstrelasDoCliente(config, extrato),
    valorMaximo: tetoPizzaEstrelasDaConfig(config),
    saldo: calcularSaldoEstrelas,
  };
}

const CHAVE_CONFIG_PONTOS = "config:fidelidade:pontos";

// Extrato e recompensas do modelo por pontos vivem numa ÚNICA chave por
// cliente (EstadoPontosCliente) — não em duas chaves separadas. É essa
// escolha, e não o lock sozinho, que garante que um movimento e a eventual
// recompensa que ele desbloqueia sejam persistidos atomicamente: os dois só
// existem juntos porque são escritos num único `redis.set`. Não há como um
// ser gravado sem o outro (ver `registrarMovimentoPontosIdempotente`).
export type EstadoPontosCliente = {
  extrato: MovimentoPontos[];
  recompensas: RecompensaPontosDesbloqueada[];
  reservas: ReservaResgatePontos[];
};

function chaveEstadoPontos(clienteId: string): string {
  return `fidelidade:pontos:estado:${clienteId}`;
}

function chaveExtratoPontosLegado(clienteId: string): string {
  return `fidelidade:pontos:extrato:${clienteId}`;
}

export function chaveLockPontos(clienteId: string): string {
  return `fidelidade:pontos:lock:${clienteId}`;
}

function normalizarEstadoPontos(estado: EstadoPontosCliente | null | undefined): EstadoPontosCliente {
  return {
    extrato: Array.isArray(estado?.extrato) ? estado.extrato : [],
    recompensas: Array.isArray(estado?.recompensas) ? estado.recompensas : [],
    reservas: Array.isArray(estado?.reservas) ? estado.reservas : [],
  };
}

function chaveDedupMovimentoPontos(movimento: MovimentoPontos): string {
  if (movimento.eventoId) return `evento:${movimento.eventoId}`;
  if (movimento.movimentoId) return `movimento:${movimento.movimentoId}`;
  if (movimento.pedidoId) return `pedido:${movimento.tipo}:${movimento.pedidoId}`;
  return `sem-chave:${movimento.tipo}:${movimento.createdAt}:${movimento.pontos}`;
}

function unirExtratosPontos(principal: MovimentoPontos[], legado: MovimentoPontos[]): MovimentoPontos[] {
  const unidos: MovimentoPontos[] = [];
  const vistos = new Set<string>();

  for (const movimento of [...principal, ...legado]) {
    const chave = chaveDedupMovimentoPontos(movimento);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    unidos.push(movimento);
  }

  return unidos;
}

async function obterEstadoPontos(clienteId: string): Promise<EstadoPontosCliente> {
  const [estadoAtual, extratoLegado] = await Promise.all([
    redis.get<EstadoPontosCliente>(chaveEstadoPontos(clienteId)),
    redis.get<MovimentoPontos[]>(chaveExtratoPontosLegado(clienteId)),
  ]);

  const estado = normalizarEstadoPontos(estadoAtual);
  const legado = Array.isArray(extratoLegado) ? extratoLegado : [];

  // Compatibilidade com o PR #172: ele persistiu movimentos em
  // fidelidade:pontos:extrato:{clienteId}. Enquanto a chave combinada nova
  // ainda nao existir, ou enquanto a chave legada continuar presente, as
  // leituras enxergam os dois formatos. A primeira escrita nova grava o
  // extrato unido dentro de EstadoPontosCliente, sem apagar a chave legada.
  return {
    extrato: unirExtratosPontos(estado.extrato, legado),
    recompensas: estado.recompensas,
    reservas: estado.reservas,
  };
}

/**
 * Conta créditos de Estrelas confirmados no extrato canônico para os pedidos
 * analisados. Leitura agrupada por MGET; não altera saldo, extrato ou ranking.
 */
export async function consultarEstrelasCreditadasPorPedidos(
  pedidos: Array<{ clienteId: string; pedidoId: string }>,
): Promise<{ estrelas: number; pedidosComCredito: number }> {
  const porCliente = new Map<string, Set<string>>();
  for (const pedido of pedidos) {
    const ids = porCliente.get(pedido.clienteId) ?? new Set<string>();
    ids.add(pedido.pedidoId);
    porCliente.set(pedido.clienteId, ids);
  }

  const clientes = [...porCliente.keys()];
  const creditosPorPedido = new Set<string>();
  let estrelas = 0;
  const redisMget = redis as typeof redis & {
    mget<T>(...keys: string[]): Promise<Array<T | null>>;
  };

  for (let offset = 0; offset < clientes.length; offset += 80) {
    const lote = clientes.slice(offset, offset + 80);
    const valores = await redisMget.mget<EstadoPontosCliente | MovimentoPontos[]>(
      ...lote.map(chaveEstadoPontos),
      ...lote.map(chaveExtratoPontosLegado),
    );

    lote.forEach((clienteId, indice) => {
      const estado = normalizarEstadoPontos(valores[indice] as EstadoPontosCliente | null);
      const legado = valores[indice + lote.length];
      const movimentosLegados = Array.isArray(legado) ? legado : [];
      const extrato = unirExtratosPontos(estado.extrato, movimentosLegados);
      const pedidosDoCliente = porCliente.get(clienteId)!;

      for (const movimento of extrato) {
        if (
          movimento.tipo !== "confirmado" ||
          movimento.unidade !== "estrelas" ||
          movimento.regraVersao !== REGRA_ESTRELAS_V1 ||
          !movimento.pedidoId ||
          !pedidosDoCliente.has(movimento.pedidoId)
        ) continue;

        estrelas += Math.max(0, Math.floor(Number(movimento.pontos) || 0));
        creditosPorPedido.add(movimento.pedidoId);
      }
    });
  }

  return { estrelas, pedidosComCredito: creditosPorPedido.size };
}

const LOCK_TTL_SEGUNDOS = 5;
const LOCK_MAX_TENTATIVAS = 50;
const LOCK_ESPERA_MS = 20;

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function gerarTokenLock(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}_${Math.random().toString(36).slice(2, 10)}`;
}

// Compare-and-delete atômico via Lua: só apaga o lock se o valor atual ainda
// for exatamente o token de quem está liberando. Isso é o que impede um
// processo cujo lock já expirou (TTL) de apagar o lock de outro processo que
// tenha assumido a chave depois da expiração — um `DEL` incondicional não
// tem como saber se ainda é o dono.
const LOCK_UNLOCK_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

/**
 * Libera o lock de fidelidade por pontos de um cliente, mas só se o valor
 * atual da chave ainda for exatamente este `token` (comparação e exclusão
 * atômicas via script Lua — `GET` + `DEL` condicional numa única operação,
 * sem janela entre checar e apagar). Retorna `true` se de fato apagou (era
 * o dono do lock), `false` caso contrário (não era mais o dono — nada é
 * apagado, o lock do outro processo fica intacto).
 */
export async function liberarLockPontosSeDono(clienteId: string, token: string): Promise<boolean> {
  const resultado = await redis.eval(LOCK_UNLOCK_SCRIPT, [chaveLockPontos(clienteId)], [token]);
  return resultado === 1;
}

// Grava o EstadoPontosCliente só se o lock ainda pertencer a quem está
// gravando — checagem e escrita na MESMA operação atômica (Lua), sem janela
// entre "verificar dono" e "gravar". Isso é o que falta ao compare-and-delete
// sozinho: aquele protege a LIBERAÇÃO do lock, mas sem isto um processo cujo
// TTL expirou ainda poderia escrever o estado depois que outro processo já
// assumiu o mesmo cliente (a escrita em si não checava dono nenhum).
const PERSISTIR_ESTADO_SE_DONO_SCRIPT = `
${FONTE_DEVE_MUDAR_LUA}
if redis.call("GET", KEYS[1]) == ARGV[1] then
  local invalidarFonte = true
  if KEYS[3] then
    local tipo = redis.call('TYPE', KEYS[3]).ok
    local versao = redis.call('GET', KEYS[4])
    if (tipo ~= 'none' and tipo ~= 'set') or (versao and not string.match(versao, '^%d+$')) then return 0 end
    invalidarFonte = fonteDeveMudar(KEYS[5], ARGV[4])
  end
  redis.call("SET", KEYS[2], ARGV[2])
  if KEYS[3] then
    redis.call("SADD", KEYS[3], ARGV[3])
    if invalidarFonte then redis.call("INCR", KEYS[4]) end
  end
  return 1
else
  return 0
end
`;

/**
 * Grava `EstadoPontosCliente` (extrato + recompensas) SÓ SE a chave de lock
 * do cliente ainda contiver exatamente este `token` — verificação e escrita
 * atômicas via Lua, na mesma operação. Retorna `false` sem escrever nada
 * quando o token não é mais o dono (TTL expirou e outro processo já assumiu
 * o lock): nesse caso o chamador (`registrarMovimentoPontosIdempotente`)
 * lança erro, nunca reporta sucesso — o pedido pode ser reprocessado depois
 * com segurança, porque nada foi escrito (nem o estado, nem qualquer marca
 * de "processado").
 */
export async function persistirEstadoPontosSeDono(
  clienteId: string,
  token: string,
  estado: EstadoPontosCliente
): Promise<boolean> {
  const resultado = await redis.eval(
    PERSISTIR_ESTADO_SE_DONO_SCRIPT,
    [chaveLockPontos(clienteId), chaveEstadoPontos(clienteId), ...(process.env.RANKING3_ENABLED === "true" ? ["ranking3:default:clientes", "ranking3:default:fonte", "ranking3:default:fechando"] : [])],
    [token, JSON.stringify(estado), ...(process.env.RANKING3_ENABLED === "true" ? [clienteId, ultimaDataDaFonte(estado.extrato)] : [])]
  );
  return resultado === 1;
}

/**
 * Serializa qualquer leitura-modificação-escrita do estado (extrato +
 * recompensas) de UM cliente por vez, via lock exclusivo em Redis (`SET NX`
 * + TTL curto, com token próprio por aquisição). Isso é o que impede duas
 * requisições concorrentes (dois pedidos entregues quase ao mesmo tempo, ou
 * o mesmo pedido reprocessado em paralelo) de lerem o mesmo estado "antes" e
 * se sobrescreverem uma à outra na escrita — o cenário que um `SET NX` de
 * idempotência sozinho, seguido de leitura/escrita de array sem proteção,
 * não resolve.
 *
 * Propriedade do lock: cada aquisição gera um token aleatório único: o
 * `finally` libera com `liberarLockPontosSeDono`, que só apaga se o valor
 * atual ainda for o MESMO token — se o TTL expirou no meio da operação e
 * outro processo já assumiu a chave com um token diferente, este `finally`
 * NUNCA apaga o lock do outro (nunca um `DEL` incondicional).
 *
 * TTL curto (5s) é uma rede de segurança contra deadlock se o processo
 * morrer com o lock preso — não é o mecanismo principal de liberação (isso
 * é o `finally`/compare-and-delete). Backoff simples com várias tentativas
 * curtas: em caso de falha real (não conseguiu o lock em nenhuma
 * tentativa), lança erro — quem chama (sempre em try/catch, ver
 * `creditarPontosPedidoEntregue`) trata como falha best-effort e o pedido
 * pode ser reprocessado depois com segurança, já que nada é marcado como
 * "processado" antes da escrita real do estado.
 */
async function comBloqueioCliente<T>(clienteId: string, fn: (token: string) => Promise<T>): Promise<T> {
  const chave = chaveLockPontos(clienteId);
  for (let tentativa = 0; tentativa < LOCK_MAX_TENTATIVAS; tentativa++) {
    const token = gerarTokenLock();
    const obtido = await redis.set(chave, token, { nx: true, ex: LOCK_TTL_SEGUNDOS });
    if (obtido) {
      try {
        return await fn(token);
      } finally {
        await liberarLockPontosSeDono(clienteId, token);
      }
    }
    await esperar(LOCK_ESPERA_MS);
  }
  throw new Error(`Nao foi possivel obter o bloqueio de fidelidade por pontos para ${clienteId}`);
}

/**
 * Constrói um `eventoId` padrão a partir de (pedidoId, tipo), com um sufixo
 * opcional para diferenciar múltiplos eventos do mesmo tipo no mesmo pedido
 * (ex.: um estorno parcial e outro complementar). Uso conveniente, não
 * obrigatório — quem chama `registrarMovimentoPontosIdempotente` pode sempre
 * passar seu próprio `eventoId`.
 */
export function construirEventoIdPontos(pedidoId: string, tipo: TipoMovimentoPontos, sufixo?: string): string {
  return sufixo ? `${tipo}:${pedidoId}:${sufixo}` : `${tipo}:${pedidoId}`;
}

export type OrigemMovimentoPontos = "indicacao" | "apoio" | "pedido" | "outro";

const PREFIXOS_ORIGEM_PEDIDO = ["confirmado:", "cancelado:", "estornado:", "resgatado:", "ajuste:"];

/**
 * Classifica a origem de um movimento a partir do `eventoId` estruturado —
 * nunca a partir da descrição em linguagem humana (`motivo`), que é texto
 * livre para exibição e nunca deve ser usada como fonte de verdade de
 * negócio (correção do #445: o app do cliente detectava indicação com um
 * regex sobre a descrição). `estrelasIndicacao.ts` prefixa o eventoId com
 * `indicacao:`/`apoio:`; créditos e ajustes do pedido em si usam
 * `construirEventoIdPontos` (prefixo = o próprio `tipo`).
 */
export function classificarOrigemMovimentoPontos(eventoId: string | null | undefined): OrigemMovimentoPontos {
  if (!eventoId) return "outro";
  if (eventoId.startsWith("indicacao:")) return "indicacao";
  if (eventoId.startsWith("apoio:")) return "apoio";
  if (PREFIXOS_ORIGEM_PEDIDO.some((prefixo) => eventoId.startsWith(prefixo))) return "pedido";
  return "outro";
}

/**
 * Meta em pontos. Prioridade: `metaPontos` explícito (se > 0) sempre vence;
 * na ausência dele, deriva de `valorPizzaFamiliaReferencia × metaPizzasFamilia`
 * (as duas referências de pizza, se informadas). Sem nenhuma das duas fontes
 * válidas, retorna 0 — as referências de pizza nunca são obrigatórias.
 */
export function calcularMetaPontos(
  config: Pick<ConfigFidelidadePontos, "metaPontos" | "valorPizzaFamiliaReferencia" | "metaPizzasFamilia">
): number {
  const metaExplicita = Number(config.metaPontos);
  if (Number.isFinite(metaExplicita) && metaExplicita > 0) return Math.round(metaExplicita);

  const valor = Number(config.valorPizzaFamiliaReferencia);
  const qtd = Number(config.metaPizzasFamilia);
  if (!Number.isFinite(valor) || valor <= 0 || !Number.isFinite(qtd) || qtd <= 0) return 0;
  return Math.round(valor * qtd);
}

/**
 * Regra central do novo modelo: R$1 gasto = 1 ponto. Arredonda sempre para
 * baixo (nunca credita ponto fracionado por centavos) e nunca retorna valor
 * negativo.
 */
export function calcularPontosPorValor(valorReais: number): number {
  if (!Number.isFinite(valorReais) || valorReais <= 0) return 0;
  return Math.floor(valorReais);
}

/**
 * Pontos elegíveis de um pedido: total menos taxa de entrega (a taxa nunca
 * gera pontos). Não decide se o pedido está entregue/cancelado — quem chama
 * decide em que momento aplicar (previsto vs. confirmado); esta função só
 * calcula o valor.
 */
export function calcularPontosElegiveisPedido(params: { total: number; taxaEntrega?: number }): number {
  const total = Number(params.total) || 0;
  const taxa = Number(params.taxaEntrega) || 0;
  return calcularPontosPorValor(total - taxa);
}

/**
 * Mesma regra de `calcularPontosElegiveisPedido` (total menos taxa, taxa
 * nunca gera pontos), mas a partir do snapshot oficial do pedido (Fase 3,
 * @/lib/pedidoSnapshot) em vez dos campos legados `total`/`taxaEntrega`.
 * `subtotalCents - descontoFidelidadeCents` já é, por construção do
 * snapshot, exatamente `totalCents - taxaEntregaCents` — mas em centavos
 * inteiros, sem a imprecisão de ponto flutuante de reais que os campos
 * legados carregam, e explícito sobre o desconto (um resgate de pontos
 * nunca gera pontos sobre o valor que ele mesmo abateu). `valorElegivel`
 * retorna em reais só para manter a mesma unidade de
 * `calcularPontosElegiveisPedido` (usada em log/auditoria).
 */
export function calcularPontosElegiveisDoSnapshot(snapshot: PedidoSnapshotOficial): { valorElegivel: number; pontos: number } {
  const valorElegivelCents = Math.max(snapshot.subtotalCents - snapshot.descontoFidelidadeCents, 0);
  const valorElegivel = valorElegivelCents / 100;
  return { valorElegivel, pontos: calcularPontosPorValor(valorElegivel) };
}

/**
 * Saldo confirmado a partir do extrato completo. "previsto" e "cancelado"
 * nunca afetam o saldo (são só registro/transparência — o crédito nunca
 * chegou a entrar); "confirmado" soma; "resgatado" e "estornado" subtraem
 * (um estorno reverte um crédito já confirmado, sem apagar o movimento
 * original — ele continua no extrato, só um novo lançamento negativo é
 * somado); "ajuste" soma o valor informado (pode ser negativo). Função pura
 * — não lê nem escreve Redis, não muta a lista recebida — para permitir
 * testar saldo residual e comportamento de cada tipo sem infraestrutura.
 */
export function calcularSaldoDoExtrato(movimentos: MovimentoPontos[]): number {
  if (!Array.isArray(movimentos)) return 0;
  return movimentos.reduce((saldo, mov) => {
    switch (mov.tipo) {
      case "confirmado":
        return saldo + mov.pontos;
      case "resgatado":
      case "estornado":
        return saldo - mov.pontos;
      case "ajuste":
        return saldo + mov.pontos;
      case "previsto":
      case "cancelado":
      default:
        return saldo;
    }
  }, 0);
}

/** Saldo exclusivo da regra V1; movimentos antigos nunca são convertidos. */
export function calcularSaldoEstrelas(movimentos: MovimentoPontos[]): number {
  return calcularSaldoDoExtrato(movimentos.filter((movimento) => movimento.regraVersao === REGRA_ESTRELAS_V1));
}

export function calcularEstrelasElegiveisDoSnapshot(snapshot: PedidoSnapshotOficial): {
  valorElegivelCents: number;
  estrelas: number;
} {
  const valorElegivelCents = Math.max(snapshot.subtotalCents - snapshot.descontoFidelidadeCents, 0);
  return { valorElegivelCents, estrelas: calcularEstrelasPorValorElegivel(valorElegivelCents) };
}

export async function obterConfigFidelidadePontos(): Promise<ConfigFidelidadePontos> {
  const salva = await redis.get<ConfigFidelidadePontos>(CHAVE_CONFIG_PONTOS);
  return salva ?? CONFIG_FIDELIDADE_PONTOS_PADRAO;
}

export async function salvarConfigFidelidadePontos(config: ConfigFidelidadePontos): Promise<void> {
  await redis.set(CHAVE_CONFIG_PONTOS, config);
}

export async function obterExtratoPontos(clienteId: string): Promise<MovimentoPontos[]> {
  return (await obterEstadoPontos(clienteId)).extrato;
}

/**
 * Recalcula a base de estrelas da temporada e delega a escrita da projeção
 * de ranking para o único projetor autorizado (rankingScoreTemporada.ts).
 *
 * Importante (correção de blocker da Gamificação V2): esta função NUNCA
 * escreve diretamente na projeção — ela só calcula a base e repassa. Isso
 * garante que não existe um segundo "gravador base-only" da mesma chave: o
 * projetor sempre soma o bônus de competição atual antes de gravar, então
 * nenhum crédito/estorno/ajuste de pontos (fidelidade legada) consegue
 * apagar um bônus de competição já creditado. fidelidade.ts continua sem
 * nenhuma regra de negócio de gamificação — só lê o próprio extrato.
 */
async function sincronizarRankingCliente(clienteId: string): Promise<void> {
  try {
    const temporada = await obterTemporadaAtiva("default");
    if (!temporada?.ativadaEm) return;
    // Lock compartilhado com rankingScoreTemporadaSync.ts: o extrato só é
    // relido DEPOIS de garantir a exclusão mútua, para este crédito nunca
    // escrever uma base desatualizada por cima (nem ser sobrescrito por) um
    // crédito/estorno de bônus concorrente (residual de concorrência da
    // auditoria do #446, seção 16 — "fidelidade update at the same instant
    // as bonus").
    await comBloqueioGamificacao(chaveLockScoreRanking(temporada.tenantId, temporada.temporadaId, clienteId), async () => {
      const inicioMs = new Date(temporada.ativadaEm as string).getTime();
      const fimMs = temporada.fimEm ? new Date(temporada.fimEm).getTime() : Date.now();
      if (!Number.isFinite(inicioMs) || !Number.isFinite(fimMs)) return;
      const v3 = temporada.temporadaId.startsWith("r3-");
      const resultado = calcularScoreDaTemporada(await obterExtratoPontos(clienteId), inicioMs, Math.min(fimMs, Date.now() + (v3 ? 1 : 0)), v3);
      await projetarScoreRankingComBonus(temporada.tenantId, temporada.temporadaId, clienteId, resultado.score, resultado.primeiroAtingidoEm ?? Date.now());
    });
  } catch (erro) {
    console.warn("[ChefeBot] Não foi possível atualizar a projeção do ranking", erro);
  }
}

export async function obterSaldoPontos(clienteId: string): Promise<SaldoPontos> {
  const { extrato } = await obterEstadoPontos(clienteId);
  return { disponivel: calcularSaldoDoExtrato(extrato) };
}

/**
 * Estado de uma recompensa desbloqueada pelo modelo de pontos:
 * - disponivel: meta atingida, cliente ainda não foi notificado.
 * - notificada: evento de notificação já registrado (ver `notificacaoStatus`
 *   no próprio registro) — continua "disponível" para resgate, só marca que
 *   o aviso já foi (ou vai ser, quando a etapa de envio existir) disparado.
 * - resgatada: resgate concluído dentro do app (fora do escopo desta etapa
 *   — implementação futura). A partir daqui um novo ciclo pode gerar outra
 *   notificação se o saldo voltar a cruzar a meta.
 * - expirada: fora do escopo desta etapa, reservado para regra de validade.
 */
export type StatusRecompensaPontos = "disponivel" | "notificada" | "resgatada" | "expirada";

export type RecompensaPontosDesbloqueada = {
  recompensaId: string;
  clienteId: string;
  /** Pedido cujo crédito fez o saldo cruzar a meta. */
  pedidoId?: string;
  pontosNaDesbloqueio: number;
  metaNaDesbloqueio: number;
  status: StatusRecompensaPontos;
  /** Estado da notificação — "pendente" até uma etapa futura efetivamente enviar a mensagem (ver `notificacaoRecompensaHabilitada`). */
  notificacaoStatus: "pendente" | "enviada";
  createdAt: string;
  /** Descrição congelada no desbloqueio; a regra comercial base nunca é alterada retroativamente. */
  descricaoRecompensa?: string;
  /** Auditoria não sensível da recomendação baseada apenas em pedidos entregues. */
  recomendacao?: Omit<RecomendacaoPresente, "descricao">;
};

export async function obterRecompensasPontos(clienteId: string): Promise<RecompensaPontosDesbloqueada[]> {
  return (await obterEstadoPontos(clienteId)).recompensas;
}

/**
 * Estado de uma reserva de resgate (Etapa 5):
 * - reservado: criada, aguardando o checkout confirmar (ou expirar).
 * - confirmado: pedido criado com sucesso usando esta reserva; o movimento
 *   "resgatado" já foi registrado no extrato.
 * - cancelado: descartada antes de confirmar (checkout abandonado) ou
 *   revertida depois de confirmada (pedido cancelado — ver
 *   `reverterResgateConfirmado`).
 * - expirado: passou da validade sem ser confirmada nem cancelada
 *   explicitamente — tratado como cancelada na prática (nunca mais pode ser
 *   confirmada), a diferenciação existe só para auditoria.
 */
export type StatusReservaResgatePontos = "reservado" | "confirmado" | "cancelado" | "expirado";

export type ReservaResgatePontos = {
  resgateId: string;
  clienteId: string;
  recompensaId: string;
  /** Pontos que serão debitados do saldo confirmado quando a reserva for confirmada — sempre a meta vigente no momento da reserva. */
  pontosReservados: number;
  /** Valor máximo de desconto em R$ (valor-base da Pizza Família configurado), calculado na hora da reserva — nunca confia em valor vindo do cliente. */
  valorDescontoMaximo: number;
  status: StatusReservaResgatePontos;
  createdAt: string;
  expiraEm: string;
  /** Regra que originou a reserva; o débito e a devolução usam a mesma. Ausente = pontos legados. */
  regraVersao?: typeof REGRA_ESTRELAS_V1;
  /** Preenchido só depois de confirmada. */
  pedidoId?: string;
};

export async function obterReservasResgatePontos(clienteId: string): Promise<ReservaResgatePontos[]> {
  return (await obterEstadoPontos(clienteId)).reservas;
}

const RESERVA_RESGATE_VALIDADE_MINUTOS = 15;

function novaExpiracaoReservaResgate(): string {
  return new Date(Date.now() + RESERVA_RESGATE_VALIDADE_MINUTOS * 60_000).toISOString();
}

function reservaResgateExpirada(reserva: ReservaResgatePontos, agora: Date = new Date()): boolean {
  return new Date(reserva.expiraEm).getTime() < agora.getTime();
}

/**
 * Reserva o resgate de uma recompensa disponível — SEMPRE revalida saldo,
 * meta e configuração atuais no momento da reserva (nunca confia só no
 * `status` salvo da recompensa nem no snapshot de desbloqueio
 * `pontosNaDesbloqueio`). Atômica por cliente, dentro do mesmo lock/escrita
 * condicionada usados pelo crédito — nenhuma escrita se a recompensa não
 * existir, não estiver mais disponível, ou o saldo atual não bater mais a
 * meta. Reserva ativa (não expirada) para a mesma recompensa é devolvida em
 * vez de duplicada. Não desconta pontos aqui — só o resgate CONFIRMADO
 * (`confirmarResgatePontos`) debita o saldo; reserva sozinha nunca move o
 * extrato, então cancelar/deixar expirar uma reserva não confirmada não
 * exige nenhuma restauração.
 */
export async function reservarResgatePontos(clienteId: string, recompensaId: string): Promise<ReservaResgatePontos> {
  return comBloqueioCliente(clienteId, async (token) => {
    const estado = await obterEstadoPontos(clienteId);

    const recompensa = estado.recompensas.find((r) => r.recompensaId === recompensaId);
    if (!recompensa) throw new Error("Recompensa nao encontrada");
    if (recompensa.status !== "disponivel" && recompensa.status !== "notificada") {
      throw new Error("Recompensa nao esta mais disponivel para resgate");
    }

    const config = await obterConfigFidelidadePontos();
    if (!config.ativo) throw new Error("Fidelidade nao esta ativa");
    const { regraVersao, meta, valorMaximo: valorDescontoMaximo, saldo } = regraDeResgate(config, estado.extrato);
    const saldoAtual = saldo(estado.extrato);
    if (meta <= 0 || saldoAtual < meta) {
      throw new Error("Saldo atual nao atende mais a meta da recompensa");
    }

    const reservaAtiva = estado.reservas.find(
      (r) => r.recompensaId === recompensaId && r.status === "reservado" && r.regraVersao === regraVersao && !reservaResgateExpirada(r)
    );
    if (reservaAtiva) return reservaAtiva;

    const reserva: ReservaResgatePontos = {
      resgateId: novoId("rsg"),
      clienteId,
      recompensaId,
      pontosReservados: meta,
      valorDescontoMaximo,
      status: "reservado",
      createdAt: new Date().toISOString(),
      expiraEm: novaExpiracaoReservaResgate(),
      ...(regraVersao ? { regraVersao } : {}),
    };

    // limpa reservas antigas expiradas da mesma recompensa (nao acumula lixo)
    const reservasFiltradas = estado.reservas.filter(
      (r) => !(r.recompensaId === recompensaId && r.status === "reservado" && reservaResgateExpirada(r))
    );
    const novasReservas = [...reservasFiltradas, reserva];

    const persistiu = await persistirEstadoPontosSeDono(clienteId, token, {
      extrato: estado.extrato,
      recompensas: estado.recompensas,
      reservas: novasReservas,
    });
    if (!persistiu) throw new Error("Fidelidade por pontos: lock expirou antes de reservar — tente novamente");

    return reserva;
  });
}

/**
 * Confirma uma reserva de resgate — SEMPRE junto com a criação real do
 * pedido que a usa. Debita `pontosReservados` do saldo (movimento
 * "resgatado"), marca a recompensa como "resgatada" e a reserva como
 * "confirmado" — tudo na mesma escrita atômica condicionada ao lock.
 * Idempotente por `eventoId` (`resgatado:{pedidoId}:{resgateId}`):
 * reprocessar a confirmação do mesmo pedido/reserva nunca debita duas
 * vezes. Lança erro se a reserva não existir, já não for mais "reservado"
 * (exceto se já confirmada para o MESMO pedido — nesse caso devolve o
 * movimento existente), ou tiver expirado.
 */
export async function confirmarResgatePontos(
  clienteId: string,
  resgateId: string,
  pedidoId: string
): Promise<MovimentoPontos | null> {
  const eventoId = `resgatado:${pedidoId}:${resgateId}`;

  return comBloqueioCliente(clienteId, async (token) => {
    const estado = await obterEstadoPontos(clienteId);
    const jaProcessado = estado.extrato.find((m) => m.eventoId === eventoId);
    if (jaProcessado) return jaProcessado; // reprocessamento idempotente

    const reserva = estado.reservas.find((r) => r.resgateId === resgateId);
    if (!reserva) throw new Error("Reserva de resgate nao encontrada");
    if (reserva.status !== "reservado") throw new Error(`Reserva nao esta mais disponivel para confirmar (status atual: ${reserva.status})`);
    if (reservaResgateExpirada(reserva)) throw new Error("Reserva de resgate expirada");

    const config = await obterConfigFidelidadePontos();
    const { regraVersao, saldo } = regraDeResgate(config, estado.extrato);
    if (reserva.regraVersao !== regraVersao) throw new Error("Reserva criada por outra regra de fidelidade");
    if (regraVersao && saldo(estado.extrato) < reserva.pontosReservados) throw new Error("Saldo atual nao cobre mais o resgate");

    const registroSemSaldo: MovimentoPontos = {
      movimentoId: novoId("pt"),
      clienteId,
      pedidoId,
      tipo: "resgatado",
      pontos: reserva.pontosReservados,
      motivo: `Resgate da recompensa ${reserva.recompensaId} no pedido ${pedidoId}`,
      createdAt: new Date().toISOString(),
      eventoId,
      // Sem a versão da regra o débito não entraria no saldo de Estrelas.
      ...(regraVersao ? { regraVersao, unidade: "estrelas" as const } : {}),
    };
    const novoExtrato = [...estado.extrato, registroSemSaldo];
    const saldoApos = saldo(novoExtrato);
    const registro: MovimentoPontos = { ...registroSemSaldo, saldoApos };
    novoExtrato[novoExtrato.length - 1] = registro;

    let novasRecompensas = estado.recompensas.map((r) =>
      r.recompensaId === reserva.recompensaId ? { ...r, status: "resgatada" as StatusRecompensaPontos } : r
    );
    // Depois do débito a meta pode mudar: a pizza pela regra antiga já foi usada.
    const { meta } = regraDeResgate(config, novoExtrato);
    novasRecompensas = aplicarQuedaAbaixoDaMeta(novasRecompensas, meta, saldoApos);
    if (regraVersao) novasRecompensas = await abrirPresenteEstrelas(clienteId, config, meta, novasRecompensas, saldoApos, pedidoId);

    const novasReservas = estado.reservas.map((r) =>
      r.resgateId === resgateId ? { ...r, status: "confirmado" as StatusReservaResgatePontos, pedidoId } : r
    );

    const persistiu = await persistirEstadoPontosSeDono(clienteId, token, {
      extrato: novoExtrato,
      recompensas: novasRecompensas,
      reservas: novasReservas,
    });
    if (!persistiu) throw new Error("Fidelidade por pontos: lock expirou antes de confirmar o resgate — tente novamente");

    await sincronizarRankingCliente(clienteId);
    return registro;
  });
}

/**
 * Cancela uma reserva ainda não confirmada — idempotente (cancelar de novo,
 * ou uma reserva que já não existe mais/já expirou, nunca lança erro, só
 * retorna `false`). Como a reserva sozinha nunca debitou pontos, cancelar
 * não precisa devolver nada ao saldo — a recompensa continua "disponivel"
 * (ela nunca deixou de estar) para uma nova tentativa de resgate.
 */
export async function cancelarReservaResgatePontos(clienteId: string, resgateId: string): Promise<boolean> {
  return comBloqueioCliente(clienteId, async (token) => {
    const estado = await obterEstadoPontos(clienteId);
    const reserva = estado.reservas.find((r) => r.resgateId === resgateId);
    if (!reserva || reserva.status !== "reservado") return false;

    const novasReservas = estado.reservas.map((r) =>
      r.resgateId === resgateId ? { ...r, status: "cancelado" as StatusReservaResgatePontos } : r
    );
    return persistirEstadoPontosSeDono(clienteId, token, {
      extrato: estado.extrato,
      recompensas: estado.recompensas,
      reservas: novasReservas,
    });
  });
}

/**
 * Reverte um resgate JÁ CONFIRMADO — usado quando o pedido que o usou é
 * cancelado depois do fato (ex.: pagamento não confirmado, pedido cancelado
 * pelo cliente/painel). Devolve os pontos gastos (movimento "ajuste"
 * positivo, nunca reescreve o "resgatado" original — histórico preservado),
 * e a recompensa volta a ficar "disponivel" para um novo resgate.
 * Idempotente por `eventoId` (`reversao:{resgateId}`): reverter duas vezes
 * nunca devolve pontos duas vezes. Sem efeito (retorna `null`) se a reserva
 * não existir ou não estiver "confirmado".
 */
export async function reverterResgateConfirmado(
  clienteId: string,
  resgateId: string,
  motivo: string
): Promise<MovimentoPontos | null> {
  const eventoId = `${PREFIXO_REVERSAO_RESGATE}${resgateId}`;

  return comBloqueioCliente(clienteId, async (token) => {
    const estado = await obterEstadoPontos(clienteId);
    if (estado.extrato.some((m) => m.eventoId === eventoId)) return null; // ja revertido

    const reserva = estado.reservas.find((r) => r.resgateId === resgateId);
    if (!reserva || reserva.status !== "confirmado") return null;

    const registroSemSaldo: MovimentoPontos = {
      movimentoId: novoId("pt"),
      clienteId,
      pedidoId: reserva.pedidoId,
      tipo: "ajuste",
      pontos: reserva.pontosReservados,
      motivo,
      createdAt: new Date().toISOString(),
      eventoId,
      ...(reserva.regraVersao ? { regraVersao: reserva.regraVersao, unidade: "estrelas" as const } : {}),
    };
    const novoExtrato = [...estado.extrato, registroSemSaldo];
    const saldoApos = reserva.regraVersao ? calcularSaldoEstrelas(novoExtrato) : calcularSaldoDoExtrato(novoExtrato);
    const registro: MovimentoPontos = { ...registroSemSaldo, saldoApos };
    novoExtrato[novoExtrato.length - 1] = registro;

    // Estrelas podem ter aberto outro presente com o saldo que sobrou: o antigo
    // então não reabre, e o saldo devolvido vale para o próximo.
    const outroAberto = Boolean(reserva.regraVersao) && estado.recompensas.some((r) => r.status === "disponivel" || r.status === "notificada");
    const statusRestaurado: StatusRecompensaPontos = outroAberto ? "expirada" : "disponivel";
    const novasRecompensas = estado.recompensas.map((r) =>
      r.recompensaId === reserva.recompensaId && r.status === "resgatada" ? { ...r, status: statusRestaurado } : r
    );
    const novasReservas = estado.reservas.map((r) =>
      r.resgateId === resgateId ? { ...r, status: "cancelado" as StatusReservaResgatePontos } : r
    );

    const persistiu = await persistirEstadoPontosSeDono(clienteId, token, {
      extrato: novoExtrato,
      recompensas: novasRecompensas,
      reservas: novasReservas,
    });
    if (!persistiu) throw new Error("Fidelidade por pontos: lock expirou antes de reverter o resgate — tente novamente");

    return registro;
  });
}

/**
 * Lê a flag de ambiente que habilita o ENVIO real da notificação de
 * recompensa desbloqueada. Nenhuma função deste arquivo envia mensagem —
 * esta etapa só registra o evento auditável e o estado "pendente"; o envio
 * de verdade (integração com o WhatsApp) é implementação futura, a ser
 * ligada somente depois que o fluxo de resgate dentro do app existir e
 * estiver validado. Até lá, esta flag existe só para a etapa futura checar
 * antes de disparar — o valor default (ausente/qualquer coisa != "true") é
 * sempre "desligado".
 */
export function notificacaoRecompensaHabilitada(): boolean {
  return process.env.FIDELIDADE_NOTIFICACAO_RECOMPENSA_ATIVA === "true";
}

/**
 * Calcula a lista de recompensas resultante depois de um movimento —
 * função PURA (não lê nem escreve Redis), para poder ser combinada com o
 * novo extrato e persistida junto, na mesma escrita atômica. Detecta a
 * passagem de saldoAnterior < meta para saldoAtual >= meta; nunca cria duas
 * recompensas abertas para o mesmo cliente ao mesmo tempo — enquanto
 * existir uma com status "disponivel" ou "notificada" na lista recebida,
 * devolve a lista sem alteração. Só depois de um resgate (fora do escopo
 * desta etapa) é que um novo cruzamento pode gerar outra.
 */
function aplicarDeteccaoRecompensa(
  clienteId: string,
  recompensasAtuais: RecompensaPontosDesbloqueada[],
  meta: number,
  params: { saldoAnterior: number; saldoAtual: number; pedidoId?: string; recomendacao?: RecomendacaoPresente }
): RecompensaPontosDesbloqueada[] {
  if (meta <= 0) return recompensasAtuais;
  if (params.saldoAnterior >= meta) return recompensasAtuais; // ja tinha cruzado antes (ciclo ja aberto ou nao resolvido)
  if (params.saldoAtual < meta) return recompensasAtuais; // ainda nao cruzou

  const jaTemCicloAberto = recompensasAtuais.some((r) => r.status === "disponivel" || r.status === "notificada");
  if (jaTemCicloAberto) return recompensasAtuais; // nunca duplica enquanto a recompensa anterior nao for resgatada

  const recompensa: RecompensaPontosDesbloqueada = {
    recompensaId: novoId("rcp"),
    clienteId,
    pedidoId: params.pedidoId,
    pontosNaDesbloqueio: params.saldoAtual,
    metaNaDesbloqueio: meta,
    status: "disponivel",
    notificacaoStatus: "pendente",
    createdAt: new Date().toISOString(),
    ...(params.recomendacao ? {
      descricaoRecompensa: params.recomendacao.descricao,
      recomendacao: {
        produtoBase: params.recomendacao.produtoBase,
        sabor: params.recomendacao.sabor,
        pedidosConsiderados: params.recomendacao.pedidosConsiderados,
        ocorrencias: params.recomendacao.ocorrencias,
        confianca: params.recomendacao.confianca,
        algoritmoVersao: params.recomendacao.algoritmoVersao,
      },
    } : {}),
  };
  return [...recompensasAtuais, recompensa];
}

/**
 * Abre o presente de Estrelas sempre que o saldo atende à meta e não há outro
 * aberto. Diferente do modelo legado, não exige o cruzamento da meta: assim
 * quem já tinha passado dela antes da liberação do prêmio, ou ainda tem saldo
 * depois de um resgate, também recebe. Nunca abre dois ao mesmo tempo.
 */
async function abrirPresenteEstrelas(
  clienteId: string,
  config: ConfigFidelidadePontos,
  meta: number,
  recompensas: RecompensaPontosDesbloqueada[],
  saldo: number,
  pedidoId?: string,
): Promise<RecompensaPontosDesbloqueada[]> {
  if (saldo < meta || recompensas.some((r) => r.status === "disponivel" || r.status === "notificada")) return recompensas;
  const recomendacao = await obterRecomendacaoPresente(clienteId, config.descricaoRecompensa);
  return aplicarDeteccaoRecompensa(clienteId, recompensas, meta, { saldoAnterior: 0, saldoAtual: saldo, pedidoId, recomendacao });
}

/**
 * Entrega o presente a quem já tem Estrelas suficientes sem depender de uma
 * nova compra. Idempotente: sob o lock do cliente, só grava se faltar.
 */
export async function garantirPresenteEstrelas(clienteId: string): Promise<RecompensaPontosDesbloqueada[]> {
  return comBloqueioCliente(clienteId, async (token) => {
    const estado = await obterEstadoPontos(clienteId);
    const config = await obterConfigFidelidadePontos();
    if (!estrelasV1Ativa(config) || config.coberturaEconomicaAprovada !== true) return estado.recompensas;
    const recompensas = await abrirPresenteEstrelas(clienteId, config, metaEstrelasDoCliente(config, estado.extrato), estado.recompensas, calcularSaldoEstrelas(estado.extrato));
    if (recompensas === estado.recompensas) return recompensas;
    if (!await persistirEstadoPontosSeDono(clienteId, token, { ...estado, recompensas })) {
      throw new Error("Fidelidade por pontos: lock expirou antes de abrir o presente");
    }
    return recompensas;
  });
}

/**
 * Revalida recompensas abertas ("disponivel"/"notificada") contra o saldo
 * ATUAL — chamada depois de QUALQUER movimento (estorno, resgate, ajuste
 * negativo, ou mesmo um novo crédito). Se o saldo já não atende mais à meta,
 * a recompensa vira "expirada": nunca é apagada do histórico, só muda de
 * status. Função PURA (não lê/escreve Redis) — o resultado é combinado com
 * o novo extrato e persistido na mesma escrita atômica.
 *
 * Idempotente por natureza: uma vez "expirada", o `some(...)` de recompensa
 * aberta não encontra mais nada para essa recompensa, então reprocessar o
 * mesmo ou outro evento que mantenha o saldo abaixo da meta não muda nada
 * de novo (sem-op seguro, sem necessidade de chave de dedupe própria).
 *
 * Importante: isto mantém o status em sincronia com o saldo no momento de
 * cada movimento, mas NÃO substitui uma revalidação em tempo de resgate —
 * qualquer fluxo futuro de resgate deve sempre recalcular saldo/meta atuais
 * na hora, nunca confiar só neste status salvo ou no snapshot de desbloqueio.
 */
function aplicarQuedaAbaixoDaMeta(
  recompensasAtuais: RecompensaPontosDesbloqueada[],
  meta: number,
  saldoAtual: number
): RecompensaPontosDesbloqueada[] {
  if (meta <= 0) return recompensasAtuais;
  if (saldoAtual >= meta) return recompensasAtuais; // ainda atende a meta, nada muda

  let mudou = false;
  const atualizadas = recompensasAtuais.map((r) => {
    if (r.status === "disponivel" || r.status === "notificada") {
      mudou = true;
      return { ...r, status: "expirada" as StatusRecompensaPontos };
    }
    return r;
  });
  return mudou ? atualizadas : recompensasAtuais;
}

/**
 * Registra um movimento de pontos de forma idempotente, atômica e segura
 * contra concorrência. Toda a operação roda dentro de um lock exclusivo por
 * cliente (`comBloqueioCliente`):
 *
 * 1. checa se o evento já foi processado (contra o próprio extrato);
 * 2. calcula saldo antes/depois e monta o novo movimento;
 * 3. calcula a lista de recompensas resultante (função pura, em memória);
 * 4. grava extrato E recompensas juntos, numa ÚNICA chamada `redis.set`
 *    sobre uma única chave (`EstadoPontosCliente`).
 *
 * O passo 4 ser uma escrita só é o que garante atomicidade entre movimento
 * e recompensa: não existe um estado intermediário onde o movimento foi
 * gravado mas a recompensa não (ou vice-versa) — ou os dois são persistidos
 * juntos, ou nenhuma escrita acontece. Se a escrita falhar, nada muda: como
 * a idempotência é checada contra o extrato real (não uma flag marcada
 * antes), uma tentativa que falhou no meio do caminho não deixa rastro —
 * o reprocessamento seguinte recalcula tudo do zero (movimento + saldo +
 * recompensa) com segurança.
 *
 * `eventoId` explícito (opcional) permite diferenciar múltiplos eventos do
 * mesmo tipo no mesmo pedido; sem ele, cai no padrão `${tipo}:${pedidoId}`.
 * Retorna `null` quando o evento já tinha sido registrado antes; o
 * movimento criado caso contrário.
 */
export async function registrarMovimentoPontosIdempotente(
  clienteId: string,
  evento: { eventoId?: string; pedidoId: string; tipo: TipoMovimentoPontos; pontos: number; motivo: string; valorElegivel?: number; regraVersao?: string; unidade?: "pontos" | "estrelas" }
): Promise<MovimentoPontos | null> {
  const eventoId = evento.eventoId ?? construirEventoIdPontos(evento.pedidoId, evento.tipo);

  return comBloqueioCliente(clienteId, async (token) => {
    const estado = await obterEstadoPontos(clienteId);
    if (estado.extrato.some((m) => m.eventoId === eventoId)) return null; // ja processado

    const config = await obterConfigFidelidadePontos();
    const usaEstrelas = estrelasV1Ativa(config) && evento.regraVersao === REGRA_ESTRELAS_V1;
    const saldoAnterior = usaEstrelas ? calcularSaldoEstrelas(estado.extrato) : calcularSaldoDoExtrato(estado.extrato);
    const registroSemSaldo: MovimentoPontos = {
      movimentoId: novoId("pt"),
      clienteId,
      pedidoId: evento.pedidoId,
      tipo: evento.tipo,
      pontos: evento.pontos,
      motivo: evento.motivo,
      createdAt: new Date().toISOString(),
      eventoId,
      ...(evento.valorElegivel !== undefined ? { valorElegivel: evento.valorElegivel } : {}),
      ...(evento.regraVersao ? { regraVersao: evento.regraVersao } : {}),
      ...(evento.unidade ? { unidade: evento.unidade } : {}),
    };
    const novoExtrato = [...estado.extrato, registroSemSaldo];
    // saldoApos é um snapshot de auditoria — sempre recalculável a partir do
    // extrato completo (calcularSaldoDoExtrato), nunca a fonte de verdade.
    const saldoApos = usaEstrelas ? calcularSaldoEstrelas(novoExtrato) : calcularSaldoDoExtrato(novoExtrato);
    const registro: MovimentoPontos = { ...registroSemSaldo, saldoApos };
    novoExtrato[novoExtrato.length - 1] = registro;

    // Recompensas: cruzamento pra cima (desbloqueio) e queda abaixo da meta
    // (expiração) são sempre revalidados a partir do saldo real — nunca só
    // incrementais. Tudo em memória; a escrita real é uma só, abaixo, junto
    // com o extrato.
    const meta = usaEstrelas ? metaEstrelasDoCliente(config, novoExtrato) : calcularMetaPontos(config);
    let novasRecompensas = estado.recompensas;
    // Com Estrelas ativas, um movimento de outra unidade (ex.: "previsto" em
    // pontos) não abre nem expira presentes: a meta legada não vale para eles.
    const podeLiberarBeneficio = usaEstrelas ? config.coberturaEconomicaAprovada === true : !estrelasV1Ativa(config);
    const recomendacao = podeLiberarBeneficio && !usaEstrelas && saldoAnterior < meta && saldoApos >= meta
      ? await obterRecomendacaoPresente(clienteId, config.descricaoRecompensa)
      : undefined;
    if (podeLiberarBeneficio && usaEstrelas) {
      novasRecompensas = await abrirPresenteEstrelas(clienteId, config, meta, novasRecompensas, saldoApos, evento.pedidoId);
    } else if (podeLiberarBeneficio && saldoApos > saldoAnterior) {
      novasRecompensas = aplicarDeteccaoRecompensa(clienteId, novasRecompensas, meta, {
        saldoAnterior,
        saldoAtual: saldoApos,
        pedidoId: evento.pedidoId,
        recomendacao,
      });
    }
    if (podeLiberarBeneficio) novasRecompensas = aplicarQuedaAbaixoDaMeta(novasRecompensas, meta, saldoApos);

    const persistiu = await persistirEstadoPontosSeDono(clienteId, token, { extrato: novoExtrato, recompensas: novasRecompensas, reservas: estado.reservas });
    if (!persistiu) {
      // Perdemos a propriedade do lock (TTL expirou e outro processo ja
      // assumiu este cliente) — nada foi escrito. Nunca reportar sucesso
      // nem seguir adiante: quem chama trata como falha best-effort (ver
      // creditarPontosPedidoEntregue) e o pedido pode ser reprocessado
      // depois com seguranca, porque nao existe nenhum estado parcial.
      throw new Error(`Fidelidade por pontos: lock de ${clienteId} expirou antes da escrita — reprocessar depois`);
    }

    await sincronizarRankingCliente(clienteId);
    return registro;
  });
}

/**
 * Deriva o clienteId canônico a partir de um telefone, no mesmo formato
 * usado pelo login do cliente (`cli_{telefone sanitizado}`). Retorna
 * undefined para telefone ausente/curto demais para ser válido — nunca cria
 * um clienteId a partir de lixo, o que evitaria criar saldo órfão.
 *
 * O telefone do WhatsApp é a identidade canônica da fidelidade por pontos:
 * o mesmo telefone SEMPRE deriva o mesmo clienteId, então uma compra pelo
 * WhatsApp e uma compra pelo app com o mesmo número alimentam o mesmo
 * saldo — nunca dois saldos para o mesmo telefone, com ou sem o cliente
 * ainda ter ativado o perfil no app.
 */
export function derivarClienteIdPorTelefone(telefone?: string): string | undefined {
  if (!telefone) return undefined;
  const sanitizado = sanitizeTelefoneCliente(telefone);
  if (sanitizado.length < 10) return undefined;
  return clienteIdDoTelefone(sanitizado);
}

/**
 * Mascara um identificador (clienteId ou telefone) para uso em log —
 * mostra só os últimos 4 dígitos. Nunca logar clienteId/telefone completos:
 * `clienteId` embute o telefone (`cli_{telefone}`), então vazar o valor
 * inteiro em log equivale a vazar o telefone do cliente.
 */
function mascararIdentidadePontos(valor: string): string {
  const digitos = valor.replace(/\D/g, "");
  return digitos.length >= 4 ? `…${digitos.slice(-4)}` : "…";
}

export type PedidoParaCreditoPontos = {
  id: string;
  status: string;
  telefone?: string;
  clienteId?: string;
  total?: number;
  taxaEntrega?: number;
  // Fase 10: quando presente, é a fonte usada para calcular o valor elegível
  // e os pontos — ver calcularPontosElegiveisDoSnapshot. Ausente (WhatsApp,
  // Salão, pedidos antigos) usa o cálculo legado (total/taxaEntrega) sem
  // nenhuma mudança de comportamento.
  snapshotOficial?: PedidoSnapshotOficial;
};

/**
 * Ponto único de integração entre pedidos reais e a fidelidade por pontos.
 * Chamar sempre que um pedido for persistido com `status === "entregue"` —
 * em QUALQUER um dos caminhos que escrevem na chave "pedidos" do Redis
 * (`/api/orders`, confirmação de entrega pelo WhatsApp, painel do
 * entregador). A idempotência é por pedidoId (`eventoId` padrão
 * `confirmado:{pedidoId}`): reprocessar ou resalvar o mesmo pedido entregue
 * nunca credita duas vezes, então não é necessário comparar o status
 * anterior com o novo antes de chamar esta função — chamar sempre que o
 * status observado for "entregue" é seguro.
 *
 * Identidade: o telefone é a fonte canônica (ver `derivarClienteIdPorTelefone`)
 * — pedido sem telefone válido (>= 10 dígitos) NUNCA gera pontos, mesmo que
 * tenha um `clienteId` preenchido (evita dois saldos divergentes para o
 * mesmo número). Se `pedido.clienteId` vier preenchido e divergir do
 * derivado do telefone, o telefone vence e a divergência fica registrada em
 * log — nunca cria um segundo saldo.
 *
 * Regras aplicadas: só usa o valor dos produtos (total menos taxa de
 * entrega — taxa nunca gera pontos); fidelidade precisa estar ativa na
 * configuração; pontos <= 0 (valor zerado/negativo) não gera movimento.
 *
 * Fonte do valor elegível (Fase 10): quando `pedido.snapshotOficial` está
 * presente (hoje, pedidos criados/editados por `/api/pedido-app`), usa-o —
 * `calcularPontosElegiveisDoSnapshot`, em centavos inteiros, já líquido do
 * desconto de fidelidade aplicado no próprio pedido (um resgate nunca gera
 * pontos sobre o valor que ele mesmo abateu). Sem snapshot (WhatsApp, Salão,
 * pedido manual, pedidos antigos), usa exatamente o cálculo legado de sempre
 * (`total` - `taxaEntrega`) — nenhuma mudança de comportamento nesses canais.
 *
 * Nunca lança exceção que impeça o chamador de responder — mesma convenção
 * do crédito antigo (`creditarFidelidadePedido`): quem chama deve envolver
 * em try/catch, para que uma falha aqui nunca impeça o pedido de ser salvo
 * como entregue nem a resposta HTTP de ser enviada.
 */
export async function creditarPontosPedidoEntregue(pedido: PedidoParaCreditoPontos): Promise<void> {
  if (pedido.status !== "entregue" || !pedido.id) return;

  const clienteId = derivarClienteIdPorTelefone(pedido.telefone);
  if (!clienteId) return; // sem telefone valido: nunca gera pontos, nunca cria saldo orfao

  if (pedido.clienteId && pedido.clienteId !== clienteId) {
    // Aviso seguro: nunca logar o clienteId (que embute o telefone) nem o
    // telefone em texto pleno — só os últimos 4 dígitos, suficiente para
    // correlacionar em suporte sem expor o número completo em log.
    console.warn(
      `[ChefeBot] Fidelidade: pedido ${pedido.id} tem clienteId (${mascararIdentidadePontos(pedido.clienteId)}) divergente do telefone (${mascararIdentidadePontos(clienteId)}) — usando o telefone como identidade canonica`
    );
  }

  const config = await obterConfigFidelidadePontos();
  if (!config.ativo) return;

  const usaEstrelas = estrelasV1Ativa(config);
  const valorElegivelCents = pedido.snapshotOficial
    ? Math.max(pedido.snapshotOficial.subtotalCents - pedido.snapshotOficial.descontoFidelidadeCents, 0)
    : Math.max(Math.round(((Number(pedido.total) || 0) - (Number(pedido.taxaEntrega) || 0)) * 100), 0);
  const valorElegivel = valorElegivelCents / 100;
  const pontos = usaEstrelas ? calcularEstrelasPorValorElegivel(valorElegivelCents) : pedido.snapshotOficial
    ? calcularPontosElegiveisDoSnapshot(pedido.snapshotOficial).pontos
    : calcularPontosElegiveisPedido({ total: pedido.total ?? 0, taxaEntrega: pedido.taxaEntrega });
  if (pontos <= 0) return;

  await registrarMovimentoPontosIdempotente(clienteId, {
    eventoId: construirEventoIdPontos(pedido.id, "confirmado"),
    pedidoId: pedido.id,
    tipo: "confirmado",
    pontos,
    valorElegivel,
    motivo: `Credito por pedido ${pedido.id} entregue`,
    ...(usaEstrelas ? { regraVersao: REGRA_ESTRELAS_V1, unidade: "estrelas" as const } : {}),
  });
}

/**
 * Leitura de compatibilidade com o modelo antigo (pizzas), exposta para a
 * fase de decisão de migração (ver auditoria técnica aprovada). Não converte
 * pizzas em pontos automaticamente — as unidades não são equivalentes (uma
 * pizza não tem o mesmo valor em R$ sempre). Só expõe o dado antigo,
 * sem apagar nem reescrever nada.
 */
export async function obterSaldoAntigoPizzas(clienteId: string): Promise<number> {
  const progresso = await obterProgressoFidelidade(clienteId);
  return progresso.progresso;
}

// ============================================================================
// LEITURA — Etapa 3 (API de saldo/progresso/extrato da Área do Cliente)
// Funções puras (não leem/escrevem Redis) para permitir testar cálculo de
// saldo/progresso sem infraestrutura, seguindo o mesmo padrão de
// `calcularSaldoDoExtrato` acima.
// ============================================================================

/**
 * Soma dos pontos "previstos" ainda informativos: só conta o "previsto" de um
 * pedido que AINDA não teve seu evento resolvido (nenhum "confirmado" ou
 * "cancelado" registrado para o mesmo pedidoId no extrato). Um pedido cujo
 * "previsto" já virou "confirmado" ou "cancelado" não deve contar aqui de
 * novo — o valor já está refletido no saldo confirmado (ou foi descartado).
 * Nunca soma ao saldo confirmado — é só a estimativa "isto ainda pode virar
 * saldo".
 */
export function calcularPontosPrevistos(movimentos: MovimentoPontos[]): number {
  if (!Array.isArray(movimentos)) return 0;
  const resolvidos = new Set(
    movimentos
      .filter((m) => (m.tipo === "confirmado" || m.tipo === "cancelado") && m.pedidoId)
      .map((m) => m.pedidoId)
  );
  return movimentos
    .filter((m) => m.tipo === "previsto" && m.pedidoId && !resolvidos.has(m.pedidoId))
    .reduce((soma, m) => soma + m.pontos, 0);
}

export type ProgressoPontos = {
  pontosFaltantes: number;
  /** 0–100, sempre limitado ao intervalo (nunca ultrapassa 100 nem fica negativo). */
  progressoPercentual: number;
  metaAtingida: boolean;
};

/**
 * Progresso do saldo confirmado em relação à meta. Sem meta válida (<= 0),
 * retorna um progresso neutro (0%, não atingida) — meta é responsabilidade de
 * configuração, esta função não decide um valor padrão.
 */
export function calcularProgressoPontos(saldo: number, meta: number): ProgressoPontos {
  const saldoSeguro = Number.isFinite(saldo) && saldo > 0 ? saldo : 0;
  const metaSegura = Number.isFinite(meta) && meta > 0 ? meta : 0;
  if (metaSegura <= 0) {
    return { pontosFaltantes: 0, progressoPercentual: 0, metaAtingida: false };
  }
  const pontosFaltantes = Math.max(metaSegura - saldoSeguro, 0);
  const progressoPercentual = Math.min(100, Math.max(0, Math.floor((saldoSeguro / metaSegura) * 100)));
  return { pontosFaltantes, progressoPercentual, metaAtingida: saldoSeguro >= metaSegura };
}

/**
 * Extrato ordenado do mais recente para o mais antigo. Não muta a lista
 * recebida.
 */
export function ordenarExtratoPontosDesc(movimentos: MovimentoPontos[]): MovimentoPontos[] {
  if (!Array.isArray(movimentos)) return [];
  return [...movimentos].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
