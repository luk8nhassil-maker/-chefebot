import { TTL_CONTAGEM_SEG } from "./periodo";
import { redis } from "./redis";

// Monitor de ENTREGA das mensagens do robô, separado por tipo de celular.
//
// HTTP 201 da Evolution só prova que o servidor do WhatsApp aceitou (um
// tique). Em 30/12/2026 isso escondeu um problema real: mensagens com link
// eram aceitas e nunca chegavam em Android. A entrega de verdade vem no evento
// `messages.update` (DELIVERY_ACK / READ / PLAYED), que aqui é casado com o
// envio pelo id da mensagem.
//
// Tudo é telemetria best-effort: nunca lança, nunca bloqueia envio ou webhook.
// O que o painel lê são só totais. Nenhum texto é gravado, e nenhum telefone,
// log ou resposta sai daqui.

export type Aparelho = "android" | "iphone" | "outro" | "desconhecido";
export const APARELHOS: readonly Aparelho[] = ["android", "iphone", "outro", "desconhecido"];

const TTL_APARELHO = 90 * 24 * 60 * 60;
const TTL_MENSAGEM = 3 * 24 * 60 * 60;
/** Depois disso, sem entrega, a mensagem entra como "não chegou ainda". */
export const ESPERA_ENTREGA_MS = 10 * 60 * 1000;
const STATUS_ENTREGUE = new Set(["DELIVERY_ACK", "READ", "PLAYED"]);
const CHAVE_ABERTAS = "wa:entrega:abertas";
const CHAVE_RECENTES = "wa:entrega:recentes";
const JANELA_RECENTES_MS = 24 * 60 * 60 * 1000;

const chaveEnvio = (id: string) => `wa:entrega:envio:${id}`;
const chaveEntregue = (id: string) => `wa:entrega:chegou:${id}`;
const chaveContada = (id: string) => `wa:entrega:contada:${id}`;
const chaveDia = (dia: string) => `wa:entrega:dia:${dia}`;

/** Mesmo cliente com/sem 55 e com/sem o nono dígito cai na mesma chave. */
function chaveAparelho(phone: string): string | null {
  const digitos = phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (digitos.length < 10) return null;
  return `wa:aparelho:${digitos.slice(0, 2)}${digitos.slice(-8)}`;
}

export function diaLocal(ms: number): string {
  return new Date(ms - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function classificarAparelho(source: unknown): Aparelho {
  if (source === "android") return "android";
  if (source === "ios") return "iphone";
  if (source === "web" || source === "desktop") return "outro";
  return "desconhecido";
}

/** A mensagem RECEBIDA diz se o cliente usa Android ou iPhone. */
export async function registrarAparelhoDoCliente(phone: string, source: unknown): Promise<void> {
  try {
    const aparelho = classificarAparelho(source);
    // WhatsApp Web não diz qual é o celular: não apaga o que já se sabe.
    if (aparelho !== "android" && aparelho !== "iphone") return;
    const chave = chaveAparelho(phone);
    if (chave) await redis.set(chave, aparelho, { ex: TTL_APARELHO });
  } catch {
    // Best-effort.
  }
}

type Envio = { aparelho: Aparelho; dia: string };

async function contarEntrega(id: string, envio: Envio): Promise<void> {
  // O aviso de entrega pode chegar antes de o envio ser registrado: os dois
  // lados tentam contar e só o primeiro consegue.
  const primeira = await redis.set(chaveContada(id), 1, { nx: true, ex: TTL_MENSAGEM });
  if (!primeira) return;
  await Promise.all([
    redis.hincrby(chaveDia(envio.dia), `${envio.aparelho}:entregues`, 1),
    redis.zrem(CHAVE_ABERTAS, `${envio.aparelho}:${id}`),
  ]);
}

export async function registrarEnvioParaEntrega(phone: string, messageId: string | undefined, agora = Date.now()): Promise<void> {
  if (!messageId) return;
  try {
    const chave = chaveAparelho(phone);
    const aparelho = (chave ? await redis.get<Aparelho>(chave) : null) ?? "desconhecido";
    const envio: Envio = { aparelho, dia: diaLocal(agora) };
    await Promise.all([
      redis.set(chaveEnvio(messageId), envio, { ex: TTL_MENSAGEM }),
      redis.zadd(CHAVE_ABERTAS, { score: agora, member: `${aparelho}:${messageId}` }),
      redis.zadd(CHAVE_RECENTES, { score: agora, member: `${aparelho}:${messageId}` }),
      redis.zremrangebyscore(CHAVE_RECENTES, 0, agora - JANELA_RECENTES_MS),
      redis.hincrby(chaveDia(envio.dia), `${aparelho}:enviadas`, 1),
      redis.expire(chaveDia(envio.dia), TTL_CONTAGEM_SEG),
      redis.zremrangebyscore(CHAVE_ABERTAS, 0, agora - TTL_MENSAGEM * 1000),
    ]);
    if (await redis.get(chaveEntregue(messageId))) await contarEntrega(messageId, envio);
  } catch {
    // Best-effort.
  }
}

/** Evento `messages.update` da Evolution (v2): `{ keyId, fromMe, status }`. */
export async function registrarAtualizacaoDeEntrega(data: unknown): Promise<void> {
  try {
    for (const item of Array.isArray(data) ? data : [data]) {
      const d = (item ?? {}) as { keyId?: unknown; fromMe?: unknown; status?: unknown };
      // 3EB0 = API ou WhatsApp Web; digitada no celular não entra. Só conta a que
      // também foi registrada como envio do robô.
      if (d.fromMe !== true || typeof d.keyId !== "string" || !d.keyId.startsWith("3EB0")) continue;
      if (typeof d.status !== "string" || !STATUS_ENTREGUE.has(d.status)) continue;
      const nova = await redis.set(chaveEntregue(d.keyId), 1, { nx: true, ex: TTL_MENSAGEM });
      if (!nova) continue;
      const envio = await redis.get<Envio>(chaveEnvio(d.keyId));
      if (envio) await contarEntrega(d.keyId, envio);
    }
  } catch {
    // Best-effort.
  }
}

export type LinhaEntrega = { enviadas: number; entregues: number; aguardando: number; naoChegaram: number };
export type ResumoEntrega = {
  dia: string;
  porAparelho: Record<Aparelho, LinhaEntrega>;
  situacao: "sem_dados" | "ok" | "atencao";
};

/** Somente leitura e somente totais. */
export async function lerResumoEntrega(dias = 7, agora = Date.now()): Promise<ResumoEntrega[]> {
  const lista = Array.from({ length: dias }, (_, i) => diaLocal(agora - i * 24 * 60 * 60 * 1000));
  const [recentes, ...totais] = await Promise.all([
    redis.zrange<string[]>(CHAVE_ABERTAS, agora - ESPERA_ENTREGA_MS, "+inf", { byScore: true }),
    ...lista.map((dia) => redis.hgetall<Record<string, number>>(chaveDia(dia))),
  ]);
  return lista.map((dia, i) => {
    const t = totais[i] ?? {};
    const porAparelho = {} as Record<Aparelho, LinhaEntrega>;
    let vencidas = 0;
    let naoChegaram = 0;
    for (const a of APARELHOS) {
      const enviadas = Number(t[`${a}:enviadas`] ?? 0);
      const entregues = Number(t[`${a}:entregues`] ?? 0);
      const abertas = Math.max(0, enviadas - entregues);
      const aguardando = i === 0 ? Math.min(abertas, recentes.filter((m) => m.startsWith(`${a}:`)).length) : 0;
      porAparelho[a] = { enviadas, entregues, aguardando, naoChegaram: abertas - aguardando };
      vencidas += enviadas - aguardando;
      naoChegaram += abertas - aguardando;
    }
    const android = porAparelho.android;
    const baseAndroid = android.enviadas - android.aguardando;
    // Celular desligado ou sem internet é normal; muitos de uma vez, não.
    const ruim = (falhas: number, base: number) => base >= 5 && falhas / base > 0.15;
    return {
      dia,
      porAparelho,
      situacao: vencidas === 0 ? "sem_dados" : ruim(naoChegaram, vencidas) || ruim(android.naoChegaram, baseAndroid) ? "atencao" : "ok",
    };
  });
}

export type EntregaRecente = { chegaram: number; total: number };

/**
 * Entrega do que foi enviado de `desde` para cá (até 24 h). Responde "está
 * chegando AGORA?", sem carregar o dia inteiro. Quem saiu há menos de 10 min e
 * ainda não chegou fica fora da conta: nem sucesso, nem falha.
 */
export async function lerEntregaDesde(desde: number, agora = Date.now()): Promise<Record<Aparelho, EntregaRecente>> {
  const faixa = (chave: string) => redis.zrange<string[]>(chave, desde, "+inf", { byScore: true });
  const [enviadas, abertas, aguardando] = await Promise.all([
    faixa(CHAVE_RECENTES),
    faixa(CHAVE_ABERTAS),
    redis.zrange<string[]>(CHAVE_ABERTAS, agora - ESPERA_ENTREGA_MS, "+inf", { byScore: true }),
  ]);
  const semEntrega = new Set(abertas);
  const cedo = new Set(aguardando);
  const r = Object.fromEntries(APARELHOS.map((a) => [a, { chegaram: 0, total: 0 }])) as Record<Aparelho, EntregaRecente>;
  for (const m of enviadas) {
    const linha = r[m.slice(0, m.indexOf(":")) as Aparelho];
    if (!linha || cedo.has(m)) continue;
    linha.total += 1;
    if (!semEntrega.has(m)) linha.chegaram += 1;
  }
  return r;
}
