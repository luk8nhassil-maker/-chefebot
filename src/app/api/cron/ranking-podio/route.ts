import { NextResponse } from "next/server";
import { ehHorarioDisparoPodioWhatsapp } from "@/lib/rankingPodioWhatsapp";
import { VERCEL_PROJECT_CHEFEBOT_OFICIAL } from "@/lib/vercelProjeto";
import { processarAvisosRanking3 } from "@/lib/ranking3/notifications";
import { ranking3, ranking3Ativo } from "@/lib/ranking3/server";
import { obterElegibilidadeRankingNoCorte } from "@/lib/consentimentoRanking";

export const maxDuration = 30;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Mensagem proativa real: fail-closed em qualquer ambiente que não seja
  // exatamente a produção oficial do ChefeBot.
  if (process.env.VERCEL_ENV !== "production") {
    return NextResponse.json({ ok: true, skipped: true, motivo: "ambiente_nao_producao" });
  }
  if (process.env.VERCEL_PROJECT_ID !== VERCEL_PROJECT_CHEFEBOT_OFICIAL) {
    return NextResponse.json({ ok: true, skipped: true, motivo: "projeto_nao_oficial" });
  }

  const agoraMs = Date.now();
  // Vercel Cron usa UTC. O vercel.json chama 21:00 UTC (=18:00 no fuso
  // operacional atual), mas a rota também valida a hora local para impedir
  // disparo acidental/manual fora da janela.
  if (!ehHorarioDisparoPodioWhatsapp(agoraMs)) {
    return NextResponse.json({ ok: true, skipped: true, motivo: "fora_horario_18h" });
  }

  try {
    if (ranking3Ativo()) {
      // Segundo ponto de recuperação, reaproveitando a invocação já existente.
      // Não depende de WhatsApp habilitado nem de um cliente abrir o site.
      const recuperacao = await ranking3().recuperar(agoraMs, obterElegibilidadeRankingNoCorte, 1);
      return NextResponse.json({ recuperacao, ...await processarAvisosRanking3(agoraMs) });
    }
    // O aviso diário do Pódio acabou junto com o ranking nas telas do cliente
    // (Brito, 2027-01-02). Só os avisos de pizza já ganha continuam acima.
    return NextResponse.json({ ok: true, skipped: true, motivo: "ranking_encerrado_para_cliente" });
  } catch (err) {
    console.error("[ranking-podio-whatsapp] cron falhou fechado", {
      erro: err instanceof Error ? err.name : "erro_inesperado",
    });
    return NextResponse.json({ ok: false, error: "falha_processamento_podio" }, { status: 500 });
  }
}
