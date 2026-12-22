import { redis } from "./redis";
import { clienteIdDoTelefone, sanitizeTelefoneCliente, type Cliente } from "./clientes";
import { obterExtratoPontos, type MovimentoPontos } from "./fidelidade";
import { usaPresente, type PedidoComPremio } from "./premioDoPedido";
import { formasDoTelefone } from "./telefone";

export const chaveConta = (formaPadrao: string) => `cliente:conta:v1:${formaPadrao}`;

type Conta = { forma: string; perfil: Cliente | null; extrato: MovimentoPontos[] };

export const lerContas = (formas: string[]): Promise<Conta[]> => Promise.all(formas.map(async (forma) => {
  const [perfil, extrato] = await Promise.all([
    redis.get<Cliente>(`perfil-cliente:${forma}`),
    obterExtratoPontos(clienteIdDoTelefone(forma)),
  ]);
  return { forma, perfil: perfil ?? null, extrato };
}));

/** Com cadastro vem antes: é a conta que o cliente enxerga ao entrar. Depois, a que mais pontuou. */
export function ordenarContas(contas: Conta[], recebida?: string): Conta[] {
  const cadastro = (c: Conta) => c.perfil ? (c.perfil.fidelidadeAtivadaEm ? 2 : 1) : 0;
  const creditos = (c: Conta) => c.extrato.filter((m) => m.tipo === "confirmado").length;
  return [...contas].sort((a, b) =>
    cadastro(b) - cadastro(a) || creditos(b) - creditos(a) || Number(b.forma === recebida) - Number(a.forma === recebida));
}

/**
 * Um número, uma conta. A fidelidade identifica o cliente pelos dígitos do
 * telefone, e o mesmo número chega com ou sem o 55 e com ou sem o nono dígito.
 * Aqui fica decidido, uma única vez e para sempre, qual das formas é a conta
 * dele: a que já existe ou, para cliente novo, a que chegou primeiro. Nenhum
 * saldo é movido; contas repetidas antigas aparecem em contasRepetidas.server.ts.
 */
export async function contaDoTelefone(telefone: string): Promise<string> {
  const recebida = sanitizeTelefoneCliente(telefone);
  const formas = formasDoTelefone(recebida);
  if (!formas.length) return recebida;
  const chave = chaveConta(formas[0]);
  const decidida = await redis.get<string | number>(chave);
  if (decidida) return String(decidida);

  const [escolhida] = ordenarContas(await lerContas(formas), recebida);
  // NX: duas decisões ao mesmo tempo nunca separam o cliente de novo.
  if (await redis.set(chave, escolhida.forma, { nx: true })) return escolhida.forma;
  return String((await redis.get<string | number>(chave)) ?? escolhida.forma);
}

/** Devolve o pedido com o telefone da conta que recebe (ou devolve) os pontos. */
export async function pedidoNaContaDoCliente<T extends PedidoComPremio & { id: string; telefone?: string }>(pedido: T): Promise<T> {
  // Presente: o pedido já nasceu com o telefone da conta dona do presente.
  if (!pedido.telefone || usaPresente(pedido)) return pedido;
  const original = sanitizeTelefoneCliente(pedido.telefone);
  const conta = await contaDoTelefone(original);
  if (conta === original) return pedido;
  // Pedido de antes desta regra: o estorno sai da mesma conta que recebeu.
  const extrato = await obterExtratoPontos(clienteIdDoTelefone(original));
  if (extrato.some((m) => m.pedidoId === pedido.id && m.tipo !== "previsto")) return pedido;
  return { ...pedido, telefone: conta };
}
