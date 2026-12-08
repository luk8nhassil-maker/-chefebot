import { NextResponse } from "next/server";
import { mutarPedidos } from "@/lib/pedidosConcorrencia";
import { timestampCriacaoPedido } from "@/lib/expedienteOperacional";
import { ehProjetoVercelLegado } from "@/lib/vercelProjeto";
import { ranking3 } from "@/lib/ranking3/server";
import { prepararPedidoFinanceiro, type PedidoFinanceiroArquivado } from "@/lib/arquivoFinanceiroPedidos.server";
import { emPreviewVercel } from "@/lib/previewSafety";
import { processarEntregasConfirmadasPendentes } from "@/lib/efetivarEntrega.server";

import { prepararBilheteCliente, type BilheteClienteArquivado } from "@/lib/arquivoBilhetesCliente.server";

type Pedido = {
  id: string;
  status: string;
  horario?: string;
  data?: string;
  isArchived?: boolean;
  [key: string]: unknown;
};

const SETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const segredo = process.env.CRON_SECRET;
  if (!segredo || auth !== `Bearer ${segredo}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (ehProjetoVercelLegado()) {
    return NextResponse.json({ ok: true, skipped: true, motivo: "projeto_vercel_legado" });
  }

  if (emPreviewVercel()) {
    return NextResponse.json({ ok: true, skipped: true, motivo: "preview" });
  }

  try {
    const falhas = await processarEntregasConfirmadasPendentes().catch(() => 1);
    if (falhas) console.warn("[ChefeBot][entregas] Há confirmações aguardando nova tentativa.");
    const agoraMs = Date.now();

    // Regra operacional: pedido não-resolvido nunca é arquivado/removido
    // automaticamente. Ele atravessa a virada das 03:00 como pendência até que
    // uma pessoa registre uma decisão. O cron fica restrito à retenção de
    // pedidos TERMINAIS antigos e não controla mais a identidade do expediente.
    const { total, removidos, mantidos, pendentesArquivo } = await mutarPedidos<
      Pedido,
      { total: number; removidos: number; mantidos: number; pendentesArquivo: number }
    >(async (pedidosFrescos) => {
      // Só consulta direitos de pedidos já candidatos à retenção. Lote pequeno
      // sob o mesmo mutex; não conserva endereço/telefone indefinidamente após
      // a prova de entrega/cancelamento ter sido reconciliada na carteira.
      const ids = [...new Set(pedidosFrescos.filter((p) => {
        const criado = timestampCriacaoPedido(p, agoraMs);
        return p.premioRankingId && ["entregue", "cancelado"].includes(p.status) && criado !== null && agoraMs - criado >= SETE_DIAS_MS;
      }).map((p) => String(p.premioRankingId)))].slice(0, 20);
      const direitos = new Map(await Promise.all(ids.map(async (id) => [id, await ranking3().premio(id)] as const)));
      const arquivoFinanceiro: PedidoFinanceiroArquivado[] = [];
      const arquivoBilhetes: BilheteClienteArquivado[] = [];
      let pendentesArquivo = 0;
      const limpo = pedidosFrescos.filter((p: Pedido) => {
        if (p.premioRankingId) {
          const direito = direitos.get(String(p.premioRankingId));
          const reconciliado = direito && ((direito.estado === "entregue" && direito.pedidoId === p.id) || (p.status === "cancelado" && !p.premioRankingEntregueEm && direito.pedidoId !== p.id));
          if (!reconciliado) return true;
        }
        if (!["entregue", "cancelado"].includes(p.status)) return true;

        // Usa a mesma fonte temporal do expediente. Pedidos legados cujo
        // instante não pode ser determinado ficam preservados em vez de serem
        // apagados por uma inferência frágil baseada apenas em HH:MM.
        const criadoEm = timestampCriacaoPedido(p, agoraMs);
        if (criadoEm === null) return true;
        if (agoraMs - criadoEm < SETE_DIAS_MS) return true;
        const registro = prepararPedidoFinanceiro(p, agoraMs);
        if (!registro) {
          pendentesArquivo++;
          return true;
        }
        // Sem guardar o bilhete de um cliente identificável, não remova a origem.
        try {
          const bilhete = prepararBilheteCliente(p, registro.totalCentavos);
          if (bilhete) arquivoBilhetes.push(bilhete);
        } catch {
          pendentesArquivo++;
          return true;
        }
        arquivoFinanceiro.push(registro);
        return false;
      });

      const resultado = {
        total: pedidosFrescos.length,
        removidos: pedidosFrescos.length - limpo.length,
        mantidos: limpo.length,
        pendentesArquivo,
      };

      return pedidosFrescos.length !== limpo.length
        ? { persistir: true, pedidos: limpo, resultado, arquivoFinanceiro, arquivoBilhetes }
        : { persistir: false, resultado };
    });

    // O contador usa uma chave por expediente e TTL próprio. Deletar uma chave
    // por data de calendário aqui poderia cortar a numeração no meio do turno;
    // por isso o cron não mexe mais no contador.
    if (pendentesArquivo > 0) {
      console.warn("[ChefeBot][arquivo-financeiro] Pedidos mantidos para conferência:", pendentesArquivo);
    }
    return NextResponse.json({
      ok: true,
      acao: "limpeza_historico_terminal",
      total,
      removidos,
      mantidos,
      pendentesArquivo,
    });
  } catch {
    console.error("[ChefeBot][arquivo-financeiro] Falha ao arquivar e limpar pedidos.");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
