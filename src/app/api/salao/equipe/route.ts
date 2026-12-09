import { NextRequest, NextResponse } from "next/server";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import {
  ACESSO_SALAO_DIAS, cadastrarPessoaEquipeSalao, criarConvitePessoaEquipeSalao,
  listarPessoasEquipeSalao, obterPessoaEquipeSalao,
} from "@/lib/salaoConvite";
import { escritaSalaoBloqueadaNoPreview, ERRO_ESCRITA_SALAO_PREVIEW } from "@/lib/salaoAmbiente";
import { normalizarTelefoneBrasil } from "@/lib/telefone";
import { executarEnvioTexto } from "@/lib/whatsappMensagem";

export const dynamic = "force-dynamic";

const resposta = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function bloquearSemPermissao(req: NextRequest) {
  if (escritaSalaoBloqueadaNoPreview()) return resposta({ ok: false, error: ERRO_ESCRITA_SALAO_PREVIEW }, 403);
  const producao = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  if ((producao && !process.env.AUTH_SECRET?.trim()) || !await lerSessaoAdministrativa(req)) {
    return resposta({ ok: false, error: "Entre com a conta da equipe." }, 401);
  }
  return null;
}

export async function GET(req: NextRequest) {
  const bloqueio = await bloquearSemPermissao(req);
  if (bloqueio) return bloqueio;
  if (req.nextUrl.searchParams.get("capacidade") === "1") return resposta({ ok: true });
  try {
    return resposta({ ok: true, pessoas: await listarPessoasEquipeSalao() });
  } catch {
    return resposta({ ok: false, error: "Não foi possível carregar a equipe agora." }, 503);
  }
}

export async function POST(req: NextRequest) {
  const bloqueio = await bloquearSemPermissao(req);
  if (bloqueio) return bloqueio;
  const origem = process.env.VERCEL_ENV === "production" ? "https://chefedapizza.com.br" : req.nextUrl.origin;
  if (req.headers.get("origin") !== origem ||
    req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return resposta({ ok: false, error: "Abra o painel da equipe para continuar." }, 403);
  }

  const body = await req.json().catch(() => null);
  try {
    if (body?.acao === "cadastrar") {
      const nome = typeof body.nome === "string" ? body.nome.trim().replace(/\s+/g, " ") : "";
      if (!nome || nome.length > 80) {
        return resposta({ ok: false, error: "Informe um nome com até 80 caracteres." }, 400);
      }
      const whatsapp = typeof body.whatsapp === "string" && /^[\d\s()+.-]{1,30}$/.test(body.whatsapp)
        ? normalizarTelefoneBrasil(body.whatsapp)?.nacional : null;
      if (!whatsapp) return resposta({ ok: false, error: "Informe um WhatsApp válido com DDD." }, 400);
      const pessoa = await cadastrarPessoaEquipeSalao(nome, whatsapp);
      if (!pessoa) return resposta({ ok: false, error: "Esse WhatsApp já está cadastrado." }, 409);
      return resposta({ ok: true, pessoa });
    }
    if (body?.acao === "enviar") {
      const pessoa = await obterPessoaEquipeSalao(body.id);
      if (!pessoa) return resposta({ ok: false, error: "Pessoa não encontrada na equipe." }, 404);
      const convite = await criarConvitePessoaEquipeSalao(pessoa);
      let confirmado = false;
      try {
        // Envio direto: o link de acesso não é gravado na outbox.
        const envio = await executarEnvioTexto(
          "55" + pessoa.whatsapp,
          "Seu acesso ao Salão: " + convite.link +
            "\nAbra no seu celular para entrar sem senha. Este link vale por " + ACESSO_SALAO_DIAS +
            " dias e é de uso único. Não encaminhe. Após abrir, o acesso fica ativo por " +
            ACESSO_SALAO_DIAS + " dias nesse celular.",
        );
        confirmado = envio.ok;
        return resposta({ ok: true, linkEnviado: confirmado });
      } finally {
        if (!confirmado) await convite.revogar();
      }
    }
    return resposta({ ok: false, error: "Ação inválida." }, 400);
  } catch {
    return resposta({ ok: false, error: "Não foi possível confirmar a ação agora. Tente de novo." }, 503);
  }
}
