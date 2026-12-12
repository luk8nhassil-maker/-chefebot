import { NextRequest, NextResponse } from "next/server";
import { buscarComanda, comRodadasNormalizadas } from "@/lib/comandas";
import { adquirirMutexEdicao, liberarMutexEdicao, lockEdicaoAtivo, limparEdicaoExpiradaSeNecessario, type PedidoComEdicao } from "@/lib/pedidoEdicao";
import { adquirirMutexPedidos, liberarMutexPedidos, MutexPedidosIndisponivelError } from "@/lib/pedidosConcorrencia";
import { redis } from "@/lib/redis";
import { lerSessaoSalao } from "@/lib/salaoAuth";
import { ERRO_ESCRITA_SALAO_PREVIEW, escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";
import { persistirStatusCozinhaSalao } from "@/lib/salaoCozinhaFence.server";
import { ehPedidoSalaoParaInicioAutomatico } from "@/lib/salaoCozinhaAutomatica";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";

export const dynamic = "force-dynamic";

type PedidoOperacional = PedidoComEdicao & {
  tipoEntrega?: string;
  endereco?: string;
  pagamento?: string;
  horarioInicio?: string;
  statusAtualizadoEm?: string;
  preparoIniciadoEm?: string;
  preparoConcluidoEm?: string;
};

const responder = (body: object, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const mudou = () => responder({ ok: false, error: "O pedido está sendo atualizado. Confira o status e tente novamente." }, 409);
const idValido = (valor: string) => /^[A-Za-z0-9_-]{1,120}$/.test(valor);

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; rodadaId: string }> }) {
  if (escritaSalaoBloqueadaNoPreview()) return responder({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, 403);
  const origem = process.env.VERCEL_ENV === "production" ? "https://chefedapizza.com.br" : req.nextUrl.origin;
  if (req.headers.get("origin") !== origem) return responder({ ok: false, error: "Abra pelo Salão para continuar." }, 403);
  const authAdminConfigurada = (process.env.NODE_ENV !== "production" && process.env.VERCEL_ENV !== "production") || Boolean(process.env.AUTH_SECRET?.trim());
  if (!await lerSessaoSalao(req) && !(authAdminConfigurada && await lerSessaoAdministrativa(req))) {
    return responder({ ok: false, error: "Entre novamente no Salão." }, 401);
  }

  const { id, rodadaId } = await params;
  if (!idValido(id) || !idValido(rodadaId)) return responder({ ok: false, error: "Confira o bilhete e tente novamente." }, 400);
  try {
    const comanda = await buscarComanda(id);
    const rodada = comanda && comRodadasNormalizadas(comanda).rodadas?.find(item => item.id === rodadaId);
    if (rodada?.status !== "enviada" || !rodada.pedidoId) return responder({ ok: false, error: "Confirme o pedido antes de mandar para a cozinha." }, 404);
    // O navegador só identifica comanda e rodada. O pedido oficial é sempre
    // resolvido pelo vínculo salvo; não é possível apontar para outro pedido.
    const pedidoId = rodada.pedidoId;
    const tokenEdicao = await adquirirMutexEdicao(pedidoId);
    if (!tokenEdicao) return mudou();
    try {
      const tokenGlobal = await adquirirMutexPedidos();
      try {
        const pedidos = (await redis.get<PedidoOperacional[]>("pedidos")) || [];
        const indice = pedidos.findIndex(p => p?.id === pedidoId);
        const original = pedidos[indice];
        if (!original || original.tipoEntrega !== "dine_in" || original.isArchived) {
          return responder({ ok: false, error: "Pedido do Salão indisponível." }, 404);
        }
        if (original.status === "em_preparo" || original.status === "saiu_entrega" || original.status === "entregue") {
          return responder({ ok: true, status: original.status, deduplicado: true });
        }
        if (!ehPedidoSalaoParaInicioAutomatico(original) || comanda?.status === "fechada") {
          return responder({ ok: false, error: "Este pedido não pode voltar para a cozinha." }, 409);
        }
        if (lockEdicaoAtivo(original)) {
          return responder({ ok: false, error: "Conclua a edição do pedido antes de mandar para a cozinha." }, 409);
        }
        const agora = new Date();
        const { pedido } = limparEdicaoExpiradaSeNecessario(original, agora.getTime());
        const iso = agora.toISOString();
        const novos = [...pedidos];
        novos[indice] = {
          ...pedido,
          status: "em_preparo",
          statusAtualizadoEm: iso,
          preparoIniciadoEm: iso,
          preparoConcluidoEm: undefined,
          horarioInicio: pedido.horarioInicio || agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }),
        };
        const resultado = await persistirStatusCozinhaSalao({
          pedidos: novos, pedidoId, statusAnterior: original.status, revisaoAnterior: original.revision, tokenGlobal, tokenEdicao,
          // O clique do Salão controla a impressão explicitamente. Não dispara
          // a impressão silenciosa do Atendimento nem mensagens do WhatsApp.
          solicitarImpressao: false,
        });
        return resultado.ok ? responder({ ok: true, status: "em_preparo", deduplicado: false }) : mudou();
      } finally { await liberarMutexPedidos(tokenGlobal); }
    } finally { await liberarMutexEdicao(pedidoId, tokenEdicao); }
  } catch (erro) {
    if (erro instanceof MutexPedidosIndisponivelError) return mudou();
    return responder({ ok: false, error: "Não foi possível confirmar o envio. Confira o status e tente novamente." }, 503);
  }
}
