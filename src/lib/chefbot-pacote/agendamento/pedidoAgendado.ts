// Pedido agendado guardado + disparo na hora certa pra cozinha.
//
// Como funciona (desenho pra integração, área 12):
// - O checkout cria o pedido com criarAgendamento() (estado "agendado", NÃO
//   entra na cozinha ainda, não aparece como pedido novo). O payload é o
//   mesmo corpo que hoje vai pra criação do pedido normal. Criar de novo o
//   MESMO id (retry do checkout) NÃO sobrescreve nada — nem depois de
//   disparado — pra nunca disparar duplicado.
// - Um agendador (cron/intervalo na integração) chama dispararVencidos()
//   de tempos em tempos. Na hora certa, o despachante cria o pedido normal
//   (status "novo") e o agendamento vira "disparado".
// - Idempotente: o disparo primeiro REIVINDICA o agendamento
//   (agendado -> disparando, com token + hora da reivindicação). Rodar duas
//   vezes, ou dois agendadores ao mesmo tempo, não duplica. Se o
//   despachante falhar, volta pra "agendado" e tenta de novo na próxima
//   rodada — e a chave de idempotência vai junto pro despachante
//   deduplicar na criação do pedido (caso a cozinha tenha criado e a
//   resposta se perdido).
// - LEASE (auditoria item 1): a reivindicação EXPIRA (padrão 5 min). Se o
//   processo cair depois de reivindicar e antes de concluir, a rodada
//   seguinte recupera o "disparando" vencido pra "agendado" e dispara de
//   novo com a MESMA chave de idempotência — o pedido não fica travado
//   pra sempre nem duplica na cozinha. Reivindicação sem hora gravada
//   (registro antigo) conta como vencida.
// - Um pedido com erro (ex.: podeDisparar consultando o Pix e falhando)
//   NÃO derruba a fila: cada pedido é tratado isolado e os demais seguem.
//
// PAGAMENTO (sem inventar cobrança nova): o Pix segue o fluxo que já
// existe no checkout (criação do Pix junto do pedido). Agendar NÃO cria
// segunda cobrança e o disparo NÃO cobra de novo. O que fazer se o Pix
// estiver pendente na hora de disparar é decisão do Lucas — por isso o
// disparo aceita um gancho `podeDisparar` e, sem gancho, dispara igual
// pedido normal (a cozinha vê o estado do Pix como já vê hoje).

import { epochDeISOComFuso, rotuloDataHora } from "./fuso";
import { ROTULO_TIPO, type TipoRecebimento } from "./tipos";

export type EstadoAgendado = "agendado" | "disparando" | "disparado" | "cancelado";

export type PedidoAgendado<TPayload = unknown> = {
  id: string;
  /** Hora escolhida pelo cliente (ISO UTC normalizado; exibição em America/Sao_Paulo). */
  agendadoParaISO: string;
  tipoEntrega: TipoRecebimento;
  /** Corpo do pedido normal, guardado como veio do checkout. */
  payload: TPayload;
  estado: EstadoAgendado;
  criadoEmISO: string;
  disparadoEmISO?: string;
  /** Id do pedido normal criado na cozinha ao disparar. */
  pedidoCozinhaId?: string;
  canceladoEmISO?: string;
  /** Token da reivindicação em andamento (anti-duplicação). */
  reivindicacao?: string;
  /** Hora da reivindicação (lease): vencida, outro processo recupera. */
  reivindicadoEmISO?: string;
};

/** Chave estável pra deduplicar a criação do pedido na cozinha. */
export function chaveIdempotencia(id: string): string {
  return `agendamento:${id}`;
}

/** Lease padrão da reivindicação de disparo, em minutos. */
export const LEASE_DISPARO_MIN_PADRAO = 5;

/**
 * Normaliza um ISO de entrada pra ISO UTC. Exige fuso explícito (Z ou
 * offset) e data real (reauditoria item C): sem fuso retorna null — em
 * processo UTC, "19:30" sem fuso gravava 19:30Z = 16:30 da loja e
 * disparava 3h antes; dia inexistente (30/02) também é null, nunca
 * deslocado em silêncio pra outro dia.
 */
export function normalizarISO(iso: string): string | null {
  const epoch = epochDeISOComFuso(iso);
  return epoch === null ? null : new Date(epoch).toISOString();
}

/** Reivindicação vencida? Sem hora gravada (registro antigo) = vencida. */
function reivindicacaoVencida(
  pedido: PedidoAgendado,
  agoraEpoch: number,
  leaseMin: number,
): boolean {
  const em = pedido.reivindicadoEmISO
    ? epochDeISOComFuso(pedido.reivindicadoEmISO)
    : null;
  if (em === null) return true;
  return em <= agoraEpoch - leaseMin * 60000;
}

/**
 * Repositório dos agendados. Na integração: Redis (mesma fonte dos
 * pedidos), com reivindicação atômica. Aqui vai a versão em memória,
 * pra testes e pra provar o comportamento.
 *
 * Contrato que a versão Redis PRECISA cumprir igual:
 * - salvar: insere SÓ se o id ainda não existe (SET NX / transação);
 *   nunca sobrescreve. Retorna false se o id já existia.
 * - trocarEstado: compare-and-swap atômico em estado (+ token da
 *   reivindicação, quando informado) — Lua ou WATCH/MULTI.
 * - listarPendentesAte / listarDisparandoAte: comparar INSTANTE, não
 *   string (ISO com offset ordena errado como texto).
 */
export interface RepositorioAgendados<TPayload = unknown> {
  /**
   * Insere um agendamento novo. Se o id já existe, NÃO mexe em nada e
   * retorna false (retry do checkout não ressuscita pedido disparado).
   * Normaliza agendadoParaISO/criadoEmISO pra ISO UTC; ISO inválido lança.
   */
  salvar(pedido: PedidoAgendado<TPayload>): Promise<boolean>;
  buscar(id: string): Promise<PedidoAgendado<TPayload> | null>;
  /** Pendentes (estado "agendado") com hora <= limiteISO, em ordem. */
  listarPendentesAte(limiteISO: string): Promise<PedidoAgendado<TPayload>[]>;
  /**
   * Em "disparando" com reivindicação vencida até o limite (lease), ou
   * sem hora de reivindicação gravada — candidatos a recuperação.
   */
  listarDisparandoAte(
    reivindicadoAteISO: string,
  ): Promise<PedidoAgendado<TPayload>[]>;
  /**
   * Troca o estado só se ele ainda for `esperado` (compare-and-swap) e,
   * se `reivindicacaoEsperada` vier, só se o token ainda for esse.
   * É isso que impede disparo duplicado com agendadores concorrentes e
   * que um processo atrasado pise na recuperação de outro.
   * Retorna o pedido atualizado, ou null se outro processo ganhou.
   */
  trocarEstado(
    id: string,
    esperado: EstadoAgendado,
    mudanca: Partial<PedidoAgendado<TPayload>>,
    reivindicacaoEsperada?: string,
  ): Promise<PedidoAgendado<TPayload> | null>;
}

export class RepositorioAgendadosMemoria<TPayload = unknown>
  implements RepositorioAgendados<TPayload>
{
  private pedidos = new Map<string, PedidoAgendado<TPayload>>();

  async salvar(pedido: PedidoAgendado<TPayload>): Promise<boolean> {
    const agendadoParaISO = normalizarISO(pedido.agendadoParaISO);
    const criadoEmISO = normalizarISO(pedido.criadoEmISO);
    if (!agendadoParaISO || !criadoEmISO) {
      throw new Error(
        `Agendamento ${pedido.id}: agendadoParaISO/criadoEmISO inválido.`,
      );
    }
    if (this.pedidos.has(pedido.id)) return false;
    this.pedidos.set(pedido.id, { ...pedido, agendadoParaISO, criadoEmISO });
    return true;
  }

  async buscar(id: string): Promise<PedidoAgendado<TPayload> | null> {
    const p = this.pedidos.get(id);
    return p ? { ...p } : null;
  }

  async listarPendentesAte(limiteISO: string): Promise<PedidoAgendado<TPayload>[]> {
    const limite = Date.parse(limiteISO);
    return [...this.pedidos.values()]
      .filter(
        (p) => p.estado === "agendado" && Date.parse(p.agendadoParaISO) <= limite,
      )
      .sort((a, b) => Date.parse(a.agendadoParaISO) - Date.parse(b.agendadoParaISO))
      .map((p) => ({ ...p }));
  }

  async listarDisparandoAte(
    reivindicadoAteISO: string,
  ): Promise<PedidoAgendado<TPayload>[]> {
    const limite = Date.parse(reivindicadoAteISO);
    return [...this.pedidos.values()]
      .filter((p) => {
        if (p.estado !== "disparando") return false;
        const em = p.reivindicadoEmISO
          ? epochDeISOComFuso(p.reivindicadoEmISO)
          : null;
        return em === null || em <= limite;
      })
      .sort((a, b) => Date.parse(a.agendadoParaISO) - Date.parse(b.agendadoParaISO))
      .map((p) => ({ ...p }));
  }

  async trocarEstado(
    id: string,
    esperado: EstadoAgendado,
    mudanca: Partial<PedidoAgendado<TPayload>>,
    reivindicacaoEsperada?: string,
  ): Promise<PedidoAgendado<TPayload> | null> {
    const atual = this.pedidos.get(id);
    if (!atual || atual.estado !== esperado) return null;
    if (
      reivindicacaoEsperada !== undefined &&
      atual.reivindicacao !== reivindicacaoEsperada
    ) {
      return null;
    }
    const atualizado = { ...atual, ...mudanca };
    // Hora remarcada nunca entra sem fuso/offset no registro (item C):
    // inválida lança, igual ao salvar — nunca grava deslocada.
    if (mudanca.agendadoParaISO) {
      const normalizado = normalizarISO(mudanca.agendadoParaISO);
      if (!normalizado) {
        throw new Error(
          `Agendamento ${id}: agendadoParaISO inválido (exige fuso explícito e data real).`,
        );
      }
      atualizado.agendadoParaISO = normalizado;
    }
    this.pedidos.set(id, atualizado);
    return { ...atualizado };
  }
}

export type ResultadoCriacao<TPayload = unknown> =
  | { ok: true; pedido: PedidoAgendado<TPayload> }
  | {
      ok: false;
      erro: "id_ja_existe" | "horario_invalido" | "id_invalido";
      /** O registro que já existia (quando erro = id_ja_existe). */
      existente?: PedidoAgendado<TPayload>;
    };

/**
 * Porta de entrada do checkout: cria o agendamento já no estado certo,
 * com a hora normalizada pra ISO UTC. Mesmo id de novo (retry) devolve
 * id_ja_existe com o registro atual e NÃO altera nada — mesmo que ele já
 * tenha disparado ou sido cancelado.
 */
export async function criarAgendamento<TPayload = unknown>(
  repositorio: RepositorioAgendados<TPayload>,
  entrada: {
    id: string;
    agendadoParaISO: string;
    tipoEntrega: TipoRecebimento;
    payload: TPayload;
    criadoEmISO: string;
  },
): Promise<ResultadoCriacao<TPayload>> {
  if (!entrada.id?.trim()) return { ok: false, erro: "id_invalido" };
  const agendadoParaISO = normalizarISO(entrada.agendadoParaISO);
  const criadoEmISO = normalizarISO(entrada.criadoEmISO);
  if (!agendadoParaISO || !criadoEmISO) {
    return { ok: false, erro: "horario_invalido" };
  }
  const pedido: PedidoAgendado<TPayload> = {
    id: entrada.id,
    agendadoParaISO,
    tipoEntrega: entrada.tipoEntrega,
    payload: entrada.payload,
    estado: "agendado",
    criadoEmISO,
  };
  const inseriu = await repositorio.salvar(pedido);
  if (!inseriu) {
    const existente = (await repositorio.buscar(entrada.id)) ?? undefined;
    return { ok: false, erro: "id_ja_existe", existente };
  }
  return { ok: true, pedido };
}

/** Cria o pedido normal na cozinha (integração: mesmo caminho do checkout). */
export interface DespachanteCozinha<TPayload = unknown> {
  enviarParaCozinha(
    pedido: PedidoAgendado<TPayload>,
    chaveIdempotencia: string,
  ): Promise<{ pedidoCozinhaId: string }>;
}

export type ResultadoDisparo =
  | { id: string; resultado: "disparado"; pedidoCozinhaId: string }
  | { id: string; resultado: "ja_disparado_ou_reivindicado" }
  | { id: string; resultado: "segurado"; motivo: string }
  | { id: string; resultado: "falhou"; erro: string }
  | {
      id: string;
      /**
       * A cozinha RECEBEU (despachante respondeu), mas gravar "disparado"
       * falhou/perdeu a corrida. A recuperação por lease vai redisparar
       * com a mesma chave de idempotência (cozinha deduplica) — a
       * integração deve registrar/alertar, nunca tratar como "não foi".
       */
      resultado: "disparado_mas_nao_confirmado";
      pedidoCozinhaId: string;
      erro: string;
    };

export type OpcoesDisparo<TPayload = unknown> = {
  repositorio: RepositorioAgendados<TPayload>;
  despachante: DespachanteCozinha<TPayload>;
  agoraISO: string;
  /**
   * Minutos antes da hora escolhida pra entrar na cozinha (preparo).
   * Padrão 0 = entra exatamente na hora escolhida. Se o Lucas quiser que
   * a hora escolhida seja a de RECEBER (e não a de entrar na cozinha),
   * é aqui que se ajusta — decisão dele, não inventada.
   */
  antecedenciaCozinhaMin?: number;
  /**
   * Gancho de decisão (ex.: Pix pendente na hora). Retornar motivo segura
   * o disparo sem cancelar; null libera. Pode ser assíncrono (consultar o
   * Pix). Se LANÇAR exceção, só esse pedido falha — a fila segue.
   * Sem gancho, libera sempre.
   */
  podeDisparar?: (
    pedido: PedidoAgendado<TPayload>,
  ) => string | null | Promise<string | null>;
  /**
   * Lease da reivindicação, em minutos (padrão 5). "Disparando" mais
   * velho que isso é recuperado pra fila (processo caiu no meio).
   * Precisa ser maior que o tempo máximo real do despachante.
   */
  leaseDisparoMin?: number;
  /**
   * Chamado quando a recuperação de "disparando" travados falha (ex.:
   * listarDisparandoAte lançando na integração). A falha é registrada
   * aqui e NÃO bloqueia o disparo dos pendentes normais (reauditoria
   * item B); a próxima rodada tenta recuperar de novo.
   */
  aoFalharRecuperacao?: (erro: unknown) => void;
  gerarToken?: () => string;
};

/**
 * Recupera "disparando" com lease vencido de volta pra "agendado".
 * Só troca se estado E token ainda forem os mesmos (ninguém pisou).
 * Retorna os ids recuperados.
 */
export async function recuperarDisparosTravados<TPayload = unknown>(
  repositorio: RepositorioAgendados<TPayload>,
  agoraISO: string,
  leaseDisparoMin: number = LEASE_DISPARO_MIN_PADRAO,
): Promise<string[]> {
  const agora = epochDeISOComFuso(agoraISO);
  if (agora === null) {
    throw new Error(`recuperarDisparosTravados: agoraISO inválido: ${agoraISO}`);
  }
  const limite = new Date(agora - leaseDisparoMin * 60000).toISOString();
  const travados = await repositorio.listarDisparandoAte(limite);
  const recuperados: string[] = [];
  for (const travado of travados) {
    try {
      const voltou = await repositorio.trocarEstado(
        travado.id,
        "disparando",
        { estado: "agendado", reivindicacao: undefined, reivindicadoEmISO: undefined },
        travado.reivindicacao,
      );
      if (voltou) recuperados.push(travado.id);
    } catch {
      // Um registro com erro não impede recuperar os outros; a próxima
      // rodada tenta de novo (o lease continua vencido).
    }
  }
  return recuperados;
}

/** Dispara todos os agendados vencidos. Seguro rodar repetido/concorrente. */
export async function dispararVencidos<TPayload = unknown>(
  opcoes: OpcoesDisparo<TPayload>,
): Promise<ResultadoDisparo[]> {
  const agoraEpoch = epochDeISOComFuso(opcoes.agoraISO);
  if (agoraEpoch === null) {
    throw new Error(`dispararVencidos: agoraISO inválido: ${opcoes.agoraISO}`);
  }
  const leaseMin = opcoes.leaseDisparoMin ?? LEASE_DISPARO_MIN_PADRAO;

  // 1) Recupera quem travou em "disparando" (crash depois de reivindicar).
  //    Eles voltam pra fila e disparam nesta mesma rodada, com a mesma
  //    chave de idempotência. A recuperação é o caminho raro: se ela
  //    falhar (reauditoria item B), registra e segue pros pendentes —
  //    nunca vira ponto único de falha do disparo normal.
  try {
    await recuperarDisparosTravados(opcoes.repositorio, opcoes.agoraISO, leaseMin);
  } catch (err) {
    try {
      opcoes.aoFalharRecuperacao?.(err);
    } catch {
      // Nem o registro da falha pode derrubar a fila.
    }
  }

  const antecedencia = (opcoes.antecedenciaCozinhaMin ?? 0) * 60000;
  const limite = new Date(agoraEpoch + antecedencia).toISOString();
  const pendentes = await opcoes.repositorio.listarPendentesAte(limite);
  const resultados: ResultadoDisparo[] = [];

  for (const pendente of pendentes) {
    // Cada pedido isolado: exceção num (podeDisparar, reivindicação,
    // despachante, gravação) vira resultado dele e NÃO derruba a fila.
    try {
      const motivo = (await opcoes.podeDisparar?.(pendente)) ?? null;
      if (motivo) {
        resultados.push({ id: pendente.id, resultado: "segurado", motivo });
        continue;
      }

      const token = opcoes.gerarToken?.() ?? `${Date.now()}-${Math.random()}`;
      const reivindicado = await opcoes.repositorio.trocarEstado(
        pendente.id,
        "agendado",
        {
          estado: "disparando",
          reivindicacao: token,
          reivindicadoEmISO: new Date(agoraEpoch).toISOString(),
        },
      );
      if (!reivindicado) {
        resultados.push({ id: pendente.id, resultado: "ja_disparado_ou_reivindicado" });
        continue;
      }

      let pedidoCozinhaId: string;
      try {
        ({ pedidoCozinhaId } = await opcoes.despachante.enviarParaCozinha(
          reivindicado,
          chaveIdempotencia(pendente.id),
        ));
      } catch (err) {
        // Volta pra fila: próxima rodada tenta de novo, com a MESMA chave
        // de idempotência (se a cozinha criou e a resposta se perdeu,
        // deduplica). Se até o rollback falhar, o lease recupera depois.
        let rollback = "";
        try {
          const voltou = await opcoes.repositorio.trocarEstado(
            pendente.id,
            "disparando",
            { estado: "agendado", reivindicacao: undefined, reivindicadoEmISO: undefined },
            token,
          );
          if (!voltou) rollback = " (rollback não confirmado; lease recupera)";
        } catch {
          rollback = " (rollback falhou; lease recupera)";
        }
        resultados.push({
          id: pendente.id,
          resultado: "falhou",
          erro: `${err instanceof Error ? err.message : String(err)}${rollback}`,
        });
        continue;
      }

      // Cozinha recebeu. Gravar "disparado" conferindo o token: se falhar
      // ou perder a corrida, NÃO dizer que está tudo certo — sinalizar
      // pra integração registrar; o lease redispara com a mesma chave.
      try {
        const confirmado = await opcoes.repositorio.trocarEstado(
          pendente.id,
          "disparando",
          {
            estado: "disparado",
            disparadoEmISO: new Date(agoraEpoch).toISOString(),
            pedidoCozinhaId,
            reivindicacao: undefined,
            reivindicadoEmISO: undefined,
          },
          token,
        );
        if (!confirmado) {
          resultados.push({
            id: pendente.id,
            resultado: "disparado_mas_nao_confirmado",
            pedidoCozinhaId,
            erro: "gravar 'disparado' perdeu a corrida (estado/token mudou)",
          });
          continue;
        }
      } catch (err) {
        resultados.push({
          id: pendente.id,
          resultado: "disparado_mas_nao_confirmado",
          pedidoCozinhaId,
          erro: err instanceof Error ? err.message : String(err),
        });
        continue;
      }
      resultados.push({ id: pendente.id, resultado: "disparado", pedidoCozinhaId });
    } catch (err) {
      resultados.push({
        id: pendente.id,
        resultado: "falhou",
        erro: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return resultados;
}

/**
 * GANCHO ÁREA 5 (pedir atendente/mudar/cancelar): quando o cliente pede
 * pra cancelar/mudar e o pedido JÁ entrou na cozinha, quem decide é a
 * atendente pelo fluxo da área 5 — aqui só sinalizamos.
 */
export type AvisoArea5 = {
  id: string;
  acao: "cancelar" | "remarcar";
  motivo: "ja_na_cozinha";
};

export type ResultadoCancelamento =
  | { ok: true }
  | { ok: false; erro: "nao_encontrado" | "ja_cancelado" | "ja_na_cozinha"; avisoArea5?: AvisoArea5 };

/**
 * Se está em "disparando" com lease vencido, o disparo morreu no meio:
 * recupera pra "agendado" (conferindo o token) pra cancelar/remarcar
 * valerem de verdade, em vez de mentir "já na cozinha".
 * Retorna o pedido recuperado, ou null se não recuperou.
 */
async function recuperarSeLeaseVencido<TPayload>(
  repositorio: RepositorioAgendados<TPayload>,
  atual: PedidoAgendado<TPayload>,
  agoraEpoch: number,
  leaseDisparoMin: number,
): Promise<PedidoAgendado<TPayload> | null> {
  if (atual.estado !== "disparando") return null;
  if (!reivindicacaoVencida(atual, agoraEpoch, leaseDisparoMin)) {
    return null;
  }
  try {
    return await repositorio.trocarEstado(
      atual.id,
      "disparando",
      { estado: "agendado", reivindicacao: undefined, reivindicadoEmISO: undefined },
      atual.reivindicacao,
    );
  } catch {
    return null;
  }
}

/**
 * Cancela antes de disparar. Depois que entrou na cozinha, não cancela aqui.
 * Atenção ao lease: cancelar um "disparando" vencido assume que o processo
 * morreu. Se ele só estava lento além do lease, a cozinha ainda pode
 * receber — por isso o lease precisa ser maior que o despachante real, e
 * um "disparado_mas_nao_confirmado" depois de cancelado exige aviso à
 * atendente na integração (área 5).
 */
export async function cancelarAgendamento<TPayload = unknown>(
  repositorio: RepositorioAgendados<TPayload>,
  id: string,
  agoraISO: string,
  avisarArea5?: (aviso: AvisoArea5) => void,
  leaseDisparoMin: number = LEASE_DISPARO_MIN_PADRAO,
): Promise<ResultadoCancelamento> {
  const agoraEpoch = epochDeISOComFuso(agoraISO);
  if (agoraEpoch === null) {
    throw new Error(`cancelarAgendamento: agoraISO inválido: ${agoraISO}`);
  }
  let atual = await repositorio.buscar(id);
  if (!atual) return { ok: false, erro: "nao_encontrado" };
  if (atual.estado === "cancelado") return { ok: false, erro: "ja_cancelado" };
  if (atual.estado === "disparando") {
    atual = (await recuperarSeLeaseVencido(repositorio, atual, agoraEpoch, leaseDisparoMin)) ?? atual;
  }
  if (atual.estado !== "agendado") {
    const aviso: AvisoArea5 = { id, acao: "cancelar", motivo: "ja_na_cozinha" };
    avisarArea5?.(aviso);
    return { ok: false, erro: "ja_na_cozinha", avisoArea5: aviso };
  }
  const cancelado = await repositorio.trocarEstado(id, "agendado", {
    estado: "cancelado",
    canceladoEmISO: new Date(agoraEpoch).toISOString(),
  });
  // Corrida com o disparo: se perdeu, já está a caminho da cozinha.
  if (!cancelado) {
    const aviso: AvisoArea5 = { id, acao: "cancelar", motivo: "ja_na_cozinha" };
    avisarArea5?.(aviso);
    return { ok: false, erro: "ja_na_cozinha", avisoArea5: aviso };
  }
  return { ok: true };
}

export type ResultadoRemarcacao =
  | { ok: true; agendadoParaISO: string }
  | {
      ok: false;
      erro: "nao_encontrado" | "ja_cancelado" | "ja_na_cozinha" | "horario_recusado";
      mensagem?: string;
      avisoArea5?: AvisoArea5;
    };

/**
 * Muda dia/hora antes de disparar. `validar` é a validação do calendário
 * (validarAgendamento) — remarcar passa pelas mesmas regras de agendar.
 * `agoraISO` é opcional só por compatibilidade: sem ele (ou inválido),
 * usa o relógio real — assim "disparando" com lease vencido recupera e
 * remarca de verdade no caminho padrão, sem mentir "já na cozinha"
 * (reauditoria item A). A integração deve passar `agoraISO` explícito.
 */
export async function remarcarAgendamento<TPayload = unknown>(
  repositorio: RepositorioAgendados<TPayload>,
  id: string,
  novoAgendadoParaISO: string,
  validar: (iso: string) => { ok: true } | { ok: false; mensagem: string },
  avisarArea5?: (aviso: AvisoArea5) => void,
  agoraISO?: string,
  leaseDisparoMin: number = LEASE_DISPARO_MIN_PADRAO,
): Promise<ResultadoRemarcacao> {
  const agoraEpoch =
    (agoraISO ? epochDeISOComFuso(agoraISO) : null) ?? Date.now();
  let atual = await repositorio.buscar(id);
  if (!atual) return { ok: false, erro: "nao_encontrado" };
  if (atual.estado === "cancelado") return { ok: false, erro: "ja_cancelado" };
  if (atual.estado === "disparando") {
    atual = (await recuperarSeLeaseVencido(repositorio, atual, agoraEpoch, leaseDisparoMin)) ?? atual;
  }
  if (atual.estado !== "agendado") {
    const aviso: AvisoArea5 = { id, acao: "remarcar", motivo: "ja_na_cozinha" };
    avisarArea5?.(aviso);
    return { ok: false, erro: "ja_na_cozinha", avisoArea5: aviso };
  }
  const validacao = validar(novoAgendadoParaISO);
  if (!validacao.ok) {
    return { ok: false, erro: "horario_recusado", mensagem: validacao.mensagem };
  }
  const normalizado = normalizarISO(novoAgendadoParaISO);
  if (!normalizado) {
    return { ok: false, erro: "horario_recusado", mensagem: "Escolha um dia e um horário válidos." };
  }
  const atualizado = await repositorio.trocarEstado(id, "agendado", {
    agendadoParaISO: normalizado,
  });
  if (!atualizado) {
    const aviso: AvisoArea5 = { id, acao: "remarcar", motivo: "ja_na_cozinha" };
    avisarArea5?.(aviso);
    return { ok: false, erro: "ja_na_cozinha", avisoArea5: aviso };
  }
  return { ok: true, agendadoParaISO: atualizado.agendadoParaISO };
}

/** Estado visível pro cliente/painel, em palavras simples. */
export function rotuloEstadoAgendado<TPayload = unknown>(
  pedido: PedidoAgendado<TPayload>,
): string {
  const quando = rotuloDataHora(Date.parse(pedido.agendadoParaISO));
  switch (pedido.estado) {
    case "agendado":
      return `Agendado para ${quando} · ${ROTULO_TIPO[pedido.tipoEntrega]}`;
    case "disparando":
      return `Entrando na cozinha agora · era pra ${quando}`;
    case "disparado":
      return `Entrou na cozinha · agendado para ${quando}`;
    case "cancelado":
      return `Agendamento cancelado · era pra ${quando}`;
  }
}
