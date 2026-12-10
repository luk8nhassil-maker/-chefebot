import { NextRequest, NextResponse } from "next/server";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { getMENUDinamico } from "@/lib/menu.server";
import { armazenamentoEditorMapa, taxasEditorMapa } from "@/lib/editorAreasMapaPublicacao.server";
import { criarEditorBairros } from "@/lib/mapa-editor/operacao.mjs";
import mappedRoads from "@/lib/delivery-local-fixtures/mapa-teste.json";
import references from "../../../../../../public/mapa-editor/bairros-referencias.json";

const LIMITE_BYTES = 10000;
const resposta = (error: string, status: number) => NextResponse.json({ error }, {
  status,
  headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
});

function origemDoPainel(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  try {
    const origem = new URL(req.headers.get("origin") || "");
    return origem.host === req.headers.get("host") && (origem.protocol === "https:" ||
      (process.env.NODE_ENV !== "production" && origem.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origem.hostname)));
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  if (!await lerSessaoAdministrativa(req)) return resposta("Entre no Atendimento para editar o mapa.", 401);
  if (!origemDoPainel(req)) return resposta("Abra o mapa no painel do Atendimento.", 403);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return resposta("Envie JSON.", 415);
  if (Number(req.headers.get("content-length")) > LIMITE_BYTES) return resposta("Contorno grande demais.", 413);
  const reader = req.body?.getReader();
  if (!reader) return resposta("Envie uma ação do mapa.", 400);
  const decoder = new TextDecoder();
  let bytes = 0, texto = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > LIMITE_BYTES) {
        void reader.cancel().catch(() => {});
        return resposta("Contorno grande demais.", 413);
      }
      texto += decoder.decode(value, { stream: true });
    }
  } catch {
    return resposta("Não foi possível ler o contorno.", 400);
  }
  let acao: unknown;
  try { acao = JSON.parse(texto + decoder.decode()); } catch { return resposta("JSON inválido.", 400); }
  if (!acao || typeof acao !== "object" || Array.isArray(acao) || !("action" in acao)
    || typeof acao.action !== "string" || acao.action.length > 32) return resposta("Ação inválida.", 422);
  try {
    const menu = await getMENUDinamico({ somenteLegado: true, semMapaEntrega: true });
    const baseFees = taxasEditorMapa(menu.neighborhoods);
    const handler = criarEditorBairros({ ...armazenamentoEditorMapa(baseFees), baseFees, mappedRoads, references });
    return await handler(acao);
  } catch {
    return resposta("Não consegui acessar o mapa. Tente novamente. Seus desenhos salvos não mudaram.", 503);
  }
}
