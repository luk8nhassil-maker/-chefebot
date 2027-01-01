// Cron do pacote ChefBot (área 12), a cada 5 min:
// - varredura de silêncio (resgate 10 só com texto aprovado — hoje não
//   aprovado, não envia; desistência 30 zera em silêncio);
// - conferência do WhatsApp (só lê a Evolution; alimenta o sinal do painel);
// - disparo de pedidos agendados vencidos (idempotente, um por vez).
// O pedido agendado já nasce no checkout com `agendadoPara`; o disparo
// confirma que ele existe e marca a entrada na cozinha — nunca cria
// pedido duplicado nem cobra Pix de novo.

import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { enviarTextoWhatsApp } from "@/lib/whatsappMensagem";
import { dispararVencidos } from "@/lib/chefbot-pacote/agendamento";
import { varreduraSilencioPacote } from "@/lib/chefbot-pacote/integracao/hooks";
import { repositorioAgendadosRedis } from "@/lib/chefbot-pacote/integracao/persistencia";
import { mutarPedidos } from "@/lib/pedidosConcorrencia";
import { lerRoboNovoAtivo } from "@/lib/roboNovo";
import { conferirWhatsapp } from "@/lib/sinalWhatsapp";

type PedidoCron = { id: string; agendadoPara?: string; agendadoDisparadoEm?: string };

export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const silencio = !(await lerRoboNovoAtivo(redis as never)) ? { avaliados: 0, resgates: 0, desistencias: 0 } : await varreduraSilencioPacote(redis as never, async (phone, texto) => {
    const resultado = await enviarTextoWhatsApp(phone, texto, { maxAttempts: 1 });
    return Boolean(resultado?.ok);
  }).catch(() => ({ avaliados: 0, resgates: 0, desistencias: 0 }));

  const disparos = await dispararVencidos<{ pedidoId: string }>({
    repositorio: repositorioAgendadosRedis(redis as never),
    agoraISO: new Date().toISOString(),
    despachante: {
      enviarParaCozinha: async (agendado, chaveIdempotencia) => {
        const pedidoId = agendado.payload.pedidoId;
        let existe = false;
        await mutarPedidos<PedidoCron, void>((pedidos) => {
          const i = pedidos.findIndex((p) => p.id === pedidoId);
          if (i < 0) return { persistir: false, resultado: undefined };
          existe = true;
          if (pedidos[i].agendadoDisparadoEm) return { persistir: false, resultado: undefined };
          const atualizados = [...pedidos];
          atualizados[i] = {
            ...atualizados[i],
            agendadoDisparadoEm: new Date().toISOString(),
          };
          return { persistir: true, pedidos: atualizados, resultado: undefined };
        });
        if (!existe) throw new Error(`pedido agendado ${chaveIdempotencia} não encontrado`);
        return { pedidoCozinhaId: pedidoId };
      },
    },
  }).catch(() => []);

  await conferirWhatsapp().catch(() => {
    console.error("[sinal-whatsapp] falha ao conferir");
  });

  return NextResponse.json({ ok: true, silencio, disparos });
}
