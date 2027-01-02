import { temNomeOuEndereco } from "./chefbot-pacote/desistencia-silencio/aprendizado";
import { diaLocalizacaoCheckout as diaDaLoja } from "./localizacaoCheckoutMetricas";

// Ensino do robô pela tela. Quando nenhuma regra reconhece a mensagem, a
// frase limpa fica guardada com a quantidade de vezes. A loja diz o que a
// pessoa queria e, na próxima vez, o robô usa a resposta que JÁ existe para
// aquele assunto. Nunca inventa texto e nada vale sem a escolha da loja.
// Nunca guarda telefone, nome, endereço nem número.

export const ENSINOS = ["horario", "entrega", "demora", "atendente", "desistencia", "cardapio"] as const;
export type Ensino = (typeof ENSINOS)[number];

/** Pergunta pronta que aciona a resposta de cada assunto. `null` = o cardápio já era o certo. */
export const PERGUNTA_PRONTA: Record<Ensino, string | null> = {
  horario: "qual o horario de funcionamento",
  entrega: "quanto tempo demora a entrega",
  demora: "cade meu pedido",
  atendente: "quero falar com atendente",
  desistencia: "desisti",
  cardapio: null,
};

const MAX_PALAVRAS = 8;
const MAX_LETRAS = 60;
const ABERTURA = /^(?:(?:oi+e?|ola|opa|eai|e ai|ei|bom dia|boa tarde|boa noite|tudo bem|tudo bom|moc[oa]|amig[oa]|por favor|pfv?)\b\s*)+/;
const FECHO = /(?:\s*\b(?:por favor|pfv?|obrigad[oa]|obg|valeu|moc[oa]|amig[oa]|bom dia|boa tarde|boa noite))+$/;
/** Dinheiro, cancelamento e reclamação seguem só as regras próprias e a equipe. */
const SENSIVEL = /\b(pix|pag\w*|paguei|comprovante\w*|chave|cart[ao]\w*|credito|debito|dinheiro|troco|senha|cpf|cnpj|cancel\w*|estorn\w*|reembols\w*|devol\w*|reclam\w*|procon|process\w*|errad[oa]|estragad[oa]|fri[oa]|golpe)\b/;
const APRESENTACAO = /\b(aqui e|aqui quem|quem fala|falo com|me chamo|sou)\b/;
/** Sem nenhuma destas, pode ser só um nome solto: não guarda. */
const SINAL = /\b(que|q|qual|quais|quando|quanto|quantos|onde|cade|como|quem|tem|ta|esta|estao|tao|vai|vao|vem|pode|podem|posso|quero|queria|preciso|falta|cheg\w*|saiu|saindo|demor\w*|nao|ja|ainda|voces|vcs|vc|abert\w*|abr\w*|fech\w*|funciona\w*|alguem|atend\w*|falar|responde\w*|entreg\w*|motoboy|motoqueiro|pedido|depois|amanha|hoje)\b/;
/** Só isto é fazer pedido ou cumprimentar: o cardápio já é a resposta certa. */
const COMUNS = new Set(("quero queria quer pedir fazer um uma o a os as de da do e com sem pra para por favor pizza pizzas grande media pequena familia " +
  "calabresa mussarela frango catupiry portuguesa coca refrigerante suco borda cardapio menu sabor sabores oi ola bom boa dia tarde noite tudo bem eu voces tem ver " +
  "gostaria manda mandar me sim ok ta certo obrigado obrigada pode pedido hoje").split(" "));

/** Mesma frase escrita de jeitos parecidos vira uma só. `null` = não guardar. */
export function limparFraseTreino(texto: string): string | null {
  const bruto = (texto ?? "").trim();
  if (!bruto || bruto.length > 200 || /\d|@|https?:|www\.|\.com/i.test(bruto)) return null;
  // Maiúscula no meio da frase costuma ser nome de pessoa ou de rua.
  const trechos = bruto.split(/[.,!?\n]+/).map((t) => t.trim()).filter(Boolean);
  if (trechos.some((t) => t.split(/\s+/).slice(1).some((p) => /^[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+/.test(p)))) return null;
  const frase = bruto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\s]/g, " ").replace(/(.)\1{2,}/g, "$1").replace(/\s+/g, " ").trim()
    .replace(ABERTURA, "").replace(FECHO, "").trim();
  const palavras = frase.split(" ").filter(Boolean);
  if (palavras.length < 2 || palavras.length > MAX_PALAVRAS || frase.length > MAX_LETRAS) return null;
  if (SENSIVEL.test(frase) || APRESENTACAO.test(frase) || temNomeOuEndereco(frase)) return null;
  if (!SINAL.test(frase) || palavras.every((p) => COMUNS.has(p))) return null;
  return frase;
}

const TTL_SEG = 15 * 24 * 60 * 60;
const DIAS = 14;
const DIA_MS = 24 * 60 * 60_000;
const MAX_POR_DIA = 300;
export const MAX_ENSINOS = 300;
const CHAVE_ENSINOS = "robo:treino:ensinos";
const chaveDia = (dia: string) => `robo:treino:frases:${dia}`;

type RedisTreino = {
  hgetall(chave: string): Promise<Record<string, unknown> | null>;
  hincrby(chave: string, campo: string, n: number): Promise<unknown>;
  hlen(chave: string): Promise<number>;
  hexists(chave: string, campo: string): Promise<number>;
  hset(chave: string, campos: Record<string, unknown>): Promise<unknown>;
  hdel(chave: string, campo: string): Promise<unknown>;
  expire(chave: string, segundos: number): Promise<unknown>;
};
export type FraseTreino = { frase: string; vezes: number; ensino: Ensino | null };

export const ehEnsino = (v: unknown): v is Ensino => (ENSINOS as readonly unknown[]).includes(v);

/** Nunca lança: aprender não pode atrapalhar o atendimento. */
export async function anotarFrase(redis: Pick<RedisTreino, "hincrby" | "hlen" | "hexists" | "expire">, frase: string, agora = new Date()): Promise<void> {
  try {
    const k = chaveDia(diaDaLoja(agora));
    if ((await redis.hlen(k)) >= MAX_POR_DIA && !(await redis.hexists(k, frase))) return;
    if (Number(await redis.hincrby(k, frase, 1)) === 1) await redis.expire(k, TTL_SEG);
  } catch { /* só ajuda a ensinar */ }
}

/** Lança se a memória não responder; valor estranho é ignorado. */
export async function lerEnsinos(redis: Pick<RedisTreino, "hgetall">): Promise<Record<string, Ensino>> {
  const bruto = (await redis.hgetall(CHAVE_ENSINOS)) ?? {};
  return Object.fromEntries(Object.entries(bruto).filter((e): e is [string, Ensino] => ehEnsino(e[1])));
}

/** Primeiro as que mais aparecem nos últimos 14 dias. Ensinada continua na lista mesmo sem aparecer. */
export async function lerFrases(redis: Pick<RedisTreino, "hgetall">, agora = new Date()): Promise<FraseTreino[]> {
  const dias = Array.from({ length: DIAS }, (_, i) => diaDaLoja(new Date(agora.getTime() - i * DIA_MS)));
  const [ensinos, ...contagens] = await Promise.all([lerEnsinos(redis), ...dias.map((d) => redis.hgetall(chaveDia(d)))]);
  const vezes = new Map<string, number>(Object.keys(ensinos).map((f) => [f, 0]));
  for (const c of contagens) for (const [f, n] of Object.entries(c ?? {})) if (Number(n) > 0) vezes.set(f, (vezes.get(f) ?? 0) + Number(n));
  return [...vezes].map(([frase, n]) => ({ frase, vezes: n, ensino: ensinos[frase] ?? null }))
    .sort((a, b) => b.vezes - a.vezes || a.frase.localeCompare(b.frase));
}

/** `null` desfaz. Só aceita frase que já apareceu para o robô. */
export async function ensinar(redis: Pick<RedisTreino, "hgetall" | "hset" | "hdel" | "hlen">, frase: string, ensino: Ensino | null): Promise<"ok" | "desconhecida" | "cheio"> {
  const atual = (await lerFrases(redis)).find((f) => f.frase === frase);
  if (!atual) return "desconhecida";
  if (ensino === null) { await redis.hdel(CHAVE_ENSINOS, frase); return "ok"; }
  if (!atual.ensino && (await redis.hlen(CHAVE_ENSINOS)) >= MAX_ENSINOS) return "cheio";
  await redis.hset(CHAVE_ENSINOS, { [frase]: ensino });
  return "ok";
}
