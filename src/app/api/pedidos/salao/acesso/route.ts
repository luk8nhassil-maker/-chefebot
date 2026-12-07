import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { obterConfigSalao } from "@/lib/salaoAuth";
import { escritaSalaoBloqueadaNoPreview, ERRO_ESCRITA_SALAO_PREVIEW } from "@/lib/salaoAmbiente";
import { normalizarTelefoneBrasil } from "@/lib/telefone";
import { enviarTextoWhatsApp } from "@/lib/whatsappMensagem";

export const dynamic = "force-dynamic";
const CHAVE = "salao:link:destino:v1";
const LINK = "https://chefedapizza.com.br/salao/login";
const headers = { "Cache-Control": "no-store" };

function resposta(body: object, status = 200) {
  return NextResponse.json(body, { status, headers });
}

async function destinoAtual() {
  const salvo = await redis.get<{ whatsappAtendimento: string }>(CHAVE);
  if (typeof salvo?.whatsappAtendimento === "string" && salvo.whatsappAtendimento) return salvo.whatsappAtendimento;
  return (await obterConfigSalao()).whatsappAtendimento ?? "";
}

export async function GET(req: NextRequest) {
  if (!await lerSessaoAdministrativa(req)) return resposta({ ok: false, error: "Entre com a conta da equipe." }, 401);
  try {
    return resposta({ ok: true, whatsappAtendimento: await destinoAtual() });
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
      const gravado = await redis.set(CHAVE, { whatsappAtendimento: numero.nacional });
      if (gravado !== "OK") return resposta({ ok: false, error: "Não foi possível salvar o número agora." }, 503);
      return resposta({ ok: true, whatsappAtendimento: numero.nacional });
    }
    if (await destinoAtual() !== numero.nacional) {
      return resposta({ ok: false, error: "O número salvo mudou. Abra a janela de novo antes de enviar." }, 409);
    }
    const envio = await enviarTextoWhatsApp(`55${numero.nacional}`, `Aqui está o link do Salão: ${LINK}\nEntre com sua conta da equipe para acessar.`);
    return resposta({ ok: true, linkEnviado: envio.ok });
  } catch {
    return resposta({ ok: false, error: "Não foi possível confirmar a ação agora. Tente de novo." }, 503);
  }
}
