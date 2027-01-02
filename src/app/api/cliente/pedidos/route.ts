import { NextRequest, NextResponse } from "next/server";
import { lerSessaoCliente } from "@/lib/clienteAuth";
import { buscarClientePorId } from "@/lib/clientes";
import { redis } from "@/lib/redis";
import { lerBilhetesArquivados } from "@/lib/arquivoBilhetesCliente.server";
import { chaveRotaGpsAtiva, type RotaGpsAtiva } from "@/lib/acessoGpsPedido.server";
import { gpsPodeSerExibido, rotaCorresponde } from "@/lib/rotaGpsVisivel.server";
import type { LocalizacaoEntregador, PedidoEntregador } from "@/types/entregador";
import {
  filtrarPedidosDoCliente,
  ordenarPedidosMaisNovoPrimeiro,
  paraResumoPublico,
  type PedidoClienteFonte,
  type PedidoClienteResumo,
} from "@/lib/clientePedidos";

// GET /api/cliente/pedidos — histórico completo do cliente autenticado.
//
// Identidade vem só da sessão verificada no servidor (cookie HttpOnly ou
// sessão opaca via Bearer — ver lerSessaoCliente).
// Nunca aceita telefone/clienteId por query — não há nenhum searchParam lido
// aqui, de propósito. Sem sessão válida -> sempre 401 (cookie ausente, token
// inválido ou cliente inexistente tratam-se igual, mesma resposta genérica).
export async function GET(req: NextRequest) {
  // Sessão via cookie HttpOnly ou, em navegadores sem cookie confiável
  // (WhatsApp no iPhone), via Authorization: Bearer com sessão opaca.
  const payload = await lerSessaoCliente(req);
  if (!payload) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });

  const cliente = await buscarClientePorId(payload.clienteId);
  if (!cliente) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });

  let pedidos: PedidoClienteFonte[] = [];
  let historico: PedidoClienteResumo[];
  try {
    // Ordem intencional: o cron grava o papel antes de remover a origem.
    // Ler a origem primeiro evita um buraco momentâneo durante o arquivamento.
    pedidos = (await redis.get<PedidoClienteFonte[]>("pedidos")) || [];
    historico = await lerBilhetesArquivados(cliente.clienteId, cliente.telefone);
  } catch (err) {
    console.error("[ChefeBot] Erro ao buscar pedidos do cliente:", err);
    return NextResponse.json({ error: "Falha ao carregar pedidos" }, { status: 502 });
  }

  // clienteId direto (pedidos criados depois da Área do Cliente) + telefone
  // verificado (pedidos antigos, sem clienteId, anteriores à Área do
  // Cliente) — deduplicado por id. Inclui ativos, concluídos, cancelados e
  // arquivados: sem corte arbitrário (.slice), o histórico é completo.
  const doCliente = filtrarPedidosDoCliente(pedidos, cliente.clienteId, cliente.telefone);
  const ordenados = ordenarPedidosMaisNovoPrimeiro(doCliente);
  // Só consulta as rotas dos pedidos já filtrados pela sessão. O histórico
  // continua disponível mesmo quando a leitura opcional do GPS falha.
  const ativos = ordenados.filter(p => p.status === "saiu_entrega" && p.tipoEntrega === "delivery" &&
    !p.isArchived && p.endereco !== "Retirada na loja" && p.endereco !== "Consumo no local" && p.entregador?.id);
  const rotasVisiveis = new Set<string>();
  const rotasIniciadas = new Set<string>();
  try {
    if (ativos.length) {
      const chaves = ativos.flatMap(p => {
        const id = p.entregador!.id;
        return [`entregador:pedidos:${id}`, chaveRotaGpsAtiva(id), `loc:${p.id}`];
      });
      const semRepeticao = [...new Set(chaves)];
      const dados = await redis.mget<Array<PedidoEntregador[] | RotaGpsAtiva | LocalizacaoEntregador | null>>(...semRepeticao);
      const porChave = new Map(semRepeticao.map((chave, i) => [chave, dados[i]]));
      const agora = Date.now();
      for (const p of ativos) {
        const id = p.entregador!.id;
        const fila = (porChave.get(`entregador:pedidos:${id}`) ?? null) as PedidoEntregador[] | null;
        const rota = (porChave.get(chaveRotaGpsAtiva(id)) ?? null) as RotaGpsAtiva | null;
        if (rotaCorresponde(rota, p.id) && Array.isArray(fila) &&
            fila.some(item => item.pedidoId === p.id && item.status === "em_rota")) rotasIniciadas.add(p.id);
        if (gpsPodeSerExibido(
          fila,
          rota,
          (porChave.get(`loc:${p.id}`) ?? null) as LocalizacaoEntregador | null,
          p.id, id, agora,
        )) rotasVisiveis.add(p.id);
      }
    }
  } catch {
    // Sem indicar "ao vivo" se o GPS não pôde ser comprovado.
  }
  const resumosAtivos = ordenados.map<PedidoClienteResumo>(p => ({
    ...paraResumoPublico(p),
    ...(rotasVisiveis.has(p.id) ? { rotaAoVivo: true } : {}),
    ...(rotasIniciadas.has(p.id) ? { rotaIniciada: true } : {}),
    // Saiu sem motoboy acionado ou sem pino (Lucas, 2027-01-01): o
    // bilhete diz "A caminho" e abre o mapa com a rota até a casa,
    // nunca "Aguardando entregador" para sempre.
    ...(p.status === "saiu_entrega" && p.tipoEntrega === "delivery" && !p.isArchived &&
      p.endereco !== "Retirada na loja" && p.endereco !== "Consumo no local" &&
      (!p.entregador?.id || p.saidaSemPino) ? { mapaAguardandoLocalizacao: true } : {}),
  }));

  const porId = new Map<string, PedidoClienteResumo>();
  // Ordem do arquivo: vínculo exato antes do fallback legado.
  for (const papel of historico) if (!porId.has(papel.id)) porId.set(papel.id, papel);
  // A fonte atual é canônica; até se um registro antigo tiver o mesmo ID
  // de um pedido hoje não atribuído ao cliente, não devolva o antigo.
  for (const atual of pedidos) if (atual?.id) porId.delete(atual.id);
  for (const resumo of resumosAtivos) porId.set(resumo.id, resumo);
  const resumos = ordenarPedidosMaisNovoPrimeiro([...porId.values()]);

  return new NextResponse(JSON.stringify({ pedidos: resumos }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
