import { iniciarPollingVisivel, type OpcoesPollingVisivel } from "./pollingVisivel";
import type { PagamentoPixStatusPublico, StatusPedidoPublico } from "./pedidoStatusPublico";

const etapasValidas: ReadonlySet<unknown> = new Set(["novo", "em_preparo", "saiu_entrega", "entregue", "cancelado"]);
const pagamentosValidos: ReadonlySet<unknown> = new Set(["aguardando_pix", "pago", "pago_total", "em_revisao", "conferencia_manual", "nao_pix"]);
const MAX_TENTATIVAS = 240;
const TIMEOUT_CONSULTA_MS = 12_000;

type Atualizacao = { status?: StatusPedidoPublico; pagamentoStatus?: PagamentoPixStatusPublico };

type Opcoes = {
  consultar: (sinal: AbortSignal) => Promise<unknown>;
  atualizar: (resultado: Atualizacao) => void;
  maxTentativas?: number;
  ambiente?: OpcoesPollingVisivel["ambiente"];
};

export function iniciarAcompanhamentoCheckout({
  consultar, atualizar, maxTentativas = MAX_TENTATIVAS, ambiente,
}: Opcoes): () => void {
  let encerrado = false;
  let tentativas = 0;
  let pendente: AbortController | undefined;

  const pararPolling = iniciarPollingVisivel({
    intervaloMs: 5000,
    pausarOculto: true,
    ambiente,
    executar: async () => {
      tentativas += 1;
      const controle = new AbortController();
      pendente = controle;
      const limite = setTimeout(() => controle.abort(), TIMEOUT_CONSULTA_MS);
      try {
        const valor = await Promise.resolve().then(() => consultar(controle.signal));
        if (encerrado || controle.signal.aborted || typeof valor !== "object" || valor === null) return;
        const { status, pagamentoStatus } = valor as Record<string, unknown>;
        const atualizacao: Atualizacao = {};
        if (etapasValidas.has(status)) atualizacao.status = status as StatusPedidoPublico;
        if (pagamentosValidos.has(pagamentoStatus)) atualizacao.pagamentoStatus = pagamentoStatus as PagamentoPixStatusPublico;
        if (atualizacao.status || atualizacao.pagamentoStatus) atualizar(atualizacao);
        // Pix pago não conclui o pedido: a atualização de preparo ainda
        // controla o botão "Editar pedido" na tela de confirmação.
        if (status === "entregue" || status === "cancelado") parar();
      } catch {
        // A próxima consulta tenta de novo sem publicar um estado inventado.
      } finally {
        clearTimeout(limite);
        pendente = undefined;
        if (tentativas >= maxTentativas) parar();
      }
    },
  });

  function parar() {
    if (encerrado) return;
    encerrado = true;
    pararPolling();
    pendente?.abort();
  }

  return parar;
}
