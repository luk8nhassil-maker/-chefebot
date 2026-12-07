import "server-only";
import { createHmac } from "node:crypto";
import type { SessaoAdministrativa } from "./sessaoAdministrativa";
import { VERCEL_PROJECT_CHEFEBOT_OFICIAL } from "./vercelProjeto";

export const ORIGEM_PIX_TESTE = "https://chefedapizza.com.br";
export const NOME_PIX_TESTE = "Teste Pix privado — não preparar";
export const VALOR_PIX_TESTE = 0.01;
export const NOTA_PIX_TESTE = "TESTE OPERACIONAL DE PIX — NÃO PREPARAR NEM DESPACHAR";
const JANELA = 30 * 60 * 1000;

export function autorizarPixTeste(sessao: SessaoAdministrativa | null, agora = Date.now()): { requestId: string } | null {
  const chave = process.env.CHEFEBOT_PIX_TESTE_CHAVE;
  const operador = process.env.CHEFEBOT_PIX_TESTE_OPERADOR?.trim();
  const ate = Date.parse(process.env.CHEFEBOT_PIX_TESTE_ATE ?? "");
  if (process.env.VERCEL_ENV !== "production" ||
      process.env.VERCEL_PROJECT_ID !== VERCEL_PROJECT_CHEFEBOT_OFICIAL ||
      !sessao || !["admin", "dev"].includes(sessao.role) || !operador || operador !== sessao.username ||
      !chave || !/^[a-fA-F0-9]{64}$/.test(chave) ||
      !Number.isFinite(ate) || ate <= agora || ate - agora > JANELA) return null;
  // A mesma ativação sempre aponta para o mesmo pedido, mesmo recarregando.
  // Alterar apenas o vencimento não permite gerar um segundo pedido.
  return { requestId: createHmac("sha256", Buffer.from(chave, "hex")).update("chefebot:pix-teste-privado:v1").digest("hex") };
}
