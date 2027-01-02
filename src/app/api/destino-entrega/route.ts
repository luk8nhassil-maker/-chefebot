import { lerMapaEntregaPublicado } from "@/lib/editorAreasMapaPublicacao.server";
import { NextRequest, NextResponse } from "next/server";
import { toleranciaPontoEntrega } from "@/lib/toleranciaPontoEntrega";
import { CLIENTE_COOKIE, lerSessaoCliente } from "@/lib/clienteAuth";
import { buscarClientePorId } from "@/lib/clientes";
import { pedidoPertenceAoCliente } from "@/lib/clientePedidos";
import { redis } from "@/lib/redis";
import { inferirPontoEntrega } from "@/lib/bairroNaDivisa";
import mapa from "@/lib/delivery-local-fixtures/mapa-teste.json";
import { pedidoIdValido } from "@/lib/entregadorAuth";
import { compararAcessosGps } from "@/lib/acessoGpsPedido.server";
import { adquirirMutexPedidos, liberarMutexPedidos } from "@/lib/pedidosConcorrencia";
import { aceitaConfirmarDestino, aceitaGravarDestino, elegivelParaDestino, gravarDestinoConfirmado, lerDestinoConfirmado, lerPontoConfirmado, type PedidoDestinoFonte } from "@/lib/destinoEntrega.server";

type Pedido = PedidoDestinoFonte & { statusToken?: string; acompanhamentoToken?: string };
const semCache = { headers: { "Cache-Control": "private, no-store" } };
const resposta = (data: object, status = 200) => NextResponse.json(data, { ...semCache, status });
const fechado = () => resposta({ ok: false, erro: "Local da entrega indisponível." }, 404);

async function pedidoAtual(id: string): Promise<Pedido | undefined> {
  return (await redis.get<Pedido[]>("pedidos"))?.find(p => p.id === id);
}

async function dono(req: NextRequest, pedido: Pedido): Promise<boolean> {
  if (compararAcessosGps(pedido.statusToken || pedido.acompanhamentoToken, req.headers.get("x-chefe-pedido"))) return true;
  const sessao = await lerSessaoCliente(req);
  if (!sessao) return false;
  const cliente = await buscarClientePorId(sessao.clienteId);
  return !!cliente && pedidoPertenceAoCliente(pedido, cliente.clienteId, cliente.telefone);
}

function temCredencial(req: NextRequest): boolean {
  return req.cookies.has(CLIENTE_COOKIE) || req.headers.has("authorization") || req.headers.has("x-chefe-pedido");
}

function mesmaOrigem(req: NextRequest): boolean {
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  try {
    const origin = new URL(req.headers.get("origin") || "");
    return origin.host === req.headers.get("host") &&
      (origin.protocol === "https:" || (origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname)));
  } catch { return false; }
}

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("pedidoId");
    if (!pedidoIdValido(id) || !temCredencial(req)) return fechado();
    const p = await pedidoAtual(id);
    if (!p || !(aceitaConfirmarDestino(p) || (p.status === "saiu_entrega" && elegivelParaDestino(p))) || !await dono(req, p)) return fechado();
    return resposta({ ok: true, confirmado: !!await lerDestinoConfirmado(p) });
  } catch { return resposta({ ok: false, erro: "Não consegui verificar o local." }, 503); }
}

export async function POST(req: NextRequest) {
  try {
    if (!mesmaOrigem(req) || !temCredencial(req)) return fechado();
    const id = req.nextUrl.searchParams.get("pedidoId");
    if (!pedidoIdValido(id)) return fechado();
    if (!req.headers.get("content-type")?.startsWith("application/json")) return resposta({ ok: false }, 415);
    if (Number(req.headers.get("content-length")) > 256) return resposta({ ok: false }, 413);
    const reader = req.body?.getReader();
    if (!reader) return resposta({ ok: false }, 400);
    const decoder = new TextDecoder();
    let texto = "", bytes = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 256) { void reader.cancel().catch(() => {}); return resposta({ ok: false }, 413); }
      texto += decoder.decode(value, { stream: true });
    }
    let corpo: unknown;
    try { corpo = JSON.parse(texto + decoder.decode()); } catch { return resposta({ ok: false }, 400); }
    const ponto = lerPontoConfirmado(corpo);
    if (!ponto) return resposta({ ok: false, erro: "Não consegui confirmar o ponto. Seu endereço digitado continua valendo." }, 422);
    const antes = await pedidoAtual(id);
    if (!antes || !await dono(req, antes) || !await aceitaGravarDestino(antes)) return fechado();
    // Pino é auxiliar, nunca pode redirecionar a entrega para outro bairro
    // mantendo uma taxa calculada para o bairro do endereço escrito.
    const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const bairro = normalizar(antes.bairro ?? "");
    const precisao = toleranciaPontoEntrega(corpo as object, 45);
    if (precisao === null) return resposta({ ok: false }, 422);
    const { areas } = await lerMapaEntregaPublicado();
    const nomesEquivalentes = new Set([bairro, ...areas.filter(a => normalizar(a.chave) === bairro).map(a => normalizar(a.bairro))]);
    const area = inferirPontoEntrega({ lat: ponto.lat, lon: ponto.lng, accuracy: precisao }, mapa, areas, (name: string) => nomesEquivalentes.has(normalizar(name)), (corpo as { origem?: unknown }).origem);
    if (!bairro || !area || area.edge || !nomesEquivalentes.has(normalizar(area.district ?? ""))) {
      return resposta({ ok: false, erro: "Não consegui confirmar o ponto no bairro do pedido. Seu endereço digitado continua valendo." }, 422);
    }

    const l = await adquirirMutexPedidos();
    try {
      const p = await pedidoAtual(id);
      if (!p || !await dono(req, p) || !await aceitaGravarDestino(p)) return fechado();
      // Não associe o ponto confirmado numa aba antiga a um endereço alterado.
      if (p.revision !== antes.revision || p.endereco !== antes.endereco || p.bairro !== antes.bairro ||
          p.enderecoNumero !== antes.enderecoNumero || p.referencia !== antes.referencia) return resposta({ ok: false, erro: "O endereço mudou. Atualize para conferir." }, 409);
      await gravarDestinoConfirmado(p, ponto);
    } finally {
      await liberarMutexPedidos(l);
    }
    return resposta({ ok: true, confirmado: true });
  } catch { return resposta({ ok: false, erro: "Não consegui salvar. Seu endereço digitado continua valendo." }, 503); }
}
