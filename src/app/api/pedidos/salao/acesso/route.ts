import { NextRequest, NextResponse } from "next/server";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { ACESSO_SALAO_DIAS, cadastroLinkSalao, criarConviteSalao, salvarCadastroLinkSalao } from "@/lib/salaoConvite";
import { escritaSalaoBloqueadaNoPreview, ERRO_ESCRITA_SALAO_PREVIEW } from "@/lib/salaoAmbiente";
import { normalizarTelefoneBrasil } from "@/lib/telefone";
import { executarEnvioTexto } from "@/lib/whatsappMensagem";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

function resposta(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

export async function GET(req: NextRequest) {
  if (!await lerSessaoAdministrativa(req)) return resposta({ ok: false, error: "Entre com a conta da equipe." }, 401);
  try {
    return resposta({ ok: true, whatsappAtendimento: (await cadastroLinkSalao())?.numero ?? "" });
  } catch {
    return resposta({ ok: false, error: "Não foi possível carregar o número agora." }, 503);
  }
}

export async function POST(req: NextRequest) {
  if (!await lerSessaoAdministrativa(req)) return resposta({ ok: false, error: "Entre com a conta da equipe." }, 401);
  if (escritaSalaoBloqueadaNoPreview()) return resposta({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, 403);
  const body = await req.json().catch(() => null);
  const acao = body?.acao;
  if (acao !== "salvar" && acao !== "enviar") return resposta({ ok: false, error: "Ação inválida." }, 400);
  const numero = typeof body.whatsappAtendimento === "string" ? normalizarTelefoneBrasil(body.whatsappAtendimento) : null;
  if (!numero) return resposta({ ok: false, error: "Informe um WhatsApp válido com DDD." }, 400);
  try {
    if (acao === "salvar") {
      // Contato de envio do link, distinto do WhatsApp oficial do Salão.
      if (!await salvarCadastroLinkSalao(numero.nacional)) return resposta({ ok: false, error: "Não foi possível salvar o número agora." }, 503);
      return resposta({ ok: true, whatsappAtendimento: numero.nacional });
    }
    const cadastro = await cadastroLinkSalao();
    if (!cadastro || cadastro.numero !== numero.nacional) {
      return resposta({ ok: false, error: "Salve o número autorizado antes de enviar o convite." }, 409);
    }
    const convite = await criarConviteSalao(cadastro.vinculo);
    let confirmado = false;
    try {
      // Não grave um link de acesso puro na outbox que guarda textos.
      const envio = await executarEnvioTexto(
        `55${cadastro.numero}`,
        `Seu acesso ao Salão: ${convite.link}\nAbra no seu celular para entrar sem senha. Este link vale por ${ACESSO_SALAO_DIAS} dias e só abre em um celular. Não encaminhe. Depois de abrir, o acesso fica ativo por ${ACESSO_SALAO_DIAS} dias nesse celular.`,
      );
      confirmado = envio.ok;
      return resposta({ ok: true, linkEnviado: confirmado });
    } finally {
      if (!confirmado) await convite.revogar();
    }
  } catch {
    return resposta({ ok: false, error: "Não foi possível confirmar a ação agora. Tente de novo." }, 503);
  }
}
