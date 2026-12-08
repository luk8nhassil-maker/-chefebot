import { randomUUID } from "crypto";
import { redis } from "@/lib/redis";
import type { BilheteClienteArquivado } from "@/lib/arquivoBilhetesCliente.server";
import { chaveArquivoFinanceiroPedidos, type PedidoFinanceiroArquivado } from "@/lib/arquivoFinanceiroPedidos.server";

// Lock GLOBAL da chave Redis "pedidos" (achado da auditoria de lost update:
// ver docs/architecture/REDIS_KEY_INVENTORY.md, seção 1, e o relatório do
// incidente). Protege a seção crítica de leitura-modificação-escrita do
// array INTEIRO contra QUALQUER outro escritor cooperante — criação, status,
// edição, Pix (webhook e manual), escalonamento, arquivamento, crons — não
// só o mesmo pedidoId. O mutex de edição por pedido em pedidoEdicao.ts
// continua existindo para a regra de negócio "cliente está editando este
// pedido específico"; este lock aqui é ortogonal e mais amplo: garante que
// NENHUMA escrita de "pedidos" parte de um snapshot desatualizado, seja qual
// for o pedidoId envolvido (ou mesmo sem pedidoId nenhum, como a limpeza
// preguiçosa do GET /api/orders).
//
// Mesmo padrão SET NX + TTL curto + token, já validado e em produção em
// src/lib/fidelidade.ts (comBloqueioCliente/liberarLockPontosSeDono) —
// replicado aqui, mas com uma correção deliberada em relação ao mutex de
// EDIÇÃO por pedido (liberarMutexEdicao, em pedidoEdicao.ts): aquele faz
// GET-depois-DEL em duas operações separadas, o que abre uma janela real —
// entre o GET confirmar o token e o DEL rodar, o TTL pode expirar, outro
// dono pode adquirir, e o DEL do dono antigo apagaria o lock do dono NOVO.
// A liberação abaixo nunca faz isso: é sempre um único script Lua
// (GET+DEL condicional), atômico no servidor Redis, sem essa janela.

export const CHAVE_REVISAO_PEDIDOS = "pedidos:revision";
export const CHAVE_MUTEX_PEDIDOS = "pedidos:mutex:global";
const MUTEX_TTL_SEGUNDOS = 5;
// A escrita atual ainda é um array único; backoff+jitter reduz a rajada de
// SET NX enquanto a migração estrutural do armazenamento não acontece.
const MUTEX_PRAZO_MS = 15_000;
const MUTEX_ESPERA_MAX_MS = 200;

function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MutexPedidosIndisponivelError extends Error {
  constructor(motivo: string) {
    super(`Não foi possível adquirir o lock global de "pedidos": ${motivo}`);
    this.name = "MutexPedidosIndisponivelError";
  }
}

/**
 * Adquire o lock global — nunca devolve um token sem ter reivindicado a
 * chave de verdade (SET NX confirmado). Se o SET NX lançar (resultado
 * incerto: o Redis pode ou não ter aplicado a escrita antes de falhar a
 * resposta), trata como tentativa falha e tenta de novo com um token NOVO —
 * seguro porque o TTL curto garante que um acerto "fantasma" de uma
 * tentativa anterior nunca prende a chave além de `MUTEX_TTL_SEGUNDOS`.
 * Esgotadas as tentativas, lança `MutexPedidosIndisponivelError` — nunca
 * finge ter adquirido o lock.
 */
export async function adquirirMutexPedidos(): Promise<string> {
  const prazo = Date.now() + MUTEX_PRAZO_MS;
  for (let tentativa = 0; ; tentativa++) {
    const token = randomUUID();
    let obtido: unknown = 0;
    try {
      obtido = await redis.set(CHAVE_MUTEX_PEDIDOS, token, { nx: true, ex: MUTEX_TTL_SEGUNDOS });
    } catch {
      obtido = null;
    }
    if (obtido) return token;
    const restante = prazo - Date.now();
    if (restante <= 0) break;
    const espera = Math.min(restante, Math.min(MUTEX_ESPERA_MAX_MS, 20 + tentativa * 5) + Math.floor(Math.random() * 20));
    await esperar(espera);
  }
  throw new MutexPedidosIndisponivelError(`prazo de ${MUTEX_PRAZO_MS} ms esgotado`);
}

const LIBERAR_MUTEX_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

/**
 * Libera o lock global SOMENTE se o token ainda for o dono atual da chave —
 * compare-and-delete atômico via Lua, nunca um GET seguido de um DEL em duas
 * chamadas separadas (ver nota de topo do arquivo). Um dono cujo TTL expirou
 * NUNCA apaga o lock de quem assumiu depois: o valor atual da chave já não é
 * mais o token dele, o script não apaga nada e devolve 0. Best-effort: se a
 * própria liberação falhar (Redis indisponível na hora do DEL), o TTL curto
 * garante que o lock não fica preso para sempre.
 */
export async function liberarMutexPedidos(token: string): Promise<void> {
  try {
    await redis.eval(LIBERAR_MUTEX_LUA, [CHAVE_MUTEX_PEDIDOS], [token]);
  } catch {
    // best-effort — TTL garante que o lock não fica preso para sempre.
  }
}

/** Persiste o array e a revisão, somente enquanto o chamador possui o mutex global. */
export async function persistirPedidosComRevisao<TPedido>(pedidos: TPedido[], token: string): Promise<void> {
  await persistirPedidosComMutex(pedidos, [], [], token);
}

// Renovações/retries podem regravar o hash pelo mesmo ID, sem duplicá-lo.
const PERSISTIR_PEDIDOS_COM_MUTEX_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
local grupos = cjson.decode(ARGV[3])
local bilhetes = cjson.decode(ARGV[4] or "[]")
-- Lua não reverte comandos já executados quando um comando posterior falha.
-- Rejeite chaves incompatíveis antes de gravar arquivos ou remover a origem.
if #bilhetes > 0 then
  for i = 4, #KEYS do
    local t = redis.call("TYPE", KEYS[i]).ok
    if t ~= "none" and t ~= "hash" then return -1 end
  end
end
for i, grupo in ipairs(grupos) do
  for _, entrada in ipairs(grupo) do
    redis.call("HSET", KEYS[i + 3], entrada[1], entrada[2])
  end
end
for i, grupo in ipairs(bilhetes) do
  for _, entrada in ipairs(grupo) do
    -- Imutável: um retry após perda da resposta não recria nem muda o papel.
    redis.call("HSETNX", KEYS[i + 3 + #grupos], entrada[1], entrada[2])
  end
end
redis.call("INCR", KEYS[3])
redis.call("SET", KEYS[2], ARGV[2])
return 1
`;

async function persistirPedidosComMutex<TPedido>(
  pedidos: TPedido[],
  registros: PedidoFinanceiroArquivado[],
  bilhetes: BilheteClienteArquivado[],
  token: string,
): Promise<void> {
  const porMes = new Map<string, Array<[string, string]>>();
  for (const registro of registros) {
    const chave = chaveArquivoFinanceiroPedidos(registro.expediente.slice(0, 7));
    const entradas = porMes.get(chave) ?? [];
    entradas.push([registro.pedidoId, JSON.stringify(registro)]);
    porMes.set(chave, entradas);
  }

  const porCliente = new Map<string, Array<[string, string]>>();
  for (const { chave, bilhete } of bilhetes) {
    const entradas = porCliente.get(chave) ?? [];
    entradas.push([bilhete.id, JSON.stringify(bilhete)]);
    porCliente.set(chave, entradas);
  }

  // Se o Redis falhar durante a escrita do arquivo, o array original ainda
  // está intacto. O script também bloqueia commits de um cron cujo lock venceu.
  const salvo = await redis.eval(
    PERSISTIR_PEDIDOS_COM_MUTEX_LUA,
    [CHAVE_MUTEX_PEDIDOS, "pedidos", CHAVE_REVISAO_PEDIDOS, ...porMes.keys(), ...porCliente.keys()],
    [token, JSON.stringify(pedidos), JSON.stringify([...porMes.values()]),
      ...(porCliente.size ? [JSON.stringify([...porCliente.values()])] : [])],
  );
  if (salvo !== 1) {
    const operacao = registros.length ? "arquivar" : "gravar";
    throw new MutexPedidosIndisponivelError(`o lock expirou antes de ${operacao} os pedidos`);
  }
}

export type ResultadoMutacaoPedidos<TPedido, TResultado> =
  | { persistir: true; pedidos: TPedido[]; resultado: TResultado; arquivoFinanceiro?: PedidoFinanceiroArquivado[]; arquivoBilhetes?: BilheteClienteArquivado[] }
  | { persistir: false; resultado: TResultado };

/**
 * Executa uma leitura-modificação-escrita ATÔMICA (em relação a qualquer
 * OUTRO chamador de `mutarPedidos`, e a `adquirirMutexPedidos`/
 * `liberarMutexPedidos` usados diretamente) sobre a chave "pedidos":
 * adquire o lock global, relê "pedidos" FRESCO de dentro do lock (nunca
 * reaproveita um array lido antes de adquirir), aplica `fn` sobre esse
 * snapshot fresco, grava o resultado só se `persistir: true`, e libera o
 * lock sempre — mesmo se `fn` ou a escrita lançarem (erro nunca prende o
 * lock além do necessário nem impede a liberação).
 *
 * `fn` decide se algo deve ser persistido: `persistir: false` é o caso de
 * uma pré-condição que deixou de valer depois de reler o estado fresco
 * (ex.: "id não encontrado", "já estava confirmado por outro caminho") —
 * nada é escrito, exatamente como cada chamador já fazia antes desta
 * migração (nenhuma pré-condição/efeito foi alterado, só o acesso a
 * "pedidos" passou a ser sob lock).
 *
 * No commit, o Redis verifica a posse do lock e só então grava pedidos e
 * revisão no mesmo script. Um snapshot cujo lease expirou nunca é gravado.
 * Erros de persistência nunca são engolidos: propagam para quem chamou,
 * que mantém seu próprio
 * tratamento/reconciliação já existente (ex.: pedido-app relê e reconcilia
 * após uma exceção de persistência; isso continua funcionando sem mudança,
 * porque `mutarPedidos` não intercepta a exceção).
 *
 * NUNCA segure este lock durante uma chamada HTTP externa (Mercado Pago,
 * Evolution/WhatsApp, Web Push, impressão) — prepare os dados fora, e só
 * entre no lock para a parte curta e local (reler, validar, mutar,
 * persistir). Para o único fluxo que precisa combinar a escrita de
 * "pedidos" com outra chave na MESMA operação atômica (entregador, ver
 * orders/route.ts), use `adquirirMutexPedidos`/`liberarMutexPedidos`
 * diretamente ao redor da leitura fresca + validação + chamada ao script Lua
 * existente (que continua sendo a operação atômica de persistência entre as
 * duas chaves) em vez deste helper.
 */
export async function mutarPedidos<TPedido, TResultado>(
  fn: (
    pedidosFrescos: TPedido[]
  ) => ResultadoMutacaoPedidos<TPedido, TResultado> | Promise<ResultadoMutacaoPedidos<TPedido, TResultado>>
): Promise<TResultado> {
  const token = await adquirirMutexPedidos();
  try {
    const pedidosFrescos = (await redis.get<TPedido[]>("pedidos")) || [];
    const resultado = await fn(pedidosFrescos);
    if (resultado.persistir) {
      await persistirPedidosComMutex(resultado.pedidos, resultado.arquivoFinanceiro ?? [], resultado.arquivoBilhetes ?? [], token);
    }
    return resultado.resultado;
  } finally {
    await liberarMutexPedidos(token);
  }
}
