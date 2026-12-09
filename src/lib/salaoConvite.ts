import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { redis } from "./redis";
import { normalizarTelefoneBrasil } from "./telefone";

export const CADASTRO_LINK_SALAO = "salao:link:destino:v1";
export const ACESSO_SALAO_DIAS = 30;
export const CONVITE_SALAO_SEGUNDOS = ACESSO_SALAO_DIAS * 24 * 60 * 60;
export const SESSAO_CONVITE_SALAO_SEGUNDOS = CONVITE_SALAO_SEGUNDOS;
const LINK = "https://chefedapizza.com.br/salao/login";
const ticketValido = (ticket: unknown): ticket is string =>
  typeof ticket === "string" && /^[A-Za-z0-9_-]{43}$/.test(ticket);
const digest = (ticket: string) => createHash("sha256").update(ticket).digest("hex");
const chave = (ticket: string) => "salao:convite:v1:" + digest(ticket);
type Cadastro = { whatsappAtendimento: string; versao?: string };

function chaveVinculo(): string {
  const segredo = process.env.SALAO_SESSION_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (!segredo && (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production")) {
    throw new Error("Acesso do Salão sem configuração");
  }
  return segredo || "salao-convite-teste-local";
}

export async function cadastroLinkSalao(): Promise<{ numero: string; vinculo: string } | null> {
  const cadastro = await redis.get<Cadastro>(CADASTRO_LINK_SALAO);
  const numero = typeof cadastro?.whatsappAtendimento === "string"
    ? normalizarTelefoneBrasil(cadastro.whatsappAtendimento)?.nacional
    : null;
  if (!numero) return null;
  const versao = typeof cadastro?.versao === "string" ? cadastro.versao : "cadastro-anterior";
  const vinculo = createHmac("sha256", chaveVinculo()).update("salao:convite:v1:" + numero + ":" + versao).digest("hex");
  return { numero, vinculo };
}

export async function salvarCadastroLinkSalao(numero: string): Promise<boolean> {
  const atual = await cadastroLinkSalao();
  if (atual?.numero === numero) return true;
  return await redis.set(CADASTRO_LINK_SALAO, { whatsappAtendimento: numero, versao: randomUUID() }) === "OK";
}


const CADASTRO_EQUIPE_SALAO = "salao:link:equipe:v1";
const PREFIXO_EQUIPE = "equipe:";
const idEquipeValido = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{64}$/.test(id);

export type PessoaEquipeSalao = { id: string; nome: string; whatsapp: string };

function pessoaValida(pessoa: PessoaEquipeSalao | null): pessoa is PessoaEquipeSalao {
  return Boolean(pessoa && idEquipeValido(pessoa.id) && typeof pessoa.nome === "string" &&
    typeof pessoa.whatsapp === "string" &&
    normalizarTelefoneBrasil(pessoa.whatsapp)?.nacional === pessoa.whatsapp);
}

export async function listarPessoasEquipeSalao(): Promise<PessoaEquipeSalao[]> {
  const pessoas: PessoaEquipeSalao[] = await redis.hvals(CADASTRO_EQUIPE_SALAO);
  return pessoas.filter(pessoaValida).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export async function obterPessoaEquipeSalao(id: unknown): Promise<PessoaEquipeSalao | null> {
  if (!idEquipeValido(id)) return null;
  const pessoa = await redis.hget<PessoaEquipeSalao>(CADASTRO_EQUIPE_SALAO, id);
  return pessoaValida(pessoa) && pessoa.id === id ? pessoa : null;
}

export async function cadastrarPessoaEquipeSalao(nome: string, whatsapp: string): Promise<PessoaEquipeSalao | null> {
  const id = createHmac("sha256", chaveVinculo()).update(PREFIXO_EQUIPE + whatsapp).digest("hex");
  const pessoa: PessoaEquipeSalao = { id, nome, whatsapp };
  // HSETNX garante que dois cadastros concorrentes não sobrescrevam a mesma pessoa.
  return await redis.hsetnx(CADASTRO_EQUIPE_SALAO, id, pessoa) === 1 ? pessoa : null;
}

export async function vinculoConviteSalaoValido(vinculo: string): Promise<boolean> {
  if (vinculo.startsWith(PREFIXO_EQUIPE)) {
    return Boolean(await obterPessoaEquipeSalao(vinculo.slice(PREFIXO_EQUIPE.length)));
  }
  return (await cadastroLinkSalao())?.vinculo === vinculo;
}

export function criarConvitePessoaEquipeSalao(pessoa: PessoaEquipeSalao) {
  return criarConviteSalao(PREFIXO_EQUIPE + pessoa.id);
}

export async function criarConviteSalao(vinculo: string) {
  const ticket = randomBytes(32).toString("base64url");
  const expiraEm = Date.now() + CONVITE_SALAO_SEGUNDOS * 1000;
  const saved = await redis.set(chave(ticket), JSON.stringify({ vinculo, expiraEm }), { ex: CONVITE_SALAO_SEGUNDOS, nx: true });
  if (saved !== "OK") throw new Error("Convite não salvo");
  return { link: LINK + "#convite=" + ticket, revogar: () => redis.del(chave(ticket)) };
}

// Troca atômica: duas abas não conseguem usar o mesmo convite.
const USAR = 'local v = redis.call("GET", KEYS[1]); if v then redis.call("DEL", KEYS[1]); end; return v';
export async function consumirConviteSalao(ticket: unknown): Promise<string | null> {
  if (!ticketValido(ticket)) return null;
  const raw: unknown = await redis.eval(USAR, [chave(ticket)], []);
  let record: { vinculo?: unknown; expiraEm?: unknown } | null;
  try { record = typeof raw === "string" ? JSON.parse(raw) : raw as typeof record; }
  catch { return null; }
  if (!record || typeof record.vinculo !== "string" || typeof record.expiraEm !== "number" || Date.now() >= record.expiraEm) return null;
  return await vinculoConviteSalaoValido(record.vinculo) ? record.vinculo : null;
}

// O webhook recebe o eco do próprio WhatsApp; o atalho não pode ser recuperado na caixa de conversas.
export function ocultarConviteSalao(texto: string): string {
  return texto.replace(/https:\/\/chefedapizza\.com\.br\/salao\/login#convite=[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g, "[Convite privado do Salão]");
}
