import { NextRequest, NextResponse } from "next/server";
import { lerSessaoCliente } from "@/lib/clienteAuth";
import { buscarClientePorId } from "@/lib/clientes";
import { derivarClienteIdPorTelefone } from "@/lib/fidelidade";
import { enviarTextoWhatsApp } from "@/lib/whatsappMensagem";
import { validarDados, type PremioEmUso } from "@/lib/identificacaoPremio";
import {
  CODIGO_TTL_SEGUNDOS, confirmarCodigo, estadoLiberacao, liberarNovoEnvio, premioPertenceAoCliente, prepararCodigo,
} from "@/lib/identificacaoPremio.server";

const responder = (corpo: Record<string, unknown>, status = 200) =>
  NextResponse.json(corpo, { status, headers: { "Cache-Control": "private, no-store" } });
const erro = (error: string, status: number, extra: Record<string, unknown> = {}) => responder({ ok: false, error, ...extra }, status);

const MENSAGENS: Record<"cpf_em_uso" | "aguarde" | "muitos_envios" | "codigo_invalido" | "codigo_expirado", [string, number]> = {
  cpf_em_uso: ["Não foi possível liberar o prêmio com este CPF. Fale com a pizzaria.", 409],
  aguarde: ["Espere 1 minuto para pedir outro código.", 429],
  muitos_envios: ["Você pediu muitos códigos. Tente de novo daqui a 1 hora.", 429],
  codigo_invalido: ["Código incorreto. Confira a mensagem no WhatsApp.", 401],
  codigo_expirado: ["Este código não vale mais. Peça outro.", 410],
};
const recusar = (motivo: keyof typeof MENSAGENS) => erro(MENSAGENS[motivo][0], MENSAGENS[motivo][1], { motivo });

/** Falha definitiva = a mensagem com certeza não saiu. Fila ou dúvida não conta. */
async function enviarCodigo(telefone: string, codigo: string): Promise<boolean> {
  if (process.env.CHEFEBOT_E2E === "1") {
    // Só alcançável no ambiente local de testes; a mensagem nunca sai.
    console.log("[ChefeBot] CHEFEBOT_E2E=1: código do prêmio não enviado.");
    return true;
  }
  const digitos = telefone.replace(/\D/g, "");
  const destino = digitos.startsWith("55") && digitos.length >= 12 ? digitos : `55${digitos}`;
  const texto = `Seu código para liberar o prêmio é: *${codigo}*\n\nVale por 10 minutos. Não passe este código para ninguém.`;
  const r = await enviarTextoWhatsApp(destino, texto, {
    prioridade: "critica", maxAttempts: 1, expiresAt: Date.now() + CODIGO_TTL_SEGUNDOS * 1000,
  });
  if (r.ok || r.jobId) return true;
  console.error("[ChefeBot] Código do prêmio não enviado:", r.motivo ?? "sem_motivo", r.statusHttp ?? "");
  return !(r.motivo === "provider_not_configured" || (r.statusHttp !== undefined && r.statusHttp >= 400 && r.statusHttp < 500));
}

// O telefone do código é SEMPRE o do perfil da sessão, nunca um do corpo.
export async function POST(req: NextRequest) {
  try {
    if (!req.headers.get("content-type")?.startsWith("application/json") || req.headers.get("sec-fetch-site") === "cross-site") {
      return erro("Pedido inválido.", 400);
    }
    const sessao = await lerSessaoCliente(req);
    const cliente = sessao ? await buscarClientePorId(sessao.clienteId) : null;
    if (!cliente) return erro("Entre na sua conta para liberar o prêmio.", 401);
    const clienteId = derivarClienteIdPorTelefone(cliente.telefone) ?? cliente.clienteId;

    const corpo = await req.json().catch(() => null) as Record<string, unknown> | null;
    const tipo = corpo?.tipo, ref = corpo?.ref;
    if (!corpo || (tipo !== "ranking" && tipo !== "estrelas") || typeof ref !== "string" || !ref || ref.length > 120) return erro("Prêmio inválido.", 400);
    const premio: PremioEmUso = { tipo, ref };

    const estado = await estadoLiberacao(clienteId, premio);
    if (estado === "bloqueado") return erro("Seus prêmios estão bloqueados. Fale com a pizzaria.", 403);
    if (estado === "liberado") return responder({ ok: true, liberado: true });
    if (!(await premioPertenceAoCliente(clienteId, premio))) return erro("Este prêmio não está disponível. Volte e escolha de novo.", 409);

    if (corpo.acao === "enviar") {
      const v = validarDados(corpo);
      if (!v.ok) return erro(v.erro, 400, { campo: v.campo });
      const r = await prepararCodigo(clienteId, premio, v.dados);
      if (!r.ok) return recusar(r.motivo);
      if (!(await enviarCodigo(cliente.telefone, r.codigo))) {
        await liberarNovoEnvio(clienteId);
        return erro("Não conseguimos enviar o código agora. Tente de novo.", 503);
      }
      return responder({ ok: true, final: cliente.telefone.replace(/\D/g, "").slice(-4) });
    }
    if (corpo.acao === "confirmar") {
      const codigo = typeof corpo.codigo === "string" ? corpo.codigo.trim() : "";
      if (!/^\d{6}$/.test(codigo)) return erro("Digite os 6 números do código.", 400);
      const r = await confirmarCodigo(clienteId, premio, codigo);
      return r.ok ? responder({ ok: true, liberado: true }) : recusar(r.motivo);
    }
    return erro("Pedido inválido.", 400);
  } catch (e) {
    console.error("[ChefeBot] Identificação do prêmio indisponível:", e instanceof Error ? e.name : "erro");
    return erro("Não conseguimos liberar agora. Tente de novo.", 503);
  }
}
