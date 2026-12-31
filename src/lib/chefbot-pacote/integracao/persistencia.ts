// Persistência Redis do pacote ChefBot (área 12).
//
// Todas as chaves novas levam o prefixo `pacote:` — nada das chaves
// legadas (session:, manual:, pedidos, config:pizzaria) é reaproveitado
// com outro significado. Escritas em estado compartilhado (avisos,
// vagas, agendados, vocabulário) passam por mutex curto com token, pra
// duas mensagens juntas não se atropelarem (lost update).

import type { SessaoConversa } from "../mensagens-link";
import { criarSessao } from "../mensagens-link";
import type { EstadoSilencio } from "../desistencia-silencio";
import { ESTADO_SILENCIO_INICIAL, type ArmazenamentoVocabulario, type RegistroVocabulario } from "../desistencia-silencio";
import type { EstadoAvisos } from "../avisos-atendente";
import { ESTADO_VAZIO } from "../avisos-atendente";
import type { ControlesLoja } from "../loja-fechada";
import type { Candidatura, Vaga } from "../emprego/modelo";
import type { PedidoAgendado, RepositorioAgendados, EstadoAgendado } from "../agendamento";
import type { CamposComprovante, EventoComprovante } from "../comprovante";

export interface RedisPacote {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, opts?: { ex?: number; nx?: boolean }): Promise<unknown>;
  del(key: string): Promise<unknown>;
  incr?(key: string): Promise<number>;
  expire?(key: string, segundos: number): Promise<unknown>;
  rpush?(key: string, ...values: unknown[]): Promise<number>;
  lrange?(key: string, start: number, stop: number): Promise<unknown[]>;
  ltrim?(key: string, start: number, stop: number): Promise<unknown>;
  sadd?(key: string, ...members: string[]): Promise<number>;
  smembers?(key: string): Promise<string[]>;
  srem?(key: string, ...members: string[]): Promise<number>;
}

export const CHAVES = {
  sessao: (phone: string) => `pacote:sessao:${phone}`,
  codigo: (codigo: string) => `pacote:codigo:${codigo}`,
  silencio: (phone: string) => `pacote:silencio:${phone}`,
  silencioIndice: "pacote:silencio:indice",
  avisos: "pacote:avisos",
  controlesLoja: "pacote:controles-loja",
  demoraContador: (phone: string) => `pacote:demora:${phone}`,
  candidatoMapa: (phone: string) => `pacote:mapa-candidato:${phone}`,
  fechadoAvisado: (phone: string) => `pacote:fechado-avisado:${phone}`,
  audioEstado: (phone: string) => `pacote:audio:${phone}`,
  audioCache: (chave: string) => `pacote:audio-cache:${chave}`,
  vocabulario: "pacote:vocabulario-desistencia",
  vagas: "pacote:emprego:vagas",
  candidaturas: "pacote:emprego:candidaturas",
  agendados: "pacote:agendados",
  comprovanteCache: (hash: string) => `pacote:comprovante-cache:v2:${hash}`,
  comprovanteCodigo: (codigo: string) => `pacote:comprovante-codigo:${codigo}`,
  comprovanteTentativas: (pedidoId: string) => `pacote:comprovante-tentativas:${pedidoId}`,
  comprovanteConfirmado: (pedidoId: string) => `pacote:comprovante-confirmado:${pedidoId}`,
  comprovanteEventos: "pacote:comprovante-eventos",
  rajada: (phone: string) => `pacote:rajada:${phone}`,
  rajadaClaim: (phone: string, inicioMs: number) => `pacote:rajada-claim:${phone}:${inicioMs}`,
  localizacaoAoVivo: (phone: string) => `pacote:localizacao-ao-vivo:${phone}`,
} as const;

const TTL_SESSAO_SEG = 7 * 24 * 3600;
const TTL_CODIGO_SEG = 3600;

/** Mutex curto (SET NX + token). Sem conseguir, roda mesmo assim após
 *  algumas tentativas — aviso perdido é pior que corrida rara. */
export async function comMutex<T>(
  redis: RedisPacote,
  nome: string,
  fn: () => Promise<T>,
): Promise<T> {
  const chave = `pacote:mutex:${nome}`;
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let pegou = false;
  for (let i = 0; i < 20 && !pegou; i++) {
    pegou = Boolean(await redis.set(chave, token, { ex: 10, nx: true }));
    if (!pegou) await new Promise((r) => setTimeout(r, 50));
  }
  try {
    return await fn();
  } finally {
    if (pegou) {
      const atual = await redis.get<string>(chave).catch(() => null);
      if (atual === token) await redis.del(chave).catch(() => {});
    }
  }
}

export async function lerSessao(redis: RedisPacote, phone: string): Promise<SessaoConversa> {
  const salva = await redis.get<SessaoConversa>(CHAVES.sessao(phone));
  return salva && salva.numero ? { ...criarSessao(phone), ...salva } : criarSessao(phone);
}

export async function gravarSessao(redis: RedisPacote, sessao: SessaoConversa): Promise<void> {
  await redis.set(CHAVES.sessao(sessao.numero), sessao, { ex: TTL_SESSAO_SEG });
  // Índice código irmão -> dono (abertura do cardápio / pedido com ?c=).
  for (const c of sessao.codigos) {
    if (c.vivo) await redis.set(CHAVES.codigo(c.codigo), sessao.numero, { ex: TTL_CODIGO_SEG });
    else await redis.del(CHAVES.codigo(c.codigo)).catch(() => {});
  }
}

export async function donoDoCodigo(redis: RedisPacote, codigo: string): Promise<string | null> {
  return redis.get<string>(CHAVES.codigo(codigo));
}

export async function lerSilencio(redis: RedisPacote, phone: string): Promise<EstadoSilencio> {
  return (await redis.get<EstadoSilencio>(CHAVES.silencio(phone))) ?? { ...ESTADO_SILENCIO_INICIAL };
}

export async function gravarSilencio(
  redis: RedisPacote,
  phone: string,
  estado: EstadoSilencio,
): Promise<void> {
  if (!estado.conversaAtiva) {
    await redis.del(CHAVES.silencio(phone));
    await redis.srem?.(CHAVES.silencioIndice, phone).catch(() => {});
    return;
  }
  await redis.set(CHAVES.silencio(phone), estado, { ex: 3600 });
  await redis.sadd?.(CHAVES.silencioIndice, phone).catch(() => {});
}

export async function telefonesComSilencio(redis: RedisPacote): Promise<string[]> {
  return (await redis.smembers?.(CHAVES.silencioIndice).catch(() => [])) ?? [];
}

export const CONTROLES_VAZIOS: ControlesLoja = {
  fecharAgora: { ativo: false },
  excecoes: [],
  bloqueados: [],
};

export async function lerControlesLoja(redis: RedisPacote): Promise<ControlesLoja> {
  const salvo = await redis.get<ControlesLoja>(CHAVES.controlesLoja);
  return salvo ? { ...CONTROLES_VAZIOS, ...salvo } : { ...CONTROLES_VAZIOS };
}

export async function gravarControlesLoja(
  redis: RedisPacote,
  controles: ControlesLoja,
): Promise<void> {
  await redis.set(CHAVES.controlesLoja, controles);
}

export async function lerAvisos(redis: RedisPacote): Promise<EstadoAvisos> {
  return (await redis.get<EstadoAvisos>(CHAVES.avisos)) ?? { ...ESTADO_VAZIO, avisos: [] };
}

/** Lê-muda-grava avisos sob mutex (estado inteiro, incl. idsResolvidos). */
export async function mutarAvisos(
  redis: RedisPacote,
  fn: (estado: EstadoAvisos) => EstadoAvisos,
): Promise<EstadoAvisos> {
  return comMutex(redis, "avisos", async () => {
    const novo = fn(await lerAvisos(redis));
    await redis.set(CHAVES.avisos, novo);
    return novo;
  });
}

export async function lerContadorDemora(redis: RedisPacote, phone: string): Promise<number> {
  return (await redis.get<number>(CHAVES.demoraContador(phone))) ?? 0;
}

export async function contarPerguntaDemora(redis: RedisPacote, phone: string): Promise<void> {
  const chave = CHAVES.demoraContador(phone);
  if (redis.incr) {
    const total = await redis.incr(chave);
    if (total === 1) await redis.expire?.(chave, 1800);
  } else {
    await redis.set(chave, ((await redis.get<number>(chave)) ?? 0) + 1, { ex: 1800 });
  }
}

export async function zerarContadorDemora(redis: RedisPacote, phone: string): Promise<void> {
  await redis.del(CHAVES.demoraContador(phone)).catch(() => {});
}

export interface EstadoAudioConversa {
  naoEntendeuSeguidos: number;
  ultimoStatusEmMs: number | null;
  ultimoAvisoPainelEmMs: number | null;
}

export async function lerEstadoAudio(
  redis: RedisPacote,
  phone: string,
): Promise<EstadoAudioConversa> {
  return (
    (await redis.get<EstadoAudioConversa>(CHAVES.audioEstado(phone))) ?? {
      naoEntendeuSeguidos: 0,
      ultimoStatusEmMs: null,
      ultimoAvisoPainelEmMs: null,
    }
  );
}

export async function gravarEstadoAudio(
  redis: RedisPacote,
  phone: string,
  estado: EstadoAudioConversa,
): Promise<void> {
  await redis.set(CHAVES.audioEstado(phone), estado, { ex: 7200 });
}

/** Vocabulário aprendido (área 2) sobre Redis, com mutex por escrita. */
export function armazenamentoVocabularioRedis(redis: RedisPacote): ArmazenamentoVocabulario {
  const lerTodos = async (): Promise<RegistroVocabulario[]> =>
    (await redis.get<RegistroVocabulario[]>(CHAVES.vocabulario)) ?? [];
  return {
    async obter(frase) {
      return (await lerTodos()).find((r) => r.frase === frase) ?? null;
    },
    async salvar(registro) {
      await comMutex(redis, "vocabulario", async () => {
        const todos = await lerTodos();
        const i = todos.findIndex((r) => r.frase === registro.frase);
        if (i >= 0) todos[i] = registro;
        else todos.push(registro);
        await redis.set(CHAVES.vocabulario, todos);
      });
    },
    listar: lerTodos,
  };
}

// ---- Emprego ------------------------------------------------------------

export async function lerVagas(redis: RedisPacote): Promise<Vaga[]> {
  return (await redis.get<Vaga[]>(CHAVES.vagas)) ?? [];
}
export async function lerCandidaturas(redis: RedisPacote): Promise<Candidatura[]> {
  return (await redis.get<Candidatura[]>(CHAVES.candidaturas)) ?? [];
}
export async function mutarVagas(
  redis: RedisPacote,
  fn: (vagas: Vaga[]) => Vaga[],
): Promise<Vaga[]> {
  return comMutex(redis, "emprego-vagas", async () => {
    const novo = fn(await lerVagas(redis));
    await redis.set(CHAVES.vagas, novo);
    return novo;
  });
}
export async function mutarCandidaturas(
  redis: RedisPacote,
  fn: (candidaturas: Candidatura[]) => Candidatura[],
): Promise<Candidatura[]> {
  return comMutex(redis, "emprego-candidaturas", async () => {
    const novo = fn(await lerCandidaturas(redis));
    await redis.set(CHAVES.candidaturas, novo);
    return novo;
  });
}

// ---- Agendamento --------------------------------------------------------

export function repositorioAgendadosRedis<TPayload = unknown>(
  redis: RedisPacote,
): RepositorioAgendados<TPayload> {
  const lerTodos = async (): Promise<PedidoAgendado<TPayload>[]> =>
    (await redis.get<PedidoAgendado<TPayload>[]>(CHAVES.agendados)) ?? [];
  const gravarTodos = async (lista: PedidoAgendado<TPayload>[]) =>
    redis.set(CHAVES.agendados, lista);
  return {
    async salvar(pedido) {
      return comMutex(redis, "agendados", async () => {
        const todos = await lerTodos();
        if (todos.some((p) => p.id === pedido.id)) return false;
        await gravarTodos([...todos, pedido]);
        return true;
      });
    },
    async buscar(id) {
      return (await lerTodos()).find((p) => p.id === id) ?? null;
    },
    async listarPendentesAte(limiteISO) {
      return (await lerTodos())
        .filter((p) => p.estado === "agendado" && p.agendadoParaISO <= limiteISO)
        .sort((a, b) => a.agendadoParaISO.localeCompare(b.agendadoParaISO));
    },
    async listarDisparandoAte(reivindicadoAteISO) {
      return (await lerTodos()).filter(
        (p) =>
          p.estado === "disparando" &&
          (!p.reivindicadoEmISO || p.reivindicadoEmISO <= reivindicadoAteISO),
      );
    },
    async trocarEstado(id, esperado: EstadoAgendado, mudanca, reivindicacaoEsperada) {
      return comMutex(redis, "agendados", async () => {
        const todos = await lerTodos();
        const i = todos.findIndex((p) => p.id === id);
        if (i < 0) return null;
        const atual = todos[i];
        if (atual.estado !== esperado) return null;
        if (reivindicacaoEsperada && atual.reivindicacao !== reivindicacaoEsperada) return null;
        const novo = { ...atual, ...mudanca };
        todos[i] = novo;
        await gravarTodos(todos);
        return novo;
      });
    },
  };
}

// ---- Comprovante (portas atômicas da área 4) ----------------------------

export const comprovanteRedis = {
  async cacheLer(redis: RedisPacote, hash: string): Promise<CamposComprovante | null> {
    return redis.get<CamposComprovante>(CHAVES.comprovanteCache(hash));
  },
  async cacheGravar(redis: RedisPacote, hash: string, campos: CamposComprovante): Promise<void> {
    // Só campos lidos do arquivo (o fluxo garante); TTL igual ao dedup atual.
    await redis.set(CHAVES.comprovanteCache(hash), campos, { ex: 30 * 24 * 3600 });
  },
  /** SET NX: devolve o pedido dono do código (ele mesmo se acabou de gravar). */
  async gravarCodigoUsado(
    redis: RedisPacote,
    codigoNormalizado: string,
    pedidoId: string,
  ): Promise<string> {
    const chave = CHAVES.comprovanteCodigo(codigoNormalizado);
    const gravou = await redis.set(chave, pedidoId, { ex: 30 * 24 * 3600, nx: true });
    if (gravou) return pedidoId;
    return (await redis.get<string>(chave)) ?? pedidoId;
  },
  /** INCR atômico: devolve o total já incrementado (reauditoria D). */
  async registrarTentativa(redis: RedisPacote, pedidoId: string): Promise<number> {
    const chave = CHAVES.comprovanteTentativas(pedidoId);
    if (redis.incr) {
      const total = await redis.incr(chave);
      if (total === 1) await redis.expire?.(chave, 24 * 3600);
      return total;
    }
    const total = ((await redis.get<number>(chave)) ?? 0) + 1;
    await redis.set(chave, total, { ex: 24 * 3600 });
    return total;
  },
  /** Primeiro que confirmar ganha (MP × atendente × comprovante). */
  async tentarConfirmar(redis: RedisPacote, pedidoId: string, origem: string): Promise<boolean> {
    return Boolean(
      await redis.set(CHAVES.comprovanteConfirmado(pedidoId), origem, {
        ex: 30 * 24 * 3600,
        nx: true,
      }),
    );
  },
  async registrarEvento(redis: RedisPacote, evento: EventoComprovante): Promise<void> {
    if (redis.rpush) {
      await redis.rpush(CHAVES.comprovanteEventos, JSON.stringify(evento));
      await redis.ltrim?.(CHAVES.comprovanteEventos, -2000, -1);
      await redis.expire?.(CHAVES.comprovanteEventos, 7 * 24 * 3600);
    }
  },
  async lerEventos(redis: RedisPacote): Promise<EventoComprovante[]> {
    if (!redis.lrange) return [];
    const brutos = await redis.lrange(CHAVES.comprovanteEventos, 0, -1);
    return brutos
      .map((b) => {
        try {
          return typeof b === "string" ? (JSON.parse(b) as EventoComprovante) : (b as EventoComprovante);
        } catch {
          return null;
        }
      })
      .filter((e): e is EventoComprovante => e !== null);
  },
};
