import { redis } from "./redis";
import { mutarPedidos } from "./pedidosConcorrencia";
import { processarEfeitosPedidoEntregue, type PedidoParaEfeitosFidelidade } from "./fidelidadeEfeitos";

export const CHAVE_ENTREGAS_PENDENTES = "entregador:entregas:efetivar";
export const JANELA_DESFAZER_MS = 60_000;
type Entrega = PedidoParaEfeitosFidelidade & { entregaEfetivarDepoisDe?: number };

export async function efetivarEntregaPendente(id: string) {
  const agora = Date.now();
  const prazo = await redis.zscore(CHAVE_ENTREGAS_PENDENTES, id);
  if (prazo === null || prazo > agora) return;
  const pedido = await mutarPedidos<Entrega, Entrega | "aguardar" | null>((pedidos) => {
    const atual = pedidos.find(p => p.id === id);
    if (!atual || atual.status !== "entregue" || atual.entregaEfetivarDepoisDe === undefined)
      return { persistir: false, resultado: null };
    if (atual.entregaEfetivarDepoisDe > agora) return { persistir: false, resultado: "aguardar" };
    if (!atual.premioRankingId || atual.premioRankingEntregueEm) return { persistir: false, resultado: atual };
    const atualizado = { ...atual, premioRankingEntregueEm: new Date(agora).toISOString() };
    return { persistir: true, pedidos: pedidos.map(p => p.id === id ? atualizado : p), resultado: atualizado };
  });
  if (pedido === "aguardar") return;
  if (pedido) await processarEfeitosPedidoEntregue(pedido, { verificarStatusAtual: true });
  // Não descarte agendamento de uma nova entrega se esta leitura ficou antiga.
  await redis.eval(`
local prazo = redis.call("ZSCORE", KEYS[1], ARGV[1])
if prazo and tonumber(prazo) <= tonumber(ARGV[2]) then
  return redis.call("ZREM", KEYS[1], ARGV[1])
end
return 0
`, [CHAVE_ENTREGAS_PENDENTES], [id, String(agora)]);
}

// Respaldo do cron diário já existente. Consulta só as entradas vencidas e
// separa falhas por pedido; uma indisponibilidade não interrompe a retenção.
export async function processarEntregasConfirmadasPendentes(processar = efetivarEntregaPendente): Promise<number> {
  const ids = await redis.zrange<string[]>(CHAVE_ENTREGAS_PENDENTES, "-inf", Date.now(), { byScore: true, offset: 0, count: 15 });
  let falhas = 0;
  for (const id of ids) {
    try { await processar(id); } catch { falhas++; }
  }
  return falhas;
}
