// Fila de transcrição: UM áudio por vez (o worker é um só e leve).
// Dedupe POR CONVERSA na entrada, cancelamento por conversa (atendente
// respondeu), limite de tamanho, prazo por job e revalidação do estado
// antes de executar. Pura: o transcritor real é injetado.
//
// Correções da auditoria 2026-12-31 (itens 1, 4, 5 e 8):
// - Prazo estourado NÃO libera vaga nem chave enquanto o transcritor
//   abandonado continua rodando: o desfecho "prazo_estourado" sai na hora
//   para quem espera, mas o próximo job só começa (e a mesma chave só é
//   aceita de novo) quando a promessa do transcritor realmente termina.
//   Para destravar de verdade, `aoEstourarPrazo` deve matar/reiniciar o
//   worker — aí a promessa termina e a vaga libera. Sem isso, um job
//   travado segura a fila (é o preço de nunca rodar 2 ao mesmo tempo).
// - Dedupe é por conversa: o mesmo arquivo encaminhado por OUTRO cliente
//   entra e recebe o próprio desfecho; só o mesmo áudio na MESMA conversa
//   é duplicado.
// - `revalidar` roda imediatamente antes de transcrever (estado pode ter
//   mudado na espera): se não pode mais, o transcritor nem é chamado.
// - Duplicado/fila cheia devolvem `acaoReserva` — nunca perder em silêncio.
// - Prazo <= 0/NaN estoura SEM chamar o transcritor (sem gasto).
//
// Correções da reauditoria 2026-12-31 (itens D e E):
// - D: duplicado de job rodando CANCELADO ou com PRAZO ESTOURADO não é
//   "ignorar_reentrega" (o original não vai responder — desfecho já saiu
//   cancelado/prazo_estourado). O reenvio ENTRA DE NOVO na fila, atrás do
//   abandonado: transcreve quando a vaga liberar, nunca ao mesmo tempo
//   que ele e nunca em silêncio. Se a fila estiver cheia, a reserva é
//   pedir_texto_e_avisar_painel. Duplicado de job vivo continua
//   ignorar_reentrega (o original responde).
// - E: desfecho "nao_executado" carrega a decisão nova inteira
//   (revalidacao.decisao, inclusive textoCache) — a integração age por
//   ela sem re-decidir nem re-buscar cache.
//
// Menores da reauditoria 2: maxFila NaN/Infinity/<=0 volta ao padrão
// (20) em vez de fila infinita; revalidar que nunca resolve não prende
// a vaga para sempre — prazo estourado ou cancelamento durante a
// revalidação abandona o job (o transcritor nunca é chamado e a
// resolução tardia da revalidação é ignorada, sem rejeição solta).

import type { DecisaoAudio } from "./decisao";

export interface RevalidacaoJob {
  podeExecutar: boolean;
  motivo?: string;
  /**
   * Decisão nova completa (revalidarAntesDeTranscrever já devolve).
   * Quando o job é barrado, ela viaja no desfecho "nao_executado"
   * (reauditoria item E) — inclusive textoCache se barrou por cache.
   */
  decisao?: DecisaoAudio;
}

export interface JobTranscricao<T> {
  /** chave de dedupe (ver dedupe.ts); o escopo é conversaId + chave. */
  chave: string;
  /** conversa dona do job (telefone) — dedupe e cancelamento por ela. */
  conversaId: string;
  carga: T;
  enfileiradoEmMs: number;
  /**
   * Revalidação do estado atual, chamada logo antes de executar.
   * Use revalidarAntesDeTranscrever (decisao.ts) com sinais frescos.
   * Se lançar erro, o job NÃO executa (fail-closed: não gasta, não responde
   * com a atendente no comando).
   */
  revalidar?: () => RevalidacaoJob | Promise<RevalidacaoJob>;
}

/** O que a integração faz quando o job não entra — nunca silêncio. */
export type AcaoReservaFila =
  | "ignorar_reentrega" // duplicado na mesma conversa: o job original responde
  | "pedir_texto_e_avisar_painel"; // fila cheia: pede texto com link + avisa

export type ResultadoEnfileirar =
  | { aceito: true; posicao: number }
  | { aceito: false; motivo: "duplicado" | "fila_cheia"; acaoReserva: AcaoReservaFila };

export type DesfechoJob<R> =
  | { tipo: "concluido"; resultado: R }
  | { tipo: "cancelado" }
  // revalidação barrou antes de gastar; decisao = decisão nova inteira
  // (ausente só quando a própria revalidação lançou erro)
  | { tipo: "nao_executado"; motivo: string; decisao?: DecisaoAudio }
  | { tipo: "prazo_estourado" }
  | { tipo: "erro"; erro: unknown };

export interface OpcoesFila<T> {
  maxFila: number;
  /** prazo do job em execução; Infinity = sem prazo; <=0/NaN = estoura sem chamar. */
  prazoPorJobMs: number;
  /**
   * Chamado uma vez quando o prazo estoura com o job ainda rodando.
   * A integração deve matar/reiniciar o worker aqui: só quando a promessa
   * do transcritor termina é que a vaga e a chave liberam.
   */
  aoEstourarPrazo?: (job: JobTranscricao<T>) => void;
}

interface JobInterno<T, R> extends JobTranscricao<T> {
  resolverUmaVez: (desfecho: DesfechoJob<R>) => void;
  cancelado: boolean;
  /** acorda quem espera a revalidação quando o job é cancelado rodando. */
  avisarCancelamento: (() => void) | null;
  /**
   * Desfecho já saiu SEM resposta ao cliente (cancelado rodando ou
   * prazo estourado) mas a vaga/chave ainda estão ocupadas até o
   * transcritor terminar. Reenvio da mesma chave nesse estado entra
   * de novo (item D) em vez de ser ignorado em silêncio.
   */
  mortoSemResposta: boolean;
}

export class FilaTranscricao<T, R> {
  private fila: JobInterno<T, R>[] = [];
  private atual: JobInterno<T, R> | null = null;
  /**
   * Chaves ativas JÁ escopadas por conversa: `${conversaId}\0${chave}`
   * -> job dono da chave. No reenvio após cancelamento/prazo (item D)
   * o job novo assume a chave; o abandonado, ao liberar, só apaga a
   * chave se ela ainda for dele.
   */
  private chavesAtivas = new Map<string, JobInterno<T, R>>();

  private readonly maxFila: number;

  constructor(
    private transcrever: (job: JobTranscricao<T>) => Promise<R>,
    private opcoes: OpcoesFila<T>,
  ) {
    // maxFila inválido (NaN/Infinity/<=0 via config/cast) = padrão 20,
    // nunca fila infinita aceitando tudo.
    const m = opcoes.maxFila;
    this.maxFila =
      typeof m === "number" && Number.isFinite(m) && m >= 1
        ? Math.floor(m)
        : 20;
  }

  get tamanho(): number {
    return this.fila.length + (this.atual ? 1 : 0);
  }

  get ocupado(): boolean {
    return this.atual !== null;
  }

  private chaveEscopada(job: { conversaId: string; chave: string }): string {
    return `${job.conversaId}\0${job.chave}`;
  }

  /**
   * Enfileira e devolve a promessa do desfecho. Mesmo áudio de novo na
   * MESMA conversa enquanto o job original está vivo não entra duas
   * vezes (ignorar_reentrega: o original responde). Se o original já
   * morreu sem responder (cancelado rodando / prazo estourado, ainda
   * ocupando a vaga), o reenvio ENTRA DE NOVO atrás dele (item D) —
   * nunca perder o áudio em silêncio. O mesmo arquivo vindo de outra
   * conversa entra normalmente.
   */
  enfileirar(
    job: Omit<JobTranscricao<T>, "enfileiradoEmMs">,
    agoraMs: number,
  ): { entrada: ResultadoEnfileirar; desfecho: Promise<DesfechoJob<R>> | null } {
    const escopada = this.chaveEscopada(job);
    const existente = this.chavesAtivas.get(escopada);
    if (existente && !existente.mortoSemResposta) {
      return {
        entrada: { aceito: false, motivo: "duplicado", acaoReserva: "ignorar_reentrega" },
        desfecho: null,
      };
    }
    // Existente morto sem resposta: cai para baixo e entra de novo
    // (respeitando o limite da fila logo abaixo).
    if (this.tamanho >= this.maxFila) {
      return {
        entrada: {
          aceito: false,
          motivo: "fila_cheia",
          acaoReserva: "pedir_texto_e_avisar_painel",
        },
        desfecho: null,
      };
    }
    let resolver!: (desfecho: DesfechoJob<R>) => void;
    let resolvido = false;
    const desfecho = new Promise<DesfechoJob<R>>((resolve) => {
      resolver = resolve;
    });
    const interno: JobInterno<T, R> = {
      ...job,
      enfileiradoEmMs: agoraMs,
      cancelado: false,
      avisarCancelamento: null,
      mortoSemResposta: false,
      resolverUmaVez: (d) => {
        if (resolvido) return;
        resolvido = true;
        resolver(d);
      },
    };
    this.chavesAtivas.set(escopada, interno);
    this.fila.push(interno);
    const posicao = this.tamanho; // 1 = próximo a rodar / rodando
    void this.bombear();
    return { entrada: { aceito: true, posicao }, desfecho };
  }

  /**
   * Atendente respondeu na conversa: cancela tudo que estiver pendente
   * dela. Job já rodando tem o desfecho resolvido como cancelado na hora
   * e o resultado é descartado quando terminar — mas a VAGA e a CHAVE só
   * liberam quando o transcritor realmente terminar (um por vez sempre).
   * Devolve quantos jobs foram cancelados.
   */
  cancelarPorConversa(conversaId: string): number {
    let cancelados = 0;
    const restantes: JobInterno<T, R>[] = [];
    for (const job of this.fila) {
      if (job.conversaId === conversaId) {
        job.cancelado = true;
        const escopada = this.chaveEscopada(job);
        if (this.chavesAtivas.get(escopada) === job) {
          this.chavesAtivas.delete(escopada);
        }
        job.resolverUmaVez({ tipo: "cancelado" });
        cancelados++;
      } else {
        restantes.push(job);
      }
    }
    this.fila = restantes;
    if (this.atual && this.atual.conversaId === conversaId && !this.atual.cancelado) {
      this.atual.cancelado = true;
      // Item D: desfecho cancelado já saiu; reenvio da mesma chave
      // enquanto ele ainda roda entra de novo, não é ignorado.
      this.atual.mortoSemResposta = true;
      this.atual.resolverUmaVez({ tipo: "cancelado" });
      // Se ele ainda está na revalidação (que pode nunca resolver),
      // abandona já e libera a vaga: transcritor nem foi chamado.
      this.atual.avisarCancelamento?.();
      cancelados++;
    }
    return cancelados;
  }

  private async bombear(): Promise<void> {
    if (this.atual) return; // um por vez
    const job = this.fila.shift();
    if (!job) return;
    this.atual = job;

    const prazo = this.opcoes.prazoPorJobMs;
    // Prazo inválido/zero: estoura sem chamar o transcritor (sem gasto).
    if (Number.isNaN(prazo) || prazo <= 0) {
      job.resolverUmaVez({ tipo: "prazo_estourado" });
      this.liberar(job);
      return;
    }

    let prazoEstourou = false;
    let avisarPrazo: (() => void) | null = null;
    const sinalPrazo = new Promise<void>((resolve) => {
      avisarPrazo = resolve;
    });
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (Number.isFinite(prazo)) {
      timer = setTimeout(() => {
        prazoEstourou = true;
        avisarPrazo?.();
        // Item D: desfecho prazo_estourado já saiu sem resposta;
        // reenvio da mesma chave entra de novo atrás do abandonado.
        job.mortoSemResposta = true;
        // Desfecho sai agora, mas vaga/chave NÃO liberam aqui: o job
        // abandonado continua ocupando até a promessa terminar.
        job.resolverUmaVez({ tipo: "prazo_estourado" });
        try {
          this.opcoes.aoEstourarPrazo?.(job);
        } catch {
          // gancho da integração não pode derrubar a fila
        }
      }, prazo);
    }

    try {
      if (job.revalidar) {
        let revalidacao: RevalidacaoJob;
        // Corrida: revalidação que nunca resolve não prende a vaga.
        // Prazo/cancelamento abandonam o job aqui (transcritor nunca
        // chamado); a resolução tardia é ignorada e uma rejeição tardia
        // não vira unhandled rejection.
        const promessaRevalidacao = Promise.resolve()
          .then(() => job.revalidar!())
          .then(
            (r) => ({ tipo: "revalidacao" as const, revalidacao: r }),
            () => ({
              tipo: "revalidacao" as const,
              revalidacao: {
                podeExecutar: false,
                motivo: "erro_revalidacao",
              } as RevalidacaoJob,
            }),
          );
        const sinalCancelamento = new Promise<{ tipo: "abandonado" }>(
          (resolve) => {
            job.avisarCancelamento = () => resolve({ tipo: "abandonado" });
            if (job.cancelado) resolve({ tipo: "abandonado" });
          },
        );
        const corrida = await Promise.race([
          promessaRevalidacao,
          sinalPrazo.then(() => ({ tipo: "abandonado" as const })),
          sinalCancelamento,
        ]);
        job.avisarCancelamento = null;
        if (corrida.tipo === "abandonado") {
          // Desfecho já saiu (prazo_estourado/cancelado); só libera.
          return;
        }
        revalidacao = corrida.revalidacao;
        if (job.cancelado) {
          job.resolverUmaVez({ tipo: "cancelado" });
          return;
        }
        if (!revalidacao.podeExecutar) {
          job.resolverUmaVez({
            tipo: "nao_executado",
            motivo: revalidacao.motivo ?? "estado_mudou",
            // Item E: a decisão nova inteira viaja no desfecho
            // (ação + textoCache + flags), sem re-decidir/re-buscar.
            ...(revalidacao.decisao ? { decisao: revalidacao.decisao } : {}),
          });
          return;
        }
        // Prazo estourou durante a revalidação: não gasta transcrição.
        if (prazoEstourou) return;
      }
      if (job.cancelado) {
        job.resolverUmaVez({ tipo: "cancelado" });
        return;
      }
      const resultado = await this.transcrever(job);
      // Se prazo/cancelamento já resolveu, isto é no-op (resolverUmaVez).
      job.resolverUmaVez(
        job.cancelado ? { tipo: "cancelado" } : { tipo: "concluido", resultado },
      );
    } catch (erro) {
      job.resolverUmaVez(job.cancelado ? { tipo: "cancelado" } : { tipo: "erro", erro });
    } finally {
      if (timer !== null) clearTimeout(timer);
      this.liberar(job);
    }
  }

  /** Libera vaga e chave — só com o transcritor realmente terminado. */
  private liberar(job: JobInterno<T, R>): void {
    // Item D: se um reenvio já assumiu a chave, o abandonado não a apaga.
    const escopada = this.chaveEscopada(job);
    if (this.chavesAtivas.get(escopada) === job) {
      this.chavesAtivas.delete(escopada);
    }
    if (this.atual === job) this.atual = null;
    void this.bombear();
  }
}
