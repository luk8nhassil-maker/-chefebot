import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { lerDestinoConfirmado, type PedidoDestinoFonte } from "@/lib/destinoEntrega.server";
import { CLIENTE_COOKIE, lerSessaoCliente } from "@/lib/clienteAuth";
import { buscarClientePorId } from "@/lib/clientes";
import { pedidoPertenceAoCliente, type PedidoClienteFonte } from "@/lib/clientePedidos";
import { compararAcessosGps, validarAcessoGpsPedido, chaveRotaGpsAtiva, type RotaGpsAtiva } from "@/lib/acessoGpsPedido.server";
import { coordenadaValida, gpsPodeSerExibido, rotaCorresponde } from "@/lib/rotaGpsVisivel.server";
import { pontoSalvoDaConfig } from "@/app/configuracoes/pontoPizzaria";
import { autenticarEntregador, pedidoIdValido } from "@/lib/entregadorAuth";
import type {
  LocalizacaoEntregador,
  LocalizacaoPublica,
  PedidoEntregador,
} from "@/types/entregador";

type PedidoMain = PedidoClienteFonte & PedidoDestinoFonte & {
  entregador?: { id: string };
  endereco?: string;
  statusToken?: string;
  acompanhamentoToken?: string;
};

function emEntrega(pedido: PedidoMain): boolean {
  return pedido.status === "saiu_entrega" && !pedido.isArchived &&
    (pedido.tipoEntrega === "delivery" || !pedido.tipoEntrega) &&
    pedido.endereco !== "Retirada na loja" && pedido.endereco !== "Consumo no local";
}

export async function POST(req: NextRequest) {
  try {
    const auth = await autenticarEntregador(req);
    if (!auth) {
      return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const pedidoId = body?.pedidoId;
    const lat = body?.lat;
    const lng = body?.lng;
    const temQualidade = body?.accuracy !== undefined || body?.timestamp !== undefined;
    const agora = Date.now();
    if (
      !pedidoIdValido(pedidoId) ||
      !coordenadaValida(lat, -90, 90) ||
      !coordenadaValida(lng, -180, 180) ||
      (temQualidade && (!coordenadaValida(body.accuracy, 0, 100) ||
        !coordenadaValida(body.timestamp, agora - 10_000, agora + 1_000)))
    ) {
      return NextResponse.json({ ok: false, error: "Localização inválida" }, { status: 400 });
    }

    const filaKey = `entregador:pedidos:${auth.entregador.id}`;
    const [fila, principais, ativa] = await Promise.all([
      redis.get<PedidoEntregador[]>(filaKey),
      redis.get<PedidoMain[]>("pedidos"),
      redis.get<RotaGpsAtiva>(chaveRotaGpsAtiva(auth.entregador.id)),
    ]);
    const pedidoFila = (fila ?? []).find((pedido) => pedido.pedidoId === pedidoId);
    const pedidoMain = (principais ?? []).find((pedido) => pedido.id === pedidoId);

    if (pedidoMain?.entregador?.id && pedidoMain.entregador.id !== auth.entregador.id) {
      return NextResponse.json({ ok: false, error: "Pedido não autorizado" }, { status: 403 });
    }
    if (!pedidoFila || !pedidoMain) {
      return NextResponse.json({ ok: false, error: "Pedido não encontrado" }, { status: 404 });
    }
    if (pedidoMain.entregador?.id !== auth.entregador.id) {
      return NextResponse.json({ ok: false, error: "Pedido não autorizado" }, { status: 403 });
    }
    if (pedidoFila.status !== "em_rota" || !emEntrega(pedidoMain) || !rotaCorresponde(ativa, pedidoId) || body?.sessaoGpsId !== ativa.sessaoId) {
      return NextResponse.json({ ok: false, error: "Pedido não está em rota" }, { status: 409 });
    }

    const rateKey = `entregador:rate:localizacao:${auth.entregador.id}:${pedidoId}`;
    const permitido = await redis.set(rateKey, "1", { nx: true, ex: 3 });
    if (!permitido) {
      return NextResponse.json({ ok: false, error: "Atualizações muito frequentes" }, { status: 429 });
    }

    const localizacao: LocalizacaoEntregador = {
      entregadorId: auth.entregador.id,
      pedidoId,
      lat,
      lng,
      timestamp: temQualidade ? Math.min(agora, body.timestamp) : agora,
      sessaoGpsId: ativa.sessaoId,
    };
    await redis.set(`loc:${pedidoId}`, localizacao, { ex: 45 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível atualizar a localização" }, { status: 503 });
  }
}

const semCache = { "Cache-Control": "private, no-store" };
const mapaIndisponivel = () => NextResponse.json({ ok: false, error: "Localização indisponível" }, { status: 404, headers: semCache });

async function podeVerRota(req: NextRequest, pedido: PedidoMain, entregadorId?: string): Promise<boolean> {
  if ((entregadorId && validarAcessoGpsPedido(req.headers.get("x-chefe-rota"), pedido.id, entregadorId)) ||
      compararAcessosGps(pedido.statusToken || pedido.acompanhamentoToken, req.headers.get("x-chefe-pedido"))) return true;
  const sessao = await lerSessaoCliente(req);
  if (!sessao) return false;
  const cliente = await buscarClientePorId(sessao.clienteId);
  return !!cliente && pedidoPertenceAoCliente(pedido, cliente.clienteId, cliente.telefone);
}

// "Sair sem enviar link": não há motoboy nem GPS. Mostra só a rota entre dois
// pontos reais — pizzaria (salva no painel) e casa (confirmada pelo cliente).
// Falta um deles: indisponível, nunca um ponto inventado.
async function rotaAteACasa(pedido: PedidoMain) {
  const [destino, config] = await Promise.all([
    lerDestinoConfirmado(pedido).catch(() => null),
    redis.get<{ enderecoLat?: unknown; enderecoLng?: unknown }>("config:pizzaria"),
  ]);
  const pizzaria = config && pontoSalvoDaConfig(config);
  if (!destino || !pizzaria) return mapaIndisponivel();
  const publica: LocalizacaoPublica = { pedidoId: pedido.id, ...pizzaria, timestamp: Date.now(), destino, rotaSemMotoboy: true };
  return NextResponse.json(publica, { headers: semCache });
}

export async function GET(req: NextRequest) {
  try {
    const pedidoId = req.nextUrl.searchParams.get("pedidoId");
    if (!pedidoIdValido(pedidoId)) return mapaIndisponivel();
    if (!req.cookies.has(CLIENTE_COOKIE) && !req.headers.has("authorization") &&
        !req.headers.has("x-chefe-rota") && !req.headers.has("x-chefe-pedido")) return mapaIndisponivel();

    const pedidos = await redis.get<PedidoMain[]>("pedidos");
    const pedido = pedidos?.find(p => p.id === pedidoId);
    const entregadorId = pedido?.entregador?.id;
    if (!pedido || !emEntrega(pedido) || !await podeVerRota(req, pedido, entregadorId)) return mapaIndisponivel();
    if (!entregadorId) return await rotaAteACasa(pedido);

    const [fila, ativa, localizacao, ponto] = await Promise.all([
      redis.get<PedidoEntregador[]>(`entregador:pedidos:${entregadorId}`),
      redis.get<RotaGpsAtiva>(chaveRotaGpsAtiva(entregadorId)),
      redis.get<LocalizacaoEntregador>(`loc:${pedidoId}`),
      lerDestinoConfirmado(pedido).catch(() => null),
    ]);
    const agora = Date.now();
    if (!Array.isArray(fila) || !fila.some(p => p.pedidoId === pedidoId && p.status === "em_rota") ||
        !rotaCorresponde(ativa, pedidoId)) return mapaIndisponivel();

    // Revalida o estado após as leituras paralelas antes de entregar a amostra.
    // Não deixe a leitura de uma rota antiga sobreviver à troca de corrida.
    const [pedidosConfirmados, ativaConfirmada] = await Promise.all([
      redis.get<PedidoMain[]>("pedidos"),
      redis.get<RotaGpsAtiva>(chaveRotaGpsAtiva(entregadorId)),
    ]);
    const confirmado = pedidosConfirmados?.find(p => p.id === pedidoId);
    if (!confirmado || !emEntrega(confirmado) || confirmado.entregador?.id !== entregadorId ||
        confirmado.clienteId !== pedido.clienteId || confirmado.telefone !== pedido.telefone ||
        confirmado.statusToken !== pedido.statusToken || confirmado.acompanhamentoToken !== pedido.acompanhamentoToken ||
        !rotaCorresponde(ativaConfirmada, pedidoId) || ativaConfirmada.sessaoId !== ativa.sessaoId) return mapaIndisponivel();

    // Não autorize reaproveitar uma amostra de outro vínculo ou rodada.
    if (localizacao && (localizacao.entregadorId !== entregadorId || localizacao.pedidoId !== pedidoId ||
        localizacao.sessaoGpsId !== ativa.sessaoId || !Number.isFinite(localizacao.timestamp) ||
        localizacao.timestamp < ativa.iniciouEm || localizacao.timestamp > agora)) return mapaIndisponivel();
    if (!gpsPodeSerExibido(fila, ativa, localizacao, pedidoId, entregadorId, agora)) {
      return NextResponse.json({ ok: false, code: "SEM_LEITURA_RECENTE", desde: ativa.iniciouEm },
        { status: 404, headers: semCache });
    }
    const destino = ponto && confirmado.endereco === pedido.endereco && confirmado.revision === pedido.revision &&
      confirmado.bairro === pedido.bairro && confirmado.enderecoNumero === pedido.enderecoNumero &&
      confirmado.referencia === pedido.referencia ? ponto : null;
    const publica: LocalizacaoPublica = { pedidoId, lat: localizacao.lat, lng: localizacao.lng, timestamp: localizacao.timestamp, ...(destino ? { destino } : {}) };
    return NextResponse.json(publica, { headers: semCache });
  } catch {
    return NextResponse.json({ ok: false, error: "Não foi possível carregar a localização" }, { status: 503, headers: semCache });
  }
}
