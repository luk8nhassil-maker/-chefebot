import "server-only";
import { clienteIdDoTelefone } from "./clientes";
import { chaveConta, lerContas, ordenarContas } from "./contaCliente";
import { calcularSaldoEstrelas, classificarOrigemMovimentoPontos } from "./fidelidade";
import { ranking3 } from "./ranking3/server";
import { redis } from "./redis";
import { formasDoTelefone } from "./telefone";

const PREFIXOS = ["perfil-cliente:", "fidelidade:pontos:estado:cli_", "fidelidade:pontos:extrato:cli_"];

async function telefonesComConta(): Promise<string[]> {
  const telefones = new Set<string>();
  for (const prefixo of PREFIXOS) {
    let cursor = "0";
    do {
      const [proximo, chaves] = await redis.scan(cursor, { match: `${prefixo}*`, count: 500 });
      cursor = String(proximo);
      for (const chave of chaves) telefones.add(chave.slice(prefixo.length));
    } while (cursor !== "0");
  }
  return [...telefones];
}

/**
 * Números que hoje têm mais de uma conta, para a equipe decidir se junta.
 * Só leitura: não decide a conta de ninguém e não mexe em ponto nenhum.
 */
export async function listarContasRepetidas() {
  const porNumero = new Map<string, Set<string>>();
  for (const telefone of await telefonesComConta()) {
    const [padrao] = formasDoTelefone(telefone);
    if (padrao) porNumero.set(padrao, (porNumero.get(padrao) ?? new Set()).add(telefone));
  }
  const suspeitos = [...porNumero].filter(([, formas]) => formas.size > 1);
  const store = ranking3();
  const repetidas = [];
  for (const [padrao, formas] of suspeitos) {
    // Pedido só previsto ou cancelado não é conta: não há ponto nem cadastro a juntar.
    const contas = (await lerContas([...formas])).filter((c) => c.perfil || c.extrato.some((m) => m.tipo !== "previsto" && m.tipo !== "cancelado"));
    if (contas.length < 2) continue;
    const decidida = await redis.get<string | number>(chaveConta(padrao));
    const ordenadas = ordenarContas(contas);
    const principal = ordenadas.find((c) => c.forma === String(decidida)) ?? ordenadas[0];
    const detalhes = await Promise.all(ordenadas.map(async (c) => ({
      principal: c === principal,
      nome: c.perfil?.nome ?? null,
      cadastradoEm: c.perfil?.createdAt ?? null,
      pontos: calcularSaldoEstrelas(c.extrato),
      pedidos: new Set(c.extrato.filter((m) => m.tipo === "confirmado" && classificarOrigemMovimentoPontos(m.eventoId) === "pedido").map((m) => m.pedidoId)).size,
      premios: (await store.carteira(clienteIdDoTelefone(c.forma))).length,
    })));
    repetidas.push({
      ddd: padrao.slice(2, 4), final: padrao.slice(-4),
      nome: detalhes.find((d) => d.nome)?.nome ?? null,
      pontosJuntos: detalhes.reduce((soma, d) => soma + d.pontos, 0),
      contas: detalhes.sort((a, b) => Number(b.principal) - Number(a.principal)),
    });
  }
  return repetidas.sort((a, b) => b.pontosJuntos - a.pontosJuntos);
}

export type ContaRepetida = Awaited<ReturnType<typeof listarContasRepetidas>>[number];
