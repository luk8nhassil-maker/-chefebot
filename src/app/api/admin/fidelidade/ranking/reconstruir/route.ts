// Repara somente a projeção da temporada ativa; não apura prêmios ou altera o extrato.
import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth";
import { obterExtratoPontos } from "@/lib/fidelidade";
import { REGRA_ESTRELAS_V1 } from "@/lib/estrelas";
import { consultarEventosPorPeriodo } from "@/lib/historicoAnalitico";
import { lerTemporadaAtivaParaRecalculo } from "@/lib/temporadas";
import { calcularScoreDaTemporada, listarMembrosProjecaoRanking, obterScoreProjecaoRanking } from "@/lib/rankingClientes";
import { projetarScoreRankingComBonus } from "@/lib/rankingScoreTemporada";
import { obterBonusCompeticaoDaTemporada } from "@/lib/rankingBonusTemporada";
import { chaveLockScoreRanking, comBloqueioGamificacaoComToken } from "@/lib/rankingGamificacaoLock";
import { chaveClientes } from "@/lib/ranking3/store";
import { redis } from "@/lib/redis";

const TENANT = "default";
const LIMITE = 500;
const LOTE = 10;

export async function POST(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value;
  const perfil = token ? await verifyToken(token) : null;
  if (!perfil || !["admin", "dev"].includes(perfil.role as string)) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const tenantPedido = req.nextUrl.searchParams.get("tenantId");
  if (tenantPedido && tenantPedido !== TENANT) return NextResponse.json({ error: "Loja não suportada pelo recálculo" }, { status: 400 });
  const aplicar = req.nextUrl.searchParams.get("aplicar") === "1";
  let atualizados = 0;
  let falhas = 0;
  try {
    const temp = await lerTemporadaAtivaParaRecalculo(TENANT);
    const inicio = Date.parse(temp?.ativadaEm ?? "");
    const agora = Date.now();
    const fim = temp?.fimEm ? Date.parse(temp.fimEm) : Number.POSITIVE_INFINITY;
    if (!temp || !Number.isFinite(inicio) || inicio > agora || !(fim > agora)) {
      return NextResponse.json({ ok: false, error: "Nenhuma temporada ativa com período válido." }, { status: 409 });
    }

    if (aplicar && req.nextUrl.searchParams.get("temporada") !== temp.temporadaId) {
      return NextResponse.json({ ok: false, error: "Confira o recálculo para a temporada atual antes de aplicar." }, { status: 409 });
    }
    const v3 = temp.temporadaId.startsWith("r3-");
    const limite = Math.min(fim, agora + (v3 ? 1 : 0));
    const existentes = new Set(await listarMembrosProjecaoRanking(TENANT, temp.temporadaId));
    const indexados = v3
      ? await redis.smembers(chaveClientes(TENANT))
      : (await consultarEventosPorPeriodo(TENANT, inicio, limite))
         .filter((evento) => evento.statusAnalitico === "entregue").map((evento) => evento.clienteId);
    const participantes = [...new Set([...existentes, ...indexados])].filter(Boolean);
    if (participantes.length > LIMITE) {
      return NextResponse.json({ ok: false, error: "A temporada excede o limite deste reparo. Nenhum ponto foi alterado." }, { status: 409 });
    }
    async function lerBase(id: string, corte: number) {
      const movimentos = await obterExtratoPontos(id);
      const relevantes = movimentos.filter((movimento) => {
        if (movimento.regraVersao !== REGRA_ESTRELAS_V1
          || !(["confirmado", "ajuste", "estornado"].includes(movimento.tipo) || (!v3 && movimento.tipo === "resgatado"))) return false;
        const data = Date.parse(movimento.createdAt);
        if (!Number.isFinite(data)) throw new Error("data_do_extrato_invalida");
        if (data < inicio || (v3 ? data >= corte : data > corte)) return false;
        if (!Number.isFinite(movimento.pontos) || movimento.clienteId !== id) throw new Error("lancamento_do_extrato_invalido");
        return true;
      });
      return { ...calcularScoreDaTemporada(relevantes, inicio, corte, v3), temLancamento: relevantes.length > 0 };
    }
    // Pré-checagem antes de qualquer escrita. Não confundir extrato ausente com zero.
    const elegiveis: string[] = [];
    let fontesInsuficientes = 0;
    let reducoesBloqueadas = 0;
    for (let i = 0; i < participantes.length; i += LOTE) {
      const revisados = await Promise.all(participantes.slice(i, i + LOTE).map(async (id) => {
        const [base, bonus, projetado] = await Promise.all([
          lerBase(id, limite), obterBonusCompeticaoDaTemporada(TENANT, temp.temporadaId, id),
          obterScoreProjecaoRanking(TENANT, temp.temporadaId, id),
        ]);
        if (!Number.isFinite(bonus)) throw new Error("bonus_do_extrato_invalido");
        const atual = projetado ?? 0;
        const fonte = base.temLancamento || bonus > 0;
        return { id, fonte, semFonteComScore: !fonte && atual > 0, reduz: fonte && base.score + bonus < atual };
      }));
      for (const item of revisados) {
        if (item.semFonteComScore) fontesInsuficientes++;
        if (item.reduz) reducoesBloqueadas++;
        if (item.fonte && !item.reduz) elegiveis.push(item.id);
      }
    }
    if (fontesInsuficientes || reducoesBloqueadas) return NextResponse.json({
      ok: false, fontesInsuficientes, reducoesBloqueadas,
      error: `Nenhum ponto foi alterado. ${fontesInsuficientes} sem dados suficientes e ${reducoesBloqueadas} com possível redução para revisar.`,
    }, { status: 409 });

    if (!aplicar) return NextResponse.json({
      ok: true, simulacao: true, temporadaId: temp.temporadaId, clientesVerificados: participantes.length, clientesRecalculaveis: elegiveis.length,
      cobertura: v3 ? "indice_v3_e_placar" : "entregas_indexadas_e_placar",
    });

    for (let i = 0; i < elegiveis.length; i += LOTE) {
      const atual = await lerTemporadaAtivaParaRecalculo(TENANT);
      if (atual?.temporadaId !== temp.temporadaId || atual.ativadaEm !== temp.ativadaEm || atual.fimEm !== temp.fimEm) {
        falhas += elegiveis.length - i;
        break;
      }
      const resultados = await Promise.allSettled(elegiveis.slice(i, i + LOTE).map(async (id) => {
        const chave = chaveLockScoreRanking(TENANT, temp.temporadaId, id);
        await comBloqueioGamificacaoComToken(chave, async (token) => {
          const instante = Date.now();
          if (instante >= fim) throw new Error("temporada_encerrada");
          const base = await lerBase(id, Math.min(fim, instante + (v3 ? 1 : 0)));
          await projetarScoreRankingComBonus(TENANT, temp.temporadaId, id, base.score, base.primeiroAtingidoEm ?? inicio, {
            lock: { chave, token },
            validarBonus: (bonus) => {
              if (!Number.isFinite(bonus)) throw new Error("bonus_do_extrato_invalido");
              if (!base.temLancamento && bonus <= 0) throw new Error("fonte_do_score_indisponivel");
            },
          });
        });
      }));
      atualizados += resultados.filter((resultado) => resultado.status === "fulfilled").length;
      falhas += resultados.filter((resultado) => resultado.status === "rejected").length;
    }
    if (falhas) return NextResponse.json({
      ok: false, clientesProcessados: atualizados, falhas,
      error: `Recálculo incompleto: ${atualizados} atualizado(s), ${falhas} pendente(s). Confira novamente antes de repetir.`,
    }, { status: 503 });
    return NextResponse.json({ ok: true, temporadaId: temp.temporadaId, clientesProcessados: atualizados });
  } catch {
    return NextResponse.json({
      ok: false, clientesProcessados: atualizados, falhas,
      error: atualizados ? `Recálculo interrompido após ${atualizados} atualizações.` : "Não foi possível conferir as fontes do ranking.",
    }, { status: 503 });
  }
}
