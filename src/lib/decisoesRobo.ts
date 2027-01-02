import { diaLocalizacaoCheckout as diaDaLoja } from "./localizacaoCheckoutMetricas";
import { TTL_CONTAGEM_SEG } from "./periodo";

// Conta, por dia, o que o robô decidiu em cada mensagem. Guarda só o nome da
// decisão e quantas vezes: nunca telefone, nome ou texto do cliente.

const DIA_MS = 24 * 60 * 60_000;
const chave = (dia: string) => `robo:decisoes:${dia}`;

type RedisContador = {
  hincrby(chave: string, campo: string, n: number): Promise<unknown>;
  expire(chave: string, segundos: number): Promise<unknown>;
};
type RedisLeitor = { hgetall(chave: string): Promise<Record<string, unknown> | null> };
export type DiaDecisoes = { dia: string; motivos: Record<string, number> };

/** Só nomes curtos de decisão passam; qualquer coisa com cara de dado vira "outro". */
export function limparMotivo(motivo: string): string {
  return /^[a-z][a-z0-9_:-]{1,79}$/i.test(motivo) && !/\d{4}/.test(motivo) ? motivo : "outro";
}

/** Nunca lança: contar não pode atrapalhar o atendimento. */
export async function contarDecisao(redis: RedisContador, motivo: string, agora = new Date()): Promise<void> {
  try {
    const k = chave(diaDaLoja(agora));
    const total = await redis.hincrby(k, limparMotivo(motivo), 1);
    if (Number(total) === 1) await redis.expire(k, TTL_CONTAGEM_SEG);
  } catch { /* só estatística */ }
}

/** Do dia mais antigo para hoje. Lança se a memória não responder. */
export async function lerDecisoes(redis: RedisLeitor, dias = 7, agora = new Date()): Promise<DiaDecisoes[]> {
  const nomes = Array.from({ length: dias }, (_, i) => diaDaLoja(new Date(agora.getTime() - (dias - 1 - i) * DIA_MS)));
  return Promise.all(nomes.map(async (dia) => {
    const motivos: Record<string, number> = {};
    for (const [m, n] of Object.entries((await redis.hgetall(chave(dia))) ?? {})) {
      if (Number(n) > 0) motivos[m] = Number(n);
    }
    return { dia, motivos };
  }));
}
