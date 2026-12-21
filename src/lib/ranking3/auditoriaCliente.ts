// Auditoria de pontos e prêmios de UM cliente — só regras puras, sem I/O.
// Cruza três registros independentes: o extrato de pontos, o histórico
// permanente de pedidos entregues e o resultado congelado de cada ciclo.
// Aponta divergências para uma pessoa conferir; nunca acusa fraude.
import type { MovimentoPontos } from "../fidelidade";
import type { EventoAnalitico } from "../historicoAnalitico";
import type { MovimentoBonusTemporada } from "../rankingBonusTemporada";
import { calcularEstrelasPorValorElegivel, REGRA_ESTRELAS_V1 } from "../estrelas";
import { FUSO, scoreCompetitivo, type Janela, type Premio, type Resultado } from "./domain";

export type CicloFonte = {
  janela: Janela;
  /** null = ciclo ainda não fechado. */
  resultado: Resultado | null;
  bonus: MovimentoBonusTemporada[];
};

export type FontesAuditoria = {
  clienteId: string;
  nome: string | null;
  cadastradoEm: string | null;
  movimentos: MovimentoPontos[];
  pedidos: EventoAnalitico[];
  ciclos: CicloFonte[];
  premios: Premio[];
};

export type Alerta = { nivel: "conferir" | "atencao"; texto: string; pedidoId?: string };

const PEDIDOS_NO_DIA_ATENCAO = 3;
const VALOR_BAIXO_CENTS = 1500;

const final4 = (clienteId: string) => clienteId.replace(/\D/g, "").slice(-4);
const reais = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" }).format(ms);

/** Mesma chave de deduplicação da apuração oficial (ver Ranking3Store.classificacao). */
function semRepetidos(movimentos: MovimentoPontos[]): MovimentoPontos[] {
  const vistos = new Set<string>();
  return movimentos.filter((m) => {
    const id = m.eventoId || m.movimentoId;
    if (vistos.has(id)) return false;
    vistos.add(id);
    return true;
  });
}

function auditarCiclo(clienteId: string, movimentos: MovimentoPontos[], { janela, resultado, bonus }: CicloFonte) {
  const nivel = !resultado ? null
    : resultado.top10.some((e) => e.clienteId === clienteId) ? 2 as const
    : resultado.normal.some((e) => e.clienteId === clienteId) ? 1 as const
    : null;
  const lista = nivel === 2 ? resultado!.top10 : nivel === 1 ? resultado!.normal : [];
  const indice = lista.findIndex((e) => e.clienteId === clienteId);
  return {
    id: janela.id, inicio: janela.inicio, fim: janela.fim, fechado: resultado !== null,
    pontosRecalculados: scoreCompetitivo(movimentos, bonus, janela).score,
    pontosBonus: bonus.reduce((soma, b) => soma + b.pontos, 0),
    pontosOficiais: indice >= 0 ? lista[indice].score : null,
    nivel, posicao: indice >= 0 ? indice + 1 : null,
    campeaoNivel: resultado?.campeoes.find((c) => c.clienteId === clienteId)?.liga ?? null,
    // Só o final do telefone: basta para comparar sem expor outros clientes.
    classificacao: lista.slice(0, 10).map((e, i) => ({ posicao: i + 1, pontos: e.score, final: final4(e.clienteId), eleMesmo: e.clienteId === clienteId })),
  };
}

export function montarAuditoriaCliente(fontes: FontesAuditoria) {
  const { clienteId, pedidos, premios } = fontes;
  const movimentos = semRepetidos(fontes.movimentos).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const estrelas = movimentos.filter((m) => m.regraVersao === REGRA_ESTRELAS_V1);
  const pedidoPorId = new Map(pedidos.map((p) => [p.pedidoId, p]));
  const estornados = new Set(estrelas.filter((m) => m.tipo === "estornado").map((m) => m.pedidoId));
  const alertas: Alerta[] = [];

  const creditos = estrelas.filter((m) => m.tipo === "confirmado");
  const creditadosPorPedido = new Map<string, number>();
  for (const credito of creditos) {
    const pedidoId = credito.pedidoId;
    const pedido = pedidoId ? pedidoPorId.get(pedidoId) : undefined;
    if (pedidoId) creditadosPorPedido.set(pedidoId, (creditadosPorPedido.get(pedidoId) ?? 0) + 1);
    if (!pedido) {
      alertas.push({ nivel: "conferir", pedidoId, texto: `${credito.pontos} pontos em ${dia(Date.parse(credito.createdAt))} sem pedido entregue correspondente no histórico.` });
      continue;
    }
    const esperado = calcularEstrelasPorValorElegivel(pedido.valorElegivelCents);
    if (credito.pontos !== esperado) {
      alertas.push({ nivel: "conferir", pedidoId, texto: `Pedido de ${reais(pedido.valorElegivelCents)} deu ${credito.pontos} pontos; pela regra seriam ${esperado}.` });
    }
    if (pedido.statusAnalitico === "estornado" && !estornados.has(pedidoId)) {
      alertas.push({ nivel: "conferir", pedidoId, texto: `Pedido cancelado, mas os ${credito.pontos} pontos não foram retirados.` });
    }
  }
  for (const [pedidoId, vezes] of creditadosPorPedido) {
    if (vezes > 1) alertas.push({ nivel: "conferir", pedidoId, texto: `O mesmo pedido deu pontos ${vezes} vezes.` });
  }
  for (const ajuste of estrelas.filter((m) => m.tipo === "ajuste" && !m.eventoId?.startsWith("reversao-resgate:"))) {
    alertas.push({ nivel: "conferir", pedidoId: ajuste.pedidoId, texto: `Ajuste de ${ajuste.pontos} pontos em ${dia(Date.parse(ajuste.createdAt))}: ${ajuste.motivo}` });
  }

  const ciclos = fontes.ciclos.map((ciclo) => auditarCiclo(clienteId, movimentos, ciclo));
  for (const ciclo of ciclos) {
    const periodo = `${dia(Date.parse(ciclo.inicio))} a ${dia(Date.parse(ciclo.fim))}`;
    if (ciclo.pontosOficiais !== null && ciclo.pontosOficiais !== ciclo.pontosRecalculados) {
      alertas.push({ nivel: "conferir", texto: `Ciclo ${periodo}: fechou com ${ciclo.pontosOficiais} pontos, mas o extrato de hoje soma ${ciclo.pontosRecalculados}. Pode ser cancelamento depois do fechamento.` });
    }
    if (ciclo.pontosBonus !== 0) {
      alertas.push({ nivel: "atencao", texto: `Ciclo ${periodo}: ${ciclo.pontosBonus} pontos vieram de bônus, não de compras.` });
    }
  }
  for (const premio of premios) {
    if (premio.origem === "excecao_historica") {
      alertas.push({ nivel: "atencao", texto: `O prêmio de ${dia(Date.parse(premio.concedidoEm))} foi uma concessão especial da primeira temporada.` });
      continue;
    }
    const ciclo = ciclos.find((c) => c.id === premio.temporadaId);
    if (ciclo?.campeaoNivel !== premio.liga) {
      alertas.push({ nivel: "conferir", texto: `O prêmio de ${dia(Date.parse(premio.concedidoEm))} não corresponde ao campeão registrado do ciclo.` });
    }
  }

  const validos = pedidos.filter((p) => p.statusAnalitico === "entregue");
  const porDia = new Map<string, number>();
  for (const p of validos) porDia.set(dia(p.criadoEmMs), (porDia.get(dia(p.criadoEmMs)) ?? 0) + 1);
  for (const [data, quantidade] of porDia) {
    if (quantidade >= PEDIDOS_NO_DIA_ATENCAO) alertas.push({ nivel: "atencao", texto: `${quantidade} pedidos no mesmo dia (${data}). Dividir a compra rende mais pontos.` });
  }
  const baixos = validos.filter((p) => p.valorElegivelCents > 0 && p.valorElegivelCents < VALOR_BAIXO_CENTS).length;
  if (baixos) alertas.push({ nivel: "atencao", texto: `${baixos} pedido(s) abaixo de ${reais(VALOR_BAIXO_CENTS)}. Cada um rende 3 pontos, mesmo sendo pequeno.` });
  const manuais = validos.filter((p) => p.canal === "painel").length;
  if (manuais) alertas.push({ nivel: "atencao", texto: `${manuais} pedido(s) lançado(s) pela equipe no painel, não pelo cliente.` });

  const cicloDe = (ms: number) => ciclos.find((c) => ms >= Date.parse(c.inicio) && ms < Date.parse(c.fim))?.id ?? null;
  return {
    final: final4(clienteId), nome: fontes.nome, cadastradoEm: fontes.cadastradoEm,
    resumo: {
      pedidosEntregues: validos.length,
      totalComprasCents: validos.reduce((soma, p) => soma + p.valorElegivelCents, 0),
      pontosDeCompras: creditos.reduce((soma, m) => soma + m.pontos, 0),
      premios: premios.length,
    },
    alertas: alertas.sort((a, b) => Number(a.nivel === "atencao") - Number(b.nivel === "atencao")),
    ciclos: ciclos.sort((a, b) => b.inicio.localeCompare(a.inicio)),
    premios: premios.map((p) => ({ id: p.id, nivel: p.liga, concedidoEm: p.concedidoEm, estado: p.estado, tetoCents: p.tetoCents, pedidoId: p.pedidoId ?? null })),
    movimentos: estrelas.map((m) => {
      const pedido = m.pedidoId ? pedidoPorId.get(m.pedidoId) : undefined;
      return {
        id: m.movimentoId, quando: m.createdAt, tipo: m.tipo, pontos: m.pontos, motivo: m.motivo,
        pedidoId: m.pedidoId ?? null, valorCents: pedido?.valorElegivelCents ?? null, canal: pedido?.canal ?? null,
        cicloId: cicloDe(Date.parse(m.createdAt)),
      };
    }).reverse(),
    bonus: fontes.ciclos.flatMap((c) => c.bonus.map((b) => ({ id: b.movimentoId, quando: b.createdAt, tipo: b.tipo, pontos: b.pontos, motivo: b.motivo, cicloId: c.janela.id }))),
  };
}

export type AuditoriaCliente = ReturnType<typeof montarAuditoriaCliente>;
