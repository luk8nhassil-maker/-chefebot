// Auditoria de pontos e prêmios de UM cliente — só regras puras, sem I/O.
// Cruza três registros independentes: o extrato de pontos, o histórico
// permanente de pedidos entregues e o resultado congelado de cada ciclo.
// Aponta divergências para uma pessoa conferir; nunca acusa fraude.
import { calcularSaldoEstrelas, classificarOrigemMovimentoPontos, type MovimentoPontos } from "../fidelidade";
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
  /** Pedidos de quem este cliente indicou, pelo id do indicado: provam de onde veio o ponto. */
  pedidosIndicados: Record<string, EventoAnalitico[]>;
};

export type OrigemAuditoria = "compra" | "indicacao" | "apoio" | "bonus" | "presente" | "ajuste" | "desconhecida";
/** "ambos" = ranking e 50 pontos. null = não mexe em saldo nenhum. */
export type ValePara = "ambos" | "ranking" | "cinquenta" | null;

export type Alerta = { nivel: "conferir" | "atencao"; texto: string; pedidoId?: string };

const PEDIDOS_NO_DIA_ATENCAO = 3;
const VALOR_BAIXO_CENTS = 1500;

const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const final4 = (clienteId: string) => clienteId.replace(/\D/g, "").slice(-4);
const reais = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" }).format(ms);

const PREFIXO_REVERSAO = "reversao-resgate:";
const ehReversaoResgate = (m: MovimentoPontos) => m.eventoId?.startsWith(PREFIXO_REVERSAO) ?? false;

/** A retirada de uma indicação é gravada como "estorno:" + evento original. */
const eventoOriginal = (m: MovimentoPontos) => m.eventoId?.replace(/^estorno:/, "");

function origemDe(m: MovimentoPontos): OrigemAuditoria {
  if (m.tipo === "resgatado" || ehReversaoResgate(m)) return "presente";
  const origem = classificarOrigemMovimentoPontos(eventoOriginal(m));
  if (origem === "indicacao" || origem === "apoio") return origem;
  if (m.tipo === "ajuste") return "ajuste";
  return origem === "pedido" ? "compra" : "desconhecida";
}

const deIndicado = (origem: OrigemAuditoria) => origem === "indicacao" || origem === "apoio";

/** `indicacao:{indicadoId}:primeira-compra:{pedido}` ou `apoio:{indicadoId}:expediente:{id}`. */
export function indicadoDoMovimento(m: MovimentoPontos): string | null {
  return deIndicado(origemDe(m)) ? eventoOriginal(m)?.split(":")[1] || null : null;
}

/** Espelha scoreCompetitivo (ranking) e calcularSaldoEstrelas (50 pontos). */
function valeParaDe(m: MovimentoPontos): ValePara {
  if (m.tipo === "resgatado" || ehReversaoResgate(m)) return "cinquenta";
  return ["confirmado", "estornado", "ajuste"].includes(m.tipo) ? "ambos" : null;
}

const pontosLiquidos = (m: MovimentoPontos) =>
  m.tipo === "estornado" || m.tipo === "resgatado" ? -m.pontos : m.tipo === "confirmado" || m.tipo === "ajuste" ? m.pontos : 0;
const somarPontos = (movimentos: MovimentoPontos[], origens: OrigemAuditoria[]) =>
  movimentos.reduce((soma, m) => origens.includes(origemDe(m)) ? soma + pontosLiquidos(m) : soma, 0);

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
  const doCiclo = movimentos.filter((m) => {
    const ms = Date.parse(m.createdAt);
    return m.regraVersao === REGRA_ESTRELAS_V1 && ms >= Date.parse(janela.inicio) && ms < Date.parse(janela.fim);
  });
  return {
    id: janela.id, inicio: janela.inicio, fim: janela.fim, fechado: resultado !== null,
    pontosRecalculados: scoreCompetitivo(movimentos.filter((m) => !ehReversaoResgate(m)), bonus, janela).score,
    pontosCompras: somarPontos(doCiclo, ["compra"]),
    pontosIndicacao: somarPontos(doCiclo, ["indicacao", "apoio"]),
    pontosOutros: somarPontos(doCiclo, ["ajuste", "desconhecida"]),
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
  const estornados = new Set(estrelas.filter((m) => m.tipo === "estornado" && !deIndicado(origemDe(m))).map((m) => m.pedidoId));
  const eventosEstornados = new Set(estrelas.filter((m) => m.tipo === "estornado").map(eventoOriginal));
  // Ponto de indicação aponta para o pedido do INDICADO, nunca deste cliente.
  const pedidoDe = (m: MovimentoPontos) => {
    const indicado = indicadoDoMovimento(m);
    if (!indicado) return m.pedidoId ? pedidoPorId.get(m.pedidoId) : undefined;
    return fontes.pedidosIndicados[indicado]?.find((p) => p.pedidoId === m.pedidoId);
  };
  const alertas: Alerta[] = [];

  const creditos = estrelas.filter((m) => m.tipo === "confirmado");
  const creditadosPorPedido = new Map<string, number>();
  for (const credito of creditos) {
    const pedidoId = credito.pedidoId;
    const pedido = pedidoDe(credito);
    const origem = origemDe(credito);
    if (deIndicado(origem)) {
      const indicado = indicadoDoMovimento(credito);
      if (indicado === clienteId) {
        alertas.push({ nivel: "conferir", pedidoId, texto: `${credito.pontos} pontos por indicar a si mesmo.` });
      } else if (!pedido) {
        alertas.push({ nivel: "conferir", pedidoId, texto: `${credito.pontos} pontos de indicação em ${dia(Date.parse(credito.createdAt))} sem compra entregue da pessoa indicada.` });
      } else if (origem === "indicacao" && pedido.statusAnalitico === "estornado" && !eventosEstornados.has(credito.eventoId)) {
        // Só na primeira compra: no apoio, outro pedido do mesmo dia pode sustentar o ponto.
        alertas.push({ nivel: "conferir", pedidoId, texto: `A compra da pessoa indicada foi cancelada, mas os ${credito.pontos} pontos não foram retirados.` });
      }
      continue;
    }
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
  for (const ajuste of estrelas.filter((m) => m.tipo === "ajuste" && !ehReversaoResgate(m))) {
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
    if (quantidade >= PEDIDOS_NO_DIA_ATENCAO) alertas.push({ nivel: "atencao", texto: `${quantidade} pedidos no mesmo dia (${data}). Vários pedidos pequenos rendem mais pontos que um grande.` });
  }
  // Pedido com pizza grátis fica barato por causa do prêmio, não por divisão de compra.
  const comPizzaGratis = new Set([...premios.map((p) => p.pedidoId), ...estrelas.filter((m) => m.tipo === "resgatado").map((m) => m.pedidoId)]);
  const gratis = validos.filter((p) => comPizzaGratis.has(p.pedidoId));
  const gratisComPontos = gratis.filter((p) => creditadosPorPedido.has(p.pedidoId)).length;
  if (gratisComPontos) alertas.push({ nivel: "atencao", texto: `${contar(gratisComPontos, "pedido com pizza grátis rendeu", "pedidos com pizza grátis renderam")} pontos. Era a regra antiga; os novos não rendem mais.` });
  const baixos = validos.filter((p) => p.estrelasGeradas > 0 && !comPizzaGratis.has(p.pedidoId) && p.valorElegivelCents < VALOR_BAIXO_CENTS).length;
  if (baixos) alertas.push({ nivel: "atencao", texto: `${contar(baixos, "compra foi", "compras foram")} de menos de ${reais(VALOR_BAIXO_CENTS)}. Compra pequena também rende 3 pontos.` });
  const manuais = validos.filter((p) => p.canal === "painel").length;
  if (manuais) alertas.push({ nivel: "atencao", texto: `${contar(manuais, "pedido foi lançado", "pedidos foram lançados")} pela equipe no painel, não pelo cliente.` });

  return {
    final: final4(clienteId), nome: fontes.nome, cadastradoEm: fontes.cadastradoEm,
    resumo: {
      pedidosEntregues: validos.length,
      totalComprasCents: validos.reduce((soma, p) => soma + p.valorElegivelCents, 0),
      pontosDeCompras: somarPontos(estrelas, ["compra"]),
      pontosDeIndicacao: somarPontos(estrelas, ["indicacao", "apoio"]),
      pontosDeBonus: fontes.ciclos.flatMap((c) => c.bonus).reduce((soma, b) => soma + b.pontos, 0),
      saldoCinquenta: calcularSaldoEstrelas(estrelas),
      premios: premios.length,
    },
    alertas: alertas.sort((a, b) => Number(a.nivel === "atencao") - Number(b.nivel === "atencao")),
    ciclos: ciclos.sort((a, b) => b.inicio.localeCompare(a.inicio)),
    premios: premios.map((p) => ({ id: p.id, nivel: p.liga, concedidoEm: p.concedidoEm, estado: p.estado, tetoCents: p.tetoCents, pedidoId: p.pedidoId ?? null })),
    // O débito e a devolução do presente guardam o mesmo id de resgate no fim do evento.
    presentes: estrelas.filter((m) => m.tipo === "resgatado").map((m) => ({
      id: m.movimentoId, quando: m.createdAt, pontos: m.pontos, pedidoId: m.pedidoId ?? null,
      devolvido: estrelas.some((d) => ehReversaoResgate(d) && d.eventoId!.split(":").pop() === m.eventoId?.split(":").pop()),
    })),
    movimentos: [
      ...estrelas.map((m) => {
        const pedido = pedidoDe(m), indicado = indicadoDoMovimento(m);
        return {
          id: m.movimentoId, quando: m.createdAt, tipo: m.tipo as string, pontos: m.pontos, motivo: m.motivo,
          origem: origemDe(m), valePara: valeParaDe(m), indicadoFinal: indicado ? final4(indicado) : null,
          pedidoId: m.pedidoId ?? null, valorCents: pedido?.valorElegivelCents ?? null, canal: pedido?.canal ?? null,
        };
      }),
      ...fontes.ciclos.flatMap((c) => c.bonus.map((b) => ({
        id: b.movimentoId, quando: b.createdAt, tipo: b.pontos < 0 ? "estornado" : "confirmado", pontos: Math.abs(b.pontos), motivo: b.motivo,
        origem: "bonus" as OrigemAuditoria, valePara: "ranking" as ValePara, indicadoFinal: null,
        pedidoId: null, valorCents: null, canal: null,
      }))),
    ].sort((a, b) => Date.parse(b.quando) - Date.parse(a.quando)),
  };
}

export type AuditoriaCliente = ReturnType<typeof montarAuditoriaCliente>;
