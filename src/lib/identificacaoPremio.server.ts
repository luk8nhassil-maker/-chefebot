import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { redis } from "./redis";
import { obterReservasResgatePontos } from "./fidelidade";
import { ranking3 } from "./ranking3/server";
import { PRIMEIRA_TEMPORADA_HISTORICA } from "./ranking3/historico";
import { obterResgatePremio } from "./temporadaPremioResgate";
import { mutarPedidos } from "./pedidosConcorrencia";
import {
  ALERTA_DADOS_ERRADOS, formatarCpf,
  type DadosIdentificacao, type IdentificacaoPainel, type SituacaoIdentificacao,
} from "./identificacaoPremio";

export const CODIGO_TTL_SEGUNDOS = 10 * 60;
const COOLDOWN_SEGUNDOS = 60;
const MAX_ENVIOS_POR_HORA = 5;
const MAX_TENTATIVAS = 5;
const INDICE = "premio:identificacoes";

type Pendente = { nome: string; cpfHash: string; dadosCifrados: string; codigoHash: string };
type Registro = {
  cliente: string; nome: string; cpfFinal: string; cpfHash: string;
  /** CPF e nascimento cifrados; apagados quando a loja confere e aprova. */
  dadosCifrados?: string;
  confirmadoEm: string; situacao: SituacaoIdentificacao; revisadoEm?: string; revisadoPor?: string;
};

// A separação por finalidade impede que um valor daqui sirva em outro lugar do
// sistema que também derive do AUTH_SECRET. Sem o segredo em produção, falha.
function segredo(finalidade: string): Buffer {
  const base = process.env.AUTH_SECRET;
  if (!base && process.env.NODE_ENV === "production") throw new Error("auth_secret_ausente");
  return createHash("sha256").update(`premio-identificacao:${finalidade}:${base ?? "chefebot-dev"}`).digest();
}
const hmac = (finalidade: string, valor: string) => createHmac("sha256", segredo(finalidade)).update(valor).digest("hex");

function cifrar(dados: Pick<DadosIdentificacao, "cpf" | "nascimento">): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", segredo("dados"), iv);
  const corpo = Buffer.concat([c.update(JSON.stringify(dados), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]).toString("base64url");
}
function decifrar(valor: string): Pick<DadosIdentificacao, "cpf" | "nascimento"> | null {
  try {
    const b = Buffer.from(valor, "base64url");
    const d = createDecipheriv("aes-256-gcm", segredo("dados"), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
  } catch {
    return null;
  }
}

// O mesmo número aparece com e sem o 55 no sistema; aqui é uma pessoa só.
export function clienteDoTelefone(telefone: string): string | null {
  const d = telefone.replace(/\D/g, "");
  const nacional = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
  return nacional.length >= 10 && nacional.length <= 11 ? nacional : null;
}
const contasDe = (cliente: string) => [`cli_${cliente}`, `cli_55${cliente}`];
const idDe = (cliente: string) => hmac("id", cliente).slice(0, 32);
const chaveRegistro = (id: string) => `premio:identificacao:${id}`;
const chavePedido = (id: string) => `premio:identificacao:${id}:pedido`;
const chavePendente = (id: string) => `premio:identificacao:${id}:pendente`;
const chaveTentativas = (id: string) => `premio:identificacao:${id}:tentativas`;
const chaveCpf = (hash: string) => `premio:cpf:${hash}`;
const chaveBloqueio = (cliente: string) => `premio:bloqueio:${cliente}`;

export type EstadoLiberacao = "liberado" | "falta_identificar" | "bloqueado";

/** Consultado na criação do pedido: a decisão é sempre do servidor. */
export async function estadoLiberacao(cliente: string): Promise<EstadoLiberacao> {
  if (await redis.get(chaveBloqueio(cliente))) return "bloqueado";
  const registro = await redis.get<Registro>(chaveRegistro(idDe(cliente)));
  // Dados reprovados não valem: depois de desbloqueado, o cliente preenche de novo.
  return registro && registro.situacao !== "dados_errados" ? "liberado" : "falta_identificar";
}

/** Já usou algum prêmio: ranking, primeira temporada ou pizza dos 50 pontos. */
export async function jaRecebeuPremio(cliente: string): Promise<boolean> {
  const achados = await Promise.all(contasDe(cliente).map(async (conta) => {
    const [carteira, legado, reservas] = await Promise.all([
      ranking3().carteira(conta), obterResgatePremio("default", PRIMEIRA_TEMPORADA_HISTORICA, conta), obterReservasResgatePontos(conta),
    ]);
    return carteira.some((p) => p.estado !== "disponivel") || Boolean(legado) || reservas.some((r) => r.status === "confirmado");
  }));
  return achados.includes(true);
}

async function temPremioParaUsar(cliente: string): Promise<boolean> {
  const achados = await Promise.all(contasDe(cliente).map(async (conta) =>
    (await ranking3().carteira(conta)).some((p) => p.estado === "disponivel") ||
    (await obterReservasResgatePontos(conta)).some((r) => r.status === "reservado" && Date.parse(r.expiraEm) > Date.now())));
  return achados.includes(true);
}

/** Só quem tem ou teve prêmio recebe código; ninguém dispara mensagem para um número qualquer. */
export async function podeSeIdentificar(cliente: string): Promise<boolean> {
  return (await jaRecebeuPremio(cliente)) || temPremioParaUsar(cliente);
}

/** Quem já recebeu prêmio e nunca se identificou precisa preencher para seguir usando o site. */
export async function identificacaoPendente(cliente: string): Promise<boolean> {
  return (await estadoLiberacao(cliente)) === "falta_identificar" && jaRecebeuPremio(cliente);
}

async function cpfDeOutraConta(cpfHash: string, cliente: string): Promise<boolean> {
  const dono = await redis.get<string>(chaveCpf(cpfHash));
  return dono !== null && dono !== undefined && dono !== cliente;
}

export async function prepararCodigo(cliente: string, dados: DadosIdentificacao): Promise<
  { ok: true; codigo: string; ticket: string } | { ok: false; motivo: "cpf_em_uso" | "aguarde" | "muitos_envios" }
> {
  const id = idDe(cliente);
  const cpfHash = hmac("cpf", dados.cpf);
  if (await cpfDeOutraConta(cpfHash, cliente)) return { ok: false, motivo: "cpf_em_uso" };
  if (!(await redis.set(`premio:codigo:espera:${cliente}`, 1, { nx: true, ex: COOLDOWN_SEGUNDOS }))) return { ok: false, motivo: "aguarde" };
  const chaveEnvios = `premio:codigo:envios:${cliente}`;
  const envios = await redis.incr(chaveEnvios);
  if (envios === 1) await redis.expire(chaveEnvios, 3600);
  if (envios > MAX_ENVIOS_POR_HORA) return { ok: false, motivo: "muitos_envios" };

  const codigo = String(randomInt(100000, 1000000));
  // Prende o código a quem digitou os dados: se outra pessoa pedir um código para
  // este número, o dono do WhatsApp não confirma sem querer os dados dela.
  const ticket = randomBytes(16).toString("hex");
  const pendente: Pendente = {
    nome: dados.nome, cpfHash, codigoHash: hmac("codigo", `${id}|${ticket}|${codigo}`),
    dadosCifrados: cifrar({ cpf: dados.cpf, nascimento: dados.nascimento }),
  };
  await redis.del(chaveTentativas(id));
  await redis.set(chavePendente(id), pendente, { ex: CODIGO_TTL_SEGUNDOS });
  return { ok: true, codigo, ticket };
}

/** O envio falhou com certeza: o cliente pode tentar de novo sem esperar. */
export async function liberarNovoEnvio(cliente: string): Promise<void> {
  await redis.del(`premio:codigo:espera:${cliente}`);
}

export async function confirmarCodigo(cliente: string, ticket: string, codigo: string): Promise<
  { ok: true } | { ok: false; motivo: "codigo_invalido" | "codigo_expirado" | "cpf_em_uso" }
> {
  const id = idDe(cliente);
  const pendente = await redis.get<Pendente>(chavePendente(id));
  // Reenvio da mesma confirmação (rede caiu na volta): já está liberado.
  if (!pendente) return (await estadoLiberacao(cliente)) === "liberado" ? { ok: true } : { ok: false, motivo: "codigo_expirado" };

  // Contador atômico ANTES de comparar: tentativas simultâneas também contam.
  const tentativas = await redis.incr(chaveTentativas(id));
  if (tentativas === 1) await redis.expire(chaveTentativas(id), CODIGO_TTL_SEGUNDOS);
  if (tentativas > MAX_TENTATIVAS) {
    await redis.del(chavePendente(id));
    return { ok: false, motivo: "codigo_expirado" };
  }
  const esperado = Buffer.from(pendente.codigoHash, "hex");
  if (!timingSafeEqual(esperado, Buffer.from(hmac("codigo", `${id}|${ticket}|${codigo}`), "hex"))) return { ok: false, motivo: "codigo_invalido" };

  // Um CPF pertence a uma conta só. O NX decide quando duas contas confirmam juntas.
  const reservou = await redis.set(chaveCpf(pendente.cpfHash), cliente, { nx: true });
  if (!reservou && await cpfDeOutraConta(pendente.cpfHash, cliente)) return { ok: false, motivo: "cpf_em_uso" };

  const registro: Registro = {
    cliente, nome: pendente.nome, cpfHash: pendente.cpfHash,
    cpfFinal: decifrar(pendente.dadosCifrados)?.cpf.slice(-2) ?? "", dadosCifrados: pendente.dadosCifrados,
    confirmadoEm: new Date().toISOString(), situacao: "pendente",
  };
  // Índice primeiro: um registro nunca pode liberar o cliente sem aparecer para a loja.
  await redis.sadd(INDICE, id);
  await redis.set(chaveRegistro(id), registro);
  await redis.del(chavePendente(id));
  return { ok: true };
}

export async function vincularPedido(cliente: string, pedido: { id: string; numero: number }): Promise<void> {
  await redis.set(chavePedido(idDe(cliente)), pedido);
}

export async function listarIdentificacoes(): Promise<IdentificacaoPainel[]> {
  const ids = await redis.smembers(INDICE);
  const linhas = await Promise.all(ids.map(async (id): Promise<IdentificacaoPainel | null> => {
    const r = await redis.get<Registro>(chaveRegistro(id));
    if (!r) return null;
    const [bloqueio, pedido] = await Promise.all([
      redis.get(chaveBloqueio(r.cliente)), redis.get<{ numero: number }>(chavePedido(id)),
    ]);
    const dados = r.dadosCifrados ? decifrar(r.dadosCifrados) : null;
    return {
      id, final: r.cliente.slice(-4), nome: r.nome,
      cpf: dados ? formatarCpf(dados.cpf) : `•••.•••.•••-${r.cpfFinal}`, nascimento: dados?.nascimento ?? null,
      confirmadoEm: r.confirmadoEm, situacao: r.situacao, revisadoEm: r.revisadoEm ?? null, revisadoPor: r.revisadoPor ?? null,
      bloqueado: Boolean(bloqueio), pedidoNumero: pedido?.numero ?? null,
    };
  }));
  return linhas.filter((l): l is IdentificacaoPainel => l !== null).sort((a, b) => b.confirmadoEm.localeCompare(a.confirmadoEm));
}

async function marcarPedido(id: string, alerta: string | null): Promise<void> {
  const vinculo = await redis.get<{ id: string }>(chavePedido(id));
  if (!vinculo) return;
  await mutarPedidos<{ id?: unknown; alertaPremio?: string }, void>((pedidos) => {
    const i = pedidos.findIndex((p) => p?.id === vinculo.id);
    if (i < 0) return { persistir: false, resultado: undefined };
    const { alertaPremio: _anterior, ...resto } = pedidos[i];
    void _anterior;
    return { persistir: true, pedidos: pedidos.map((p, n) => (n === i ? { ...resto, ...(alerta ? { alertaPremio: alerta } : {}) } : p)), resultado: undefined };
  });
}

export type AcaoRevisao = "conferido" | "dados_errados" | "desbloquear" | "liberar_cpf";

export async function revisarIdentificacao(id: string, acao: AcaoRevisao, por: string): Promise<boolean> {
  const r = await redis.get<Registro>(chaveRegistro(id));
  if (!r) return false;
  const soltarCpf = async () => {
    if (await redis.get<string>(chaveCpf(r.cpfHash)) === r.cliente) await redis.del(chaveCpf(r.cpfHash));
  };
  if (acao === "liberar_cpf") { await soltarCpf(); return true; }
  if (acao === "desbloquear") { await redis.del(chaveBloqueio(r.cliente)); return true; }

  const revisao = { situacao: acao, revisadoEm: new Date().toISOString(), revisadoPor: por };
  if (acao === "dados_errados") {
    // Bloqueia antes de registrar: uma falha no meio nunca deixa o prêmio aberto.
    await redis.set(chaveBloqueio(r.cliente), { ...revisao, id });
    // O dono verdadeiro do CPF pode ser vítima; não fica preso à conta de quem usou.
    await soltarCpf();
    await redis.set(chaveRegistro(id), { ...r, ...revisao });
    await marcarPedido(id, ALERTA_DADOS_ERRADOS);
    return true;
  }
  // Corrigir um "dados errados" desfaz a punição que veio deste mesmo registro.
  if ((await redis.get<{ id?: string }>(chaveBloqueio(r.cliente)))?.id === id) await redis.del(chaveBloqueio(r.cliente));
  await redis.set(chaveCpf(r.cpfHash), r.cliente, { nx: true });
  const { dadosCifrados: _apagado, ...semDados } = r;
  void _apagado;
  await redis.set(chaveRegistro(id), { ...semDados, ...revisao });
  await marcarPedido(id, null);
  return true;
}
