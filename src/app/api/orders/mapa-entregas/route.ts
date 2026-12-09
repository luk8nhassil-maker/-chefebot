import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { redis } from "@/lib/redis";
import { lerDestinoConfirmado, type PedidoDestinoFonte } from "@/lib/destinoEntrega.server";
import { chaveRotaGpsAtiva, type RotaGpsAtiva } from "@/lib/acessoGpsPedido.server";
import { entregadorIdValido, pedidoIdValido } from "@/lib/entregadorAuth";
import { gpsPodeSerExibido, rotaCorresponde } from "@/lib/rotaGpsVisivel.server";
import { pedidoReservadoPeloEntregador } from '@/lib/pedidosPainelOperacional';
import { CHAVE_REVISAO_PEDIDOS } from "@/lib/pedidosConcorrencia";
import type { EntregadorCadastro, LocalizacaoEntregador, PedidoEntregador } from "@/types/entregador";

const headers = { "Cache-Control": "private, no-store" };
const MAX_DESTINOS = 24;
const resposta = (body: object, status = 200) => NextResponse.json(body, { status, headers });

type PedidoMapa = PedidoDestinoFonte & {
  entregador?: { id?: string };
  cancelamentoSolicitado?: boolean;
  saidaSemPino?: true;
  reservaCozinhaEm?: string;
};

type Ponto = { lat: number; lng: number };
type DestinoMapa = {
  pedidoId: string;
  destino: Ponto;
  estado: "pendente" | "em_rota";
  localizacao?: Ponto & { timestamp: number };
};

function elegivel(p: PedidoMapa) {
  return pedidoIdValido(p.id) && !p.isArchived && !p.cancelamentoSolicitado && !p.saidaSemPino && !pedidoReservadoPeloEntregador(p) &&
    p.tipoEntrega === "delivery" && (p.status === "em_preparo" || p.status === "saiu_entrega");
}

export async function GET(req: NextRequest) {
  if (process.env.CHEFE_MAPA_ATENDIMENTO !== "1") return resposta({ ok: false, error: "Indisponível" }, 404);
  try {
    // Mesma sessão de /api/orders, nunca usa credenciais cliente/entregador.
    const token = req.cookies.get("auth-token")?.value;
    const auth = token && process.env.AUTH_SECRET?.trim() ? await verifyToken(token) : null;
    if (!auth || !["atendente", "admin"].includes(auth.role)) {
      return resposta({ ok: false, error: "Não autorizado" }, 401);
    }

    const [pedidos, revisao] = await redis.mget<[PedidoMapa[] | null, number | null]>("pedidos", CHAVE_REVISAO_PEDIDOS);
    const elegiveis = (pedidos ?? []).filter(elegivel);
    // Prioriza saídas para o limite nunca ser tomado pela fila de preparo.
    const candidatos = [
      ...elegiveis.filter(p => p.status === "saiu_entrega"),
      ...elegiveis.filter(p => p.status === "em_preparo"),
    ].slice(0, MAX_DESTINOS);
    if (candidatos.length === 0) return resposta({ ok: true, destinos: [], semPino: [], limitado: false });

    const pontos = await Promise.all(candidatos.map(p => lerDestinoConfirmado(p)));
    const fontes = candidatos.flatMap((p, i) => pontos[i] ? [{ p, ponto: pontos[i] }] : []);
    const semPino = candidatos.flatMap((p, i) => pontos[i] ? [] : [p.id]);
    const ativos = fontes.filter(({ p }) => p.status === "saiu_entrega" && entregadorIdValido(p.entregador?.id));
    const ids = [...new Set(ativos.map(({ p }) => p.entregador!.id!))];
    // MGET lê a foto de GPS/sessão/fila junto da revisão final, sem mutex
    // e sem varrer o Redis. Se o estado operacional mudou, a leitura é descartada.
    const dados = await redis.mget<unknown[]>(
      CHAVE_REVISAO_PEDIDOS,
      ...(ids.length ? ["entregadores"] : []),
      ...ids.flatMap(id => [chaveRotaGpsAtiva(id), `entregador:pedidos:${id}`]),
      ...ativos.map(({ p }) => `loc:${p.id}`),
    );
    if (String(dados[0] ?? "") !== String(revisao ?? "")) {
      return resposta({ ok: false, error: "Os pedidos acabaram de mudar. Tente novamente." }, 409);
    }
    const cadastrados = ids.length && Array.isArray(dados[1]) ? dados[1] as EntregadorCadastro[] : [];
    const idsHabilitados = new Set(cadastrados.filter(d => d.ativo).map(d => d.id));
    const sessoes = new Map(ids.map((id, i) => [id, {
      ativa: dados[2 + i * 2] as RotaGpsAtiva | null,
      fila: dados[3 + i * 2] as PedidoEntregador[] | null,
    }]));
    const amostras = new Map(ativos.map(({ p }, i) => [p.id, dados[2 + ids.length * 2 + i] as LocalizacaoEntregador | null]));

    const agora = Date.now();
    const destinos: DestinoMapa[] = fontes.map(({ p, ponto }) => {
      const item: DestinoMapa = { pedidoId: p.id, destino: { lat: ponto.lat, lng: ponto.lng }, estado: "pendente" };
      const id = p.entregador?.id;
      const registro = id ? sessoes.get(id) : undefined;
      if (!id || !idsHabilitados.has(id) || p.status !== "saiu_entrega" || !registro ||
          !rotaCorresponde(registro.ativa, p.id) || !Array.isArray(registro.fila) ||
          !registro.fila.some(f => f.pedidoId === p.id && f.status === "em_rota")) return item;
      item.estado = "em_rota";
      const loc = amostras.get(p.id) ?? null;
      if (gpsPodeSerExibido(registro.fila, registro.ativa, loc, p.id, id, agora)) {
        item.localizacao = { lat: loc.lat, lng: loc.lng, timestamp: loc.timestamp };
      }
      return item;
    });
    return resposta({ ok: true, destinos, semPino, limitado: elegiveis.length > MAX_DESTINOS });
  } catch {
    return resposta({ ok: false, error: "Não foi possível carregar o mapa agora" }, 503);
  }
}

