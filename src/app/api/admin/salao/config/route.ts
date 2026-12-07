import { NextRequest, NextResponse } from "next/server";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { definirWhatsappAtendimentoSalao, obterConfigSalao } from "@/lib/salaoAuth";
import { ERRO_ESCRITA_SALAO_PREVIEW, escritaSalaoBloqueadaNoPreview } from "@/lib/salaoAmbiente";
import { normalizarTelefoneBrasil } from "@/lib/telefone";
import { enviarTextoWhatsApp } from "@/lib/whatsappMensagem";

export const dynamic = "force-dynamic";

const SALAO_LOGIN_URL = "https://chefedapizza.com.br/salao/login";

// Configuração do WhatsApp do atendimento do Salão — só admin/dev (mesmo
// nível de acesso restrito de /setup e /configuracoes sensíveis). Não é um
// segredo (é um número de contato), então pode voltar em texto claro no GET.
function autorizado(role: string | undefined): boolean {
  return role === "admin" || role === "dev";
}

export async function GET(req: NextRequest) {
  const sessao = await lerSessaoAdministrativa(req);
  if (!sessao || !autorizado(sessao.role)) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }
  const config = await obterConfigSalao();
  return NextResponse.json({
    ok: true,
    configurado: !!config.whatsappAtendimento,
    whatsappAtendimento: config.whatsappAtendimento ?? "",
    atualizadoEm: config.atualizadoEm,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const sessao = await lerSessaoAdministrativa(req);
  if (!sessao || !autorizado(sessao.role)) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }

  if (escritaSalaoBloqueadaNoPreview()) {
    return NextResponse.json({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "Payload inválido" }, { status: 400 });
  }
  const { acao, whatsappAtendimento } = body;
  if (acao !== undefined && acao !== "salvar" && acao !== "enviar") {
    return NextResponse.json({ ok: false, error: "Ação inválida" }, { status: 400 });
  }
  const numero = typeof whatsappAtendimento === "string" ? normalizarTelefoneBrasil(whatsappAtendimento) : null;
  if (!numero) {
    return NextResponse.json({ ok: false, error: "Informe um número de WhatsApp válido, com DDD" }, { status: 400 });
  }

  if (acao === "enviar") {
    const config = await obterConfigSalao();
    if (config.whatsappAtendimento !== numero.nacional) {
      return NextResponse.json({ ok: false, error: "O número salvo mudou. Abra a janela de novo antes de enviar." }, { status: 409 });
    }
  } else {
    await definirWhatsappAtendimentoSalao(numero.nacional);
    if (acao === "salvar") {
      return NextResponse.json({ ok: true, whatsappAtendimento: numero.nacional });
    }
  }

  // Sem ação explícita, mantém o contrato da página administrativa antiga.
  const envio = await enviarTextoWhatsApp(
    `55${numero.nacional}`,
    `Este é o WhatsApp de atendimento cadastrado para o salão.\n\nAcesse o terminal aqui: ${SALAO_LOGIN_URL}`
  ).catch(() => ({ ok: false }));
  return NextResponse.json({ ok: true, linkEnviado: envio.ok });
}
