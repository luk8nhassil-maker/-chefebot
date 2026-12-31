import { NextRequest, NextResponse } from "next/server";
import { validarTokenCardapio, mascararPhone, mascararTelefoneExibicao } from "@/lib/cardapioToken";
import { sincronizarCronometroInatividade } from "@/lib/inatividadeConversa";
import { derivarClienteIdPorTelefone } from "@/lib/fidelidade";
import { criarVinculoCookieComportamento, behaviorAnalyticsEnabled } from "@/lib/behaviorAnalytics";
import { aberturaLinkPacote } from "@/lib/chefbot-pacote/integracao/hooks";
import { redis } from "@/lib/redis";

// Resolve o token `?t=` do link do cardápio enviado pelo WhatsApp.
// NUNCA devolve o phone completo ao navegador — apenas os 4 últimos dígitos
// para a confirmação leve no checkout ("vinculado ao WhatsApp final 1234").
// O vínculo real do pedido é resolvido server-side no POST /api/pedido-app.
export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get("t");
    // Pacote ChefBot: ?c=codigo irmão — abrir NÃO prova clique do dono
    // e NÃO zera relógio de silêncio; código morto = cardápio normal.
    const codigo = req.nextUrl.searchParams.get("c");
    if (codigo && !token) {
      const abertura = await aberturaLinkPacote(redis as never, codigo).catch(() => null);
      return NextResponse.json(
        { ok: Boolean(abertura?.valido), origem: "whatsapp", codigoValido: Boolean(abertura?.valido) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const resolvido = await validarTokenCardapio(token);
    if (!resolvido) {
      return NextResponse.json({ ok: false });
    }
    // Cliente abriu o cardápio digital pelo link — mesmo sinal de "está
    // ativo" que uma resposta no WhatsApp: pausa o cronômetro de
    // cancelamento por inatividade (ver src/lib/inatividadeConversa.ts).
    // Autor "cliente" só avança a geração (invalida ticks pendentes), nunca
    // registra uma mensagem falsa no histórico da conversa. Nunca pode
    // impedir a resposta normal deste endpoint (o vínculo do token já foi
    // resolvido com sucesso nesse ponto).
    try {
      await sincronizarCronometroInatividade(resolvido.phone, "cliente");
    } catch {
      // best-effort — nunca bloqueia a resolução do token
    }
    // phoneMascarado: formato de exibição "(45) 9••••-0691" para confirmação. O telefone completo nunca volta ao navegador.
    const monitoramentoAtivo = behaviorAnalyticsEnabled();
    const response = NextResponse.json({
      ok: true,
      origem: "whatsapp",
      monitoramentoAtivo,
      phoneFinal: mascararPhone(resolvido.phone),
      phoneMascarado: mascararTelefoneExibicao(resolvido.phone),
    }, { headers: { "Cache-Control": "no-store" } });

    // Associa a navegação após validar o link oficial. Cookie HttpOnly contém
    // somente pseudônimo assinado, tem finalidade restrita à telemetria e não autentica pedidos.
    if (monitoramentoAtivo) {
      const clienteId = derivarClienteIdPorTelefone(resolvido.phone);
      const tokenComportamento = clienteId ? criarVinculoCookieComportamento(clienteId) : null;
      if (tokenComportamento) response.cookies.set("behavior-link-v1", tokenComportamento, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/api/comportamento",
        maxAge: 30 * 24 * 60 * 60,
      });
    }
    return response;
  } catch {
    return NextResponse.json({ ok: false });
  }
}
