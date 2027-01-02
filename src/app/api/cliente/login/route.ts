import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { cancelarOtp, gerarOtp, OTP_TTL_SEGUNDOS, podeReenviarOtp } from "@/lib/clienteAuth";
import { sanitizeTelefoneCliente } from "@/lib/clientes";
import { validarTokenCardapio } from "@/lib/cardapioToken";
import { enviarTextoWhatsApp } from "@/lib/whatsappMensagem";

function sanitizePhoneEnvio(telefone: string): string {
  const digits = telefone.replace(/\D/g, "");
  return digits.startsWith("55") && digits.length >= 12 ? digits : "55" + digits;
}

// true = confirmado ou ainda pode chegar (fila/resultado incerto).
// false = não saiu; quem chama cancela o código e avisa sem fingir envio.
async function enviarOtpPorWhatsapp(telefone: string, codigo: string): Promise<boolean> {
  // Guarda de segurança do E2E HTTP local (scripts/e2e-ranking-gamificacao-http.mjs
  // + scripts/run-e2e-ranking-http.sh): com CHEFEBOT_E2E=1, o código já foi
  // gerado e gravado no Redis LOCAL de teste por gerarOtp (chamado antes
  // desta função) — a aplicação NUNCA chama a Evolution API real neste modo,
  // mesmo que EVOLUTION_API_URL/EVOLUTION_API_KEY estejam configuradas no
  // ambiente (ex.: herdadas de .env.local). Fora do E2E, CHEFEBOT_E2E nunca é
  // "1" e este guard não muda nada do comportamento de produção/dev normal.
  if (process.env.CHEFEBOT_E2E === "1") {
    console.log("[ChefeBot] CHEFEBOT_E2E=1 — OTP gerado só no Redis de teste; Evolution nunca é chamada.");
    return true;
  }
  const texto = `Seu código para entrar no ChefeBot é: *${codigo}*\n\nVale por 5 minutos.`;
  try {
    const resultado = await enviarTextoWhatsApp(sanitizePhoneEnvio(telefone), texto, {
      prioridade: "critica", maxAttempts: 1, expiresAt: Date.now() + OTP_TTL_SEGUNDOS * 1000,
    });
    if (resultado.ok) return true;
    // Fila, timeout e rede são incertos: o código ainda pode chegar, então
    // ele continua válido. Os demais motivos são recusa definitiva.
    if (["queued_pending", "timeout", "network_error", "ambiguous"].includes(resultado.motivo ?? "")) {
      console.error("[ChefeBot] OTP ainda sem confirmação do provider.");
      return true;
    }
    if (resultado.motivo === "provider_not_configured") {
      console.log("[ChefeBot] Provider de WhatsApp não configurado — OTP não enviado.");
    } else {
      console.error("[ChefeBot] OTP não enviado pelo provider.");
    }
    return false;
  } catch {
    console.error("[ChefeBot] Erro ao enviar OTP por WhatsApp.");
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // Fluxo de número reconhecido (link do WhatsApp): o destino do OTP é
    // SEMPRE o phone resolvido do token no servidor — qualquer `telefone`
    // presente no body é ignorado nesse modo, para que um cliente não consiga
    // trocar o destino pelo DevTools. Token inválido/expirado devolve um erro
    // genérico com `vinculoInvalido` para o front voltar ao fluxo manual.
    const waToken = typeof body?.waToken === "string" && body.waToken ? body.waToken : null;
    let telefone: string;
    if (waToken) {
      const resolvido = await validarTokenCardapio(waToken);
      if (!resolvido) {
        return NextResponse.json(
          { ok: false, error: "Não conseguimos confirmar seu WhatsApp. Digite seu número.", vinculoInvalido: true },
          { status: 401 }
        );
      }
      telefone = sanitizeTelefoneCliente(resolvido.phone);
    } else {
      telefone = sanitizeTelefoneCliente(body?.telefone || "");
    }
    if (telefone.length < 10) {
      return NextResponse.json({ ok: false, error: "Telefone inválido" }, { status: 400 });
    }

    const podeEnviar = await podeReenviarOtp(telefone);
    if (!podeEnviar) {
      return NextResponse.json({ ok: false, error: "Aguarde antes de pedir um novo código" }, { status: 429 });
    }

    const codigo = await gerarOtp(telefone);
    const envioAceito = await enviarOtpPorWhatsapp(telefone, codigo);
    if (!envioAceito) {
      await cancelarOtp(telefone);
      return NextResponse.json(
        { ok: false, error: "Não conseguimos enviar o código agora. Tente de novo em instantes." },
        { status: 503 }
      );
    }

    // Código de suporte da tentativa (traceId): aleatório, curto, sem PII —
    // correlaciona telemetria/logs de UMA tentativa sem expor nada.
    // Prefixo alfabético garante que o identificador de suporte nunca forme
    // uma sequência de 6 dígitos confundível com o OTP nos logs.
    const traceId = `P3-X${randomUUID().replace(/[^A-Z0-9]/gi, "").slice(0, 5).toUpperCase()}`;
    console.log(`[ChefeBot] perfil3-telemetria evt=otp_requested ok=- motivo=- v=srv trace=${traceId}`);
    return NextResponse.json({ ok: true, traceId });
  } catch (error) {
    console.error("[ChefeBot] Erro no login do cliente:", error);
    return NextResponse.json({ ok: false, error: "Erro interno" }, { status: 500 });
  }
}
